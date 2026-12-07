import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  type CreateRequirementInput,
  type EditRequirementInput,
  type LinkedTestCaseDto,
  type Page,
  type PaginationQuery,
  type RequirementDetailDto,
  type RequirementListItemDto,
  type RequirementListQuery,
  type RequirementVersionDto,
  type RequirementVersionResult,
  escapeLike,
  offsetOf,
  titleKey,
} from '@spectrace/shared';
import { AuditWriter } from '../audit/audit.writer';
import { DomainError } from '../core/errors/domain-error';
import { PrismaService, type Tx } from '../core/prisma/prisma.service';
import { groupChanges } from '../impact/criteria-diff';
import { ImpactDiffService } from '../impact/impact-diff.service';
import { ProjectRepository } from '../projects/project.repository';
import { criterionCode, toVersionDto, toVersionSummary } from './requirement.mapper';

type Db = PrismaService | Tx;

/** "Stale" for a requirement: an open flag on a test case that is still active (ERD section 12; archived test cases do not count, P1 plan C-5). */
const STALE_FLAG = { status: 'open', testCase: { lifecycle: 'active' } } as const;

@Injectable()
export class RequirementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectRepository,
    private readonly audit: AuditWriter,
    private readonly impact: ImpactDiffService,
  ) {}

  // ---- reads ----

  /** Route 15 (UC J1). Newest change first; the id breaks ties so paging is stable. */
  async list(projectId: string, query: RequirementListQuery): Promise<Page<RequirementListItemDto>> {
    const search = query.search ? titleKey(query.search) : '';
    const where: Prisma.RequirementWhereInput = {
      projectId,
      ...(query.status ? { status: query.status } : {}),
      ...(search ? { titleKey: { contains: escapeLike(search) } } : {}),
      ...(query.hasStaleTests === undefined
        ? {}
        : query.hasStaleTests
          ? { impactFlags: { some: STALE_FLAG } }
          : { impactFlags: { none: STALE_FLAG } }),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.requirement.count({ where }),
      this.prisma.requirement.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: offsetOf(query),
        take: query.pageSize,
        include: { impactFlags: { where: STALE_FLAG, select: { id: true }, take: 1 } },
      }),
    ]);
    const counts = await this.criteriaCounts(this.prisma, rows.map((r) => ({ id: r.id, version: r.currentVersionNumber })));
    return {
      items: rows.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        currentVersionNumber: r.currentVersionNumber,
        criteriaCount: counts.get(r.id) ?? 0,
        hasStaleTests: r.impactFlags.length > 0,
        updatedAt: r.updatedAt.toISOString(),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** Route 17. */
  async get(projectId: string, requirementId: string): Promise<RequirementDetailDto> {
    return this.detail(this.prisma, projectId, requirementId);
  }

  /** Route 18: full history, newest first. */
  async versions(projectId: string, requirementId: string, query: PaginationQuery): Promise<Page<ReturnType<typeof toVersionSummary>>> {
    await this.requireRequirement(this.prisma, projectId, requirementId);
    const where = { requirementId };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.requirementVersion.count({ where }),
      this.prisma.requirementVersion.findMany({ where, orderBy: { versionNumber: 'desc' }, skip: offsetOf(query), take: query.pageSize }),
    ]);
    return { items: rows.map(toVersionSummary), page: query.page, pageSize: query.pageSize, total };
  }

  /** Route 19. */
  async version(projectId: string, versionId: string): Promise<RequirementVersionDto> {
    const v = await this.prisma.requirementVersion.findFirst({ where: { id: versionId, projectId }, include: { criteria: true } });
    if (!v) throw new DomainError('NOT_FOUND');
    return toVersionDto(v);
  }

  /** Route 20: test cases whose current version links this requirement. */
  async linkedTestCases(projectId: string, requirementId: string, query: PaginationQuery): Promise<Page<LinkedTestCaseDto>> {
    await this.requireRequirement(this.prisma, projectId, requirementId);
    const [{ n }] = await this.prisma.$queryRaw<{ n: number }[]>`
      SELECT count(DISTINCT tc.id)::int AS n
        FROM test_case tc
        JOIN test_case_version v ON v.test_case_id = tc.id AND v.version_number = tc.current_version_number
        JOIN test_link l ON l.test_case_version_id = v.id
       WHERE l.requirement_id = ${requirementId}::uuid AND tc.project_id = ${projectId}::uuid`;
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        title: string;
        currentStatus: LinkedTestCaseDto['currentStatus'];
        lifecycle: LinkedTestCaseDto['lifecycle'];
        currentVersionNumber: number;
        updatedAt: Date;
        stale: boolean;
        openFlagsForThisRequirement: number;
        links: LinkedTestCaseDto['links'];
      }[]
    >`
      SELECT tc.id::text AS id, tc.title, tc.current_status::text AS "currentStatus", tc.lifecycle::text AS lifecycle,
             tc.current_version_number AS "currentVersionNumber", tc.updated_at AS "updatedAt",
             EXISTS (SELECT 1 FROM impact_flag f WHERE f.test_case_id = tc.id AND f.status = 'open') AS stale,
             (SELECT count(*)::int FROM impact_flag f WHERE f.test_case_id = tc.id AND f.requirement_id = ${requirementId}::uuid AND f.status = 'open') AS "openFlagsForThisRequirement",
             json_agg(json_build_object('criterionCode', l.criterion_code, 'linkedAtRequirementVersion', l.linked_at_requirement_version)
                      ORDER BY l.criterion_code NULLS FIRST) AS links
        FROM test_case tc
        JOIN test_case_version v ON v.test_case_id = tc.id AND v.version_number = tc.current_version_number
        JOIN test_link l ON l.test_case_version_id = v.id
       WHERE l.requirement_id = ${requirementId}::uuid AND tc.project_id = ${projectId}::uuid
       GROUP BY tc.id
       ORDER BY tc.updated_at DESC, tc.id DESC
       LIMIT ${query.pageSize} OFFSET ${offsetOf(query)}`;
    return {
      items: rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() })),
      page: query.page,
      pageSize: query.pageSize,
      total: n,
    };
  }

  // ---- writes ----

  /** Route 16 (UC J2). */
  create(projectId: string, actorId: string, input: CreateRequirementInput): Promise<RequirementDetailDto> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);
      // A duplicate title (including a concurrent create) raises a unique violation, mapped to DUPLICATE_TITLE.
      const requirement = await tx.requirement.create({
        data: {
          projectId,
          title: input.title,
          titleKey: titleKey(input.title),
          status: 'draft',
          currentVersionNumber: 1,
          nextCriterionNumber: input.criteria.length + 1,
          createdById: actorId,
        },
      });
      const version = await tx.requirementVersion.create({
        data: { projectId, requirementId: requirement.id, versionNumber: 1, title: input.title, statement: input.statement, createdById: actorId },
      });
      const codes = input.criteria.map((_, i) => criterionCode(i + 1));
      await tx.acceptanceCriterion.createMany({
        data: input.criteria.map((c, i) => ({ requirementVersionId: version.id, number: i + 1, code: codes[i], text: c.text, position: i + 1 })),
      });
      await this.audit.record(tx, {
        projectId,
        actorId,
        entityType: 'requirement',
        entityId: requirement.id,
        action: 'requirement.created',
        data: { versionNumber: 1, codes },
      });
      return this.detail(tx, projectId, requirement.id);
    });
  }

  /** Route 21: a new immutable version (FR-REQ-009/010/016/017). */
  edit(projectId: string, actorId: string, requirementId: string, input: EditRequirementInput): Promise<RequirementVersionResult> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);

      const newCount = input.criteria.filter((c) => !c.code).length;
      const claimed = await tx.$queryRaw<{ oldCounter: number }[]>`
        UPDATE requirement
           SET current_version_number = current_version_number + 1,
               next_criterion_number = next_criterion_number + ${newCount}::int,
               title = ${input.title}, title_key = ${titleKey(input.title)}, updated_at = now()
         WHERE id = ${requirementId}::uuid AND project_id = ${projectId}::uuid
           AND current_version_number = ${input.expectedVersion}::int AND status <> 'archived'
        RETURNING (next_criterion_number - ${newCount}::int) AS "oldCounter"`;
      if (claimed.length === 0) {
        const current = await tx.requirement.findFirst({ where: { id: requirementId, projectId }, select: { status: true } });
        if (!current) throw new DomainError('NOT_FOUND');
        throw new DomainError(current.status === 'archived' ? 'REQUIREMENT_ARCHIVED' : 'STALE_EDIT');
      }
      const oldCounter = claimed[0].oldCounter;

      const previous = await tx.requirementVersion.findUniqueOrThrow({
        where: { requirementId_versionNumber: { requirementId, versionNumber: input.expectedVersion } },
        include: { criteria: true },
      });
      const existing = new Map(previous.criteria.map((c) => [c.code, c]));
      input.criteria.forEach((c, index) => {
        if (c.code && !existing.has(c.code)) throw new DomainError('INVALID_REFERENCE', undefined, [{ path: `criteria.${index}.code`, message: `Unknown criterion ${c.code}` }]);
      });

      let nextNumber = oldCounter;
      const built = input.criteria.map((c, index) => {
        const kept = c.code ? existing.get(c.code)! : null;
        const number = kept ? kept.number : nextNumber++;
        return { number, code: criterionCode(number), text: c.text, position: index + 1, kept };
      });

      const version = await tx.requirementVersion.create({
        data: {
          projectId,
          requirementId,
          versionNumber: input.expectedVersion + 1,
          title: input.title,
          statement: input.statement,
          changeNote: input.changeNote ?? null,
          createdById: actorId,
        },
      });
      await tx.acceptanceCriterion.createMany({
        data: built.map((b) => ({ requirementVersionId: version.id, number: b.number, code: b.code, text: b.text, position: b.position })),
      });

      // The flag's foreign key needs the new version row, so the diff runs after it and its criteria are inserted.
      const outcome = await this.impact.apply(tx, {
        projectId,
        actorId,
        requirementId,
        from: input.expectedVersion,
        to: version.versionNumber,
        previous: previous.criteria.map((c) => ({ code: c.code, text: c.text })),
        next: built.map((b) => ({ code: b.code, text: b.text })),
      });
      await this.audit.record(tx, {
        projectId,
        actorId,
        entityType: 'requirement',
        entityId: requirementId,
        action: 'requirement.version_created',
        data: { from: input.expectedVersion, to: version.versionNumber, criteriaChanges: groupChanges(outcome.diff), flaggedCount: outcome.flaggedCount },
      });
      const created = await tx.requirementVersion.findUniqueOrThrow({ where: { id: version.id }, include: { criteria: true } });
      return { version: toVersionDto(created), flaggedCount: outcome.flaggedCount, warnings: outcome.warnings };
    });
  }

  /** Route 22: draft to active (FR-REQ-020). */
  activate(projectId: string, actorId: string, requirementId: string): Promise<RequirementDetailDto> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);
      const { count } = await tx.requirement.updateMany({ where: { id: requirementId, projectId, status: 'draft' }, data: { status: 'active' } });
      if (count === 0) {
        const current = await tx.requirement.findFirst({ where: { id: requirementId, projectId }, select: { status: true } });
        if (!current) throw new DomainError('NOT_FOUND');
        throw new DomainError(current.status === 'archived' ? 'REQUIREMENT_ARCHIVED' : 'INVALID_TRANSITION');
      }
      await this.audit.record(tx, { projectId, actorId, entityType: 'requirement', entityId: requirementId, action: 'requirement.activated' });
      return this.detail(tx, projectId, requirementId);
    });
  }

  /**
   * Route 23 (FR-REQ-021). Raw SQL because one column is set from another: the right-hand side reads the old row,
   * so status_before_archive receives the status the requirement had.
   */
  archive(projectId: string, actorId: string, requirementId: string): Promise<RequirementDetailDto> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);
      const rows = await tx.$queryRaw<{ statusBefore: string }[]>`
        UPDATE requirement
           SET status_before_archive = status, status = 'archived', archived_at = now(), updated_at = now()
         WHERE id = ${requirementId}::uuid AND project_id = ${projectId}::uuid AND status <> 'archived'
        RETURNING status_before_archive::text AS "statusBefore"`;
      if (rows.length === 0) {
        await this.requireRequirement(tx, projectId, requirementId); // NOT_FOUND outside this project
        throw new DomainError('ALREADY_ARCHIVED');
      }
      await this.audit.record(tx, {
        projectId,
        actorId,
        entityType: 'requirement',
        entityId: requirementId,
        action: 'requirement.archived',
        data: { statusBefore: rows[0].statusBefore },
      });
      return this.detail(tx, projectId, requirementId);
    });
  }

  /** Route 24 (FR-REQ-022/023): back to the status it had before archiving. The title key was kept, so it cannot clash. */
  restore(projectId: string, actorId: string, requirementId: string): Promise<RequirementDetailDto> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);
      const rows = await tx.$queryRaw<{ status: string }[]>`
        UPDATE requirement
           SET status = status_before_archive, status_before_archive = NULL, archived_at = NULL, updated_at = now()
         WHERE id = ${requirementId}::uuid AND project_id = ${projectId}::uuid AND status = 'archived'
        RETURNING status::text AS status`;
      if (rows.length === 0) {
        await this.requireRequirement(tx, projectId, requirementId);
        throw new DomainError('NOT_ARCHIVED');
      }
      await this.audit.record(tx, { projectId, actorId, entityType: 'requirement', entityId: requirementId, action: 'requirement.restored', data: { status: rows[0].status } });
      return this.detail(tx, projectId, requirementId);
    });
  }

  // ---- helpers ----

  private async requireRequirement(db: Db, projectId: string, id: string) {
    const r = await db.requirement.findFirst({ where: { id, projectId } });
    if (!r) throw new DomainError('NOT_FOUND');
    return r;
  }

  private async criteriaCounts(db: Db, refs: { id: string; version: number }[]): Promise<Map<string, number>> {
    if (refs.length === 0) return new Map();
    const versions = await db.requirementVersion.findMany({
      where: { OR: refs.map((r) => ({ requirementId: r.id, versionNumber: r.version })) },
      select: { requirementId: true, _count: { select: { criteria: true } } },
    });
    return new Map(versions.map((v) => [v.requirementId, v._count.criteria]));
  }

  private async detail(db: Db, projectId: string, id: string): Promise<RequirementDetailDto> {
    const r = await this.requireRequirement(db, projectId, id);
    const [current, history, [{ n }]] = await Promise.all([
      db.requirementVersion.findUniqueOrThrow({
        where: { requirementId_versionNumber: { requirementId: id, versionNumber: r.currentVersionNumber } },
        include: { criteria: true },
      }),
      db.requirementVersion.findMany({ where: { requirementId: id }, orderBy: { versionNumber: 'desc' }, take: 20 }),
      db.$queryRaw<{ n: number }[]>`
        SELECT count(DISTINCT tc.id)::int AS n
          FROM test_case tc
          JOIN test_case_version v ON v.test_case_id = tc.id AND v.version_number = tc.current_version_number
          JOIN test_link l ON l.test_case_version_id = v.id
         WHERE l.requirement_id = ${id}::uuid AND tc.project_id = ${projectId}::uuid`,
    ]);
    return {
      id: r.id,
      projectId: r.projectId,
      title: r.title,
      status: r.status,
      currentVersionNumber: r.currentVersionNumber,
      createdById: r.createdById,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      archivedAt: r.archivedAt?.toISOString() ?? null,
      currentVersion: toVersionDto(current),
      history: history.map(toVersionSummary),
      linkedTestCount: n,
    };
  }
}
