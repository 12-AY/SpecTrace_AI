import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiClient, qs, setUnauthenticatedHandler } from '../api/client';
import { mockApi } from './helpers';

afterEach(() => { vi.unstubAllGlobals(); setUnauthenticatedHandler(null); });

describe('apiClient', () => {
  it('sends credentials and the CSRF header on every request, JSON only when there is a body', async () => {
    const { calls } = mockApi({ 'GET /x': { body: { ok: 1 } }, 'POST /x': { status: 201, body: { id: 'a' } } });
    expect(await apiClient('GET', '/x')).toEqual({ ok: 1 });
    await apiClient('POST', '/x', { a: 1 });
    const [get, post] = calls;
    expect(get.init.credentials).toBe('include');
    expect((get.init.headers as Record<string, string>)['X-Requested-With']).toBeTruthy();
    expect((get.init.headers as Record<string, string>)['Content-Type']).toBeUndefined();
    expect((post.init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(post.init.body).toBe('{"a":1}');
  });
  it('throws ApiError carrying status, code, message and field errors', async () => {
    mockApi({ 'POST /x': { status: 400, body: { statusCode: 400, code: 'VALIDATION_FAILED', message: 'Bad', errors: [{ path: 'title', message: 'Required' }] } } });
    const err = await apiClient('POST', '/x', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 400, code: 'VALIDATION_FAILED', message: 'Bad', errors: [{ path: 'title', message: 'Required' }] });
  });
  it('returns undefined for 204 and reports a network failure as code NETWORK', async () => {
    mockApi({ 'POST /out': { status: 204 } });
    expect(await apiClient('POST', '/out', {})).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    await expect(apiClient('GET', '/x')).rejects.toMatchObject({ code: 'NETWORK', status: 0 });
  });
  it('a 401 calls the handler, except from /auth/me and /auth/login', async () => {
    const handler = vi.fn();
    setUnauthenticatedHandler(handler);
    mockApi({ 'GET /x': { status: 401, body: { code: 'UNAUTHENTICATED', message: 'Sign in' } }, 'GET /auth/me': { status: 401, body: { code: 'UNAUTHENTICATED', message: 'Sign in' } } });
    await apiClient('GET', '/x').catch(() => undefined);
    expect(handler).toHaveBeenCalledTimes(1);
    await apiClient('GET', '/auth/me').catch(() => undefined);
    expect(handler).toHaveBeenCalledTimes(1);
  });
  it('qs drops empty values', () => {
    expect(qs({ page: 2, search: '', status: undefined, x: false })).toBe('?page=2&x=false');
    expect(qs({})).toBe('');
  });
});
