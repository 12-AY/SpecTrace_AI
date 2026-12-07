import type { INestApplication } from '@nestjs/common';
import { PrismaClient, type ProjectRole } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api, raw } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

describe('members (routes 11-14)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let factory: Factory;
  let pg: Awaited<ReturnType<typeof connect>>;

  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    factory = new Factory(prisma);
    app = await createTestApp();
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); await pg.end(); });
  beforeEach(async () => { await truncateAll(pg); });

  /** A project with an Owner (owner@example.test) and one extra member per entry. */
  async function fixture(extra: Record<string, ProjectRole[]> = {}, opts: { archived?: boolean } = {}) {
    const owner = await factory.user({ email: 'owner@example.test' });
    const { project } = await factory.project({ ownerId: owner.id, archived: opts.archived });
    const users: Record<string, { id: string; email: string }> = { owner };
    for (const [name, roles] of Object.entries(extra)) {
      users[name] = await factory.user({ email: `${name}@example.test` });
      await factory.membership(project.id, users[name].id, roles);
    }
    return { project, users, as: (name: string) => cookieFor(app, users[name].id) };
  }
  const rolesOf = async (projectId: string, userId: string) =>
    (await prisma.membership.findUnique({ where: { projectId_userId: { projectId, userId } } }))?.roles;
  const events = (action: string) => prisma.auditEvent.findMany({ where: { action }, orderBy: { createdAt: 'asc' } });
  const url = (projectId: string, userId?: string) => `/api/projects/${projectId}/members${userId ? `/${userId}` : ''}`;

  describe('GET members', () => {
    it('any member can list members with name, email and roles', async () => {
      const f = await fixture({ qa: ['qa_engineer'], rev: ['reviewer', 'requirements_engineer'] });
      for (const who of ['owner', 'qa', 'rev']) {
        const res = await api(app, f.as(who)).get(url(f.project.id)).expect(200);
        expect(res.body.total).toBe(3);
        const emails = res.body.items.map((m: { email: string }) => m.email).sort();
        expect(emails).toEqual(['owner@example.test', 'qa@example.test', 'rev@example.test']);
        expect(res.body.items.find((m: { email: string }) => m.email === 'rev@example.test').roles).toEqual(['requirements_engineer', 'reviewer']);
        expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);
      }
    });
    it('an outsider gets 403 NOT_MEMBER', async () => {
      const f = await fixture();
      const outsider = await factory.user();
      const res = await api(app, cookieFor(app, outsider.id)).get(url(f.project.id)).expect(403);
      expect(res.body.code).toBe('NOT_MEMBER');
    });
    it('paginates', async () => {
      const f = await fixture({ a: ['qa_engineer'], b: ['qa_engineer'] });
      const res = await api(app, f.as('owner')).get(`${url(f.project.id)}?pageSize=2&page=2`).expect(200);
      expect(res.body).toMatchObject({ page: 2, pageSize: 2, total: 3 });
      expect(res.body.items).toHaveLength(1);
    });
  });

  describe('POST members', () => {
    it('the Owner adds an existing user by email (any case), recording who added them', async () => {
      const f = await fixture();
      const newbie = await factory.user({ email: 'newbie@example.test' });
      const res = await api(app, f.as('owner')).post(url(f.project.id)).send({ email: '  NEWBIE@Example.TEST ', roles: ['reviewer', 'qa_engineer'] }).expect(201);
      expect(res.body).toMatchObject({ userId: newbie.id, email: 'newbie@example.test', roles: ['qa_engineer', 'reviewer'] });
      const row = await prisma.membership.findUniqueOrThrow({ where: { projectId_userId: { projectId: f.project.id, userId: newbie.id } } });
      expect(row.addedById).toBe(f.users.owner.id);
      const [event] = await events('membership.added');
      expect(event).toMatchObject({ entityType: 'membership', actorId: f.users.owner.id });
    });
    it('gives the same 404 USER_NOT_FOUND body for any unknown email', async () => {
      const f = await fixture();
      const a = await api(app, f.as('owner')).post(url(f.project.id)).send({ email: 'ghost@example.test', roles: ['reviewer'] }).expect(404);
      const b = await api(app, f.as('owner')).post(url(f.project.id)).send({ email: 'other-ghost@example.test', roles: ['reviewer'] }).expect(404);
      expect(a.body).toEqual(b.body);
      expect(a.body.code).toBe('USER_NOT_FOUND');
    });
    it('409 ALREADY_MEMBER when the user is already in the project, and nothing changes', async () => {
      const f = await fixture({ qa: ['qa_engineer'] });
      const res = await api(app, f.as('owner')).post(url(f.project.id)).send({ email: 'qa@example.test', roles: ['reviewer'] }).expect(409);
      expect(res.body.code).toBe('ALREADY_MEMBER');
      expect(await rolesOf(f.project.id, f.users.qa.id)).toEqual(['qa_engineer']);
    });
    it.each([
      ['an empty role list', { roles: [] }],
      ['duplicate roles', { roles: ['reviewer', 'reviewer'] }],
      ['an unknown role', { roles: ['admin'] }],
      ['no roles', {}],
    ])('rejects %s with 400', async (_n, over) => {
      const f = await fixture();
      await factory.user({ email: 'x@example.test' });
      const res = await api(app, f.as('owner')).post(url(f.project.id)).send({ email: 'x@example.test', ...over }).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });
    it('only the Owner may add members', async () => {
      const f = await fixture({ re: ['requirements_engineer'], qa: ['qa_engineer'], rev: ['reviewer'] });
      await factory.user({ email: 'x@example.test' });
      for (const who of ['re', 'qa', 'rev']) {
        const res = await api(app, f.as(who)).post(url(f.project.id)).send({ email: 'x@example.test', roles: ['reviewer'] }).expect(403);
        expect(res.body.code).toBe('FORBIDDEN_ROLE');
      }
      expect(await prisma.membership.count()).toBe(4);
    });
    it('is blocked in an archived project', async () => {
      const f = await fixture({}, { archived: true });
      await factory.user({ email: 'x@example.test' });
      const res = await api(app, f.as('owner')).post(url(f.project.id)).send({ email: 'x@example.test', roles: ['reviewer'] }).expect(409);
      expect(res.body.code).toBe('PROJECT_ARCHIVED');
    });
    it('two parallel adds of the same user: exactly one 201 and one 409', async () => {
      const f = await fixture();
      await factory.user({ email: 'twice@example.test' });
      const add = () => api(app, f.as('owner')).post(url(f.project.id)).send({ email: 'twice@example.test', roles: ['reviewer'] });
      const results = await Promise.all([add(), add()]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await prisma.membership.count()).toBe(2);
    });
  });

  describe('PATCH members/:userId', () => {
    it('the Owner changes roles and the audit event records before and after', async () => {
      const f = await fixture({ qa: ['qa_engineer'], rev: ['reviewer'] });
      const res = await api(app, f.as('owner')).patch(url(f.project.id, f.users.qa.id)).send({ roles: ['reviewer', 'qa_engineer'] }).expect(200);
      expect(res.body.member.roles).toEqual(['qa_engineer', 'reviewer']);
      expect(res.body.warnings).toEqual([]);
      expect(await rolesOf(f.project.id, f.users.qa.id)).toEqual(['qa_engineer', 'reviewer']);
      const [event] = await events('membership.roles_changed');
      expect(JSON.stringify(event.data)).toContain('qa_engineer');
    });
    it('adding a member never returns NO_REVIEWER, even when the project has no Reviewer', async () => {
      const f = await fixture();
      await factory.user({ email: 'newbie@example.test' });
      const res = await api(app, f.as('owner')).post(url(f.project.id)).send({ email: 'newbie@example.test', roles: ['qa_engineer'] }).expect(201);
      expect(res.body.warnings ?? []).toEqual([]);
    });
    it('warns NO_REVIEWER when the change removes the last Reviewer', async () => {
      const f = await fixture({ rev: ['reviewer'] });
      const res = await api(app, f.as('owner')).patch(url(f.project.id, f.users.rev.id)).send({ roles: ['qa_engineer'] }).expect(200);
      expect(res.body.warnings).toEqual(['NO_REVIEWER']);
    });
    it('409 LAST_OWNER when the only Owner is demoted, and nothing changes', async () => {
      const f = await fixture({ qa: ['qa_engineer'] });
      const res = await api(app, f.as('owner')).patch(url(f.project.id, f.users.owner.id)).send({ roles: ['reviewer'] }).expect(409);
      expect(res.body.code).toBe('LAST_OWNER');
      expect(await rolesOf(f.project.id, f.users.owner.id)).toEqual(['owner']);
      expect(await prisma.auditEvent.count()).toBe(0);
    });
    it('an Owner may demote themselves when another Owner exists', async () => {
      const f = await fixture({ second: ['owner'] });
      await api(app, f.as('owner')).patch(url(f.project.id, f.users.owner.id)).send({ roles: ['reviewer'] }).expect(200);
      expect(await rolesOf(f.project.id, f.users.owner.id)).toEqual(['reviewer']);
    });
    it('non-owners can never change roles, including their own', async () => {
      const f = await fixture({ qa: ['qa_engineer'] });
      const res = await api(app, f.as('qa')).patch(url(f.project.id, f.users.qa.id)).send({ roles: ['owner'] }).expect(403);
      expect(res.body.code).toBe('FORBIDDEN_ROLE');
      expect(await rolesOf(f.project.id, f.users.qa.id)).toEqual(['qa_engineer']);
    });
    it('404 for a user who is not a member, and for a malformed id', async () => {
      const f = await fixture();
      const stranger = await factory.user();
      await api(app, f.as('owner')).patch(url(f.project.id, stranger.id)).send({ roles: ['reviewer'] }).expect(404);
      await api(app, f.as('owner')).patch(url(f.project.id, 'not-a-uuid')).send({ roles: ['reviewer'] }).expect(404);
    });
    it('400 for an empty role list; 409 in an archived project', async () => {
      const f = await fixture({ qa: ['qa_engineer'] });
      expect((await api(app, f.as('owner')).patch(url(f.project.id, f.users.qa.id)).send({ roles: [] }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      await prisma.project.update({ where: { id: f.project.id }, data: { status: 'archived', archivedAt: new Date() } });
      expect((await api(app, f.as('owner')).patch(url(f.project.id, f.users.qa.id)).send({ roles: ['reviewer'] }).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
    });
    it('two Owners demoting each other at the same instant: exactly one wins, an Owner always remains', async () => {
      for (let round = 0; round < 8; round++) {
        await truncateAll(pg);
        const f = await fixture({ second: ['owner'] });
        const demote = (by: string, target: string) => api(app, f.as(by)).patch(url(f.project.id, f.users[target].id)).send({ roles: ['qa_engineer'] });
        const results = await Promise.all([demote('owner', 'second'), demote('second', 'owner')]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
        expect(results.find((r) => r.status === 409)?.body.code).toBe('LAST_OWNER');
        expect(await prisma.membership.count({ where: { projectId: f.project.id, roles: { has: 'owner' } } })).toBe(1);
      }
    });
  });

  describe('DELETE members/:userId', () => {
    it('the Owner removes another member and the removed user loses access at once', async () => {
      const f = await fixture({ qa: ['qa_engineer'], rev: ['reviewer'] });
      const res = await api(app, f.as('owner')).delete(url(f.project.id, f.users.qa.id)).expect(200);
      expect(res.body.warnings).toEqual([]);
      expect(await rolesOf(f.project.id, f.users.qa.id)).toBeUndefined();
      expect((await api(app, f.as('qa')).get(`/api/projects/${f.project.id}`).expect(403)).body.code).toBe('NOT_MEMBER');
      expect(await events('membership.removed')).toHaveLength(1);
    });
    it('any member may leave on their own', async () => {
      const f = await fixture({ re: ['requirements_engineer'], qa: ['qa_engineer'], rev: ['reviewer'] });
      for (const who of ['re', 'qa', 'rev']) {
        await api(app, f.as(who)).delete(url(f.project.id, f.users[who].id)).expect(200);
      }
      expect(await events('membership.removed')).toHaveLength(3);
    });
    it('a non-owner cannot remove someone else', async () => {
      const f = await fixture({ qa: ['qa_engineer'], rev: ['reviewer'] });
      const res = await api(app, f.as('qa')).delete(url(f.project.id, f.users.rev.id)).expect(403);
      expect(res.body.code).toBe('FORBIDDEN_ROLE');
      expect(await prisma.membership.count()).toBe(3);
    });
    it('removing a non-reviewer while another Reviewer remains returns no warnings (FR-PRJ-013)', async () => {
      const f = await fixture({ qa: ['qa_engineer'], rev: ['reviewer'] });
      const res = await api(app, f.as('owner')).delete(url(f.project.id, f.users.qa.id)).expect(200);
      expect(res.body.warnings).toEqual([]);
    });
    it('removing one of two Reviewers returns no warnings', async () => {
      const f = await fixture({ rev: ['reviewer'], rev2: ['reviewer'] });
      const res = await api(app, f.as('owner')).delete(url(f.project.id, f.users.rev.id)).expect(200);
      expect(res.body.warnings).toEqual([]);
    });
    it('warns NO_REVIEWER when the last Reviewer leaves', async () => {
      const f = await fixture({ rev: ['reviewer'] });
      const res = await api(app, f.as('rev')).delete(url(f.project.id, f.users.rev.id)).expect(200);
      expect(res.body.warnings).toEqual(['NO_REVIEWER']);
    });
    it('409 LAST_OWNER when the only Owner tries to leave', async () => {
      const f = await fixture({ qa: ['qa_engineer'] });
      const res = await api(app, f.as('owner')).delete(url(f.project.id, f.users.owner.id)).expect(409);
      expect(res.body.code).toBe('LAST_OWNER');
      expect(await rolesOf(f.project.id, f.users.owner.id)).toEqual(['owner']);
    });
    it('404 for a target who is not a member, and for a malformed id', async () => {
      const f = await fixture();
      const stranger = await factory.user();
      await api(app, f.as('owner')).delete(url(f.project.id, stranger.id)).expect(404);
      await api(app, f.as('owner')).delete(url(f.project.id, 'zzz')).expect(404);
    });
    it('409 in an archived project', async () => {
      const f = await fixture({ qa: ['qa_engineer'] }, { archived: true });
      const res = await api(app, f.as('owner')).delete(url(f.project.id, f.users.qa.id)).expect(409);
      expect(res.body.code).toBe('PROJECT_ARCHIVED');
    });
    it('keeps everything a removed member authored (history is never deleted)', async () => {
      const f = await fixture({ qa: ['qa_engineer'] });
      const { testCase, version } = await factory.testCase({ projectId: f.project.id, createdById: f.users.qa.id });
      await api(app, f.as('owner')).delete(url(f.project.id, f.users.qa.id)).expect(200);
      expect((await prisma.testCaseVersion.findUniqueOrThrow({ where: { id: version.id } })).createdById).toBe(f.users.qa.id);
      expect(await prisma.testCase.count({ where: { id: testCase.id } })).toBe(1);
      expect(await prisma.user.count({ where: { id: f.users.qa.id } })).toBe(1);
    });
    it('two Owners leaving at the same instant: one 200, one 409, an Owner remains', async () => {
      for (let round = 0; round < 8; round++) {
        await truncateAll(pg);
        const f = await fixture({ second: ['owner'] });
        const leave = (who: string) => api(app, f.as(who)).delete(url(f.project.id, f.users[who].id));
        const results = await Promise.all([leave('owner'), leave('second')]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
        expect(await prisma.membership.count({ where: { projectId: f.project.id, roles: { has: 'owner' } } })).toBe(1);
      }
    });
  });

  it('mutating member routes need the CSRF header', async () => {
    const f = await fixture({ qa: ['qa_engineer'] });
    await raw(app).delete(url(f.project.id, f.users.qa.id)).set('Cookie', f.as('owner')).expect(403);
    expect(await prisma.membership.count()).toBe(2);
  });
});
