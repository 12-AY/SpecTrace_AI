import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { CLOCK } from '../../src/auth/session.service';
import { PasswordService } from '../../src/auth/password.service';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api, cookiePair, raw, setCookieHeader } from '../setup/http';
import { createTestApp } from '../setup/test-app';

const STRONG = 'Str0ng!pass';
const body = (over: Record<string, unknown> = {}) => ({ email: 'ann@example.test', password: STRONG, displayName: 'Ann', ...over });

describe('auth routes', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let pg: Awaited<ReturnType<typeof connect>>;
  let now: number;

  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    app = await createTestApp((b) => b.overrideProvider(CLOCK).useValue(() => now));
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); await pg.end(); });
  beforeEach(async () => { now = Date.now(); await truncateAll(pg); });

  describe('POST /api/auth/register', () => {
    it('creates the user, returns 201 without secrets and logs them in', async () => {
      const res = await api(app).post('/api/auth/register').send(body({ email: '  ANN@Example.TEST ', displayName: '  Ann  ' })).expect(201);
      expect(res.body).toMatchObject({ email: 'ann@example.test', displayName: 'Ann' });
      expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);
      const me = await api(app, cookiePair(res, 'st_session')).get('/api/auth/me').expect(200);
      expect(me.body.id).toBe(res.body.id);
    });
    it('stores an argon2id hash, never the password', async () => {
      await api(app).post('/api/auth/register').send(body()).expect(201);
      const row = await prisma.user.findUniqueOrThrow({ where: { email: 'ann@example.test' } });
      expect(row.passwordHash).toMatch(/^\$argon2id\$/);
      expect(row.passwordHash).not.toContain(STRONG);
    });
    it('sets an httpOnly, SameSite=Lax, 8-hour cookie with no Secure flag in dev/test', async () => {
      const res = await api(app).post('/api/auth/register').send(body()).expect(201);
      const header = setCookieHeader(res, 'st_session') as string;
      expect(header).toMatch(/HttpOnly/i);
      expect(header).toMatch(/SameSite=Lax/i);
      expect(header).toMatch(/Path=\//);
      expect(header).toMatch(/Max-Age=28800/);
      expect(header).not.toMatch(/Secure/i);
    });
    it('rejects a duplicate email, case-insensitively, with 409 EMAIL_TAKEN', async () => {
      await api(app).post('/api/auth/register').send(body()).expect(201);
      const res = await api(app).post('/api/auth/register').send(body({ email: 'ANN@example.test' })).expect(409);
      expect(res.body).toMatchObject({ code: 'EMAIL_TAKEN', statusCode: 409 });
      expect(await prisma.user.count()).toBe(1);
    });
    it('exactly one of two parallel registrations wins', async () => {
      const results = await Promise.all([api(app).post('/api/auth/register').send(body()), api(app).post('/api/auth/register').send(body())]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await prisma.user.count()).toBe(1);
    });
    it('rejects a weak password with 400 WEAK_PASSWORD and a field error', async () => {
      const res = await api(app).post('/api/auth/register').send(body({ password: 'weakpass' })).expect(400);
      expect(res.body.code).toBe('WEAK_PASSWORD');
      expect(res.body.errors[0].path).toBe('password');
      expect(await prisma.user.count()).toBe(0);
    });
    it.each([
      ['bad email', { email: 'nope' }, 'email'],
      ['blank display name', { displayName: '   ' }, 'displayName'],
      ['missing email', { email: undefined }, 'email'],
    ])('rejects %s with 400 VALIDATION_FAILED', async (_n, over, path) => {
      const res = await api(app).post('/api/auth/register').send(body(over)).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.errors.map((e: { path: string }) => e.path)).toContain(path);
    });
    it('requires the CSRF header even though the route is public', async () => {
      const res = await raw(app).post('/api/auth/register').send(body()).expect(403);
      expect(res.body.code).toBe('CSRF_HEADER_MISSING');
      expect(await prisma.user.count()).toBe(0);
    });
  });

  describe('POST /api/auth/login', () => {
    beforeEach(async () => { await api(app).post('/api/auth/register').send(body()).expect(201); });

    it('returns 200 with the user and a session cookie', async () => {
      const res = await api(app).post('/api/auth/login').send({ email: 'ann@example.test', password: STRONG }).expect(200);
      expect(res.body.email).toBe('ann@example.test');
      expect(setCookieHeader(res, 'st_session')).toMatch(/HttpOnly/i);
    });
    it('matches the email case-insensitively', async () => {
      await api(app).post('/api/auth/login').send({ email: ' ANN@EXAMPLE.TEST ', password: STRONG }).expect(200);
    });
    it('gives the identical 401 for a wrong password and an unknown email', async () => {
      const wrong = await api(app).post('/api/auth/login').send({ email: 'ann@example.test', password: 'Wr0ng!pass' }).expect(401);
      const unknown = await api(app).post('/api/auth/login').send({ email: 'nobody@example.test', password: STRONG }).expect(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body).toMatchObject({ code: 'BAD_CREDENTIALS', statusCode: 401 });
      expect(setCookieHeader(wrong, 'st_session')).toBeUndefined();
    });
    it('does a hash comparison even when the email is unknown (timing parity)', async () => {
      const spy = jest.spyOn(PasswordService.prototype, 'verifyDummy');
      await api(app).post('/api/auth/login').send({ email: 'nobody@example.test', password: STRONG }).expect(401);
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
    });
    it('does not apply the registration password policy to login', async () => {
      const res = await api(app).post('/api/auth/login').send({ email: 'ann@example.test', password: 'x' }).expect(401);
      expect(res.body.code).toBe('BAD_CREDENTIALS');
    });
    it('rejects an empty password with 400 and a missing CSRF header with 403', async () => {
      await api(app).post('/api/auth/login').send({ email: 'ann@example.test', password: '' }).expect(400);
      const res = await raw(app).post('/api/auth/login').send({ email: 'ann@example.test', password: STRONG }).expect(403);
      expect(res.body.code).toBe('CSRF_HEADER_MISSING');
    });
  });

  describe('GET /api/auth/me', () => {
    it('returns 401 UNAUTHENTICATED without a session', async () => {
      const res = await api(app).get('/api/auth/me').expect(401);
      expect(res.body).toMatchObject({ code: 'UNAUTHENTICATED', statusCode: 401 });
    });
    it('needs no CSRF header (GET)', async () => {
      const reg = await api(app).post('/api/auth/register').send(body()).expect(201);
      await raw(app).get('/api/auth/me').set('Cookie', cookiePair(reg, 'st_session')).expect(200);
    });
    it('returns 401 for a tampered cookie', async () => {
      const reg = await api(app).post('/api/auth/register').send(body()).expect(201);
      const tampered = cookiePair(reg, 'st_session').slice(0, -3) + 'AAA';
      await api(app, tampered).get('/api/auth/me').expect(401);
    });
    it('returns 401 once the 8-hour session has expired (FR-AUTH-008)', async () => {
      const reg = await api(app).post('/api/auth/register').send(body()).expect(201);
      const cookie = cookiePair(reg, 'st_session');
      now += 8 * 60 * 60 * 1000 - 1000;
      await api(app, cookie).get('/api/auth/me').expect(200);
      now += 2000;
      const res = await api(app, cookie).get('/api/auth/me').expect(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
    });
    it('returns 401 when the user no longer exists', async () => {
      const reg = await api(app).post('/api/auth/register').send(body()).expect(201);
      const cookie = cookiePair(reg, 'st_session');
      await pg.query('TRUNCATE users CASCADE');
      await api(app, cookie).get('/api/auth/me').expect(401);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('returns 204 and clears the cookie', async () => {
      const reg = await api(app).post('/api/auth/register').send(body()).expect(201);
      const res = await api(app, cookiePair(reg, 'st_session')).post('/api/auth/logout').expect(204);
      const header = setCookieHeader(res, 'st_session') as string;
      expect(header).toMatch(/^st_session=;/);
      expect(header).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect(header).toMatch(/HttpOnly/i);
    });
    it('is idempotent: 204 with no session at all (FR-AUTH-009)', async () => {
      await api(app).post('/api/auth/logout').expect(204);
    });
    it('still requires the CSRF header', async () => {
      const res = await raw(app).post('/api/auth/logout').expect(403);
      expect(res.body.code).toBe('CSRF_HEADER_MISSING');
    });
  });

  describe('a stateless token survives logout (documented limitation, SDD G-6)', () => {
    it('clearing the cookie does not revoke a copy of the token', async () => {
      const reg = await api(app).post('/api/auth/register').send(body()).expect(201);
      const cookie = cookiePair(reg, 'st_session');
      await api(app, cookie).post('/api/auth/logout').expect(204);
      await api(app, cookie).get('/api/auth/me').expect(200);
    });
  });

  it('health stays public', async () => {
    await raw(app).get('/api/health').expect(200);
  });

  it('factory-created users can log in through the API', async () => {
    const hash = await new PasswordService().hash(STRONG);
    const user = await new Factory(prisma).user({ email: 'seeded@example.test' });
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: hash } });
    await api(app).post('/api/auth/login').send({ email: 'seeded@example.test', password: STRONG }).expect(200);
  });
});
