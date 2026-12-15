import type { JobProcessor } from '../job-processor.service';
import type { JobRunner } from './job-runner';

/** For tests (AI_RUNNER=manual): nothing runs until drain() is called, and retry delays are recorded, not waited for. */
export class ManualRunner implements JobRunner {
  readonly enqueued: string[] = [];
  readonly delays: number[] = [];
  private pending: string[] = [];

  constructor(private readonly processor: Pick<JobProcessor, 'runAttempt'>) {}

  async enqueue(jobId: string, delayMs?: number): Promise<void> {
    this.enqueued.push(jobId);
    if (delayMs !== undefined) this.delays.push(delayMs);
    this.pending.push(jobId);
  }

  /** Runs attempts until nothing is left, retries included. */
  async drain(): Promise<void> {
    for (let jobId = this.pending.shift(); jobId; jobId = this.pending.shift()) {
      const outcome = await this.processor.runAttempt(jobId);
      if (outcome.kind === 'retry') await this.enqueue(jobId, outcome.delayMs);
    }
  }

  async stop(): Promise<void> {
    this.pending = [];
  }
}
