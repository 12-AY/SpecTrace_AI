import { loadConfig } from '../../src/core/config/env';
import { createLlmProvider } from '../../src/ai/providers/provider.factory';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { classifyFailure, JobFailure, retryDelayMs } from '../../src/ai/job-failure';
import { ProviderError, type LlmRequest } from '../../src/ai/providers/llm-provider';
import { OpenAiCompatibleProvider, parseRetryAfter } from '../../src/ai/providers/openai-compatible.provider';

const KEY = 'test-key-never-logged-123';
type Handler = (req: IncomingMessage, body: string, res: ServerResponse) => void;

let server: Server;
let handler: Handler;
let received: { headers: IncomingMessage['headers']; body: { messages: { content: string }[]; response_format?: unknown } & Record<string, unknown> } | undefined;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      received = { headers: req.headers, body: raw ? JSON.parse(raw) : {} };
      handler(req, raw, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});
afterAll(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => {
  received = undefined;
  reply(200, completion({ findings: [] }));
});

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => {
  handler = (_req, _raw, res) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
};
const completion = (content: unknown, over: Record<string, unknown> = {}) => ({
  model: 'openai/gpt-oss-20b',
  choices: [{ message: { role: 'assistant', content: typeof content === 'string' ? content : JSON.stringify(content) }, finish_reason: 'stop' }],
  ...over,
});

const baseUrl = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/openai/v1`;
const provider = (over: Partial<ConstructorParameters<typeof OpenAiCompatibleProvider>[0]> = {}) =>
  new OpenAiCompatibleProvider({ baseUrl: baseUrl(), apiKey: KEY, model: 'openai/gpt-oss-20b', maxTokens: 1000, responseFormat: 'json_schema', ...over });
const request = (signal: AbortSignal = new AbortController().signal): LlmRequest => ({
  system: 'You are a tester.',
  user: '{"title":"T"}',
  schemaName: 'analysis',
  jsonSchema: { type: 'object', properties: { findings: { type: 'array' } } },
  signal,
});
const failure = (promise: Promise<unknown>) => promise.then(() => undefined, (e: unknown) => e);

describe('OpenAiCompatibleProvider', () => {
  it('sends the model, both messages, a strict json_schema and the bearer key, and never streams', async () => {
    await provider().complete(request());
    expect(received?.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(received?.body).toMatchObject({
      model: 'openai/gpt-oss-20b',
      stream: false,
      max_completion_tokens: 1000,
      messages: [
        { role: 'system', content: 'You are a tester.' },
        { role: 'user', content: '{"title":"T"}' },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'analysis', strict: true, schema: { type: 'object' } } },
    });
  });

  it('json_object mode sends the schema in the system message instead', async () => {
    await provider({ responseFormat: 'json_object' }).complete(request());
    expect(received?.body.response_format).toEqual({ type: 'json_object' });
    expect(received?.body.messages[0].content).toContain('You are a tester.');
    expect(received?.body.messages[0].content).toContain('"findings"');
  });

  it('returns the parsed reply, the model the response names and the provider host', async () => {
    reply(200, completion({ findings: [{ criterion: 'AC-01', issue: 'x' }] }, { model: 'openai/gpt-oss-20b-2025' }));
    const p = provider();
    const out = await p.complete(request());
    expect(out).toEqual({ json: { findings: [{ criterion: 'AC-01', issue: 'x' }] }, model: 'openai/gpt-oss-20b-2025' });
    expect(p.provider).toBe(new URL(baseUrl()).host);
  });

  it.each([
    [429, { 'retry-after': '7' }, 7000],
    [429, {}, undefined],
    [503, {}, undefined],
    [401, {}, undefined],
    [404, {}, undefined],
  ])('turns HTTP %i into a ProviderError that holds only the status and the wait', async (status, headers, retryAfterMs) => {
    reply(status, { error: { message: `secret provider text for ${KEY}`, code: 'rate_limit_exceeded' } }, headers);
    const error = (await failure(provider().complete(request()))) as ProviderError;
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ kind: 'http', httpStatus: status, retryAfterMs });
    expect(JSON.stringify([error.message, error.stack])).not.toContain(KEY);
    expect(JSON.stringify([error.message, error.stack])).not.toContain('secret provider text');
  });

  it('reports a reset connection as a network error', async () => {
    handler = (req) => req.socket.destroy();
    expect(await failure(provider().complete(request()))).toMatchObject({ kind: 'network' });
  });

  it('lets an abort through, so the processor can call it a timeout', async () => {
    handler = () => undefined;
    const controller = new AbortController();
    const pending = failure(provider().complete(request(controller.signal)));
    setTimeout(() => controller.abort(new JobFailure('PROVIDER_TIMEOUT', true)), 50);
    expect(await pending).toBeInstanceOf(JobFailure);
  });

  it.each([
    ['text that is not JSON', completion('Sure! Here you go')],
    ['a body with no choices', {}],
    ['a reply with no content', { choices: [{ message: { role: 'assistant', content: null }, finish_reason: 'stop' }] }],
  ])('maps %s to bad_json', async (_name, body) => {
    reply(200, body);
    expect(await failure(provider().complete(request()))).toMatchObject({ kind: 'bad_json' });
  });

  it('maps a body that is not JSON to bad_json', async () => {
    reply(200, '<html>gateway</html>');
    expect(await failure(provider().complete(request()))).toMatchObject({ kind: 'bad_json' });
  });

  it('maps finish_reason length to truncated', async () => {
    reply(200, { ...completion('{"findings":['), choices: [{ message: { content: '{"findings":[' }, finish_reason: 'length' }] });
    expect(await failure(provider().complete(request()))).toMatchObject({ kind: 'truncated' });
  });
});

describe('Retry-After and the wait before a retry', () => {
  it('reads seconds and HTTP dates', () => {
    expect(parseRetryAfter('12')).toBe(12_000);
    expect(parseRetryAfter('Wed, 21 Oct 2026 07:28:30 GMT', Date.parse('Wed, 21 Oct 2026 07:28:00 GMT'))).toBe(30_000);
    expect(parseRetryAfter('soon')).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
  });

  const rate = (retryAfterMs?: number) => classifyFailure(new ProviderError('http', 429, retryAfterMs));

  it('a 429 is retryable and waits what the provider asked', () => {
    expect(rate(7000).retryable).toBe(true);
    expect(retryDelayMs(rate(7000), 1, 2000)).toBe(7000);
  });

  it('a 429 without the header waits a minute, and no 429 waits more than five', () => {
    expect(retryDelayMs(rate(), 1, 2000)).toBe(60_000);
    expect(retryDelayMs(rate(3_600_000), 2, 2000)).toBe(300_000);
  });

  it('other retryable errors still back off 2 s, then 4 s', () => {
    const unavailable = classifyFailure(new ProviderError('http', 503));
    expect([retryDelayMs(unavailable, 1, 2000), retryDelayMs(unavailable, 2, 2000)]).toEqual([2000, 4000]);
  });

  it('401 and 404 are not retried', () => {
    expect(classifyFailure(new ProviderError('http', 401)).retryable).toBe(false);
    expect(classifyFailure(new ProviderError('http', 404)).retryable).toBe(false);
  });
});

describe('provider choice', () => {
  const logger = { warn: jest.fn() } as never;
  const base = { ...loadConfig({ DATABASE_URL: 'x', SESSION_SECRET: 'x'.repeat(16), NODE_ENV: 'development' } as never) };

  it('uses the mock when no key is set, and the real adapter when one is', () => {
    const open = { ...base, LLM_PROVIDER: 'openai-compatible' as const, LLM_BASE_URL: 'https://api.groq.com/openai/v1', LLM_MODEL: 'openai/gpt-oss-20b' };
    expect(createLlmProvider(open, logger).provider).toBe('mock');
    const real = createLlmProvider({ ...open, LLM_API_KEY: KEY }, logger);
    expect(real).toBeInstanceOf(OpenAiCompatibleProvider);
    expect(real.provider).toBe('api.groq.com');
    expect(real.model).toBe('openai/gpt-oss-20b');
  });
});
