import { Injectable } from '@nestjs/common';
import type { RequirementStatus } from '@prisma/client';
import type { AnalysisResult, GenerationResult, JobErrorCode } from '@spectrace/shared';
import { DomainError } from '../core/errors/domain-error';
import type { PrismaService, Tx } from '../core/prisma/prisma.service';

type Db = PrismaService | Tx;

interface ClaimedBase {
  id: string;
  attempt: number;
  maxAttempts: number;
  projectId: string;
  requirementId: string;
  targetVersionId: string;
  requestedById: string;
}

export type AnalysisJob = ClaimedBase & { type: 'analysis'; requestedCount: null };
export type GenerationJob = ClaimedBase & { type: 'generation'; requestedCount: number };

/** One attempt on a job. `attempt` is the fencing token: a write succeeds only while the job is still on this attempt. */
export type ClaimedJob = AnalysisJob | GenerationJob;

export interface RequirementState {
  status: RequirementStatus;
  currentVersionNumber: number;
}

export interface VersionTarget extends RequirementState {
  requirementId: string;
  versionNumber: number;
}

/** A job that boot recovery had to give up on. */
export interface ExhaustedJob {
  id: string;
  projectId: string;
  requestedById: string;
  attempts: number;
}

/** The raw SQL of the job lifecycle (P2 plan sections 2.2, 2.3 and 2.5). Every state change is conditional. */
@Injectable()
export class JobRepository {
  /** Shared lock on the requirement that owns this version, so an edit or archive cannot slip in before the insert. */
  async lockRequirementOfVersion(tx: Tx, projectId: string, versionId: string): Promise<VersionTarget | null> {
    const rows = await tx.$queryRaw<VersionTarget[]>`
      SELECT r.id::text AS "requirementId", r.status::text AS status, r.current_version_number AS "currentVersionNumber",
             rv.version_number AS "versionNumber"
        FROM requirement_version rv JOIN requirement r ON r.id = rv.requirement_id
       WHERE rv.id = ${versionId}::uuid AND rv.project_id = ${projectId}::uuid
         FOR SHARE OF r`;
    return rows[0] ?? null;
  }

  async lockRequirement(tx: Tx, projectId: string, requirementId: string): Promise<RequirementState> {
    const rows = await tx.$queryRaw<RequirementState[]>`
      SELECT status::text AS status, current_version_number AS "currentVersionNumber"
        FROM requirement WHERE id = ${requirementId}::uuid AND project_id = ${projectId}::uuid FOR SHARE`;
    if (!rows[0]) throw new DomainError('NOT_FOUND');
    return rows[0];
  }

  /** queued -> processing, counting the attempt. Null when another runner has the job or it is finished. */
  async claim(db: Db, id: string, provider: string, model: string): Promise<ClaimedJob | null> {
    const rows = await db.$queryRaw<ClaimedJob[]>`
      UPDATE ai_job
         SET status = 'processing', attempts = attempts + 1, started_at = COALESCE(started_at, now()),
             provider = ${provider}, model = ${model}, updated_at = now()
       WHERE id = ${id}::uuid AND status = 'queued' AND attempts < max_attempts
      RETURNING id::text AS id, attempts AS attempt, max_attempts AS "maxAttempts", project_id::text AS "projectId",
                requirement_id::text AS "requirementId", target_requirement_version_id::text AS "targetVersionId",
                type::text AS type, requested_count AS "requestedCount", requested_by_id::text AS "requestedById"`;
    return rows[0] ?? null;
  }

  /** Locks the job row if it is still on this attempt. False means recovery gave it to a newer one. */
  async fence(tx: Tx, job: ClaimedJob): Promise<boolean> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT 1 AS ok FROM ai_job WHERE id = ${job.id}::uuid AND status = 'processing' AND attempts = ${job.attempt}::int FOR UPDATE`;
    return rows.length === 1;
  }

  /** Call only after fence() in the same transaction. */
  async complete(tx: Tx, job: ClaimedJob, result: AnalysisResult | GenerationResult, model: string): Promise<void> {
    await tx.$executeRaw`
      UPDATE ai_job
         SET status = 'completed', active_marker = NULL, result = ${JSON.stringify(result)}::jsonb, model = ${model},
             finished_at = now(), updated_at = now()
       WHERE id = ${job.id}::uuid AND status = 'processing' AND attempts = ${job.attempt}::int`;
  }

  async requeue(db: Db, job: ClaimedJob): Promise<boolean> {
    const count = await db.$executeRaw`
      UPDATE ai_job SET status = 'queued', updated_at = now()
       WHERE id = ${job.id}::uuid AND status = 'processing' AND attempts = ${job.attempt}::int`;
    return count === 1;
  }

  async fail(tx: Tx, job: ClaimedJob, code: JobErrorCode, message: string): Promise<boolean> {
    const count = await tx.$executeRaw`
      UPDATE ai_job
         SET status = 'failed', active_marker = NULL, error_code = ${code}, error_message = ${message},
             finished_at = now(), updated_at = now()
       WHERE id = ${job.id}::uuid AND status = 'processing' AND attempts = ${job.attempt}::int`;
    return count === 1;
  }

  /** Recovery: interrupted jobs with no attempt left become failed. */
  failExhausted(tx: Tx, code: JobErrorCode, message: string): Promise<ExhaustedJob[]> {
    return tx.$queryRaw<ExhaustedJob[]>`
      UPDATE ai_job
         SET status = 'failed', active_marker = NULL, error_code = ${code}, error_message = ${message},
             finished_at = now(), updated_at = now()
       WHERE status = 'processing' AND attempts >= max_attempts
      RETURNING id::text AS id, project_id::text AS "projectId", requested_by_id::text AS "requestedById", attempts`;
  }

  /** Recovery: every other interrupted job goes back to the queue. */
  requeueInterrupted(tx: Tx): Promise<number> {
    return tx.$executeRaw`UPDATE ai_job SET status = 'queued', updated_at = now() WHERE status = 'processing'`;
  }

  /** Queued jobs, oldest first. */
  async queuedIds(db: Db): Promise<string[]> {
    const rows = await db.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM ai_job WHERE status = 'queued' ORDER BY queued_at, id`;
    return rows.map((r) => r.id);
  }
}
