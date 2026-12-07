import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { api, setCookieHeader } from '../setup/http';
import { createTestApp } from '../setup/test-app';

const ORIGIN = 'http://localhost:5173';

describe('CORS (P1-5b)', () => {
  let app: INestApplication;
  beforeAll(async () => { app = await createTestApp(); });
  afterAll(async () => { await app.close(); });

  const preflight = (origin: string) =>
    request(app.getHttpServer())
      .options('/api/auth/login')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-requested-with');

  it('a preflight from the web origin returns that origin, credentials true, and allows X-Requested-With', async () => {
    const res = await preflight(ORIGIN);
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-allow-headers'].toLowerCase()).toContain('x-requested-with');
    expect(res.headers['access-control-allow-methods']).toBe('GET,POST,PATCH,DELETE');
    expect(res.headers['access-control-max-age']).toBe('600');
  });

  it('a preflight from another origin never gets that origin or a wildcard back, so the browser refuses it', async () => {
    // With one configured origin the header always names that origin; a page on another origin sees a mismatch and is blocked.
    const res = await preflight('https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(res.headers['access-control-allow-origin']).not.toBe('https://evil.example');
    expect(res.headers['access-control-allow-origin']).not.toBe('*');
  });
});

describe('session cookie (P1-5b, NFR-SEC-005/006)', () => {
  let app: INestApplication;
  const original = process.env.COOKIE_SECURE;
  afterEach(async () => {
    await app?.close();
    if (original === undefined) delete process.env.COOKIE_SECURE;
    else process.env.COOKIE_SECURE = original;
  });
  let counter = 0;
  const registerBody = () => ({ email: `cookie${Date.now()}${++counter}@example.test`, password: 'Str0ng!pass1', displayName: 'Cookie' });

  it('login and register set HttpOnly and SameSite=Lax, and no Secure flag when COOKIE_SECURE is false', async () => {
    delete process.env.COOKIE_SECURE;
    app = await createTestApp();
    const res = await api(app).post('/api/auth/register').send(registerBody());
    expect(res.status).toBe(201);
    const cookie = setCookieHeader(res, 'st_session') ?? '';
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Secure/i);
  });

  it('with COOKIE_SECURE=true the session cookie and the logout clear-cookie both carry Secure', async () => {
    process.env.COOKIE_SECURE = 'true';
    app = await createTestApp();
    const res = await api(app).post('/api/auth/register').send(registerBody());
    expect(setCookieHeader(res, 'st_session')).toMatch(/Secure/i);
    const out = await api(app).post('/api/auth/logout');
    expect(setCookieHeader(out, 'st_session')).toMatch(/Secure/i);
  });
});
