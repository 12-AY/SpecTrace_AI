import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AppConfig, CONFIG } from '../core/config/env';
import { AppLogger } from '../core/logging/app-logger';
import { ProjectsModule } from '../projects/projects.module';
import { TestCasesModule } from '../test-cases/test-cases.module';
import { JobProcessor } from './job-processor.service';
import { JobRepository } from './job.repository';
import { AiJobsController, ProjectAiJobsController, RequirementVersionJobsController } from './jobs.controller';
import { JobsService } from './jobs.service';
import { LLM_PROVIDER } from './providers/llm-provider';
import { createLlmProvider } from './providers/provider.factory';
import { RecoveryService } from './recovery.service';
import { InProcessRunner } from './runners/in-process.runner';
import { JOB_RUNNER, type JobRunner } from './runners/job-runner';
import { ManualRunner } from './runners/manual.runner';

function createRunner(config: AppConfig, processor: JobProcessor, logger: AppLogger): JobRunner {
  if (config.AI_RUNNER === 'manual') return new ManualRunner(processor);
  if (config.AI_RUNNER === 'bullmq') throw new Error('AI_RUNNER=bullmq is not built yet. Set AI_RUNNER=in-process.');
  return new InProcessRunner(processor, config.AI_CONCURRENCY, logger);
}

/** AI analysis and generation jobs. TestCasesModule must never import this module, or the dependency becomes a cycle. */
@Module({
  imports: [AuditModule, ProjectsModule, TestCasesModule],
  controllers: [RequirementVersionJobsController, AiJobsController, ProjectAiJobsController],
  providers: [
    JobRepository,
    JobsService,
    JobProcessor,
    RecoveryService,
    { provide: LLM_PROVIDER, useFactory: createLlmProvider, inject: [CONFIG, AppLogger] },
    { provide: JOB_RUNNER, useFactory: createRunner, inject: [CONFIG, JobProcessor, AppLogger] },
  ],
})
export class AiModule {}
