import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { type AiJobDto, type AiJobListItemDto, type AiJobListQuery, type Page, offsetOf } from '@spectrace/shared';
import { AuditWriter } from '../audit/audit.writer';
import { DomainError } from '../core/errors/domain-error';
import { AppLogger } from '../core/logging/app-logger';
import { PrismaService, type Tx } from '../core/prisma/prisma.service';
import { ProjectRepository } from '../projects/project.repository';
import { AI_JOB_DETAIL_INCLUDE, AI_JOB_LIST_INCLUDE, toAiJob, toAiJobListItem } from './job.mapper';
import { JobRepository } from './job.repository';
import { JOB_RUNNER, type JobRunner } from './runners/job-runner';

export type NewJob = { type: 'analysis' } | { type: 'generation'; count: number };

/** Routes 38-41: accepting a job and reading jobs. Running them is the JobProcessor's work. */
@Injectable()
export class JobsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectRepository,
    private readonly jobs: JobRepository,
    private readonly audit: AuditWriter,
    @Inject(JOB_RUNNER) private readonly runner: JobRunner,
    private readonly logger: AppLogger,
  ) {}

  /** Routes 38 and 39 (FR-AI-001..005). */
  async request(projectId: string, actorId: string, versionId: string, input: NewJob): Promise<AiJobDto> {
    const job = await this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);
      const target = await this.jobs.lockRequirementOfVersion(tx, projectId, versionId);
      if (!target) throw new DomainError('NOT_FOUND');
      // NOT_CURRENT comes before the other 409s (PERM section 2, rule 7). Analysis may target any version.
      if (input.type === 'generation' && target.versionNumber !== target.currentVersionNumber) throw new DomainError('NOT_CURRENT');
      if (target.status === 'archived') throw new DomainError('REQUIREMENT_ARCHIVED');

      const { type } = input;
      const requestedCount = input.type === 'generation' ? input.count : null;
      // A second active job for this version and type breaks the unique index: 409 JOB_ALREADY_ACTIVE.
      const { id } = await tx.aiJob.create({
        data: { projectId, requirementId: target.requirementId, targetRequirementVersionId: versionId, requestedById: actorId, type, requestedCount },
        select: { id: true },
      });
      await this.audit.record(tx, {
        projectId,
        actorId,
        entityType: 'ai_job',
        entityId: id,
        action: 'ai_job.requested',
        data: { type, targetVersionNumber: target.versionNumber, requestedCount },
      });
      return this.detail(tx, projectId, id);
    });
    await this.enqueue(job.id);
    return job;
  }

  /** Route 40. */
  get(projectId: string, id: string): Promise<AiJobDto> {
    return this.detail(this.prisma, projectId, id);
  }

  /** Route 41. */
  async list(projectId: string, query: AiJobListQuery): Promise<Page<AiJobListItemDto>> {
    const where: Prisma.AiJobWhereInput = { projectId, status: query.status, type: query.type, requirementId: query.requirementId };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.aiJob.count({ where }),
      this.prisma.aiJob.findMany({ where, include: AI_JOB_LIST_INCLUDE, orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }], skip: offsetOf(query), take: query.pageSize }),
    ]);
    return { items: rows.map(toAiJobListItem), page: query.page, pageSize: query.pageSize, total };
  }

  /** Called after commit. A job that cannot be enqueued stays queued in the database and boot recovery picks it up. */
  private async enqueue(jobId: string): Promise<void> {
    try {
      await this.runner.enqueue(jobId);
    } catch (error) {
      this.logger.error('could not enqueue AI job', { jobId, error: error instanceof Error ? error.name : typeof error });
    }
  }

  private async detail(db: PrismaService | Tx, projectId: string, id: string): Promise<AiJobDto> {
    const job = await db.aiJob.findFirst({ where: { id, projectId }, include: AI_JOB_DETAIL_INCLUDE });
    if (!job) throw new DomainError('NOT_FOUND');
    return toAiJob(job);
  }
}
