import { readUserMessage, type PromptData } from '../prompt';
import { ProviderError, type LlmProvider, type LlmRequest, type LlmResponse } from './llm-provider';

/** What one scripted call does instead of the default answer. */
export type MockOutcome = { json: unknown } | { error: Error } | { hang: true };

const HTML_PROBE = ' <img src=x onerror=alert(1)><script>alert(1)</script>';

/**
 * A deterministic stand-in for a model, for tests, demos and running without a key (FR-AI-016). Its answers come only
 * from the criteria. A marker such as [[mock:timeout]] in the requirement statement forces a failure; tests can also
 * queue outcomes with script().
 */
export class MockProvider implements LlmProvider {
  readonly provider = 'mock';
  readonly model = 'mock-1';
  /** Every request received, for tests. */
  readonly requests: LlmRequest[] = [];
  private outcomes: MockOutcome[] = [];

  constructor(private readonly delayMs = 0) {}

  /** Queues one outcome per coming call; after they run out, the default answer returns. */
  script(outcomes: MockOutcome[]): void {
    this.outcomes = [...outcomes];
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request);
    const outcome = this.outcomes.shift();
    await this.wait(this.delayMs, request.signal);
    if (outcome) {
      if ('error' in outcome) throw outcome.error;
      if ('hang' in outcome) await this.wait(Infinity, request.signal);
      else return { json: outcome.json, model: this.model };
    }

    const { data, count } = readUserMessage(request.user);
    const marker = /\[\[mock:([a-z0-9-]+)\]\]/.exec(data.statement)?.[1];
    if (marker === 'timeout') await this.wait(Infinity, request.signal);
    if (marker === 'error-500') throw new ProviderError('http', 500);
    if (marker === 'error-400') throw new ProviderError('http', 400);
    if (marker === 'invalid') return { json: { nope: true }, model: this.model };
    const json = request.schemaName === 'analysis' ? this.analysis(data, marker) : this.generation(data, count, marker);
    return { json, model: this.model };
  }

  /** One finding for each criterion without a number in it. */
  private analysis(data: PromptData, marker?: string) {
    if (marker === 'bad-codes') return { findings: [{ criterion: 'AC-99', issue: 'Cites a criterion that does not exist.' }] };
    const html = marker === 'html' ? HTML_PROBE : '';
    return {
      findings: data.criteria
        .filter((c) => html || !/\d/.test(c.text))
        .map((c) => ({ criterion: c.code, issue: `Not measurable: state a number, limit or time.${html}` })),
    };
  }

  /** `count` drafts, going round the criteria. */
  private generation(data: PromptData, count: number, marker?: string) {
    const html = marker === 'html' ? HTML_PROBE : '';
    return {
      drafts: Array.from({ length: count }, (_, i) => {
        const criterion = data.criteria[i % data.criteria.length];
        return {
          title: `Check ${criterion.code}: ${criterion.text.slice(0, 150)}`,
          preconditions: null,
          steps: [{ action: `Exercise ${criterion.code}${html}`, expected: criterion.text }],
          expectedResult: criterion.text,
          criteria: [marker === 'bad-codes' ? 'AC-99' : criterion.code],
        };
      }),
    };
  }

  /** Resolves after ms (never, for Infinity) and rejects as soon as the signal aborts. */
  private wait(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new Error('aborted'));
    if (ms === 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new Error('aborted'));
      };
      const timer =
        ms === Infinity
          ? undefined
          : setTimeout(() => {
              signal.removeEventListener('abort', onAbort);
              resolve();
            }, ms);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }
}
