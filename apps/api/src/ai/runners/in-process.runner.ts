import type { OnModuleDestroy } from '@nestjs/common';
import type { AppLogger } from '../../core/logging/app-logger';
import type { JobProcessor } from '../job-processor.service';
import type { JobRunner } from './job-runner';

/** Runs jobs inside the API process: a FIFO with a fixed number of slots, and timers for retries. */
export class InProcessRunner implements JobRunner, OnModuleDestroy {
  private readonly waiting: string[] = [];
  private readonly running = new Set<Promise<void>>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly shutdown = new AbortController();

  constructor(
    private readonly processor: Pick<JobProcessor, 'runAttempt'>,
    private readonly concurrency: number,
    private readonly logger: Pick<AppLogger, 'error'>,
  ) {}

  async enqueue(jobId: string, delayMs = 0): Promise<void> {
    if (this.shutdown.signal.aborted) return;
    if (delayMs > 0) {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        void this.enqueue(jobId);
      }, delayMs);
      this.timers.add(timer);
      return;
    }
    this.waiting.push(jobId);
    setImmediate(() => this.startNext());
  }

  async stop(): Promise<void> {
    this.shutdown.abort();
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.waiting.length = 0;
    await Promise.all(this.running);
  }

  onModuleDestroy(): Promise<void> {
    return this.stop();
  }

  private startNext(): void {
    while (!this.shutdown.signal.aborted && this.running.size < this.concurrency && this.waiting.length > 0) {
      const jobId = this.waiting.shift()!;
      const attempt: Promise<void> = this.run(jobId).finally(() => {
        this.running.delete(attempt);
        this.startNext();
      });
      this.running.add(attempt);
    }
  }

  /** Never rejects. If even recording a failure fails, the job stays processing until boot recovery. */
  private async run(jobId: string): Promise<void> {
    try {
      const outcome = await this.processor.runAttempt(jobId, this.shutdown.signal);
      if (outcome.kind === 'retry') await this.enqueue(jobId, outcome.delayMs);
    } catch (error) {
      this.logger.error('AI job runner error', { jobId, error: error instanceof Error ? error.name : typeof error });
    }
  }
}
