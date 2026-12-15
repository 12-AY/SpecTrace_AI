import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  type CreateTestCaseInput,
  type EditTestCaseInput,
  type FieldError,
  type LinkInput,
  type Page,
  type PaginationQuery,
  type TestCaseDetailDto,
  type TestCaseListItemDto,
  type TestCaseListQuery,
  type TestCaseVersionDto,
  type TestCaseVersionSummaryDto,
  escapeLike,
  offsetOf,
} from '@spectrace/shared';
import { AuditWriter } from '../audit/audit.writer';
import { DomainError } from '../core/errors/domain-error';
import { PrismaService, type Tx } from '../core/prisma/prisma.service';
import { ProjectRepository } from '../projects/project.repository';
import { toTestCaseVersionDto, toTestCaseVersionSummary } from './test-case.mapper';

type Db = PrismaService | Tx;
interface VersionContent {
  title: string;
  preconditions?: string | null;
  steps: { action: string; expected: string }[];
  expectedResult: string;
}
export interface AiDraftInput {
  projectId: string;
  requesterId: string;
  aiJobId: string;
  content: VersionContent;
  requirementId: string;
  criterionCodes: string[];
  /** The requirement version the links are made against. */
  linkedAtRequirementVersion: number;
}
interface ResolvedLink {
  requirementId: string;
  criterionCode: string | null;
  linkedAt: number;
}
const pairKey = (requirementId: string, code: string | null) => `${requirementId}|${code ?? ''}`;

@Injectable()
export class TestCasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectRepository,
    private readonly audit: AuditWriter,
  ) {}

  // ---- reads ----

  /** Route 25. `status` filters the mirrored current status (PERM-S5). */
  async list(projectId: string, query: TestCaseListQuery): Promise<Page<TestCaseListItemDto>> {
    const where: Prisma.TestCaseWhereInput = {
      projectId,
      ...(query.status ? { currentStatus: query.status } : {}),
      ...(query.lifecycle ? { lifecycle: query.lifecycle } : {}),
      ...(query.search ? { title: { contains: escapeLike(query.search), mode: 'insensitive' } } : {}),
      ...(query.stale === undefined ? {} : query.stale ? { flags: { some: { status: 'open' } } } : { flags: { none: { status: 'open' } } }),
    };
    if (query.requirementId) {
      const rows = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT DISTINCT tc.id::text AS id
          FROM test_case tc
          JOIN test_case_version v ON v.test_case_id = tc.id AND v.version_number = tc.current_version_number
          JOIN test_link l ON l.test_case_version_id = v.id
         WHERE tc.project_id = ${projectId}::uuid AND l.requirement_id = ${query.requirementId}::uuid`;
      where.id = { in: rows.map((r) => r.id) };
    }
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.testCase.count({ where }),
      this.prisma.testCase.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: offsetOf(query),
        take: query.pageSize,
        include: { flags: { where: { status: 'open' }, select: { id: true }, take: 1 } },
      }),
    ]);
    return {
      items: rows.map((t) => ({
        id: t.id,
        title: t.title,
        currentStatus: t.currentStatus,
        lifecycle: t.lifecycle,
        currentVersionNumber: t.currentVersionNumber,
        createdById: t.createdById,
        stale: t.flags.length > 0,
        updatedAt: t.updatedAt.toISOString(),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** Route 27. */
  get(projectId: string, id: string): Promise<TestCaseDetailDto> {
    return this.detail(this.prisma, projectId, id);
  }

  /** Route 28. */
  async versions(projectId: string, id: string, query: PaginationQuery): Promise<Page<TestCaseVersionSummaryDto>> {
    await this.requireTestCase(this.prisma, projectId, id);
    const where = { testCaseId: id };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.testCaseVersion.count({ where }),
      this.prisma.testCaseVersion.findMany({ where, orderBy: { versionNumber: 'desc' }, skip: offsetOf(query), take: query.pageSize }),
    ]);
    return { items: rows.map(toTestCaseVersionSummary), page: query.page, pageSize: query.pageSize, total };
  }

  /** Route 29. */
  async version(projectId: string, versionId: string): Promise<TestCaseVersionDto> {
    return this.loadVersion(this.prisma, projectId, versionId);
  }

  // ---- writes ----

  /** Route 26 (FR-TC-001..005). */
  create(projectId: string, actorId: string, input: CreateTestCaseInput): Promise<TestCaseDetailDto> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);
      const links = await this.resolveLinks(tx, projectId, input.links, new Set());
      const testCase = await tx.testCase.create({
        data: { projectId, title: input.title, currentStatus: 'draft', currentVersionNumber: 1, createdById: actorId },
      });
      const version = await this.insertVersion(tx, projectId, testCase.id, 1, input, actorId, links);
      await this.audit.record(tx, {
        projectId,
        actorId,
        entityType: 'test_case',
        entityId: testCase.id,
        action: 'test_case.created',
        data: { versionNumber: 1, versionId: version.id, linkCount: links.length },
      });
      return this.detail(tx, projectId, testCase.id);
    });
  }

  /**
   * One draft written by an AI job, authored by the person who asked for it (FR-AI-009). The caller must already hold
   * shared locks on the project and the requirement, and must pass only codes that exist at version `linkedAt`.
   */
  async createAiDraftInTx(tx: Tx, draft: AiDraftInput): Promise<{ testCaseId: string; versionId: string }> {
    const { projectId, requesterId, aiJobId, content, requirementId } = draft;
    const testCase = await tx.testCase.create({
      data: { projectId, title: content.title, currentStatus: 'draft', currentVersionNumber: 1, createdById: requesterId },
    });
    const links = draft.criterionCodes.map((criterionCode) => ({ requirementId, criterionCode, linkedAt: draft.linkedAtRequirementVersion }));
    const version = await this.insertVersion(tx, projectId, testCase.id, 1, content, requesterId, links, aiJobId);
    await this.audit.record(tx, {
      projectId,
      actorId: requesterId,
      entityType: 'test_case',
      entityId: testCase.id,
      action: 'test_case.created',
      data: { versionNumber: 1, versionId: version.id, linkCount: links.length, aiJobId },
    });
    return { testCaseId: testCase.id, versionId: version.id };
  }

  /**
   * The conditional archive shared by route 31 and the "obsolete" flag resolution (P1-2e).
   * Returns false, writing nothing, when the test case was not active.
   */
  async archiveInTx(tx: Tx, projectId: string, id: string): Promise<boolean> {
    const result = await tx.testCase.updateMany({ where: { id, projectId, lifecycle: 'active' }, data: { lifecycle: 'archived', archivedAt: new Date() } });
    return result.count === 1;
  }

  /** Route 31 (FR-TC-016). Versions, links, reviews and open flags are left exactly as they were. */
  archive(projectId: string, actorId: string, id: string): Promise<TestCaseDetailDto> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);
      if (!(await this.archiveInTx(tx, projectId, id))) {
        await this.requireTestCase(tx, projectId, id); // NOT_FOUND if it is not in this project
        throw new DomainError('ALREADY_ARCHIVED');
      }
      await this.audit.record(tx, { projectId, actorId, entityType: 'test_case', entityId: id, action: 'test_case.archived', data: { via: 'route' } });
      return this.detail(tx, projectId, id);
    });
  }

  /** Route 32. Flags missed while the test case was archived are not recomputed (P1 plan Q-7). */
  restore(projectId: string, actorId: string, id: string): Promise<TestCaseDetailDto> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);
      const result = await tx.testCase.updateMany({ where: { id, projectId, lifecycle: 'archived' }, data: { lifecycle: 'active', archivedAt: null } });
      if (result.count !== 1) {
        await this.requireTestCase(tx, projectId, id);
        throw new DomainError('NOT_ARCHIVED');
      }
      await this.audit.record(tx, { projectId, actorId, entityType: 'test_case', entityId: id, action: 'test_case.restored', data: {} });
      return this.detail(tx, projectId, id);
    });
  }

  /** Route 30: saves a new draft version (FR-TC-010/011/014). */
  edit(projectId: string, actorId: string, testCaseId: string, input: EditTestCaseInput): Promise<TestCaseVersionDto> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);

      // Bump the parent first so the mirror trigger matches the version inserted below.
      const claimed = await tx.$queryRaw<{ n: number }[]>`
        UPDATE test_case SET current_version_number = current_version_number + 1, updated_at = now()
         WHERE id = ${testCaseId}::uuid AND project_id = ${projectId}::uuid
           AND current_version_number = ${input.expectedVersion}::int AND lifecycle = 'active'
        RETURNING current_version_number AS n`;
      if (claimed.length === 0) {
        const current = await tx.testCase.findFirst({ where: { id: testCaseId, projectId }, select: { lifecycle: true } });
        if (!current) throw new DomainError('NOT_FOUND');
        throw new DomainError(current.lifecycle === 'archived' ? 'TEST_CASE_ARCHIVED' : 'STALE_EDIT');
      }

      const previous = await tx.testLink.findMany({
        where: { testCaseVersion: { testCaseId, versionNumber: input.expectedVersion } },
        select: { requirementId: true, criterionCode: true },
      });
      const previousPairs = new Set(previous.map((l) => pairKey(l.requirementId, l.criterionCode)));
      const wanted: LinkInput[] = input.links ?? previous.map((l) => ({ requirementId: l.requirementId, criterionCode: l.criterionCode }));
      const links = await this.resolveLinks(tx, projectId, wanted, previousPairs, input.links === undefined);

      const version = await this.insertVersion(tx, projectId, testCaseId, claimed[0].n, input, actorId, links);
      await this.audit.record(tx, {
        projectId,
        actorId,
        entityType: 'test_case',
        entityId: testCaseId,
        action: 'test_case.version_created',
        data: { from: input.expectedVersion, to: claimed[0].n, versionId: version.id, linkCount: links.length },
      });
      return this.loadVersion(tx, projectId, version.id);
    });
  }

  // ---- helpers ----

  private async insertVersion(
    tx: Tx,
    projectId: string,
    testCaseId: string,
    versionNumber: number,
    content: VersionContent,
    actorId: string,
    links: ResolvedLink[],
    /** Set for a version written by an AI job. */
    aiJobId: string | null = null,
  ) {
    const version = await tx.testCaseVersion.create({
      data: {
        projectId,
        testCaseId,
        versionNumber,
        title: content.title,
        preconditions: content.preconditions ?? null,
        steps: content.steps,
        expectedResult: content.expectedResult,
        status: 'draft',
        source: aiJobId ? 'ai' : 'manual',
        aiJobId,
        createdById: actorId,
      },
    });
    if (links.length > 0) {
      await tx.testLink.createMany({
        data: links.map((l) => ({
          projectId,
          testCaseVersionId: version.id,
          requirementId: l.requirementId,
          criterionCode: l.criterionCode,
          linkedAtRequirementVersion: l.linkedAt,
        })),
      });
    }
    return version;
  }

  /**
   * Locks the target requirements FOR SHARE (scoped to this project, so another project's id looks
   * like a missing one: FR-X-005) and checks each criterion code against the requirement's current version.
   * A link to an archived requirement is allowed only when the same pair already existed.
   */
  private async resolveLinks(tx: Tx, projectId: string, links: LinkInput[], previousPairs: Set<string>, copied = false): Promise<ResolvedLink[]> {
    if (links.length === 0) return [];
    const ids = [...new Set(links.map((l) => l.requirementId))];
    const rows = await tx.$queryRaw<{ id: string; status: string; currentVersionNumber: number }[]>`
      SELECT id::text AS id, status::text AS status, current_version_number AS "currentVersionNumber"
        FROM requirement
       WHERE project_id = ${projectId}::uuid AND id = ANY(${ids}::uuid[])
       ORDER BY id FOR SHARE`;
    const byId = new Map(rows.map((r) => [r.id, r]));
    const criteria = await tx.acceptanceCriterion.findMany({
      where: { OR: rows.map((r) => ({ requirementVersion: { requirementId: r.id, versionNumber: r.currentVersionNumber } })) },
      select: { code: true, requirementVersion: { select: { requirementId: true } } },
    });
    const codes = new Set(criteria.map((c) => pairKey(c.requirementVersion.requirementId, c.code)));

    const problems: FieldError[] = [];
    const resolved: ResolvedLink[] = [];
    links.forEach((l, index) => {
      const req = byId.get(l.requirementId);
      if (!req) {
        problems.push({ path: `links.${index}.requirementId`, message: 'Requirement not found in this project' });
        return;
      }
      if (l.criterionCode && !codes.has(pairKey(l.requirementId, l.criterionCode))) {
        problems.push({
          path: `links.${index}.criterionCode`,
          message: copied ? `${l.criterionCode} no longer exists in the requirement's current version. Re-select the links` : `${l.criterionCode} does not exist in the requirement's current version`,
        });
      }
      resolved.push({ requirementId: l.requirementId, criterionCode: l.criterionCode, linkedAt: req.currentVersionNumber });
    });
    if (problems.length > 0) throw new DomainError('INVALID_LINK_TARGET', undefined, problems);
    for (const l of resolved) {
      if (byId.get(l.requirementId)!.status === 'archived' && !previousPairs.has(pairKey(l.requirementId, l.criterionCode))) {
        throw new DomainError('REQUIREMENT_ARCHIVED');
      }
    }
    return resolved;
  }

  private async requireTestCase(db: Db, projectId: string, id: string) {
    const t = await db.testCase.findFirst({ where: { id, projectId }, include: { flags: { where: { status: 'open' }, select: { id: true }, take: 1 } } });
    if (!t) throw new DomainError('NOT_FOUND');
    return t;
  }

  private async loadVersion(db: Db, projectId: string, versionId: string): Promise<TestCaseVersionDto> {
    const v = await db.testCaseVersion.findFirst({
      where: { id: versionId, projectId },
      include: { links: { include: { requirement: { select: { title: true, status: true } } } } },
    });
    if (!v) throw new DomainError('NOT_FOUND');
    return toTestCaseVersionDto(v);
  }

  private async detail(db: Db, projectId: string, id: string): Promise<TestCaseDetailDto> {
    const t = await this.requireTestCase(db, projectId, id);
    const current = await db.testCaseVersion.findUniqueOrThrow({
      where: { testCaseId_versionNumber: { testCaseId: id, versionNumber: t.currentVersionNumber } },
      include: { links: { include: { requirement: { select: { title: true, status: true } } } } },
    });
    return {
      id: t.id,
      projectId: t.projectId,
      lifecycle: t.lifecycle,
      currentVersionNumber: t.currentVersionNumber,
      currentStatus: t.currentStatus,
      createdById: t.createdById,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
      archivedAt: t.archivedAt?.toISOString() ?? null,
      stale: t.flags.length > 0,
      currentVersion: toTestCaseVersionDto(current),
    };
  }
}
