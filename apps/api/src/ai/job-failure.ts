import { JOB_ERROR_MESSAGES, type JobErrorCode } from '@spectrace/shared';
import { ProviderError } from './providers/llm-provider';

/** Why an attempt failed, and whether another attempt is worth making (P2 plan section 2.4). */
export class JobFailure extends Error {
  constructor(
    readonly code: JobErrorCode,
    readonly retryable: boolean,
    readonly httpStatus?: number,
    /** For the log only: field paths of an invalid reply or an error class name, never values. */
    readonly detail?: string,
    /** The wait the provider asked for, if it sent one. */
    readonly retryAfterMs?: number,
  ) {
    super(code);
  }
}

const retryableStatus = (status: number) => status === 408 || status === 429 || status >= 500;

/** A rate limit (429) resets on the provider's clock: wait what it asked, or a minute, and never more than five. */
export const RATE_LIMIT_DEFAULT_MS = 60_000;
export const RATE_LIMIT_MAX_MS = 300_000;

export function retryDelayMs(failure: JobFailure, attempt: number, baseMs: number): number {
  if (failure.httpStatus === 429) return Math.min(failure.retryAfterMs ?? RATE_LIMIT_DEFAULT_MS, RATE_LIMIT_MAX_MS);
  return baseMs * 2 ** (attempt - 1);
}

export function classifyFailure(error: unknown): JobFailure {
  if (error instanceof JobFailure) return error;
  if (error instanceof ProviderError) {
    if (error.kind === 'bad_json' || error.kind === 'truncated') return new JobFailure('INVALID_OUTPUT', true);
    const retryable = error.kind === 'network' || retryableStatus(error.httpStatus ?? 500);
    return new JobFailure('PROVIDER_ERROR', retryable, error.httpStatus, undefined, error.retryAfterMs);
  }
  return new JobFailure('WORKER_ERROR', true, undefined, error instanceof Error ? error.name : typeof error);
}

/** The only text stored on a failed job (FR-AI-014). */
export function errorMessageFor({ code, httpStatus }: JobFailure): string {
  return code === 'PROVIDER_ERROR' && httpStatus ? `${JOB_ERROR_MESSAGES[code]} (HTTP ${httpStatus})` : JOB_ERROR_MESSAGES[code];
}
