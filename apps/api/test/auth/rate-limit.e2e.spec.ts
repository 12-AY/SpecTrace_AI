import type { INestApplication } from '@nestjs/common';
import { CLOCK } from '../../src/auth/session.service';
import { api, raw } from '../setup/http';
import { createTestApp } from '../setup/test-app';

describe('rate limiting on register and login (FR-AUTH-013/014, TBD-8)', () => {
  let app: INestApplication;
  let now = 1_800_000_000_000;
  const saved = { limit: process.env.AUTH_RATE_LIMIT, ttl: process.env.AUTH_RATE_LIMIT_TTL_MS, proxy: process.env.TRUST_PROXY };

  beforeAll(async () => {
    process.env.AUTH_RATE_LIMIT = '10';
    process.env.AUTH_RATE_LIMIT_TTL_MS = '60000';
    process.env.TRUST_PROXY = 'true';
    app = await createTestApp((b) => b.overrideProvider(CLOCK).useValue(() => now));
  });
  afterAll(async () => {
    await app.close();
    for (const [k, v] of [['AUTH_RATE_LIMIT', saved.limit], ['AUTH_RATE_LIMIT_TTL_MS', saved.ttl], ['TRUST_PROXY', saved.proxy]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  // Each test uses its own client address, so the buckets never overlap.
  let n = 0;
  const ip = () => `10.0.0.${++n}`;
  const login = (addr: string) => api(app).post('/api/auth/login').set('X-Forwarded-For', addr).send({ email: 'nobody@example.test', password: 'Wrong!pass1' });
  const register = (addr: string) => api(app).post('/api/auth/register').set('X-Forwarded-For', addr).send({ email: 'bad', password: 'x', displayName: '' });

  it('allows 10 logins, then the 11th is 429 RATE_LIMITED with a Retry-After between 1 and the window length', async () => {
    const addr = ip();
    for (let i = 0; i < 10; i++) expect((await login(addr)).status).toBe(401);
    const res = await login(addr);
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ statusCode: 429, code: 'RATE_LIMITED' });
    const retry = Number(res.headers['retry-after']);
    expect(retry).toBeGreaterThanOrEqual(1);
    expect(retry).toBeLessThanOrEqual(60);
    expect(res.headers['retry-after']).toMatch(/^\d+$/);
  });

  it('register has its own bucket of 10, and exhausting one does not limit the other', async () => {
    const addr = ip();
    for (let i = 0; i < 10; i++) expect((await register(addr)).status).toBe(400);
    expect((await register(addr)).status).toBe(429);
    expect((await login(addr)).status).toBe(401);
  });

  it('a different client address has its own bucket', async () => {
    const a = ip();
    const b = ip();
    for (let i = 0; i < 11; i++) await login(a);
    expect((await login(a)).status).toBe(429);
    expect((await login(b)).status).toBe(401);
  });

  it('the limit resets after the window', async () => {
    const addr = ip();
    for (let i = 0; i < 11; i++) await login(addr);
    expect((await login(addr)).status).toBe(429);
    now += 60_001;
    expect((await login(addr)).status).toBe(401);
  });

  it('other routes are not limited: 30 calls to /auth/me from one address are all 401', async () => {
    const addr = ip();
    const statuses = [];
    for (let i = 0; i < 30; i++) statuses.push((await api(app).get('/api/auth/me').set('X-Forwarded-For', addr)).status);
    expect(new Set(statuses)).toEqual(new Set([401]));
  });

  it('a request without the CSRF header is refused 403 and is not counted', async () => {
    const addr = ip();
    for (let i = 0; i < 15; i++) {
      const res = await raw(app).post('/api/auth/login').set('X-Forwarded-For', addr).send({ email: 'a@b.test', password: 'x' });
      expect(res.status).toBe(403);
    }
    expect((await login(addr)).status).toBe(401);
  });

  it('an invalid body is counted, so junk requests cannot be used to brute force', async () => {
    const addr = ip();
    for (let i = 0; i < 10; i++) expect((await api(app).post('/api/auth/login').set('X-Forwarded-For', addr).send({})).status).toBe(400);
    expect((await login(addr)).status).toBe(429);
  });
});
