import { Controller, Get, Patch, Post } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { CurrentUserId } from '../../src/authz/decorators/current-user';
import { Authenticated, Public } from '../../src/authz/decorators/markers';
import { api, cookiePair, raw } from '../setup/http';
import { createProbeApp } from '../setup/test-app';
import { connect, truncateAll } from '../setup/db';

@Controller('probe')
class GuardProbe {
  @Get('open') @Public() open() { return { ok: true }; }
  @Post('open') @Public() openWrite() { return { ok: true }; }
  @Get('private') @Authenticated() priv(@CurrentUserId() id: string) { return { id }; }
  @Post('private') @Authenticated() privWrite() { return { ok: true }; }
  @Patch('private') @Authenticated() privPatch() { return { ok: true }; }
  @Get('unmarked') unmarked() { return { ok: true }; }
}

describe('global guards: CSRF first, then session (FR-X-002, FR-AUTH-011/012)', () => {
  let app: INestApplication;
  let cookie: string;
  let pg: Awaited<ReturnType<typeof connect>>;

  beforeAll(async () => {
    pg = await connect();
    await truncateAll(pg);
    app = await createProbeApp([GuardProbe]);
    const reg = await api(app).post('/api/auth/register').send({ email: 'g@example.test', password: 'Str0ng!pass', displayName: 'G' }).expect(201);
    cookie = cookiePair(reg, 'st_session');
  });
  afterAll(async () => { await app.close(); await pg.end(); });

  it('a mutating request with no header and no session gets 403 CSRF, not 401', async () => {
    const res = await raw(app).post('/api/probe/private').expect(403);
    expect(res.body.code).toBe('CSRF_HEADER_MISSING');
  });
  it('with the header but no session it gets 401', async () => {
    const res = await api(app).post('/api/probe/private').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });
  it('with header and session it succeeds', async () => {
    await api(app, cookie).post('/api/probe/private').expect(201);
  });
  it.each(['post', 'patch'] as const)('every mutating verb is CSRF-checked (%s)', async (verb) => {
    const res = await raw(app)[verb]('/api/probe/private').set('Cookie', cookie).expect(403);
    expect(res.body.code).toBe('CSRF_HEADER_MISSING');
  });
  it('a blank header value does not count', async () => {
    await raw(app).post('/api/probe/private').set('X-Requested-With', '   ').set('Cookie', cookie).expect(403);
  });
  it('GET needs no header but still needs a session', async () => {
    await raw(app).get('/api/probe/private').expect(401);
    const res = await raw(app).get('/api/probe/private').set('Cookie', cookie).expect(200);
    expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('public routes need no session; public writes still need the header', async () => {
    await raw(app).get('/api/probe/open').expect(200);
    await raw(app).post('/api/probe/open').expect(403);
    await api(app).post('/api/probe/open').expect(201);
  });
  it('an unmarked route requires a session, and is then denied by default (FR-X-009)', async () => {
    await raw(app).get('/api/probe/unmarked').expect(401);
    const res = await raw(app).get('/api/probe/unmarked').set('Cookie', cookie).expect(403);
    expect(res.body.code).toBe('FORBIDDEN_ROLE');
  });
  it('a bogus cookie value is rejected without leaking why', async () => {
    const res = await api(app, 'st_session=not-a-token').get('/api/probe/private').expect(401);
    expect(res.body).toEqual({ statusCode: 401, code: 'UNAUTHENTICATED', message: 'Sign in required' });
  });
});
