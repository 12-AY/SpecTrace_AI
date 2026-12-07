import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { listRoutes } from '../setup/routes';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

describe('audit read (route 43, FR-AUD-004..006)', () => {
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

  /** Real mutations through the API, so the events come from the code that writes them. */
  async function world() {
    const owner = await factory.user({ displayName: 'Olivia Owner' });
    const re = await factory.user({ displayName: 'Rami RE' });
    const { project } = await factory.project({ ownerId: owner.id });
    await factory.membership(project.id, re.id, ['requirements_engineer']);
    const as = (u: { id: string }) => api(app, cookieFor(app, u.id));
    const created = await as(re).post(`/api/projects/${project.id}/requirements`).send({ title: 'Login', statement: 's', criteria: [{ text: 'c' }] }).expect(201);
    await as(re).post(`/api/requirements/${created.body.id}/activate`).expect(200);
    await as(owner).patch(`/api/projects/${project.id}`).send({ name: 'Renamed' }).expect(200);
    const list = (q = '', who = owner) => as(who).get(`/api/projects/${project.id}/audit-events${q}`);
    return { owner, re, project, requirementId: created.body.id as string, as, list };
  }

  it("lists the project's events newest first with the envelope and the actor's name", async () => {
    const w = await world();
    const res = await w.list().expect(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: res.body.items.length });
    const actions = res.body.items.map((e: { action: string }) => e.action);
    expect(actions[0]).toBe('project.updated');
    expect(actions).toEqual(expect.arrayContaining(['requirement.created', 'requirement.activated', 'project.updated']));
    const times = res.body.items.map((e: { createdAt: string }) => e.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
    const activated = res.body.items.find((e: { action: string }) => e.action === 'requirement.activated');
    expect(activated).toMatchObject({ actorId: w.re.id, actorName: 'Rami RE', entityType: 'requirement', entityId: w.requirementId });
  });

  it('filters by entityType, by entityId and by both', async () => {
    const w = await world();
    const byType = await w.list('?entityType=requirement').expect(200);
    expect(byType.body.items.every((e: { entityType: string }) => e.entityType === 'requirement')).toBe(true);
    const byId = await w.list(`?entityId=${w.requirementId}`).expect(200);
    expect(byId.body.items.map((e: { action: string }) => e.action).sort()).toEqual(['requirement.activated', 'requirement.created']);
    const both = await w.list(`?entityType=project&entityId=${w.requirementId}`).expect(200);
    expect(both.body.items).toEqual([]);
  });

  it('membership events are found by entityType=membership and the member\'s user id (ERD G1)', async () => {
    const w = await world();
    const added = await factory.user({ email: 'added@example.test' });
    await w.as(w.owner).post(`/api/projects/${w.project.id}/members`).send({ email: 'added@example.test', roles: ['qa_engineer'] }).expect(201);
    const res = await w.list(`?entityType=membership&entityId=${added.id}`).expect(200);
    expect(res.body.items.map((e: { action: string }) => e.action)).toEqual(['membership.added']);
  });

  it('an unknown entityType or a malformed entityId is 400, and pageSize 101 is 400 INVALID_PAGE_SIZE', async () => {
    const w = await world();
    expect((await w.list('?entityType=spaceship').expect(400)).body.code).toBe('VALIDATION_FAILED');
    expect((await w.list('?entityId=123').expect(400)).body.code).toBe('VALIDATION_FAILED');
    expect((await w.list('?pageSize=101').expect(400)).body.code).toBe('INVALID_PAGE_SIZE');
  });

  it("another project's entityId returns an empty page, and a stranger is 403 NOT_MEMBER", async () => {
    const w = await world();
    const other = await world();
    expect((await w.list(`?entityId=${other.requirementId}`).expect(200)).body.items).toEqual([]);
    expect((await w.list('', other.owner).expect(403)).body.code).toBe('NOT_MEMBER');
  });

  it('every member can read it, and paging continues the order without repeats', async () => {
    const w = await world();
    expect((await w.list('', w.re).expect(200)).body.total).toBeGreaterThanOrEqual(3);
    const first = await w.list('?pageSize=2&page=1').expect(200);
    const second = await w.list('?pageSize=2&page=2').expect(200);
    const ids = [...first.body.items, ...second.body.items].map((e: { id: string }) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('actorName is null for a system event', async () => {
    const w = await world();
    await prisma.auditEvent.create({ data: { projectId: w.project.id, actorId: null, entityType: 'project', entityId: w.project.id, action: 'project.archived', data: {} } });
    const res = await w.list('?pageSize=1').expect(200);
    expect(res.body.items[0]).toMatchObject({ action: 'project.archived', actorId: null, actorName: null });
  });

  it('there is no write route under audit-events (FR-AUD-004)', async () => {
    const routes = listRoutes(app).filter((r) => r.path.includes('/audit-events'));
    expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /api/projects/:projectId/audit-events']);
    const w = await world();
    for (const method of ['post', 'patch', 'delete'] as const) {
      const res = await w.as(w.owner)[method](`/api/projects/${w.project.id}/audit-events`);
      expect(res.status).toBe(404);
    }
  });

  it('events cannot be changed or removed at the database level', async () => {
    const w = await world();
    await expect(pg.query(`UPDATE audit_event SET action = 'x' WHERE project_id = $1`, [w.project.id])).rejects.toThrow();
    await expect(pg.query(`DELETE FROM audit_event WHERE project_id = $1`, [w.project.id])).rejects.toThrow();
  });
});
