import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { AppRoutes, createQueryClient } from '../App';

type Handler = (url: string, init: RequestInit) => { status?: number; body?: unknown } | undefined;

/** Replaces fetch with a router of canned responses; unmatched requests fail the test loudly. */
export function mockApi(routes: Record<string, Handler | { status?: number; body?: unknown }>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const key = `${init.method ?? 'GET'} ${url.replace(/^\/api/, '').split('?')[0]}`;
    const route = routes[key];
    if (!route) throw new Error(`Unmocked request: ${key}`);
    const result = typeof route === 'function' ? route(url, init) : route;
    const status = result?.status ?? 200;
    const text = result?.body === undefined ? '' : JSON.stringify(result.body);
    return new Response(status === 204 ? null : text, { status });
  });
  vi.stubGlobal('fetch', fn);
  return { calls, fn };
}

export function renderApp(path: string) {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

export const me = { id: 'u1', email: 'ann@example.test', displayName: 'Ann', createdAt: '2026-01-01T00:00:00.000Z' };
export const project = (roles: string[], over: Record<string, unknown> = {}) => ({
  id: '00000000-0000-4000-8000-000000000100', name: 'Banking', description: null, status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', archivedAt: null, myRoles: roles, ...over,
});
export const matchMedia = (wide: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide, media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
  }));
