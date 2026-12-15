/**
 * The boundary to a language model (SRS 3.2, IR-LLM-001). The job processor depends only on this, so a provider can be
 * swapped by configuration. A provider returns parsed JSON; validating it is the processor's job.
 */
export interface LlmRequest {
  system: string;
  user: string;
  schemaName: 'analysis' | 'generation';
  /** The shape the reply must have, for providers that can enforce one. */
  jsonSchema: object;
  /** Aborted on timeout or shutdown. */
  signal: AbortSignal;
}

export interface LlmResponse {
  json: unknown;
  /** The model that actually answered. */
  model: string;
}

export interface LlmProvider {
  /** Recorded on every job (IR-LLM-003). */
  readonly provider: string;
  readonly model: string;
  complete(request: LlmRequest): Promise<LlmResponse>;
}

export type ProviderErrorKind = 'network' | 'http' | 'bad_json' | 'truncated';

/** What a provider throws. It carries no provider text, so none can reach the database or the logs (FR-AI-014). */
export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    readonly httpStatus?: number,
    /** From a Retry-After header: how long the provider asked us to wait. */
    readonly retryAfterMs?: number,
  ) {
    super(kind);
  }
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
