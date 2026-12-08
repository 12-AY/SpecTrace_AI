import type { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { ERROR_STATUS } from '@spectrace/shared';
import { OPENAPI_PATH, render } from '../../src/openapi/generate';
import { ROUTE_DOCS, successSchema } from '../../src/openapi/route-docs';
import { listRoutes } from '../setup/routes';
import { createTestApp } from '../setup/test-app';

type Op = { operationId: string; requestBody?: unknown; responses: Record<string, { 'x-error-codes'?: string[]; content?: unknown }>; security?: unknown[]; parameters: { name: string; in: string }[] };
const doc = JSON.parse(readFileSync(OPENAPI_PATH, 'utf8')) as { paths: Record<string, Record<string, Op>>; components: { schemas: Record<string, unknown> } };
const operations = Object.entries(doc.paths).flatMap(([path, ms]) => Object.entries(ms).map(([method, op]) => ({ path, method: method.toUpperCase(), op })));

describe('docs/openapi.json (IR-API-004)', () => {
  let app: INestApplication;
  beforeAll(async () => { app = await createTestApp(); });
  afterAll(async () => { await app.close(); });

  it('the committed file equals a fresh generation (run npm run openapi -w @spectrace/api when this fails)', () => {
    expect(readFileSync(OPENAPI_PATH, 'utf8')).toBe(render());
  });

  it('every route the app registers except GET /api/health is documented, and nothing else is', () => {
    const registered = listRoutes(app).map((r) => `${r.method} ${r.path}`).filter((k) => k !== 'GET /api/health').sort();
    expect(ROUTE_DOCS.map((d) => d.key).sort()).toEqual(registered);
  });

  it('operation ids are unique', () => {
    const ids = operations.map((o) => o.op.operationId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every operation with a body schema has a requestBody, and every operation has a success response with a schema unless it is 204', () => {
    for (const d of ROUTE_DOCS) {
      const [method, path] = d.key.split(' ');
      const op = doc.paths[path.replace(/:(\w+)/g, '{$1}')][method.toLowerCase()];
      expect(Boolean(op.requestBody)).toBe(Boolean(d.body));
      if (d.ok.status !== 204) expect(successSchema(d)).not.toBeNull();
      expect(op.responses[String(d.ok.status)]).toBeDefined();
    }
  });

  it('every operation lists 401 unless public, 403 and 404 for member routes, and CSRF on mutations', () => {
    for (const { method, op, path } of operations) {
      const d = ROUTE_DOCS.find((x) => x.key.startsWith(method) && x.key.split(' ')[1].replace(/:(\w+)/g, '{$1}') === path)!;
      const codes = Object.values(op.responses).flatMap((r) => r['x-error-codes'] ?? []);
      if (d.access !== 'public') expect(codes).toContain('UNAUTHENTICATED');
      else expect(op.security).toEqual([]);
      if (d.access === 'member') expect(codes).toEqual(expect.arrayContaining(['NOT_MEMBER', 'FORBIDDEN_ROLE', 'NOT_FOUND']));
      if (method !== 'GET') {
        expect(codes).toContain('CSRF_HEADER_MISSING');
        expect(op.parameters.some((p) => p.name === 'X-Requested-With' && p.in === 'header')).toBe(true);
      }
    }
  });

  it('every x-error-codes entry is a known ErrorCode under the HTTP status it is listed with', () => {
    for (const { op } of operations) {
      for (const [status, r] of Object.entries(op.responses)) {
        for (const code of r['x-error-codes'] ?? []) expect(ERROR_STATUS[code as keyof typeof ERROR_STATUS]).toBe(Number(status));
      }
    }
  });

  it('row numbers are unique', () => {
    const rows = ROUTE_DOCS.flatMap((d) => (d.row ? [d.row] : []));
    expect(new Set(rows).size).toBe(rows.length);
  });
});
