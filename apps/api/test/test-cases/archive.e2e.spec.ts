import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

describe('test-case archive and restore (routes 31-32, FR-TC-015/016)', () => {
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

  async function world(opts: { archivedProject?: boolean } = {}) {
    const owner = await factory.user();
    const qa = await factory.user();
    const reviewer = await factory.user();
    const { project } = await factory.project({ ownerId: owner.id });
    await factory.membership(project.id, qa.id, ['qa_engineer']);
    await factory.membership(project.id, reviewer.id, ['reviewer']);
    const { requirement } = await factory.requirement({ projectId: project.id, createdById: owner.id, criteria: ['One'] });
    const { testCase, version } = await factory.testCase({ projectId: project.id, createdById: qa.id });
    if (opts.archivedProject) await factory.archiveProject(project.id);
    const as = (u: { id: string }) => api(app, cookieFor(app, u.id));
    return { owner, qa, reviewer, project, requirement, testCase, version, as };
  }
  const archive = (w: Awaited<ReturnType<typeof world>>, who = w.qa) => w.as(who).post(`/api/test-cases/${w.testCase.id}/archive`);
  const restore = (w: Awaited<ReturnType<typeof world>>, who = w.qa) => w.as(who).post(`/api/test-cases/${w.testCase.id}/restore`);
  const events = (action: string) => prisma.auditEvent.findMany({ where: { action } });

  it('archive sets the lifecycle and archived_at, writes test_case.archived and returns 200 with the detail', async () => {
    const w = await world();
    const res = await archive(w).expect(200);
    expect(res.body).toMatchObject({ id: w.testCase.id, lifecycle: 'archived', currentVersionNumber: 1 });
    expect(res.body.archivedAt).not.toBeNull();
    const row = await prisma.testCase.findUniqueOrThrow({ where: { id: w.testCase.id } });
    expect([row.lifecycle, row.archivedAt === null]).toEqual(['archived', false]);
    const [event] = await events('test_case.archived');
    expect(event).toMatchObject({ actorId: w.qa.id, entityType: 'test_case', entityId: w.testCase.id, data: { via: 'route' } });
  });

  it('archiving an archived test case is 409 ALREADY_ARCHIVED and writes nothing more', async () => {
    const w = await world();
    await archive(w).expect(200);
    const before = await prisma.auditEvent.count();
    const res = await archive(w).expect(409);
    expect(res.body.code).toBe('ALREADY_ARCHIVED');
    expect(await prisma.auditEvent.count()).toBe(before);
  });

  it('restore returns the test case to active, clears archived_at and writes test_case.restored', async () => {
    const w = await world();
    await archive(w).expect(200);
    const res = await restore(w, w.owner).expect(200);
    expect(res.body).toMatchObject({ lifecycle: 'active', archivedAt: null });
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: w.testCase.id } })).archivedAt).toBeNull();
    expect(await events('test_case.restored')).toHaveLength(1);
  });

  it('restoring an active test case is 409 NOT_ARCHIVED', async () => {
    const w = await world();
    const res = await restore(w).expect(409);
    expect(res.body.code).toBe('NOT_ARCHIVED');
    expect(await events('test_case.restored')).toHaveLength(0);
  });

  it('an unknown test case is 404, and another project\'s test case is 403 NOT_MEMBER', async () => {
    const w = await world();
    const unknown = '99999999-9999-4999-8999-999999999999';
    expect((await w.as(w.qa).post(`/api/test-cases/${unknown}/archive`)).status).toBe(404);
    const stranger = await factory.user();
    const res = await w.as(stranger).post(`/api/test-cases/${w.testCase.id}/archive`).expect(403);
    expect(res.body.code).toBe('NOT_MEMBER');
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: w.testCase.id } })).lifecycle).toBe('active');
  });

  it('archive and restore in an archived project are 409 PROJECT_ARCHIVED', async () => {
    const w = await world({ archivedProject: true });
    expect((await archive(w).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
    expect((await restore(w).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
  });

  it('only Owner and QA may archive or restore; RE and Reviewer get FORBIDDEN_ROLE', async () => {
    const w = await world();
    const re = await factory.user();
    await factory.membership(w.project.id, re.id, ['requirements_engineer']);
    for (const who of [re, w.reviewer]) {
      expect((await archive(w, who).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
      expect((await restore(w, who).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
    }
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: w.testCase.id } })).lifecycle).toBe('active');
  });

  it('editing an archived test case is 409 TEST_CASE_ARCHIVED (FR-TC-015)', async () => {
    const w = await world();
    await archive(w).expect(200);
    const res = await w.as(w.qa).post(`/api/test-cases/${w.testCase.id}/versions`).send({
      expectedVersion: 1, title: 'x', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r',
    }).expect(409);
    expect(res.body.code).toBe('TEST_CASE_ARCHIVED');
    expect(await prisma.testCaseVersion.count({ where: { testCaseId: w.testCase.id } })).toBe(1);
  });

  it('reviewing the draft of an archived test case is 409 TEST_CASE_ARCHIVED, after the other review checks (FR-REV-010)', async () => {
    const w = await world();
    await archive(w).expect(200);
    const res = await w.as(w.reviewer).post(`/api/test-case-versions/${w.version.id}/reviews`).send({ decision: 'approved' }).expect(409);
    expect(res.body.code).toBe('TEST_CASE_ARCHIVED');
    expect(await prisma.review.count()).toBe(0);
    // A QA+Reviewer who wrote it still gets SELF_REVIEW first.
    await prisma.membership.update({ where: { projectId_userId: { projectId: w.project.id, userId: w.qa.id } }, data: { roles: ['qa_engineer', 'reviewer'] } });
    expect((await w.as(w.qa).post(`/api/test-case-versions/${w.version.id}/reviews`).send({ decision: 'approved' }).expect(403)).body.code).toBe('SELF_REVIEW');
  });

  it('archiving keeps versions, links, reviews and open flags unchanged', async () => {
    const w = await world();
    await factory.requirementVersion({ requirementId: w.requirement.id, createdById: w.owner.id, criteria: [{ code: 'AC-01', text: 'One, reworded' }] });
    await factory.link({ projectId: w.project.id, testCaseVersionId: w.version.id, requirementId: w.requirement.id, code: 'AC-01' });
    await factory.approve(w.version.id, w.reviewer.id);
    const flag = await factory.flag({ projectId: w.project.id, testCaseId: w.testCase.id, testCaseVersionId: w.version.id, requirementId: w.requirement.id });
    const before = await prisma.$transaction([prisma.testCaseVersion.count(), prisma.testLink.count(), prisma.review.count(), prisma.impactFlag.findMany()]);
    await archive(w).expect(200);
    const after = await prisma.$transaction([prisma.testCaseVersion.count(), prisma.testLink.count(), prisma.review.count(), prisma.impactFlag.findMany()]);
    expect(after).toEqual(before);
    expect(after[3][0]).toMatchObject({ id: flag.id, status: 'open' });
    expect((await prisma.testCaseVersion.findUniqueOrThrow({ where: { id: w.version.id } })).status).toBe('approved');
  });

  it('the list lifecycle filter returns only archived or only active rows (FR-TC-007)', async () => {
    const w = await world();
    const other = await factory.testCase({ projectId: w.project.id, createdById: w.qa.id, title: 'Second case' });
    await archive(w).expect(200);
    const archived = await w.as(w.owner).get(`/api/projects/${w.project.id}/test-cases?lifecycle=archived`).expect(200);
    const active = await w.as(w.owner).get(`/api/projects/${w.project.id}/test-cases?lifecycle=active`).expect(200);
    expect(archived.body.items.map((t: { id: string }) => t.id)).toEqual([w.testCase.id]);
    expect(active.body.items.map((t: { id: string }) => t.id)).toEqual([other.testCase.id]);
  });

  it('archive racing restore leaves exactly one consistent state', async () => {
    const w = await world();
    await archive(w).expect(200);
    const results = await Promise.all([restore(w), restore(w, w.owner)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: w.testCase.id } })).lifecycle).toBe('active');
    expect(await events('test_case.restored')).toHaveLength(1);
  });
});
