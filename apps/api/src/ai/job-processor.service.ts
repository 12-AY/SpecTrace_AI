import { Inject, Injectable } from '@nestjs/common';
import type { AnalysisResult, GenerationResult } from '@spectrace/shared';
import { AuditWriter } from '../audit/audit.writer';
import { AppConfig, CONFIG } from '../core/config/env';
import { AppLogger } from '../core/logging/app-logger';
import { PrismaService, type Tx } from '../core/prisma/prisma.service';
import { ProjectRepository } from '../projects/project.repository';
import { TestCasesService } from '../test-cases/test-cases.service';
import { interpretAnalysis, interpretGeneration, type GenerationPlan } from './interpret-output';
import { classifyFailure, errorMessageFor, JobFailure, retryDelayMs } from './job-failure';
import { JobRepository, type ClaimedJob, type GenerationJob, type RequirementState } from './job.repository';
import { analysisJsonSchema, generationJsonSchema } from './output-schemas';
import { buildAnalysisPrompt, buildGenerationPrompt, type PromptData } from './prompt';
import { LLM_PROVIDER, type LlmProvider, type LlmResponse } from './providers/llm-provider';

export type AttemptOutcome =
  /** Another runner has the job, or it is finished. */
  | { kind: 'not_claimed' }
  | { kind: 'completed' }
  | { kind: 'retry'; delayMs: number }
  | { kind: 'failed' }
  /** Recovery gave the job to a newer attempt; this one wrote nothing. */
  | { kind: 'stale' }
  /** Stopped by shutdown; the job stays processing for boot recovery. */
  | { kind: 'abandoned' };

class StaleAttempt extends Error {}
class Abandoned extends Error {}

interface Target {
  versionNumber: number;
  data: PromptData;
}

/** What a successful attempt stores: the job's result, and a short summary for the audit event. */
interface Saved {
  result: AnalysisResult | GenerationResult;
  summary: Record<string, number | string[]>;
}

/**
 * Runs one attempt of one job (P2 plan section 2.3): claim, call the provider outside any transaction, then save under
 * the same locks a person's edit would take. Deciding when to run a retry belongs to the runner.
 */
@Injectable()
export class JobProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRepository,
    private readonly projects: ProjectRepository,
    private readonly testCases: TestCasesService,
    private readonly audit: AuditWriter,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly logger: AppLogger,
  ) {}

  async runAttempt(jobId: string, shutdown?: AbortSignal): Promise<AttemptOutcome> {
    const job = await this.jobs.claim(this.prisma, jobId, this.llm.provider, this.llm.model);
    if (!job) return { kind: 'not_claimed' };
    try {
      const target = await this.loadTarget(job);
      const reply = await this.call(job, target.data, shutdown);
      const codes = new Set(target.data.criteria.map((c) => c.code));
      await this.save(job, target, reply, codes);
      return { kind: 'completed' };
    } catch (error) {
      if (error instanceof Abandoned) return { kind: 'abandoned' };
      if (error instanceof StaleAttempt) return this.stale(job);
      return this.handleFailure(job, classifyFailure(error));
    }
  }

  /** Reads what the model needs. The check here only saves a provider call; save() repeats it under locks. */
  private async loadTarget(job: ClaimedJob): Promise<Target> {
    const version = await this.prisma.requirementVersion.findUniqueOrThrow({
      where: { id: job.targetVersionId },
      include: {
        criteria: { orderBy: { position: 'asc' }, select: { code: true, text: true } },
        requirement: { select: { status: true, currentVersionNumber: true, project: { select: { status: true } } } },
      },
    });
    this.requireUsableTarget(job, version.versionNumber, version.requirement.project.status, version.requirement);
    return { versionNumber: version.versionNumber, data: { title: version.title, statement: version.statement, criteria: version.criteria } };
  }

  /** FR-AI-006: nothing is saved for an archived target, nor drafts for a version that is no longer current. */
  private requireUsableTarget(job: ClaimedJob, targetVersionNumber: number, projectStatus: string, requirement: RequirementState): void {
    if (projectStatus === 'archived' || requirement.status === 'archived') throw new JobFailure('TARGET_ARCHIVED', false);
    if (job.type === 'generation' && requirement.currentVersionNumber !== targetVersionNumber) throw new JobFailure('NOT_CURRENT', false);
  }

  /** One provider call, bounded by LLM_TIMEOUT_MS (FR-AI-012) even if the provider ignores the signal. */
  private async call(job: ClaimedJob, data: PromptData, shutdown?: AbortSignal): Promise<LlmResponse> {
    const { prompt, jsonSchema } =
      job.type === 'analysis'
        ? { prompt: buildAnalysisPrompt(data), jsonSchema: analysisJsonSchema() }
        : { prompt: buildGenerationPrompt(data, job.requestedCount), jsonSchema: generationJsonSchema(job.requestedCount) };

    if (shutdown?.aborted) throw new Abandoned();
    const controller = new AbortController();
    const aborted = new Promise<never>((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
    });
    const onShutdown = () => controller.abort(new Abandoned());
    shutdown?.addEventListener('abort', onShutdown, { once: true });
    const timer = setTimeout(() => controller.abort(new JobFailure('PROVIDER_TIMEOUT', true)), this.config.LLM_TIMEOUT_MS);
    try {
      return await Promise.race([aborted, this.llm.complete({ ...prompt, schemaName: job.type, jsonSchema, signal: controller.signal })]);
    } catch (error) {
      // A provider that honours the signal rejects with its own error; the abort reason says what really happened.
      throw controller.signal.aborted ? controller.signal.reason : error;
    } finally {
      clearTimeout(timer);
      shutdown?.removeEventListener('abort', onShutdown);
    }
  }

  /**
   * Validates the reply, then saves it in one transaction. Lock order: project, requirement, job row, then new rows only,
   * so it can wait behind a requirement edit or an archive but never deadlock with one.
   */
  private save(job: ClaimedJob, target: Target, reply: LlmResponse, codes: Set<string>): Promise<void> {
    const write = this.prepare(job, reply.json, codes);
    return this.prisma.transaction(async (tx) => {
      const project = await this.projects.lockForShare(tx, job.projectId);
      const requirement = await this.jobs.lockRequirement(tx, job.projectId, job.requirementId);
      this.requireUsableTarget(job, target.versionNumber, project.status, requirement);
      if (!(await this.jobs.fence(tx, job))) throw new StaleAttempt();
      const { result, summary } = await write(tx, requirement);
      await this.jobs.complete(tx, job, result, reply.model);
      await this.audit.record(tx, {
        projectId: job.projectId,
        actorId: job.requestedById,
        entityType: 'ai_job',
        entityId: job.id,
        action: 'ai_job.completed',
        data: { attempts: job.attempt, provider: this.llm.provider, model: reply.model, ...summary },
      });
    });
  }

  /** Checks the reply before any lock is taken, and returns the writes to make inside the save transaction. */
  private prepare(job: ClaimedJob, json: unknown, codes: Set<string>): (tx: Tx, requirement: RequirementState) => Promise<Saved> {
    if (job.type === 'analysis') {
      const result = interpretAnalysis(json, codes);
      return async () => ({ result, summary: { findings: result.findings.length, droppedCodes: result.droppedCodes } });
    }
    const plan = interpretGeneration(json, codes, job.requestedCount);
    return async (tx, requirement) => {
      const result = await this.saveDrafts(tx, job, plan, requirement.currentVersionNumber);
      return { result, summary: { created: result.versionIds.length, droppedDrafts: result.droppedDrafts, droppedCodes: result.droppedCodes } };
    };
  }

  private async saveDrafts(tx: Tx, job: GenerationJob, plan: GenerationPlan, requirementVersionNumber: number): Promise<GenerationResult> {
    const created: { testCaseId: string; versionId: string }[] = [];
    for (const { codes, ...content } of plan.drafts) {
      created.push(
        await this.testCases.createAiDraftInTx(tx, {
          projectId: job.projectId,
          requesterId: job.requestedById,
          aiJobId: job.id,
          content,
          requirementId: job.requirementId,
          criterionCodes: codes,
          linkedAtRequirementVersion: requirementVersionNumber,
        }),
      );
    }
    return {
      requested: job.requestedCount,
      versionIds: created.map((c) => c.versionId),
      testCaseIds: created.map((c) => c.testCaseId),
      droppedDrafts: plan.droppedDrafts,
      droppedCodes: plan.droppedCodes,
    };
  }

  /** Re-queues a retryable failure while attempts remain (FR-AI-013), otherwise ends the job. */
  private async handleFailure(job: ClaimedJob, failure: JobFailure): Promise<AttemptOutcome> {
    this.logger.warn('AI job attempt failed', { jobId: job.id, attempt: job.attempt, code: failure.code, httpStatus: failure.httpStatus, detail: failure.detail });
    if (failure.retryable && job.attempt < job.maxAttempts) {
      if (!(await this.jobs.requeue(this.prisma, job))) return this.stale(job);
      return { kind: 'retry', delayMs: retryDelayMs(failure, job.attempt, this.config.AI_RETRY_BASE_MS) };
    }
    // No project lock: a job in an archived project must still reach a final state.
    const failed = await this.prisma.transaction(async (tx) => {
      if (!(await this.jobs.fail(tx, job, failure.code, errorMessageFor(failure)))) return false;
      await this.audit.record(tx, {
        projectId: job.projectId,
        actorId: job.requestedById,
        entityType: 'ai_job',
        entityId: job.id,
        action: 'ai_job.failed',
        data: { errorCode: failure.code, attempts: job.attempt },
      });
      return true;
    });
    return failed ? { kind: 'failed' } : this.stale(job);
  }

  private stale(job: ClaimedJob): AttemptOutcome {
    this.logger.warn('AI job attempt superseded', { jobId: job.id, attempt: job.attempt });
    return { kind: 'stale' };
  }
}
