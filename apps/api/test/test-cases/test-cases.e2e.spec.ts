import type { INestApplication } from '@nestjs/common';
import { PrismaClient, type ProjectRole } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api, raw } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

describe('test cases (routes 25-30)', () => {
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
    const roles: Record<string, ProjectRole> = { re: 'requirements_engineer', qa: 'qa_engineer', rev: 'reviewer' };
    for (const [name, role] of Object.entries(roles)) {
      people[name] = (await factory.user()).id;
      await factory.membership(project.id, people[name], [role]);
    }
    people.outsider = (await factory.user()).id;
    const req = await factory.requirement({ projectId: project.id, createdById: people.re, title: 'Login lockout', criteria: ['Five failures lock', 'Lock expires'] });
    return { project, people, req, as: (n: string) => cookieFor(app, people[n]) };
  }
  type World = Awaited<ReturnType<typeof world>>;
  const content = (over: Record<string, unknown> = {}) => ({
    title: 'Locked account message',
    preconditions: 'An account exists',
    steps: [{ action: 'Fail login 5 times', expected: 'Account locks' }],
    expectedResult: 'Lockout message shown',
    ...over,
  });
  const link = (w: World, code: string | null = 'AC-01') => ({ requirementId: w.req.requirement.id, criterionCode: code });
  const create = (w: World, who = 'qa', over: Record<string, unknown> = {}) =>
    api(app, w.as(who)).post(`/api/projects/${w.project.id}/test-cases`).send(content({ links: [link(w)], ...over }));
  const edit = (w: World, id: string, over: Record<string, unknown> = {}, who = 'qa') =>
    api(app, w.as(who)).post(`/api/test-cases/${id}/versions`).send({ expectedVersion: 1, ...content({ title: 'Edited' }), ...over });

  describe('POST create (26)', () => {
    it('creates a draft test case with version 1, links stamped with the current requirement version, and audit', async () => {
      const w = await world();
      await prisma.requirement.update({ where: { id: w.req.requirement.id }, data: { currentVersionNumber: 1 } });
      const res = await create(w).expect(201);
      expect(res.body).toMatchObject({ lifecycle: 'active', currentStatus: 'draft', currentVersionNumber: 1, stale: false });
      expect(res.body.currentVersion).toMatchObject({ versionNumber: 1, status: 'draft', source: 'manual', createdById: w.people.qa, preconditions: 'An account exists' });
      expect(res.body.currentVersion.links).toEqual([{ requirementId: w.req.requirement.id, requirementTitle: 'Login lockout', requirementStatus: 'draft', criterionCode: 'AC-01', linkedAtRequirementVersion: 1 }]);
      const mirror = await prisma.testCase.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(mirror).toMatchObject({ title: 'Locked account message', currentStatus: 'draft' });
      expect(await prisma.auditEvent.count({ where: { action: 'test_case.created' } })).toBe(1);
    });
    it('allows zero links, and whole-requirement links with a null code', async () => {
      const w = await world();
      expect((await create(w, 'qa', { title: 'No links', links: [] }).expect(201)).body.currentVersion.links).toEqual([]);
      const res = await create(w, 'qa', { title: 'Whole', links: [link(w, null)] }).expect(201);
      expect(res.body.currentVersion.links[0].criterionCode).toBeNull();
    });
    it('Owner and QA may create; RE and Reviewer get 403; outsiders 403 NOT_MEMBER', async () => {
      const w = await world();
      await create(w, 'owner').expect(201);
      await create(w, 'qa').expect(201);
      for (const who of ['re', 'rev']) expect((await create(w, who).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
      expect((await create(w, 'outsider').expect(403)).body.code).toBe('NOT_MEMBER');
    });
    it('rejects a requirement from another project as INVALID_LINK_TARGET (FR-X-005) and creates nothing', async () => {
      const w = await world();
      const other = await world();
      const res = await create(w, 'qa', { links: [{ requirementId: other.req.requirement.id, criterionCode: null }] }).expect(400);
      expect(res.body.code).toBe('INVALID_LINK_TARGET');
      expect(await prisma.testCase.count()).toBe(0);
    });
    it('rejects an unknown requirement id and a criterion code that does not exist', async () => {
      const w = await world();
      expect((await create(w, 'qa', { links: [{ requirementId: '99999999-9999-4999-8999-999999999999', criterionCode: null }] }).expect(400)).body.code).toBe('INVALID_LINK_TARGET');
      const res = await create(w, 'qa', { links: [link(w, 'AC-09')] }).expect(400);
      expect(res.body.code).toBe('INVALID_LINK_TARGET');
      expect(res.body.errors[0].path).toBe('links.0.criterionCode');
      expect(await prisma.testCase.count()).toBe(0);
    });
    it('rejects a new link to an archived requirement', async () => {
      const w = await world();
      await prisma.requirement.update({ where: { id: w.req.requirement.id }, data: { status: 'archived', statusBeforeArchive: 'draft', archivedAt: new Date() } });
      expect((await create(w).expect(409)).body.code).toBe('REQUIREMENT_ARCHIVED');
    });
    it.each([
      ['no steps', { steps: [] }],
      ['a blank title', { title: ' ' }],
      ['a blank expected result', { expectedResult: '' }],
      ['a duplicate link', { links: 'dup' }],
      ['a malformed code', { links: 'badcode' }],
    ] as [string, Record<string, unknown>][])('rejects %s with 400', async (_n, over) => {
      const w = await world();
      const o = over.links === 'dup' ? { links: [link(w), link(w)] } : over.links === 'badcode' ? { links: [link(w, 'AC1')] } : over;
      expect((await create(w, 'qa', o).expect(400)).body.code).toBe('VALIDATION_FAILED');
      expect(await prisma.testCase.count()).toBe(0);
    });
    it('is blocked in an archived project and needs the CSRF header', async () => {
      const w = await world({ archived: true });
      expect((await create(w, 'qa', { links: [] }).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
      await raw(app).post(`/api/projects/${w.project.id}/test-cases`).set('Cookie', w.as('qa')).send(content()).expect(403);
    });
  });

  describe('GET list, detail, versions, version (25, 27-29)', () => {
    it('lists newest first and filters by status, requirement, search and lifecycle', async () => {
      const w = await world();
      const a = (await create(w, 'qa', { title: 'Alpha case' }).expect(201)).body;
      await create(w, 'qa', { title: 'Beta case', links: [] }).expect(201);
      await prisma.testCase.update({ where: { id: a.id }, data: { updatedAt: new Date(Date.now() + 60_000) } });
      const c = w.as('rev');
      const url = `/api/projects/${w.project.id}/test-cases`;
      const all = await api(app, c).get(url).expect(200);
      expect(all.body.items.map((t: { title: string }) => t.title)).toEqual(['Alpha case', 'Beta case']);
      expect((await api(app, c).get(`${url}?requirementId=${w.req.requirement.id}`).expect(200)).body.items.map((t: { title: string }) => t.title)).toEqual(['Alpha case']);
      expect((await api(app, c).get(`${url}?search=BETA`).expect(200)).body.total).toBe(1);
      expect((await api(app, c).get(`${url}?search=%25`).expect(200)).body.total).toBe(0);
      expect((await api(app, c).get(`${url}?status=approved`).expect(200)).body.total).toBe(0);
      expect((await api(app, c).get(`${url}?status=draft&lifecycle=active`).expect(200)).body.total).toBe(2);
      expect((await api(app, c).get(`${url}?pageSize=101`).expect(400)).body.code).toBe('INVALID_PAGE_SIZE');
    });
    it('detail, versions and a version are readable by every member and hidden from other projects', async () => {
      const w = await world();
      const other = await world();
      const t = (await create(w).expect(201)).body;
      await edit(w, t.id).expect(201);
      for (const who of ['owner', 're', 'qa', 'rev']) await api(app, w.as(who)).get(`/api/test-cases/${t.id}`).expect(200);
      const versions = await api(app, w.as('rev')).get(`/api/test-cases/${t.id}/versions`).expect(200);
      expect(versions.body.items.map((v: { versionNumber: number }) => v.versionNumber)).toEqual([2, 1]);
      const v1 = await api(app, w.as('rev')).get(`/api/test-case-versions/${versions.body.items[1].id}`).expect(200);
      expect(v1.body.links).toHaveLength(1);
      expect((await api(app, other.as('owner')).get(`/api/test-cases/${t.id}`).expect(403)).body.code).toBe('NOT_MEMBER');
      expect((await api(app, other.as('owner')).get(`/api/test-case-versions/${versions.body.items[0].id}`).expect(403)).body.code).toBe('NOT_MEMBER');
      await api(app, w.as('rev')).get('/api/test-cases/nope').expect(404);
    });
  });

  describe('POST versions (30)', () => {
    it('saves version 2 as a draft, copies links when omitted, and keeps version 1 intact', async () => {
      const w = await world();
      const t = (await create(w).expect(201)).body;
      const res = await edit(w, t.id).expect(201);
      expect(res.body).toMatchObject({ versionNumber: 2, status: 'draft', title: 'Edited', source: 'manual' });
      expect(res.body.links).toEqual([{ requirementId: w.req.requirement.id, requirementTitle: 'Login lockout', requirementStatus: 'draft', criterionCode: 'AC-01', linkedAtRequirementVersion: 1 }]);
      expect(await prisma.testCase.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ currentVersionNumber: 2, title: 'Edited', currentStatus: 'draft' });
      expect((await prisma.testCaseVersion.findFirstOrThrow({ where: { testCaseId: t.id, versionNumber: 1 } })).title).toBe('Locked account message');
    });
    it('an edit after approval starts a new draft; the approved version stays approved', async () => {
      const w = await world();
      const t = (await create(w).expect(201)).body;
      const v1 = t.currentVersion.id;
      // The deferred review trigger checks at COMMIT, so review and status change share one transaction.
      await prisma.$transaction(async (tx) => {
        await tx.review.create({ data: { projectId: w.project.id, testCaseVersionId: v1, reviewerId: w.people.rev, decision: 'approved' } });
        await tx.testCaseVersion.update({ where: { id: v1 }, data: { status: 'approved' } });
      });
      await edit(w, t.id).expect(201);
      expect((await prisma.testCaseVersion.findUniqueOrThrow({ where: { id: v1 } })).status).toBe('approved');
      expect((await prisma.testCase.findUniqueOrThrow({ where: { id: t.id } })).currentStatus).toBe('draft');
    });
    it('an explicit links array replaces the copied set; an empty array clears it', async () => {
      const w = await world();
      const t = (await create(w).expect(201)).body;
      const res = await edit(w, t.id, { links: [link(w, 'AC-02')] }).expect(201);
      expect(res.body.links.map((l: { criterionCode: string }) => l.criterionCode)).toEqual(['AC-02']);
      const cleared = await edit(w, t.id, { expectedVersion: 2, links: [] }).expect(201);
      expect(cleared.body.links).toEqual([]);
    });
    it('copied links take the requirement\'s current version (stale-link rule)', async () => {
      const w = await world();
      const t = (await create(w).expect(201)).body;
      await prisma.requirement.update({ where: { id: w.req.requirement.id }, data: { currentVersionNumber: 2 } });
      await prisma.requirementVersion.create({ data: { projectId: w.project.id, requirementId: w.req.requirement.id, versionNumber: 2, title: 'Login lockout', statement: 'S2', createdById: w.people.re } });
      await prisma.acceptanceCriterion.create({ data: { requirementVersionId: (await prisma.requirementVersion.findFirstOrThrow({ where: { requirementId: w.req.requirement.id, versionNumber: 2 } })).id, number: 1, code: 'AC-01', text: 'Five failures lock', position: 1 } });
      const res = await edit(w, t.id).expect(201);
      expect(res.body.links[0].linkedAtRequirementVersion).toBe(2);
    });
    it('a copied code that no longer exists is 400 INVALID_LINK_TARGET naming the code, and nothing is saved', async () => {
      const w = await world();
      const t = (await create(w, 'qa', { links: [link(w, 'AC-02')] }).expect(201)).body;
      const v2 = await prisma.requirementVersion.create({ data: { projectId: w.project.id, requirementId: w.req.requirement.id, versionNumber: 2, title: 'Login lockout', statement: 'S2', createdById: w.people.re } });
      await prisma.acceptanceCriterion.create({ data: { requirementVersionId: v2.id, number: 1, code: 'AC-01', text: 'Five failures lock', position: 1 } });
      await prisma.requirement.update({ where: { id: w.req.requirement.id }, data: { currentVersionNumber: 2 } });
      const res = await edit(w, t.id).expect(400);
      expect(res.body.code).toBe('INVALID_LINK_TARGET');
      expect(JSON.stringify(res.body.errors)).toContain('AC-02');
      expect(await prisma.testCase.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ currentVersionNumber: 1 });
      expect(await prisma.testCaseVersion.count({ where: { testCaseId: t.id } })).toBe(1);
    });
    it('an existing link to an archived requirement is kept, but a new pair to it is refused', async () => {
      const w = await world();
      const t = (await create(w).expect(201)).body;
      await prisma.requirement.update({ where: { id: w.req.requirement.id }, data: { status: 'archived', statusBeforeArchive: 'draft', archivedAt: new Date() } });
      await edit(w, t.id).expect(201);
      expect((await edit(w, t.id, { expectedVersion: 2, links: [link(w, 'AC-01'), link(w, 'AC-02')] }).expect(409)).body.code).toBe('REQUIREMENT_ARCHIVED');
    });
    it('stale expectedVersion is 409 STALE_EDIT; archived test case is 409 TEST_CASE_ARCHIVED', async () => {
      const w = await world();
      const t = (await create(w).expect(201)).body;
      await edit(w, t.id).expect(201);
      expect((await edit(w, t.id).expect(409)).body.code).toBe('STALE_EDIT');
      await prisma.testCase.update({ where: { id: t.id }, data: { lifecycle: 'archived', archivedAt: new Date() } });
      expect((await edit(w, t.id, { expectedVersion: 2 }).expect(409)).body.code).toBe('TEST_CASE_ARCHIVED');
    });
    it('two parallel edits from the same version: one 201, one 409, versions stay contiguous', async () => {
      for (let round = 0; round < 5; round++) {
        await truncateAll(pg);
        const w = await world();
        const t = (await create(w).expect(201)).body;
        const results = await Promise.all([edit(w, t.id), edit(w, t.id, {}, 'owner')]);
        expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
        const nums = (await prisma.testCaseVersion.findMany({ where: { testCaseId: t.id }, orderBy: { versionNumber: 'asc' } })).map((v) => v.versionNumber);
        expect(nums).toEqual([1, 2]);
      }
    });
    it('only Owner and QA may edit; archived project is 409; bad bodies are 400', async () => {
      const w = await world();
      const t = (await create(w).expect(201)).body;
      for (const who of ['re', 'rev']) expect((await edit(w, t.id, {}, who).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
      expect((await edit(w, t.id, { steps: [] }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      expect((await edit(w, t.id, { expectedVersion: 0 }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      await prisma.project.update({ where: { id: w.project.id }, data: { status: 'archived', archivedAt: new Date() } });
      expect((await edit(w, t.id).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
    });
  });
});
