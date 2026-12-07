import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

describe('project archive and restore (routes 9-10, FR-PRJ-015/016, FR-X-011)', () => {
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

  async function world() {
    const owner = await factory.user();
    const re = await factory.user();
    const qa = await factory.user();
    const reviewer = await factory.user();
    const { project } = await factory.project({ ownerId: owner.id });
    await factory.membership(project.id, re.id, ['requirements_engineer']);
    await factory.membership(project.id, qa.id, ['qa_engineer']);
    await factory.membership(project.id, reviewer.id, ['reviewer']);
    // The Owner also reviews, so one persona can reach every mutating route (the Owner role alone cannot review).
    await prisma.membership.update({ where: { projectId_userId: { projectId: project.id, userId: owner.id } }, data: { roles: ['owner', 'reviewer'] } });
    const { requirement } = await factory.requirement({ projectId: project.id, createdById: re.id });
    const { testCase, version } = await factory.testCase({ projectId: project.id, createdById: qa.id });
    const as = (u: { id: string }) => api(app, cookieFor(app, u.id));
    return { owner, re, qa, reviewer, project, requirement, testCase, version, as };
  }
  type World = Awaited<ReturnType<typeof world>>;
  const archive = (w: World, who = w.owner) => w.as(who).post(`/api/projects/${w.project.id}/archive`);
  const restore = (w: World, who = w.owner) => w.as(who).post(`/api/projects/${w.project.id}/restore`);
  const row = (w: World) => prisma.project.findUniqueOrThrow({ where: { id: w.project.id } });

  it('the Owner archives an active project: 200, archived, archived_at set, project.archived written', async () => {
    const w = await world();
    const res = await archive(w).expect(200);
    expect(res.body).toMatchObject({ id: w.project.id, status: 'archived', myRoles: ['owner', 'reviewer'] });
    expect(res.body.archivedAt).not.toBeNull();
    const [event] = await prisma.auditEvent.findMany({ where: { action: 'project.archived' } });
    expect(event).toMatchObject({ actorId: w.owner.id, entityId: w.project.id, entityType: 'project' });
  });

  it('archiving an archived project is 409 ALREADY_ARCHIVED, not PROJECT_ARCHIVED (FR-PRJ-015)', async () => {
    const w = await world();
    await archive(w).expect(200);
    expect((await archive(w).expect(409)).body.code).toBe('ALREADY_ARCHIVED');
    expect(await prisma.auditEvent.count({ where: { action: 'project.archived' } })).toBe(1);
  });

  it('the Owner restores it: active again, archived_at cleared, project.restored written', async () => {
    const w = await world();
    await archive(w).expect(200);
    const res = await restore(w).expect(200);
    expect(res.body).toMatchObject({ status: 'active', archivedAt: null });
    expect((await row(w)).archivedAt).toBeNull();
    expect(await prisma.auditEvent.count({ where: { action: 'project.restored' } })).toBe(1);
  });

  it('restoring an active project is 409 NOT_ARCHIVED (FR-PRJ-016)', async () => {
    const w = await world();
    expect((await restore(w).expect(409)).body.code).toBe('NOT_ARCHIVED');
  });

  it('only the Owner may archive or restore; everyone else gets FORBIDDEN_ROLE, and that wins over NOT_ARCHIVED', async () => {
    const w = await world();
    for (const who of [w.re, w.qa, w.reviewer]) {
      expect((await archive(w, who).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
      expect((await restore(w, who).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
    }
    const stranger = await factory.user();
    expect((await archive(w, stranger).expect(403)).body.code).toBe('NOT_MEMBER');
    expect((await row(w)).status).toBe('active');
    await archive(w).expect(200);
    expect((await restore(w, w.re).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
    expect((await row(w)).status).toBe('archived');
  });

  it('restore is the only mutation an archived project accepts: every other mutating route is 409 PROJECT_ARCHIVED', async () => {
    const w = await world();
    const stamp = { title: 'T', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r' };
    const routes: [string, string, Record<string, unknown> | undefined][] = [
      ['patch', `/api/projects/${w.project.id}`, { name: 'Renamed' }],
      ['post', `/api/projects/${w.project.id}/members`, { email: 'nobody@example.test', roles: ['qa_engineer'] }],
      ['patch', `/api/projects/${w.project.id}/members/${w.qa.id}`, { roles: ['reviewer'] }],
      ['delete', `/api/projects/${w.project.id}/members/${w.qa.id}`, undefined],
      ['post', `/api/projects/${w.project.id}/requirements`, { title: 'New', statement: 's', criteria: [{ text: 'c' }] }],
      ['post', `/api/requirements/${w.requirement.id}/versions`, { expectedVersion: 1, title: 'x', statement: 's', criteria: [{ code: 'AC-01', text: 'First criterion' }] }],
      ['post', `/api/requirements/${w.requirement.id}/activate`, undefined],
      ['post', `/api/requirements/${w.requirement.id}/archive`, undefined],
      ['post', `/api/requirements/${w.requirement.id}/restore`, undefined],
      ['post', `/api/projects/${w.project.id}/test-cases`, stamp],
      ['post', `/api/test-cases/${w.testCase.id}/versions`, { expectedVersion: 1, ...stamp }],
      ['post', `/api/test-cases/${w.testCase.id}/archive`, undefined],
      ['post', `/api/test-cases/${w.testCase.id}/restore`, undefined],
      ['post', `/api/test-case-versions/${w.version.id}/reviews`, { decision: 'approved' }],
    ];
    const before = await prisma.$transaction([prisma.requirement.count(), prisma.testCase.count(), prisma.review.count(), prisma.membership.count()]);
    await archive(w).expect(200);
    const auditBefore = await prisma.auditEvent.count();
    for (const [method, url, body] of routes) {
      const req = w.as(w.owner)[method as 'post'](url);
      const res = await (body ? req.send(body) : req);
      expect([method, url, res.status, res.body.code]).toEqual([method, url, 409, 'PROJECT_ARCHIVED']);
    }
    expect(await prisma.auditEvent.count()).toBe(auditBefore);
    expect(await prisma.$transaction([prisma.requirement.count(), prisma.testCase.count(), prisma.review.count(), prisma.membership.count()])).toEqual(before);
    await restore(w).expect(200);
    // After restore the same routes work again.
    await w.as(w.owner).patch(`/api/projects/${w.project.id}`).send({ name: 'Renamed' }).expect(200);
  });

  it('reads still work in an archived project', async () => {
    const w = await world();
    await archive(w).expect(200);
    for (const url of [
      `/api/projects/${w.project.id}`,
      `/api/projects/${w.project.id}/members`,
      `/api/projects/${w.project.id}/requirements`,
      `/api/projects/${w.project.id}/test-cases`,
      `/api/requirements/${w.requirement.id}`,
      `/api/test-cases/${w.testCase.id}`,
      `/api/test-case-versions/${w.version.id}/reviews`,
    ]) {
      expect([url, (await w.as(w.qa).get(url)).status]).toEqual([url, 200]);
    }
    const mine = await w.as(w.qa).get('/api/projects').expect(200);
    expect(mine.body.items[0]).toMatchObject({ id: w.project.id, status: 'archived' });
  });

  it('archiving waits for an in-flight mutation that holds the project lock, then later mutations are refused', async () => {
    const w = await world();
    const holder = await connect();
    let archived = false;
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM project WHERE id = $1 FOR SHARE', [w.project.id]);
      const pending = archive(w).then((r) => {
        archived = true;
        return r;
      });
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(archived).toBe(false); // the archive needs the row exclusively, so it waits for the holder
      await holder.query('COMMIT');
      expect((await pending).status).toBe(200);
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      await holder.end();
    }
    expect((await w.as(w.re).post(`/api/projects/${w.project.id}/requirements`).send({ title: 'Late', statement: 's', criteria: [{ text: 'c' }] }).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
  });

  it('two archives at once: one 200, one 409 ALREADY_ARCHIVED, one audit event', async () => {
    const w = await world();
    const results = await Promise.all([archive(w), archive(w)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe('ALREADY_ARCHIVED');
    expect(await prisma.auditEvent.count({ where: { action: 'project.archived' } })).toBe(1);
  });
});
