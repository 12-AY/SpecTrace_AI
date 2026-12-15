import { ProviderError, type LlmProvider, type LlmRequest, type LlmResponse } from './llm-provider';

export interface OpenAiCompatibleOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  maxTokens: number;
  /** json_schema asks the provider to enforce the schema; json_object only asks for JSON and describes the schema in words. */
  responseFormat: 'json_schema' | 'json_object';
  /** Replaceable in tests. */
  fetchImpl?: typeof fetch;
}

/** Seconds ("30") or an HTTP date, as the Retry-After header allows. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/**
 * Any server that speaks the OpenAI chat-completions protocol, such as Groq (IR-LLM-001). It keeps only the HTTP status,
 * the Retry-After delay and the answer: the provider's own error text and the key are never stored or logged (FR-AI-014).
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly provider: string;
  readonly model: string;
  private readonly url: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: OpenAiCompatibleOptions) {
    this.provider = new URL(options.baseUrl).host;
    this.model = options.model;
    this.url = `${options.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const response = await this.send(request);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new ProviderError('http', response.status, parseRetryAfter(response.headers.get('retry-after')));
    }
    const body = (await this.readBody(response, request.signal)) as {
      model?: unknown;
      choices?: { message?: { content?: unknown }; finish_reason?: unknown }[];
    };
    const choice = body?.choices?.[0];
    if (choice?.finish_reason === 'length') throw new ProviderError('truncated');
    const content = choice?.message?.content;
    if (typeof content !== 'string') throw new ProviderError('bad_json');
    let json: unknown;
    try {
      json = JSON.parse(content);
    } catch {
      throw new ProviderError('bad_json');
    }
    return { json, model: typeof body.model === 'string' && body.model ? body.model : this.model };
  }

  private async send(request: LlmRequest): Promise<Response> {
    try {
      return await this.fetchImpl(this.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.options.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(this.body(request)),
        signal: request.signal,
      });
    } catch (error) {
      // A timeout or shutdown is the processor's to explain; anything else is a network failure worth retrying.
      if (request.signal.aborted) throw error;
      throw new ProviderError('network');
    }
  }

  private async readBody(response: Response, signal: AbortSignal): Promise<unknown> {
    try {
      return await response.json();
    } catch (error) {
      if (signal.aborted) throw error;
      throw new ProviderError('bad_json');
    }
  }

  private body(request: LlmRequest) {
    const common = { model: this.model, stream: false, max_completion_tokens: this.options.maxTokens };
    if (this.options.responseFormat === 'json_schema') {
      return {
        ...common,
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.user },
        ],
        response_format: { type: 'json_schema', json_schema: { name: request.schemaName, schema: request.jsonSchema, strict: true } },
      };
    }
    const system = `${request.system}\n\nReply with one JSON object that matches this JSON Schema:\n${JSON.stringify(request.jsonSchema)}`;
    return {
      ...common,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: request.user },
      ],
      response_format: { type: 'json_object' },
    };
  }
}
