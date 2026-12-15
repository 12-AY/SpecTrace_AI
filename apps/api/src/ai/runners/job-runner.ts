/** Decides when attempts run. PostgreSQL stays the source of truth, so a runner can be replaced or restarted (NFR-REL-004). */
export interface JobRunner {
  /** Resolves once the job is queued; the attempt runs later. Rejects if it cannot be queued. */
  enqueue(jobId: string, delayMs?: number): Promise<void>;
  /** Takes no more work, aborts attempts in flight and waits for them to end. */
  stop(): Promise<void>;
}

export const JOB_RUNNER = Symbol('JOB_RUNNER');
