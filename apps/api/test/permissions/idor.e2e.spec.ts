import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

/** PERM section 6B: object-level access. Project A belongs to `alice`; project B to `bob`; `both` is in each with different roles. */
describe('object-level access / IDOR (PERM 6B, FR-X-003, FR-X-004, FR-X-005)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let factory: Factory;
  let pg: Awaited<ReturnType<typeof connect>>;
  let a: { project: string; requirement: string; requirementVersion: string; testCase: string; testCaseVersion: string; flag: string };
  let b: typeof a;
  const u: Record<string, string> = {};
  const as = (name: string) => cookieFor(app, u[name]);

  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    factory = new Factory(prisma);
    app = await createTestApp();
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); await pg.end(); });

  async function build(ownerId: string, authorId: string) {
    const { project } = await factory.project({ ownerId });
    const { requirement, version } = await factory.requirement({ projectId: project.id, createdById: ownerId, title: 'Shared title', criteria: ['One', 'Two'] });
    const { testCase, version: tv } = await factory.testCase({ projectId: project.id, createdById: authorId, title: 'Shared case' });
    // An open flag, so the flag routes have something to protect.
    await factory.requirementVersion({ requirementId: requirement.id, createdById: ownerId, criteria: [{ code: 'AC-01', text: 'One!' }, { code: 'AC-02', text: 'Two' }] });
    await factory.link({ projectId: project.id, testCaseVersionId: tv.id, requirementId: requirement.id, code: 'AC-01' });
    const flag = await factory.flag({ projectId: project.id, testCaseId: testCase.id, testCaseVersionId: tv.id, requirementId: requirement.id });
    return { project: project.id, requirement: requirement.id, requirementVersion: version.id, testCase: testCase.id, testCaseVersion: tv.id, flag: flag.id };
  }

  beforeEach(async () => {
    await truncateAll(pg);
    for (const n of ['alice', 'bob', 'both', 'stranger']) u[n] = (await factory.user({ email: `${n}@example.test` })).id;
    a = await build(u.alice, u.alice);
    b = await build(u.bob, u.bob);
    // `both` can only review in A, and can only read as a Requirements Engineer in B.
    await factory.membership(a.project, u.both, ['reviewer']);
    await factory.membership(b.project, u.both, ['requirements_engineer']);
  });

  const byId = (p: typeof a) => [
    ['GET', `/api/projects/${p.project}`],
    ['GET', `/api/projects/${p.project}/members`],
    ['GET', `/api/projects/${p.project}/requirements`],
    ['GET', `/api/projects/${p.project}/test-cases`],
    ['GET', `/api/requirements/${p.requirement}`],
    ['GET', `/api/requirements/${p.requirement}/versions`],
    ['GET', `/api/requirements/${p.requirement}/test-cases`],
    ['GET', `/api/requirement-versions/${p.requirementVersion}`],
    ['GET', `/api/test-cases/${p.testCase}`],
    ['GET', `/api/test-cases/${p.testCase}/versions`],
    ['GET', `/api/test-case-versions/${p.testCaseVersion}`],
    ['GET', `/api/test-case-versions/${p.testCaseVersion}/reviews`],
    ['GET', `/api/projects/${p.project}/impact-flags`],
    ['GET', `/api/impact-flags/${p.flag}`],
  ] as const;

  it('a stranger holding real ids from project A gets 403 NOT_MEMBER on every by-id and project route, and sees none of A', async () => {
    for (const [, url] of byId(a)) {
      const res = await api(app, as('stranger')).get(url);
      expect([url, res.status, res.body.code]).toEqual([url, 403, 'NOT_MEMBER']);
      expect(JSON.stringify(res.body)).not.toContain('Shared');
    }
  });

  it('a member of B using ids from A is treated as a stranger to A', async () => {
    for (const [, url] of byId(a)) {
      const res = await api(app, as('bob')).get(url);
      expect([url, res.status, res.body.code]).toEqual([url, 403, 'NOT_MEMBER']);
    }
  });

  describe('AI jobs', () => {
    const jobIn = (p: typeof a, requestedById: string) =>
      factory.aiJob({ projectId: p.project, requirementId: p.requirement, targetRequirementVersionId: p.requirementVersion, requestedById, status: 'completed' });

    it("a stranger holding A's job id or project id gets 403 NOT_MEMBER and no job data", async () => {
      const job = await jobIn(a, u.alice);
      for (const url of [`/api/ai-jobs/${job.id}`, `/api/projects/${a.project}/ai-jobs`]) {
        for (const who of ['stranger', 'bob']) {
          const res = await api(app, as(who)).get(url);
          expect([url, res.status, res.body.code]).toEqual([url, 403, 'NOT_MEMBER']);
          expect(JSON.stringify(res.body)).not.toContain('Shared');
        }
      }
    });

    it("a member of B requesting analysis or generation on A's requirement version gets 403 and writes no job", async () => {
      const bob = api(app, as('bob'));
      expect((await bob.post(`/api/requirement-versions/${a.requirementVersion}/analysis-jobs`)).status).toBe(403);
      expect((await bob.post(`/api/requirement-versions/${a.requirementVersion}/generation-jobs`).send({ count: 1 })).status).toBe(403);
      expect(await prisma.aiJob.count()).toBe(0);
    });

    it("A's job list filtered by B's requirementId is empty", async () => {
      await jobIn(b, u.bob);
      const res = await api(app, as('alice')).get(`/api/projects/${a.project}/ai-jobs?requirementId=${b.requirement}`).expect(200);
      expect(res.body).toMatchObject({ items: [], total: 0 });
    });

    it('an unknown or malformed job id is 404', async () => {
      for (const id of ['00000000-0000-4000-8000-000000000000', 'not-a-uuid']) {
        expect((await api(app, as('alice')).get(`/api/ai-jobs/${id}`)).status).toBe(404);
        expect((await api(app, as('stranger')).get(`/api/ai-jobs/${id}`)).status).toBe(404);
      }
    });
  });

  it('writes by ids from another project are refused and change nothing', async () => {
    const before = await prisma.$transaction([prisma.requirementVersion.count(), prisma.testCaseVersion.count(), prisma.review.count(), prisma.membership.count()]);
    const bob = api(app, as('bob'));
    expect((await bob.post(`/api/requirements/${a.requirement}/versions`).send({ expectedVersion: 1, title: 'x', statement: 'y', criteria: [{ code: 'AC-01', text: 'z' }] })).status).toBe(403);
    expect((await bob.post(`/api/test-cases/${a.testCase}/versions`).send({ expectedVersion: 1, title: 'x', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r' })).status).toBe(403);
    expect((await bob.post(`/api/test-case-versions/${a.testCaseVersion}/reviews`).send({ decision: 'approved' })).status).toBe(403);
    expect((await bob.post(`/api/projects/${a.project}/members`).send({ email: 'stranger@example.test', roles: ['owner'] })).status).toBe(403);
    expect((await bob.patch(`/api/projects/${a.project}`).send({ name: 'Hijacked' })).status).toBe(403);
    expect((await bob.post(`/api/impact-flags/${a.flag}/resolve`).send({ decision: 'obsolete', note: 'x', expectedToVersion: 2 })).status).toBe(403);
    expect((await bob.post(`/api/projects/${a.project}/archive`)).status).toBe(403);
    expect((await bob.post(`/api/requirements/${a.requirement}/archive`)).status).toBe(403);
    expect((await bob.post(`/api/test-cases/${a.testCase}/archive`)).status).toBe(403);
    expect(await prisma.$transaction([prisma.requirementVersion.count(), prisma.testCaseVersion.count(), prisma.review.count(), prisma.membership.count()])).toEqual(before);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: a.project } })).name).not.toBe('Hijacked');
    const untouched = await prisma.project.findUniqueOrThrow({ where: { id: a.project } });
    expect(untouched.status).toBe('active');
    expect((await prisma.impactFlag.findUniqueOrThrow({ where: { id: a.flag } })).status).toBe('open');
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: a.testCase } })).lifecycle).toBe('active');
    expect((await prisma.requirement.findUniqueOrThrow({ where: { id: a.requirement } })).status).toBe('draft');
  });

  it('a role held in one project gives nothing in another (roles are per project)', async () => {
    // `both` is a Reviewer in A but only a Requirements Engineer in B.
    const inA = await api(app, as('both')).post(`/api/test-case-versions/${a.testCaseVersion}/reviews`).send({ decision: 'approved' });
    expect(inA.status).toBe(201);
    const inB = await api(app, as('both')).post(`/api/test-case-versions/${b.testCaseVersion}/reviews`).send({ decision: 'approved' });
    expect([inB.status, inB.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
    expect((await prisma.testCaseVersion.findUniqueOrThrow({ where: { id: b.testCaseVersion } })).status).toBe('draft');
  });

  it('a Reviewer in project A cannot resolve a flag of project B, and a role in A is not a role in B', async () => {
    const inA = await api(app, as('both')).post(`/api/impact-flags/${a.flag}/resolve`).send({ decision: 'still_valid', expectedToVersion: 2 });
    expect(inA.status).toBe(200);
    const inB = await api(app, as('both')).post(`/api/impact-flags/${b.flag}/resolve`).send({ decision: 'still_valid', expectedToVersion: 2 });
    expect([inB.status, inB.body.code]).toEqual([403, 'FORBIDDEN_ROLE']);
    expect((await prisma.impactFlag.findUniqueOrThrow({ where: { id: b.flag } })).status).toBe('open');
  });

  it('flag lists are scoped by the project in the path: a flag of project B never appears in the list of project A, even when filtered by its ids', async () => {
    const own = await api(app, as('both')).get(`/api/projects/${a.project}/impact-flags`).expect(200);
    expect(own.body.items.map((f: { id: string }) => f.id)).toEqual([a.flag]);
    const crossed = await api(app, as('both')).get(`/api/projects/${a.project}/impact-flags?requirementId=${b.requirement}&testCaseId=${b.testCase}`).expect(200);
    expect(crossed.body.items).toEqual([]);
  });

  it('lists are scoped by the project in the path, not by what the caller can see elsewhere', async () => {
    const reqA = await api(app, as('both')).get(`/api/projects/${a.project}/requirements`).expect(200);
    const reqB = await api(app, as('both')).get(`/api/projects/${b.project}/requirements`).expect(200);
    expect(reqA.body.items.map((r: { id: string }) => r.id)).toEqual([a.requirement]);
    expect(reqB.body.items.map((r: { id: string }) => r.id)).toEqual([b.requirement]);
    const tcA = await api(app, as('both')).get(`/api/projects/${a.project}/test-cases`).expect(200);
    expect(tcA.body.items.map((t: { id: string }) => t.id)).toEqual([a.testCase]);
    // The same title in both projects is allowed and never leaks across.
    expect(reqA.body.total).toBe(1);
  });

  it('the requirementId filter cannot be used to read another project\'s test cases', async () => {
    const res = await api(app, as('both')).get(`/api/projects/${a.project}/test-cases?requirementId=${b.requirement}`).expect(200);
    expect(res.body.items).toEqual([]);
  });

  it('a member list never exposes users of other projects, and projects lists only own projects', async () => {
    const members = await api(app, as('alice')).get(`/api/projects/${a.project}/members`).expect(200);
    expect(members.body.items.map((m: { userId: string }) => m.userId).sort()).toEqual([u.alice, u.both].sort());
    const mine = await api(app, as('both')).get('/api/projects').expect(200);
    expect(mine.body.items.map((p: { id: string }) => p.id).sort()).toEqual([a.project, b.project].sort());
    const none = await api(app, as('stranger')).get('/api/projects').expect(200);
    expect(none.body.items).toEqual([]);
  });

  describe('link targets (FR-X-005)', () => {
    const body = (requirementId: string, criterionCode: string | null = null) => ({
      title: 'Linked case', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r', links: [{ requirementId, criterionCode }],
    });

    it('creating a test case that links to a requirement of another project is 400 INVALID_LINK_TARGET and writes nothing', async () => {
      const before = await prisma.$transaction([prisma.testCase.count(), prisma.testCaseVersion.count(), prisma.testLink.count(), prisma.auditEvent.count()]);
      const res = await api(app, as('alice')).post(`/api/projects/${a.project}/test-cases`).send(body(b.requirement)).expect(400);
      expect(res.body.code).toBe('INVALID_LINK_TARGET');
      expect(await prisma.$transaction([prisma.testCase.count(), prisma.testCaseVersion.count(), prisma.testLink.count(), prisma.auditEvent.count()])).toEqual(before);
    });

    it('so is editing a test case to add one, and the error does not reveal whether the requirement exists', async () => {
      const edit = { expectedVersion: 1, title: 'x', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r' };
      const other = await api(app, as('alice')).post(`/api/test-cases/${a.testCase}/versions`).send({ ...edit, links: [{ requirementId: b.requirement, criterionCode: null }] }).expect(400);
      const missing = await api(app, as('alice')).post(`/api/test-cases/${a.testCase}/versions`).send({ ...edit, links: [{ requirementId: '99999999-9999-4999-8999-999999999999', criterionCode: null }] }).expect(400);
      expect(other.body.code).toBe('INVALID_LINK_TARGET');
      expect(other.body).toEqual(missing.body);
      expect(await prisma.testCaseVersion.count({ where: { testCaseId: a.testCase } })).toBe(1);
    });

    it('a link to a criterion code that the requirement does not have is rejected', async () => {
      const res = await api(app, as('alice')).post(`/api/projects/${a.project}/test-cases`).send(body(a.requirement, 'AC-99')).expect(400);
      expect(res.body.code).toBe('INVALID_LINK_TARGET');
    });
  });

  describe('ids', () => {
    const KINDS = ['projects', 'requirements', 'requirement-versions', 'test-cases', 'test-case-versions'];
    it.each(['abc', '123', '00000000-0000-4000-8000-00000000000', "1' OR '1'='1", '%00', '../etc/passwd'])('malformed id %j is 404 on every by-id route, never 500', async (bad) => {
      for (const kind of KINDS) {
        const res = await api(app, as('alice')).get(`/api/${kind}/${encodeURIComponent(bad)}`);
        expect([kind, res.status, res.body.code]).toEqual([kind, 404, 'NOT_FOUND']);
      }
    });

    it('an unknown but well-formed id is 404 for a member and for a stranger alike (no existence oracle for unknown ids)', async () => {
      const unknown = '99999999-9999-4999-8999-999999999999';
      for (const kind of KINDS) {
        for (const who of ['alice', 'stranger']) {
          const res = await api(app, as(who)).get(`/api/${kind}/${unknown}`);
          expect([kind, who, res.status, res.body.code]).toEqual([kind, who, 404, 'NOT_FOUND']);
        }
      }
    });

    it('the error for another project\'s resource carries no data from it', async () => {
      const res = await api(app, as('stranger')).get(`/api/requirements/${a.requirement}`).expect(403);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain(a.project);
      expect(text).not.toContain('Shared title');
    });
  });

  describe('sessions', () => {
    it('a cookie for a deleted user is a 401, not a 500 and not someone else\'s data', async () => {
      const ghost = (await factory.user()).id;
      const cookie = cookieFor(app, ghost);
      await prisma.user.delete({ where: { id: ghost } });
      expect((await api(app, cookie).get('/api/auth/me')).status).toBe(401);
    });

    it('a tampered session cookie is a 401', async () => {
      const good = cookieFor(app, u.alice);
      const tampered = good.slice(0, -2) + (good.endsWith('aa') ? 'bb' : 'aa');
      expect((await api(app, tampered).get(`/api/projects/${a.project}`)).status).toBe(401);
    });
  });
});
