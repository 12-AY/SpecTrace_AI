import { Injectable } from '@nestjs/common';
import type { Review, User } from '@prisma/client';
import { type CreateReviewInput, type Page, type PaginationQuery, type ReviewDto, type ReviewResult, offsetOf } from '@spectrace/shared';
import { AuditWriter } from '../audit/audit.writer';
import { DomainError } from '../core/errors/domain-error';
import { PrismaService } from '../core/prisma/prisma.service';
import { ProjectRepository } from '../projects/project.repository';

const toReviewDto = (r: Review & { reviewer: Pick<User, 'displayName'> }): ReviewDto => ({
  id: r.id,
  testCaseVersionId: r.testCaseVersionId,
  reviewerId: r.reviewerId,
  reviewerName: r.reviewer.displayName,
  decision: r.decision,
  feedback: r.feedback,
  createdAt: r.createdAt.toISOString(),
});

interface LockedVersion {
  status: 'draft' | 'approved' | 'rejected';
  versionNumber: number;
  createdById: string;
  aiJobId: string | null;
  lifecycle: 'active' | 'archived';
  currentVersionNumber: number;
}

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectRepository,
    private readonly audit: AuditWriter,
  ) {}

  /**
   * Route 33 (ERD section 10 review transaction). The test case row is locked FOR UPDATE, so a parallel
   * review waits, then sees the new status and gets ALREADY_REVIEWED. The review row is inserted before the
   * status change because the status trigger requires a matching review.
   */
  create(projectId: string, reviewerId: string, versionId: string, input: CreateReviewInput): Promise<ReviewResult> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);
      const rows = await tx.$queryRaw<LockedVersion[]>`
        SELECT v.status::text AS status, v.version_number AS "versionNumber", v.created_by_id::text AS "createdById",
               v.ai_job_id::text AS "aiJobId", tc.lifecycle::text AS lifecycle, tc.current_version_number AS "currentVersionNumber"
          FROM test_case_version v
          JOIN test_case tc ON tc.id = v.test_case_id
         WHERE v.id = ${versionId}::uuid AND v.project_id = ${projectId}::uuid
         FOR UPDATE OF tc`;
      if (rows.length === 0) throw new DomainError('NOT_FOUND');
      const v = rows[0];

      // Order is fixed by the design: self-review, already reviewed, not current, archived.
      let requestedByCaller = false;
      if (v.aiJobId) {
        const job = await tx.aiJob.findUnique({ where: { id: v.aiJobId }, select: { requestedById: true } });
        requestedByCaller = job?.requestedById === reviewerId;
      }
      if (v.createdById === reviewerId || requestedByCaller) throw new DomainError('SELF_REVIEW');
      if (v.status !== 'draft') throw new DomainError('ALREADY_REVIEWED');
      if (v.versionNumber !== v.currentVersionNumber) throw new DomainError('NOT_CURRENT');
      if (v.lifecycle === 'archived') throw new DomainError('TEST_CASE_ARCHIVED');

      const review = await tx.review.create({
        data: { projectId, testCaseVersionId: versionId, reviewerId, decision: input.decision, feedback: input.feedback ?? null },
        include: { reviewer: { select: { displayName: true } } },
      });
      const { count } = await tx.testCaseVersion.updateMany({ where: { id: versionId, status: 'draft' }, data: { status: input.decision } });
      if (count === 0) throw new DomainError('ALREADY_REVIEWED');
      await this.audit.record(tx, {
        projectId,
        actorId: reviewerId,
        entityType: 'test_case_version',
        entityId: versionId,
        action: 'test_case_version.reviewed',
        data: { decision: input.decision, versionNumber: v.versionNumber },
      });
      return { review: toReviewDto(review), versionStatus: input.decision };
    });
  }

  /** Route 34. */
  async list(projectId: string, versionId: string, query: PaginationQuery): Promise<Page<ReviewDto>> {
    const version = await this.prisma.testCaseVersion.findFirst({ where: { id: versionId, projectId }, select: { id: true } });
    if (!version) throw new DomainError('NOT_FOUND');
    const where = { testCaseVersionId: versionId };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.review.count({ where }),
      this.prisma.review.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: offsetOf(query), take: query.pageSize, include: { reviewer: { select: { displayName: true } } } }),
    ]);
    return { items: rows.map(toReviewDto), page: query.page, pageSize: query.pageSize, total };
  }
}
