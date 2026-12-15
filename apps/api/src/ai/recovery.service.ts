import { Inject, Injectable } from '@nestjs/common';
import { JOB_ERROR_MESSAGES } from '@spectrace/shared';
import { AuditWriter } from '../audit/audit.writer';
import { AppLogger } from '../core/logging/app-logger';
import { PrismaService } from '../core/prisma/prisma.service';
import { JobRepository } from './job.repository';
import { JOB_RUNNER, type JobRunner } from './runners/job-runner';

/**
 * After a restart (P2 plan section 2.5): a job left processing goes back to the queue, or fails if that was its last
 * attempt, so nothing keeps its "one active job" slot forever. Safe to run twice: a claim and a fence guard each attempt.
 * Only the one process that runs jobs may call this.
 */
@Injectable()
export class RecoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRepository,
    private readonly audit: AuditWriter,
    @Inject(JOB_RUNNER) private readonly runner: JobRunner,
    private readonly logger: AppLogger,
  ) {}

  async recoverAtBoot(): Promise<void> {
    const { failed, requeued } = await this.prisma.transaction(async (tx) => {
      const exhausted = await this.jobs.failExhausted(tx, 'WORKER_ERROR', JOB_ERROR_MESSAGES.WORKER_ERROR);
      for (const job of exhausted) {
        await this.audit.record(tx, {
          projectId: job.projectId,
          actorId: job.requestedById,
          entityType: 'ai_job',
          entityId: job.id,
          action: 'ai_job.failed',
          data: { errorCode: 'WORKER_ERROR', attempts: job.attempts, via: 'recovery' },
        });
      }
      return { failed: exhausted.length, requeued: await this.jobs.requeueInterrupted(tx) };
    });
    const queued = await this.jobs.queuedIds(this.prisma);
    for (const id of queued) await this.runner.enqueue(id);
    this.logger.info('AI job recovery', { failed, requeued, enqueued: queued.length });
  }
}
