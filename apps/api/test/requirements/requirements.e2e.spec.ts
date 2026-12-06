import type { INestApplication } from '@nestjs/common';
import { PrismaClient, type ProjectRole } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api, raw } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

describe('requirements (routes 15-22)', () => {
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

  /** A project with a person per role, plus an outsider. */
  async function world(opts: { archived?: boolean } = {}) {
    const { project, ownerId } = await factory.project({ archived: opts.archived });
    const people: Record<string, string> = { owner: ownerId };
    const roles: Record<string, ProjectRole> = { re: 'requirements_engineer', qa: 'qa_engineer', rev: 'reviewer' };
    for (const [name, role] of Object.entries(roles)) {
      people[name] = (await factory.user()).id;
      await factory.membership(project.id, people[name], [role]);
    }
    people.outsider = (await factory.user()).id;
    return { project, as: (n: string) => cookieFor(app, people[n]), people };
  }
  const body = (over: Record<string, unknown> = {}) => ({ title: 'Login lockout', statement: 'Lock after failures.', criteria: [{ text: 'Five failures lock' }, { text: 'Lock expires' }], ...over });
  const create = (w: Awaited<ReturnType<typeof world>>, who = 're', over: Record<string, unknown> = {}) =>
    api(app, w.as(who)).post(`/api/projects/${w.project.id}/requirements`).send(body(over));

  describe('POST create (16)', () => {
    it('creates a draft with version 1 and server-assigned AC codes, and audits it', async () => {
      const w = await world();
      const res = await create(w).expect(201);
      expect(res.body).toMatchObject({ title: 'Login lockout', status: 'draft', currentVersionNumber: 1, linkedTestCount: 0 });
      expect(res.body.currentVersion.criteria).toEqual([
        { code: 'AC-01', text: 'Five failures lock', position: 1 },
        { code: 'AC-02', text: 'Lock expires', position: 2 },
      ]);
      const row = await prisma.requirement.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row).toMatchObject({ nextCriterionNumber: 3, titleKey: 'login lockout' });
      const event = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'requirement.created' } });
      expect(event.data).toEqual({ versionNumber: 1, codes: ['AC-01', 'AC-02'] });
    });
    it('Owner and Requirements Engineer may create; QA and Reviewer get 403', async () => {
      const w = await world();
      await create(w, 'owner', { title: 'A' }).expect(201);
      await create(w, 're', { title: 'B' }).expect(201);
      for (const who of ['qa', 'rev']) expect((await create(w, who, { title: 'C' }).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
      expect((await create(w, 'outsider').expect(403)).body.code).toBe('NOT_MEMBER');
      expect(await prisma.requirement.count()).toBe(2);
    });
    it('rejects a duplicate title (case and spacing insensitive) with 409 DUPLICATE_TITLE', async () => {
      const w = await world();
      await create(w).expect(201);
      const res = await create(w, 're', { title: '  LOGIN   lockout ' }).expect(409);
      expect(res.body.code).toBe('DUPLICATE_TITLE');
      expect(await prisma.requirement.count()).toBe(1);
    });
    it('the same title is fine in another project', async () => {
      const w1 = await world();
      const w2 = await world();
      await create(w1).expect(201);
      await create(w2).expect(201);
    });
    it('two parallel creates of the same title: one 201, one 409', async () => {
      const w = await world();
      const results = await Promise.all([create(w), create(w, 'owner')]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await prisma.requirement.count()).toBe(1);
    });
    it.each([
      ['no criteria', { criteria: [] }],
      ['a client-supplied code', { criteria: [{ code: 'AC-09', text: 'x' }] }],
      ['duplicate criterion texts', { criteria: [{ text: 'Same' }, { text: ' same ' }] }],
      ['a blank title', { title: '   ' }],
      ['31 criteria', { criteria: Array.from({ length: 31 }, (_, i) => ({ text: `c${i}` })) }],
    ])('rejects %s with 400 and creates nothing', async (_n, over) => {
      const w = await world();
      expect((await create(w, 're', over).expect(400)).body.code).toBe('VALIDATION_FAILED');
      expect(await prisma.requirement.count()).toBe(0);
    });
    it('is blocked in an archived project and needs the CSRF header', async () => {
      const w = await world({ archived: true });
      expect((await create(w).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
      await raw(app).post(`/api/projects/${w.project.id}/requirements`).set('Cookie', w.as('re')).send(body()).expect(403);
    });
  });

  describe('GET list (15)', () => {
    it('lists members\' project requirements newest first with criteria counts, and filters', async () => {
      const w = await world();
      const a = await create(w, 're', { title: 'Alpha login' }).expect(201);
      await create(w, 're', { title: 'Beta export', criteria: [{ text: 'one' }] }).expect(201);
      await api(app, w.as('re')).post(`/api/requirements/${a.body.id}/activate`).expect(200);
      const c = w.as('rev');
      const all = await api(app, c).get(`/api/projects/${w.project.id}/requirements`).expect(200);
      expect(all.body.total).toBe(2);
      expect(all.body.items.map((r: { title: string }) => r.title)).toEqual(['Alpha login', 'Beta export']);
      const byTitle = Object.fromEntries(all.body.items.map((r: { title: string; criteriaCount: number }) => [r.title, r.criteriaCount]));
      expect(byTitle).toEqual({ 'Alpha login': 2, 'Beta export': 1 });
      const active = await api(app, c).get(`/api/projects/${w.project.id}/requirements?status=active`).expect(200);
      expect(active.body.items.map((r: { title: string }) => r.title)).toEqual(['Alpha login']);
      const search = await api(app, c).get(`/api/projects/${w.project.id}/requirements?search=EXPORT`).expect(200);
      expect(search.body.items.map((r: { title: string }) => r.title)).toEqual(['Beta export']);
    });
    it('treats % and _ in search literally', async () => {
      const w = await world();
      await create(w, 're', { title: 'Plain title' }).expect(201);
      const res = await api(app, w.as('re')).get(`/api/projects/${w.project.id}/requirements?search=%25`).expect(200);
      expect(res.body.total).toBe(0);
    });
    it('paginates, caps pageSize, rejects a bad status, and hides other projects', async () => {
      const w = await world();
      const other = await world();
      for (let i = 0; i < 3; i++) await create(w, 're', { title: `R${i}` }).expect(201);
      await create(other, 're', { title: 'Other' }).expect(201);
      const c = w.as('re');
      const p2 = await api(app, c).get(`/api/projects/${w.project.id}/requirements?pageSize=2&page=2`).expect(200);
      expect(p2.body).toMatchObject({ page: 2, pageSize: 2, total: 3 });
      expect(p2.body.items).toHaveLength(1);
      expect((await api(app, c).get(`/api/projects/${w.project.id}/requirements?pageSize=101`).expect(400)).body.code).toBe('INVALID_PAGE_SIZE');
      await api(app, c).get(`/api/projects/${w.project.id}/requirements?status=bogus`).expect(400);
      expect((await api(app, w.as('outsider')).get(`/api/projects/${w.project.id}/requirements`).expect(403)).body.code).toBe('NOT_MEMBER');
    });
  });

  describe('GET detail, versions, version (17-19)', () => {
    it('returns the detail with current version, history and linked test count; outsiders are refused', async () => {
      const w = await world();
      const created = await create(w).expect(201);
      const id = created.body.id;
      for (const who of ['owner', 're', 'qa', 'rev']) await api(app, w.as(who)).get(`/api/requirements/${id}`).expect(200);
      expect((await api(app, w.as('outsider')).get(`/api/requirements/${id}`).expect(403)).body.code).toBe('NOT_MEMBER');
      await api(app, w.as('re')).get('/api/requirements/not-a-uuid').expect(404);
      await api(app, w.as('re')).get('/api/requirements/99999999-9999-4999-8999-999999999999').expect(404);
    });
    it('another project\'s requirement is invisible to a member of a different project (IDOR)', async () => {
      const w1 = await world();
      const w2 = await world();
      const r = await create(w1).expect(201);
      expect((await api(app, w2.as('owner')).get(`/api/requirements/${r.body.id}`).expect(403)).body.code).toBe('NOT_MEMBER');
      const v = r.body.currentVersion.id;
      expect((await api(app, w2.as('owner')).get(`/api/requirement-versions/${v}`).expect(403)).body.code).toBe('NOT_MEMBER');
    });
    it('lists versions newest first and fetches one with its criteria', async () => {
      const w = await world();
      const r = await create(w).expect(201);
      await api(app, w.as('re')).post(`/api/requirements/${r.body.id}/versions`).send({ expectedVersion: 1, title: 'Login lockout', statement: 'S2', criteria: [{ code: 'AC-01', text: 'Five failures lock' }] }).expect(201);
      const list = await api(app, w.as('qa')).get(`/api/requirements/${r.body.id}/versions`).expect(200);
      expect(list.body.items.map((v: { versionNumber: number }) => v.versionNumber)).toEqual([2, 1]);
      const one = await api(app, w.as('qa')).get(`/api/requirement-versions/${list.body.items[1].id}`).expect(200);
      expect(one.body.criteria.map((c: { code: string }) => c.code)).toEqual(['AC-01', 'AC-02']);
    });
  });

  describe('POST versions (21)', () => {
    const edit = (w: Awaited<ReturnType<typeof world>>, id: string, over: Record<string, unknown>, who = 're') =>
      api(app, w.as(who)).post(`/api/requirements/${id}/versions`).send({ expectedVersion: 1, title: 'Login lockout', statement: 'New statement', criteria: [{ code: 'AC-01', text: 'Five failures lock' }], ...over });

    it('keeps codes, rewords, removes and adds with fresh numbers that are never reused', async () => {
      const w = await world();
      const r = (await create(w, 're', { criteria: [{ text: 'a' }, { text: 'b' }, { text: 'c' }] }).expect(201)).body;
      const v2 = await edit(w, r.id, { criteria: [{ code: 'AC-01', text: 'a' }, { code: 'AC-02', text: 'b reworded' }, { text: 'd new' }], changeNote: 'drop c' }).expect(201);
      expect(v2.body).toMatchObject({ flaggedCount: 0, warnings: [] });
      expect(v2.body.version).toMatchObject({ versionNumber: 2, changeNote: 'drop c' });
      expect(v2.body.version.criteria.map((c: { code: string; text: string }) => [c.code, c.text])).toEqual([['AC-01', 'a'], ['AC-02', 'b reworded'], ['AC-04', 'd new']]);
      const v3 = await edit(w, r.id, { expectedVersion: 2, criteria: [{ code: 'AC-04', text: 'd new' }, { text: 'e' }] }).expect(201);
      expect(v3.body.version.criteria.map((c: { code: string }) => c.code)).toEqual(['AC-04', 'AC-05']);
      const detail = await api(app, w.as('re')).get(`/api/requirements/${r.id}`).expect(200);
      expect(detail.body).toMatchObject({ currentVersionNumber: 3 });
      expect(detail.body.history.map((h: { versionNumber: number }) => h.versionNumber)).toEqual([3, 2, 1]);
      const event = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'requirement.version_created' }, orderBy: { createdAt: 'asc' } });
      expect(event.data).toMatchObject({ from: 1, to: 2, criteriaChanges: { added: ['AC-04'], reworded: ['AC-02'], removed: ['AC-03'] } });
    });
    it('earlier versions stay unchanged (immutability)', async () => {
      const w = await world();
      const r = (await create(w).expect(201)).body;
      await edit(w, r.id, { criteria: [{ code: 'AC-01', text: 'changed' }] }).expect(201);
      const v1 = await api(app, w.as('re')).get(`/api/requirement-versions/${r.currentVersion.id}`).expect(200);
      expect(v1.body.criteria[0].text).toBe('Five failures lock');
    });
    it('stale expectedVersion is 409 STALE_EDIT and creates nothing', async () => {
      const w = await world();
      const r = (await create(w).expect(201)).body;
      await edit(w, r.id, {}).expect(201);
      const res = await edit(w, r.id, {}).expect(409);
      expect(res.body.code).toBe('STALE_EDIT');
      expect(await prisma.requirementVersion.count({ where: { requirementId: r.id } })).toBe(2);
    });
    it('two parallel edits from the same version: one 201, one 409, no counter drift', async () => {
      for (let round = 0; round < 5; round++) {
        await truncateAll(pg);
        const w = await world();
        const r = (await create(w).expect(201)).body;
        const results = await Promise.all([
          edit(w, r.id, { criteria: [{ text: 'x' }] }),
          edit(w, r.id, { criteria: [{ text: 'y' }] }, 'owner'),
        ]);
        expect(results.map((x) => x.status).sort()).toEqual([201, 409]);
        const row = await prisma.requirement.findUniqueOrThrow({ where: { id: r.id } });
        expect(row).toMatchObject({ currentVersionNumber: 2, nextCriterionNumber: 4 });
      }
    });
    it('an unknown code is 400 INVALID_REFERENCE and rolls the version bump back', async () => {
      const w = await world();
      const r = (await create(w).expect(201)).body;
      const res = await edit(w, r.id, { criteria: [{ code: 'AC-77', text: 'ghost' }] }).expect(400);
      expect(res.body.code).toBe('INVALID_REFERENCE');
      expect(await prisma.requirement.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ currentVersionNumber: 1, nextCriterionNumber: 3 });
    });
    it('renaming onto another requirement\'s title is 409 DUPLICATE_TITLE and changes nothing', async () => {
      const w = await world();
      await create(w, 're', { title: 'Taken' }).expect(201);
      const r = (await create(w, 're', { title: 'Mine' }).expect(201)).body;
      const res = await edit(w, r.id, { title: 'taken' }).expect(409);
      expect(res.body.code).toBe('DUPLICATE_TITLE');
      expect(await prisma.requirement.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ title: 'Mine', currentVersionNumber: 1 });
    });
    it('rejects an archived requirement, QA/Reviewer, an archived project and bad bodies', async () => {
      const w = await world();
      const r = (await create(w).expect(201)).body;
      expect((await edit(w, r.id, {}, 'qa').expect(403)).body.code).toBe('FORBIDDEN_ROLE');
      expect((await edit(w, r.id, { criteria: [] }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      expect((await edit(w, r.id, { expectedVersion: 0 }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      expect((await edit(w, r.id, { criteria: [{ code: 'AC-01', text: 'a' }, { code: 'AC-01', text: 'b' }] }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      await prisma.requirement.update({ where: { id: r.id }, data: { status: 'archived', statusBeforeArchive: 'draft', archivedAt: new Date() } });
      expect((await edit(w, r.id, {}).expect(409)).body.code).toBe('REQUIREMENT_ARCHIVED');
      await prisma.requirement.update({ where: { id: r.id }, data: { status: 'draft', statusBeforeArchive: null, archivedAt: null } });
      await prisma.project.update({ where: { id: w.project.id }, data: { status: 'archived', archivedAt: new Date() } });
      expect((await edit(w, r.id, {}).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
    });
  });

  describe('POST activate (22)', () => {
    it('moves draft to active once; a second call is 409 INVALID_TRANSITION; archived is 409 REQUIREMENT_ARCHIVED', async () => {
      const w = await world();
      const r = (await create(w).expect(201)).body;
      const res = await api(app, w.as('owner')).post(`/api/requirements/${r.id}/activate`).expect(200);
      expect(res.body.status).toBe('active');
      expect((await api(app, w.as('owner')).post(`/api/requirements/${r.id}/activate`).expect(409)).body.code).toBe('INVALID_TRANSITION');
      expect(await prisma.auditEvent.count({ where: { action: 'requirement.activated' } })).toBe(1);
      await prisma.requirement.update({ where: { id: r.id }, data: { status: 'archived', statusBeforeArchive: 'active', archivedAt: new Date() } });
      expect((await api(app, w.as('owner')).post(`/api/requirements/${r.id}/activate`).expect(409)).body.code).toBe('REQUIREMENT_ARCHIVED');
    });
    it('only Owner and Requirements Engineer may activate', async () => {
      const w = await world();
      const r = (await create(w).expect(201)).body;
      for (const who of ['qa', 'rev']) expect((await api(app, w.as(who)).post(`/api/requirements/${r.id}/activate`).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
      await api(app, w.as('re')).post(`/api/requirements/${r.id}/activate`).expect(200);
    });
  });

  describe('GET test-cases (20)', () => {
    it('lists test cases whose current version links the requirement, with their criterion codes', async () => {
      const w = await world();
      const r = (await create(w).expect(201)).body;
      const qa = w.people.qa;
      const { version } = await factory.testCase({ projectId: w.project.id, createdById: qa, title: 'Linked case' });
      await prisma.testLink.create({ data: { projectId: w.project.id, testCaseVersionId: version.id, requirementId: r.id, criterionCode: 'AC-01', linkedAtRequirementVersion: 1 } });
      await factory.testCase({ projectId: w.project.id, createdById: qa, title: 'Unlinked case' });
      const res = await api(app, w.as('rev')).get(`/api/requirements/${r.id}/test-cases`).expect(200);
      expect(res.body.total).toBe(1);
      expect(res.body.items[0]).toMatchObject({ title: 'Linked case', currentStatus: 'draft', lifecycle: 'active', stale: false, links: [{ criterionCode: 'AC-01', linkedAtRequirementVersion: 1 }] });
      const detail = await api(app, w.as('rev')).get(`/api/requirements/${r.id}`).expect(200);
      expect(detail.body.linkedTestCount).toBe(1);
    });
  });
});
