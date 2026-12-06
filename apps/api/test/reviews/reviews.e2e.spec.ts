import type { INestApplication } from '@nestjs/common';
import { PrismaClient, type ProjectRole } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api, raw } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

describe('reviews (routes 33-34, PERM 6C)', () => {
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

  async function world(opts: { archived?: boolean } = {}) {
    const { project, ownerId } = await factory.project({ archived: opts.archived });
    const people: Record<string, string> = { owner: ownerId };
    const roles: Record<string, ProjectRole[]> = {
      re: ['requirements_engineer'],
      qa: ['qa_engineer'],
      rev: ['reviewer'],
      rev2: ['reviewer'],
      qarev: ['qa_engineer', 'reviewer'],
    };
    for (const [name, r] of Object.entries(roles)) {
      people[name] = (await factory.user()).id;
      await factory.membership(project.id, people[name], r);
    }
    const ownerRev = (await factory.user()).id;
    people.ownerRev = ownerRev;
    await factory.membership(project.id, ownerRev, ['owner', 'reviewer']);
    people.outsider = (await factory.user()).id;
    const tc = await factory.testCase({ projectId: project.id, createdById: people.qa });
    return { project, people, tc, as: (n: string) => cookieFor(app, people[n]) };
  }
  type World = Awaited<ReturnType<typeof world>>;
  const review = (w: World, who: string, versionId: string, body: Record<string, unknown> = { decision: 'approved' }) =>
    api(app, w.as(who)).post(`/api/test-case-versions/${versionId}/reviews`).send(body);
  const statusOf = async (id: string) => (await prisma.testCaseVersion.findUniqueOrThrow({ where: { id } })).status;

  it('1: a Reviewer approves the current draft: 201, version approved, one review, one audit event', async () => {
    const w = await world();
    const res = await review(w, 'rev', w.tc.version.id, { decision: 'approved', feedback: 'Looks good' }).expect(201);
    expect(res.body).toMatchObject({ versionStatus: 'approved', review: { decision: 'approved', feedback: 'Looks good', reviewerId: w.people.rev } });
    expect(await statusOf(w.tc.version.id)).toBe('approved');
    expect(await prisma.review.count()).toBe(1);
    expect(await prisma.auditEvent.count({ where: { action: 'test_case_version.reviewed' } })).toBe(1);
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: w.tc.testCase.id } })).currentStatus).toBe('approved');
  });

  it('2-4: rejecting needs non-blank feedback; a reject with feedback sets rejected', async () => {
    const w = await world();
    for (const body of [{ decision: 'rejected' }, { decision: 'rejected', feedback: '   ' }, { decision: 'maybe' }, {}]) {
      expect((await review(w, 'rev', w.tc.version.id, body).expect(400)).body.code).toBe('VALIDATION_FAILED');
    }
    expect(await statusOf(w.tc.version.id)).toBe('draft');
    const res = await review(w, 'rev', w.tc.version.id, { decision: 'rejected', feedback: 'Missing boundary step' }).expect(201);
    expect(res.body.versionStatus).toBe('rejected');
    expect(await statusOf(w.tc.version.id)).toBe('rejected');
  });

  it('5-6: only a Reviewer may review; Owner alone, RE, QA and outsiders cannot', async () => {
    const w = await world();
    for (const who of ['owner', 're', 'qa']) expect((await review(w, who, w.tc.version.id).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
    expect((await review(w, 'outsider', w.tc.version.id).expect(403)).body.code).toBe('NOT_MEMBER');
    expect(await statusOf(w.tc.version.id)).toBe('draft');
    expect(await prisma.review.count()).toBe(0);
  });

  it('7: reviewing the same version again is 409 ALREADY_REVIEWED, even by another reviewer', async () => {
    const w = await world();
    await review(w, 'rev', w.tc.version.id).expect(201);
    expect((await review(w, 'rev', w.tc.version.id).expect(409)).body.code).toBe('ALREADY_REVIEWED');
    expect((await review(w, 'rev2', w.tc.version.id, { decision: 'rejected', feedback: 'no' }).expect(409)).body.code).toBe('ALREADY_REVIEWED');
    expect(await prisma.review.count()).toBe(1);
  });

  it('8: approval does not carry to a later version', async () => {
    const w = await world();
    await review(w, 'rev', w.tc.version.id).expect(201);
    const v2 = (await api(app, w.as('qa')).post(`/api/test-cases/${w.tc.testCase.id}/versions`).send({
      expectedVersion: 1, title: 'v2', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r',
    }).expect(201)).body;
    expect(v2.status).toBe('draft');
    expect((await review(w, 'rev', w.tc.version.id).expect(409)).body.code).toBe('ALREADY_REVIEWED');
    expect(await statusOf(w.tc.version.id)).toBe('approved');
    expect(await statusOf(v2.id)).toBe('draft');
  });

  it('9: reviewing a draft that is no longer current is 409 NOT_CURRENT', async () => {
    const w = await world();
    await api(app, w.as('qa')).post(`/api/test-cases/${w.tc.testCase.id}/versions`).send({
      expectedVersion: 1, title: 'v2', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r',
    }).expect(201);
    expect((await review(w, 'rev', w.tc.version.id).expect(409)).body.code).toBe('NOT_CURRENT');
    expect(await statusOf(w.tc.version.id)).toBe('draft');
  });

  it('10: nobody reviews their own version, including an AI draft they requested (SELF_REVIEW)', async () => {
    const w = await world();
    const own = await factory.testCase({ projectId: w.project.id, createdById: w.people.qarev });
    expect((await review(w, 'qarev', own.version.id).expect(403)).body.code).toBe('SELF_REVIEW');
    // an AI draft authored by the system user but requested by qarev
    const req = await factory.requirement({ projectId: w.project.id, createdById: w.people.re });
    const job = await prisma.aiJob.create({
      data: {
        projectId: w.project.id, requirementId: req.requirement.id, targetRequirementVersionId: req.version.id,
        requestedById: w.people.qarev, type: 'generation', requestedCount: 1, status: 'completed', activeMarker: null,
      },
    });
    const ai = await factory.testCase({ projectId: w.project.id, createdById: w.people.qa });
    const aiVersion = await prisma.testCase.create({ data: { projectId: w.project.id, title: 'AI', createdById: w.people.qa } });
    const draft = await prisma.testCaseVersion.create({
      data: {
        projectId: w.project.id, testCaseId: aiVersion.id, versionNumber: 1, title: 'AI', steps: [{ action: 'a', expected: 'b' }],
        expectedResult: 'r', source: 'ai', aiJobId: job.id, createdById: w.people.qa,
      },
    });
    expect(ai).toBeDefined();
    expect((await review(w, 'qarev', draft.id).expect(403)).body.code).toBe('SELF_REVIEW');
    await review(w, 'rev', draft.id).expect(201);
  });

  it('self-review with no feedback on reject is 400 first (validation precedes service rules)', async () => {
    const w = await world();
    const own = await factory.testCase({ projectId: w.project.id, createdById: w.people.qarev });
    expect((await review(w, 'qarev', own.version.id, { decision: 'rejected' }).expect(400)).body.code).toBe('VALIDATION_FAILED');
  });

  it('11: Owner+Reviewer may review; QA+Reviewer may review other people\'s work', async () => {
    const w = await world();
    await review(w, 'ownerRev', w.tc.version.id).expect(201);
    const other = await factory.testCase({ projectId: w.project.id, createdById: w.people.qa });
    await review(w, 'qarev', other.version.id).expect(201);
  });

  it('12: losing the Reviewer role takes effect on the next request with the same cookie', async () => {
    const w = await world();
    const cookie = w.as('rev');
    await prisma.membership.update({ where: { projectId_userId: { projectId: w.project.id, userId: w.people.rev } }, data: { roles: ['qa_engineer'] } });
    const res = await api(app, cookie).post(`/api/test-case-versions/${w.tc.version.id}/reviews`).send({ decision: 'approved' }).expect(403);
    expect(res.body.code).toBe('FORBIDDEN_ROLE');
  });

  it('13: two reviewers at the same instant: one 201, one 409, one review row', async () => {
    for (let round = 0; round < 8; round++) {
      await truncateAll(pg);
      const w = await world();
      const results = await Promise.all([
        review(w, 'rev', w.tc.version.id),
        review(w, 'rev2', w.tc.version.id, { decision: 'rejected', feedback: 'no' }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(results.find((r) => r.status === 409)?.body.code).toBe('ALREADY_REVIEWED');
      expect(await prisma.review.count()).toBe(1);
      const winner = await prisma.review.findFirstOrThrow();
      expect(await statusOf(w.tc.version.id)).toBe(winner.decision);
    }
  });

  it('14: an archived test case cannot be reviewed', async () => {
    const w = await world();
    await prisma.testCase.update({ where: { id: w.tc.testCase.id }, data: { lifecycle: 'archived', archivedAt: new Date() } });
    expect((await review(w, 'rev', w.tc.version.id).expect(409)).body.code).toBe('TEST_CASE_ARCHIVED');
    expect(await statusOf(w.tc.version.id)).toBe('draft');
  });

  it('an archived project, an unknown or malformed id, and a missing CSRF header', async () => {
    const w = await world();
    await prisma.project.update({ where: { id: w.project.id }, data: { status: 'archived', archivedAt: new Date() } });
    expect((await review(w, 'rev', w.tc.version.id).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
    await review(w, 'rev', '99999999-9999-4999-8999-999999999999').expect(404);
    await review(w, 'rev', 'nope').expect(404);
    await raw(app).post(`/api/test-case-versions/${w.tc.version.id}/reviews`).set('Cookie', w.as('rev')).send({ decision: 'approved' }).expect(403);
  });

  it('a review in another project is invisible (IDOR)', async () => {
    const w = await world();
    const other = await world();
    expect((await review(other, 'rev', w.tc.version.id).expect(403)).body.code).toBe('NOT_MEMBER');
    expect(await prisma.review.count()).toBe(0);
  });

  it('16: after a rejection the author\'s new draft is reviewable', async () => {
    const w = await world();
    await review(w, 'rev', w.tc.version.id, { decision: 'rejected', feedback: 'fix it' }).expect(201);
    const v2 = (await api(app, w.as('qa')).post(`/api/test-cases/${w.tc.testCase.id}/versions`).send({
      expectedVersion: 1, title: 'fixed', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r',
    }).expect(201)).body;
    await review(w, 'rev', v2.id).expect(201);
    expect(await statusOf(v2.id)).toBe('approved');
  });

  describe('GET reviews (34)', () => {
    it('any member lists the review with the reviewer name; empty before review; outsiders refused', async () => {
      const w = await world();
      const url = `/api/test-case-versions/${w.tc.version.id}/reviews`;
      expect((await api(app, w.as('re')).get(url).expect(200)).body).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });
      await review(w, 'rev', w.tc.version.id, { decision: 'rejected', feedback: 'Add a step' }).expect(201);
      const res = await api(app, w.as('qa')).get(url).expect(200);
      expect(res.body.total).toBe(1);
      expect(res.body.items[0]).toMatchObject({ decision: 'rejected', feedback: 'Add a step', reviewerId: w.people.rev });
      expect(typeof res.body.items[0].reviewerName).toBe('string');
      expect((await api(app, w.as('outsider')).get(url).expect(403)).body.code).toBe('NOT_MEMBER');
    });
  });
});
