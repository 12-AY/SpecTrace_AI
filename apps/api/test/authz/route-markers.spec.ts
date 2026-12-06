import type { INestApplication } from '@nestjs/common';
import { listRoutes } from '../setup/routes';
import { createTestApp } from '../setup/test-app';

describe('route classification (FR-X-009, NFR-MNT-003)', () => {
  let app: INestApplication;
  beforeAll(async () => { app = await createTestApp(); });
  afterAll(async () => { await app.close(); });

  it('discovers the application routes', () => {
    const routes = listRoutes(app);
    expect(routes.length).toBeGreaterThanOrEqual(5);
    expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual(expect.arrayContaining(['GET /api/health', 'POST /api/auth/login', 'GET /api/auth/me']));
  });

  it('every route carries exactly one of @Public, @Authenticated or @Authorize', () => {
    const bad = listRoutes(app).filter((r) => r.markers.length !== 1);
    expect(bad.map((r) => `${r.method} ${r.path} -> [${r.markers.join(',')}]`)).toEqual([]);
  });

  it('the set of public routes is a reviewed allowlist', () => {
    // Adding a public route must change this list in code review.
    const publicRoutes = listRoutes(app).filter((r) => r.markers.includes('public')).map((r) => `${r.method} ${r.path}`);
    expect(publicRoutes.sort()).toEqual(['GET /api/health', 'POST /api/auth/login', 'POST /api/auth/logout', 'POST /api/auth/register']);
  });

  it('every @Authorize route names a resource and an existing path parameter', () => {
    for (const r of listRoutes(app).filter((x) => x.authorize)) {
      expect(r.path).toContain(`:${r.authorize?.param}`);
    }
  });
});
