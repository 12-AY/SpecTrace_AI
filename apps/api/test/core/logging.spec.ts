import { AppLogger } from '../../src/core/logging/app-logger';
import { redact } from '../../src/core/logging/redact';
import { chooseRequestId } from '../../src/core/logging/request-id.middleware';

describe('redact', () => {
  it('replaces sensitive keys at any depth, without mutating the input', () => {
    const input = { user: 'a', password: 'p', nested: { Authorization: 'Bearer x', ok: 1, list: [{ apiKey: 'k', name: 'n' }] }, cookie: 'c' };
    const out = redact(input) as typeof input;
    expect(out.password).toBe('[redacted]');
    expect(out.cookie).toBe('[redacted]');
    expect(out.nested.Authorization).toBe('[redacted]');
    expect(out.nested.list[0]).toEqual({ apiKey: '[redacted]', name: 'n' });
    expect(out.nested.ok).toBe(1);
    expect(input.password).toBe('p');
  });
  it('truncates absurd depth and flattens Error objects', () => {
    let deep: Record<string, unknown> = { v: 1 };
    for (let i = 0; i < 20; i++) deep = { x: deep };
    expect(JSON.stringify(redact(deep))).toContain('[truncated]');
    expect(redact(new Error('boom'))).toEqual({ name: 'Error', message: 'boom' });
  });
});

describe('AppLogger', () => {
  it('writes one JSON object per line and redacts fields', () => {
    const lines: string[] = [];
    const logger = new AppLogger((l) => lines.push(l));
    logger.info('hello', { password: 'hunter2', requestId: 'r1' });
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed).toMatchObject({ level: 'info', msg: 'hello', password: '[redacted]', requestId: 'r1' });
    expect(typeof parsed.time).toBe('string');
    expect(lines[0]).not.toContain('hunter2');
    expect(lines[0]).not.toContain('\n');
  });
});

describe('chooseRequestId', () => {
  it('echoes a safe incoming id', () => {
    expect(chooseRequestId('abc-123_X.y')).toBe('abc-123_X.y');
  });
  it.each(['', 'has space', 'new\nline', 'x'.repeat(65), '<script>', undefined, 42])('replaces an unsafe id (%j)', (bad) => {
    const id = chooseRequestId(bad);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
