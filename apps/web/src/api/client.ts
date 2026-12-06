import type { ApiErrorBody, ErrorCode, FieldError } from '@spectrace/shared';

/** Thrown for every non-2xx response. `code` is the server's machine-readable code (SRS error model). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'NETWORK',
    message: string,
    readonly errors: FieldError[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Json = Record<string, unknown> | unknown[];
let onUnauthenticated: (() => void) | null = null;

/** The app registers one handler: clear the cached user and go to the login page. */
export const setUnauthenticatedHandler = (fn: (() => void) | null) => {
  onUnauthenticated = fn;
};

export async function apiClient<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: Json): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'include',
      // Required on every request; the server rejects mutations without it (CSRF defence).
      headers: { 'X-Requested-With': 'spectrace-web', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check your connection and try again.');
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : undefined;
  if (!res.ok) {
    const err = (data ?? {}) as Partial<ApiErrorBody>;
    const error = new ApiError(res.status, (err.code ?? 'INTERNAL_ERROR') as ErrorCode, err.message ?? 'Something went wrong', err.errors ?? []);
    if (res.status === 401 && path !== '/auth/me' && path !== '/auth/login') onUnauthenticated?.();
    throw error;
  }
  return data as T;
}

export const get = <T>(path: string) => apiClient<T>('GET', path);
export const post = <T>(path: string, body?: Json) => apiClient<T>('POST', path, body ?? {});
export const patch = <T>(path: string, body: Json) => apiClient<T>('PATCH', path, body);
export const del = <T>(path: string) => apiClient<T>('DELETE', path);

export const qs = (params: Record<string, string | number | boolean | undefined>): string => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '');
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString()}` : '';
};
