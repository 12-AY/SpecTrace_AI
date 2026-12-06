import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditWriter } from '../../src/audit/audit.writer';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api, raw } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

describe('projects (routes 5-8)', () => {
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

  describe('POST /api/projects', () => {
    it('creates the project, the Owner membership and the audit event, and returns 201', async () => {
      const u = await factory.user();
      const res = await api(app, cookieFor(app, u.id)).post('/api/projects').send({ name: '  Banking Portal ', description: 'Core app' }).expect(201);
      expect(res.body).toMatchObject({ name: 'Banking Portal', description: 'Core app', status: 'active', archivedAt: null, myRoles: ['owner'] });
      const membership = await prisma.membership.findUniqueOrThrow({ where: { projectId_userId: { projectId: res.body.id, userId: u.id } } });
      expect(membership.roles).toEqual(['owner']);
      expect(membership.addedById).toBeNull();
      const events = await prisma.auditEvent.findMany();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ action: 'project.created', entityType: 'project', entityId: res.body.id, actorId: u.id, projectId: res.body.id });
    });
    it('a blank description is stored as null', async () => {
      const u = await factory.user();
      const res = await api(app, cookieFor(app, u.id)).post('/api/projects').send({ name: 'P', description: '   ' }).expect(201);
      expect(res.body.description).toBeNull();
    });
    it('all-or-nothing: if the audit write fails, no project and no membership remain', async () => {
      const u = await factory.user();
      const spy = jest.spyOn(AuditWriter.prototype, 'record').mockRejectedValueOnce(new Error('audit down'));
      await api(app, cookieFor(app, u.id)).post('/api/projects').send({ name: 'Doomed' }).expect(500);
      spy.mockRestore();
      expect(await prisma.project.count()).toBe(0);
      expect(await prisma.membership.count()).toBe(0);
      expect(await prisma.auditEvent.count()).toBe(0);
    });
    it.each([
      ['blank name', { name: '   ' }],
      ['missing name', {}],
      ['name over 200 characters', { name: 'x'.repeat(201) }],
      ['description over 2000 characters', { name: 'P', description: 'x'.repeat(2001) }],
    ])('rejects %s with 400 VALIDATION_FAILED and creates nothing', async (_n, payload) => {
      const u = await factory.user();
      const res = await api(app, cookieFor(app, u.id)).post('/api/projects').send(payload).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(await prisma.project.count()).toBe(0);
    });
    it('needs a session (401) and the CSRF header (403 first)', async () => {
      await api(app).post('/api/projects').send({ name: 'P' }).expect(401);
      const u = await factory.user();
      await raw(app).post('/api/projects').set('Cookie', cookieFor(app, u.id)).send({ name: 'P' }).expect(403);
    });
  });

  describe('GET /api/projects', () => {
    it("lists only the caller's projects, newest first, with their roles", async () => {
      const me = await factory.user();
      const other = await factory.user();
      const a = await factory.project({ ownerId: me.id, name: 'A' });
      const b = await factory.project({ ownerId: other.id, name: 'B' });
      await factory.membership(b.project.id, me.id, ['qa_engineer', 'reviewer']);
      await factory.project({ ownerId: other.id, name: 'Not mine' });
      const res = await api(app, cookieFor(app, me.id)).get('/api/projects').expect(200);
      expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 2 });
      expect(res.body.items.map((p: { name: string }) => p.name)).toEqual(['B', 'A']);
      expect(res.body.items[0].myRoles).toEqual(['qa_engineer', 'reviewer']);
      expect(res.body.items[1].id).toBe(a.project.id);
    });
    it('paginates and caps pageSize at 100', async () => {
      const me = await factory.user();
      for (let i = 0; i < 3; i++) await factory.project({ ownerId: me.id, name: `P${i}` });
      const c = cookieFor(app, me.id);
      const page2 = await api(app, c).get('/api/projects?pageSize=2&page=2').expect(200);
      expect(page2.body).toMatchObject({ page: 2, pageSize: 2, total: 3 });
      expect(page2.body.items).toHaveLength(1);
      const bad = await api(app, c).get('/api/projects?pageSize=101').expect(400);
      expect(bad.body.code).toBe('INVALID_PAGE_SIZE');
      await api(app, c).get('/api/projects?pageSize=100').expect(200);
    });
    it('an empty list is a normal 200', async () => {
      const me = await factory.user();
      const res = await api(app, cookieFor(app, me.id)).get('/api/projects').expect(200);
      expect(res.body).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });
    });
    it('returns 401 without a session', async () => {
      await api(app).get('/api/projects').expect(401);
    });
  });

  describe('GET /api/projects/:projectId', () => {
    it("returns the project with the caller's roles; archived projects stay readable", async () => {
      const { project, ownerId } = await factory.project({ archived: true, ownerRoles: ['owner', 'reviewer'] });
      const res = await api(app, cookieFor(app, ownerId)).get(`/api/projects/${project.id}`).expect(200);
      expect(res.body).toMatchObject({ id: project.id, status: 'archived', myRoles: ['owner', 'reviewer'] });
      expect(res.body.archivedAt).not.toBeNull();
    });
    it('403 NOT_MEMBER for an outsider, 404 for unknown and malformed ids', async () => {
      const { project } = await factory.project();
      const outsider = await factory.user();
      const c = cookieFor(app, outsider.id);
      expect((await api(app, c).get(`/api/projects/${project.id}`).expect(403)).body.code).toBe('NOT_MEMBER');
      await api(app, c).get('/api/projects/99999999-9999-4999-8999-999999999999').expect(404);
      await api(app, c).get('/api/projects/nope').expect(404);
    });
  });

  describe('PATCH /api/projects/:projectId', () => {
    it('lets the Owner rename and describe, trims, and writes an audit event', async () => {
      const { project, ownerId } = await factory.project({ name: 'Old' });
      const res = await api(app, cookieFor(app, ownerId)).patch(`/api/projects/${project.id}`).send({ name: ' New ', description: 'About' }).expect(200);
      expect(res.body).toMatchObject({ name: 'New', description: 'About' });
      const event = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'project.updated' } });
      expect(event.entityId).toBe(project.id);
    });
    it('a partial update changes only what was sent', async () => {
      const { project, ownerId } = await factory.project({ name: 'Keep' });
      await prisma.project.update({ where: { id: project.id }, data: { description: 'Keep too' } });
      const res = await api(app, cookieFor(app, ownerId)).patch(`/api/projects/${project.id}`).send({ name: 'Renamed' }).expect(200);
      expect(res.body).toMatchObject({ name: 'Renamed', description: 'Keep too' });
    });
    it.each([
      ['a requirements engineer', 'requirements_engineer'],
      ['a QA engineer', 'qa_engineer'],
      ['a reviewer', 'reviewer'],
    ] as const)('forbids %s with 403 FORBIDDEN_ROLE and changes nothing', async (_n, role) => {
      const { project } = await factory.project({ name: 'Stable' });
      const member = await factory.user();
      await factory.membership(project.id, member.id, [role]);
      const res = await api(app, cookieFor(app, member.id)).patch(`/api/projects/${project.id}`).send({ name: 'Hacked' }).expect(403);
      expect(res.body.code).toBe('FORBIDDEN_ROLE');
      expect((await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).name).toBe('Stable');
      expect(await prisma.auditEvent.count()).toBe(0);
    });
    it('rejects an archived project with 409 PROJECT_ARCHIVED', async () => {
      const { project, ownerId } = await factory.project({ archived: true, name: 'Frozen' });
      const res = await api(app, cookieFor(app, ownerId)).patch(`/api/projects/${project.id}`).send({ name: 'Thawed' }).expect(409);
      expect(res.body.code).toBe('PROJECT_ARCHIVED');
      expect((await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).name).toBe('Frozen');
    });
    it('rejects an empty body, a blank name and an over-long name with 400', async () => {
      const { project, ownerId } = await factory.project();
      const c = cookieFor(app, ownerId);
      for (const payload of [{}, { name: '  ' }, { name: 'x'.repeat(201) }]) {
        expect((await api(app, c).patch(`/api/projects/${project.id}`).send(payload).expect(400)).body.code).toBe('VALIDATION_FAILED');
      }
    });
  });
});
