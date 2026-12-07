import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

describe('requirement archive and restore (routes 23-24, FR-REQ-021..025)', () => {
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

  async function world(opts: { status?: 'draft' | 'active'; archivedProject?: boolean } = {}) {
    const owner = await factory.user();
    const re = await factory.user();
    const qa = await factory.user();
    const reviewer = await factory.user();
    const { project } = await factory.project({ ownerId: owner.id });
    await factory.membership(project.id, re.id, ['requirements_engineer']);
    await factory.membership(project.id, qa.id, ['qa_engineer']);
    await factory.membership(project.id, reviewer.id, ['reviewer']);
    const { requirement } = await factory.requirement({ projectId: project.id, createdById: re.id, title: 'Login lockout', criteria: ['Locks after 5 failures'] });
    if (opts.status === 'active') await prisma.requirement.update({ where: { id: requirement.id }, data: { status: 'active' } });
    if (opts.archivedProject) await factory.archiveProject(project.id);
    const as = (u: { id: string }) => api(app, cookieFor(app, u.id));
    return { owner, re, qa, reviewer, project, requirement, as };
  }
  type World = Awaited<ReturnType<typeof world>>;
  const archive = (w: World, who = w.re) => w.as(who).post(`/api/requirements/${w.requirement.id}/archive`);
  const restore = (w: World, who = w.re) => w.as(who).post(`/api/requirements/${w.requirement.id}/restore`);
  const row = (w: World) => prisma.requirement.findUniqueOrThrow({ where: { id: w.requirement.id } });
  const editBody = { expectedVersion: 1, title: 'Login lockout', statement: 's', criteria: [{ code: 'AC-01', text: 'Locks after 5 failures' }] };

  it.each(['draft', 'active'] as const)('archiving a %s requirement stores the prior status and returns 200', async (status) => {
    const w = await world({ status });
    const res = await archive(w).expect(200);
    expect(res.body).toMatchObject({ id: w.requirement.id, status: 'archived' });
    expect(res.body.archivedAt).not.toBeNull();
    const r = await row(w);
    expect([r.status, r.statusBeforeArchive]).toEqual(['archived', status]);
    const [event] = await prisma.auditEvent.findMany({ where: { action: 'requirement.archived' } });
    expect(event).toMatchObject({ actorId: w.re.id, entityId: w.requirement.id, data: { statusBefore: status } });
  });

  it('archiving an archived requirement is 409 ALREADY_ARCHIVED', async () => {
    const w = await world();
    await archive(w).expect(200);
    expect((await archive(w).expect(409)).body.code).toBe('ALREADY_ARCHIVED');
    expect(await prisma.auditEvent.count({ where: { action: 'requirement.archived' } })).toBe(1);
  });

  it.each(['draft', 'active'] as const)('restore returns a requirement to its prior status (%s)', async (status) => {
    const w = await world({ status });
    await archive(w).expect(200);
    const res = await restore(w, w.owner).expect(200);
    expect(res.body).toMatchObject({ status, archivedAt: null });
    const r = await row(w);
    expect([r.status, r.statusBeforeArchive, r.archivedAt]).toEqual([status, null, null]);
    const [event] = await prisma.auditEvent.findMany({ where: { action: 'requirement.restored' } });
    expect(event.data).toEqual({ status });
  });

  it('restoring a requirement that is not archived is 409 NOT_ARCHIVED', async () => {
    const w = await world();
    expect((await restore(w).expect(409)).body.code).toBe('NOT_ARCHIVED');
  });

  it('an archived requirement cannot be edited or activated: 409 REQUIREMENT_ARCHIVED (FR-REQ-020, FR-REQ-024)', async () => {
    const w = await world();
    await archive(w).expect(200);
    expect((await w.as(w.re).post(`/api/requirements/${w.requirement.id}/versions`).send(editBody).expect(409)).body.code).toBe('REQUIREMENT_ARCHIVED');
    expect((await w.as(w.re).post(`/api/requirements/${w.requirement.id}/activate`).expect(409)).body.code).toBe('REQUIREMENT_ARCHIVED');
    expect(await prisma.requirementVersion.count({ where: { requirementId: w.requirement.id } })).toBe(1);
  });

  it('a new link to an archived requirement is 409 REQUIREMENT_ARCHIVED, while an existing pair is copied on edit (FR-REQ-025)', async () => {
    const w = await world();
    const { testCase, version } = await factory.testCase({ projectId: w.project.id, createdById: w.qa.id });
    await factory.link({ projectId: w.project.id, testCaseVersionId: version.id, requirementId: w.requirement.id, code: 'AC-01' });
    await archive(w).expect(200);
    const base = { title: 'Case one', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r' };
    const fresh = await w.as(w.qa).post(`/api/projects/${w.project.id}/test-cases`).send({ ...base, title: 'New case', links: [{ requirementId: w.requirement.id, criterionCode: 'AC-01' }] }).expect(409);
    expect(fresh.body.code).toBe('REQUIREMENT_ARCHIVED');
    const kept = await w.as(w.qa).post(`/api/test-cases/${testCase.id}/versions`).send({ expectedVersion: 1, ...base }).expect(201);
    expect(kept.body.links).toHaveLength(1);
    expect(kept.body.links[0]).toMatchObject({ criterionCode: 'AC-01', requirementStatus: 'archived' });
  });

  it('archive and restore in an archived project are 409 PROJECT_ARCHIVED', async () => {
    const w = await world({ archivedProject: true });
    expect((await archive(w).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
    expect((await restore(w).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
  });

  it('QA and Reviewer get FORBIDDEN_ROLE and nothing changes; an outsider gets NOT_MEMBER', async () => {
    const w = await world();
    for (const who of [w.qa, w.reviewer]) {
      expect((await archive(w, who).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
    }
    const stranger = await factory.user();
    expect((await archive(w, stranger).expect(403)).body.code).toBe('NOT_MEMBER');
    expect((await row(w)).status).toBe('draft');
  });

  it('a restored requirement keeps its title and can be edited with the expectedVersion it had before archiving', async () => {
    const w = await world();
    await archive(w).expect(200);
    await restore(w).expect(200);
    const res = await w.as(w.re).post(`/api/requirements/${w.requirement.id}/versions`).send(editBody).expect(201);
    expect(res.body.version.versionNumber).toBe(2);
    expect((await row(w)).title).toBe('Login lockout');
  });

  it('a restored title never clashes: creating the same title while archived is still 409 DUPLICATE_TITLE', async () => {
    const w = await world();
    await archive(w).expect(200);
    const res = await w.as(w.re).post(`/api/projects/${w.project.id}/requirements`).send({ title: 'login   LOCKOUT', statement: 's', criteria: [{ text: 'c' }] }).expect(409);
    expect(res.body.code).toBe('DUPLICATE_TITLE');
  });

  it('archiving leaves open flags open and resolvable, and linked test cases untouched', async () => {
    const w = await world({ status: 'active' });
    const { testCase, version } = await factory.testCase({ projectId: w.project.id, createdById: w.qa.id });
    await factory.requirementVersion({ requirementId: w.requirement.id, createdById: w.re.id, criteria: [{ code: 'AC-01', text: 'Locks after 3 failures' }] });
    await factory.link({ projectId: w.project.id, testCaseVersionId: version.id, requirementId: w.requirement.id, code: 'AC-01' });
    const flag = await factory.flag({ projectId: w.project.id, testCaseId: testCase.id, testCaseVersionId: version.id, requirementId: w.requirement.id });
    await archive(w).expect(200);
    expect((await prisma.impactFlag.findUniqueOrThrow({ where: { id: flag.id } })).status).toBe('open');
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: testCase.id } })).lifecycle).toBe('active');
    expect(await prisma.testLink.count()).toBe(1);
  });

  it('the requirement list status filter finds archived requirements, and archived ones keep appearing in the unfiltered list', async () => {
    const w = await world();
    await archive(w).expect(200);
    const archived = await w.as(w.owner).get(`/api/projects/${w.project.id}/requirements?status=archived`).expect(200);
    expect(archived.body.items.map((r: { id: string }) => r.id)).toEqual([w.requirement.id]);
    const all = await w.as(w.owner).get(`/api/projects/${w.project.id}/requirements`).expect(200);
    expect(all.body.total).toBe(1);
  });

  it('archive racing an edit: either the edit lands first and is kept, or it is refused as REQUIREMENT_ARCHIVED; never an edit on an archived row', async () => {
    for (let round = 0; round < 5; round++) {
      await truncateAll(pg);
      const w = await world({ status: 'active' });
      const [a, e] = await Promise.all([archive(w), w.as(w.re).post(`/api/requirements/${w.requirement.id}/versions`).send(editBody)]);
      expect(a.status).toBe(200);
      expect([201, 409]).toContain(e.status);
      if (e.status === 409) expect(e.body.code).toBe('REQUIREMENT_ARCHIVED');
      const r = await row(w);
      expect(r.status).toBe('archived');
      expect(await prisma.requirementVersion.count({ where: { requirementId: w.requirement.id } })).toBe(e.status === 201 ? 2 : 1);
    }
  });
});
