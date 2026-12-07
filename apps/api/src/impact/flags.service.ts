import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  type ImpactFlagDetailDto,
  type ImpactFlagDto,
  type ImpactFlagListQuery,
  type Page,
  type ResolveImpactFlagInput,
  type ResolveImpactFlagResult,
  offsetOf,
} from '@spectrace/shared';
import { AuditWriter } from '../audit/audit.writer';
import { DomainError } from '../core/errors/domain-error';
import { PrismaService, type Tx } from '../core/prisma/prisma.service';
import { ProjectRepository } from '../projects/project.repository';
import { TestCasesService } from '../test-cases/test-cases.service';
import { flagInclude, toImpactFlagDto } from './flag.mapper';

type Db = PrismaService | Tx;

@Injectable()
export class FlagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectRepository,
    private readonly testCases: TestCasesService,
    private readonly audit: AuditWriter,
  ) {}

  // ---- reads ----

  /** Route 35. Newest first (the id breaks ties); every filter is ANDed and always scoped by the project in the path. */
  async list(projectId: string, query: ImpactFlagListQuery): Promise<Page<ImpactFlagDto>> {
    // `decision` on its own means resolved flags: the "Needs update" tab.
    const status = query.status ?? (query.decision ? 'resolved' : undefined);
    const where: Prisma.ImpactFlagWhereInput = {
      projectId,
      ...(status ? { status } : {}),
      ...(query.decision ? { decision: query.decision } : {}),
      ...(query.requirementId ? { requirementId: query.requirementId } : {}),
      ...(query.testCaseId ? { testCaseId: query.testCaseId } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.impactFlag.count({ where }),
      this.prisma.impactFlag.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: offsetOf(query), take: query.pageSize, include: flagInclude }),
    ]);
    return { items: rows.map(toImpactFlagDto), page: query.page, pageSize: query.pageSize, total };
  }

  /** Route 36: the flag with the text of each changed criterion before and after, and the links that were flagged. */
  get(projectId: string, id: string): Promise<ImpactFlagDetailDto> {
    return this.detail(this.prisma, projectId, id);
  }

  private async detail(db: Db, projectId: string, id: string): Promise<ImpactFlagDetailDto> {
    const row = await db.impactFlag.findFirst({ where: { id, projectId }, include: flagInclude });
    if (!row) throw new DomainError('NOT_FOUND');
    const dto = toImpactFlagDto(row);
    const criteriaOf = async (versionNumber: number) => {
      const v = await db.requirementVersion.findUnique({
        where: { requirementId_versionNumber: { requirementId: row.requirementId, versionNumber } },
        include: { criteria: true },
      });
      return new Map((v?.criteria ?? []).map((c) => [c.code, c.text]));
    };
    const [before, after, links] = await Promise.all([
      criteriaOf(row.fromRequirementVersion),
      criteriaOf(row.toRequirementVersion),
      db.testLink.findMany({ where: { testCaseVersionId: row.testCaseVersionId, requirementId: row.requirementId }, orderBy: [{ criterionCode: 'asc' }] }),
    ]);
    return {
      ...dto,
      criteria: dto.changedCriteria.map((c) => ({ code: c.code, change: c.change, before: before.get(c.code) ?? null, after: after.get(c.code) ?? null })),
      links: links.map((l) => ({ criterionCode: l.criterionCode, linkedAtRequirementVersion: l.linkedAtRequirementVersion })),
    };
  }

  // ---- resolve ----

  /**
   * Route 37 (FR-IMP-009..016). Lock order: project FOR SHARE, requirement FOR SHARE, the flag FOR UPDATE, then
   * (obsolete only) the test case. A requirement edit that merges into this flag takes the requirement first too, so the
   * two meet on the requirement row and cannot deadlock (P1 plan 2.1, C-2).
   */
  resolve(projectId: string, actorId: string, flagId: string, input: ResolveImpactFlagInput): Promise<ResolveImpactFlagResult> {
    return this.prisma.transaction(async (tx) => {
      // These columns never change (migration 0004), so reading them before the lock is safe.
      const head = await tx.impactFlag.findFirst({ where: { id: flagId, projectId }, select: { requirementId: true, testCaseId: true, testCaseVersionId: true } });
      if (!head) throw new DomainError('NOT_FOUND');
      await this.projects.requireActive(tx, projectId);

      const [requirement] = await tx.$queryRaw<{ current: number }[]>`
        SELECT current_version_number AS current FROM requirement WHERE id = ${head.requirementId}::uuid FOR SHARE`;
      const [locked] = await tx.$queryRaw<{ status: string; to: number }[]>`
        SELECT status::text AS status, to_requirement_version AS "to" FROM impact_flag WHERE id = ${flagId}::uuid FOR UPDATE`;
      if (locked.status !== 'open') throw new DomainError('ALREADY_RESOLVED');
      if (input.expectedToVersion !== locked.to) throw new DomainError('STALE_EDIT');

      let linksAdvanced = 0;
      let linksNotAdvanced: string[] = [];
      let testCaseArchived = false;

      if (input.decision === 'still_valid') {
        const codes = (
          await tx.acceptanceCriterion.findMany({
            where: { requirementVersion: { requirementId: head.requirementId, versionNumber: requirement.current } },
            select: { code: true },
          })
        ).map((c) => c.code);
        const links = await tx.testLink.findMany({ where: { testCaseVersionId: head.testCaseVersionId, requirementId: head.requirementId } });
        // A link whose code no longer exists is left alone and reported: advancing it would point it at a version without its criterion (Q-2).
        linksNotAdvanced = [...new Set(links.filter((l) => l.criterionCode !== null && !codes.includes(l.criterionCode)).map((l) => l.criterionCode as string))].sort();
        // The strict "< current" guard is required: the link trigger rejects an update that does not move the version up.
        const advance = links.filter((l) => l.linkedAtRequirementVersion < requirement.current && (l.criterionCode === null || codes.includes(l.criterionCode)));
        for (const link of advance) {
          await tx.testLink.update({ where: { id: link.id }, data: { linkedAtRequirementVersion: requirement.current } });
          await this.audit.record(tx, {
            projectId,
            actorId,
            entityType: 'test_link',
            entityId: link.id,
            action: 'test_link.advanced',
            data: { flagId, from: link.linkedAtRequirementVersion, to: requirement.current },
          });
        }
        linksAdvanced = advance.length;
      } else if (input.decision === 'obsolete') {
        // Already archived is a silent no-op: the flag still closes, and there is no second archive event.
        testCaseArchived = await this.testCases.archiveInTx(tx, projectId, head.testCaseId);
        if (testCaseArchived) {
          await this.audit.record(tx, {
            projectId,
            actorId,
            entityType: 'test_case',
            entityId: head.testCaseId,
            action: 'test_case.archived',
            data: { via: 'impact_flag', flagId },
          });
        }
      }

      const closed = await tx.impactFlag.updateMany({
        where: { id: flagId, status: 'open' },
        data: { status: 'resolved', openMarker: null, decision: input.decision, note: input.note ?? null, resolvedById: actorId, resolvedAt: new Date() },
      });
      if (closed.count !== 1) throw new Error(`impact flag ${flagId} was locked but could not be resolved`);
      await this.audit.record(tx, {
        projectId,
        actorId,
        entityType: 'impact_flag',
        entityId: flagId,
        action: 'impact_flag.resolved',
        data: { decision: input.decision, note: input.note ?? null, toRequirementVersion: locked.to, linksAdvanced, testCaseArchived },
      });
      const flag = await this.detail(tx, projectId, flagId);
      const { criteria: _criteria, links: _links, ...summary } = flag;
      return { flag: summary, linksAdvanced, linksNotAdvanced, testCaseArchived };
    });
  }
}
