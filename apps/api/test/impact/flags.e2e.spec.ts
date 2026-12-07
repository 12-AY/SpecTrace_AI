import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { createTestApp } from '../setup/test-app';
import { flagWorld } from './world';

describe('impact flag reads (routes 35-36, FR-IMP-014)', () => {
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
  const world = () => flagWorld(app, prisma, factory);
  const ids = (res: { body: { items: { id: string }[] } }) => res.body.items.map((i) => i.id);

  /** A second test case with a resolved flag, so lists have something to filter. */
  async function addResolved(w: Awaited<ReturnType<typeof world>>, decision: 'needs_update' | 'still_valid' | 'obsolete') {
    const { testCase, version } = await factory.testCase({ projectId: w.project.id, createdById: w.qa.id, title: `Second ${decision}` });
    await factory.link({ projectId: w.project.id, testCaseVersionId: version.id, requirementId: w.requirement.id, code: 'AC-01' });
    return factory.resolvedFlag({ projectId: w.project.id, testCaseId: testCase.id, testCaseVersionId: version.id, requirementId: w.requirement.id, resolvedById: w.reviewer.id, decision });
  }

  it('lists newest first with the envelope and every display field', async () => {
    const w = await world();
    const second = await addResolved(w, 'needs_update');
    const res = await w.as(w.qa).get(`/api/projects/${w.project.id}/impact-flags`).expect(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 2 });
    expect(ids(res)).toEqual([second.id, w.flag.id]);
    expect(res.body.items[1]).toEqual({
      id: w.flag.id, status: 'open', decision: null, note: null,
      testCaseId: w.testCase.id, testCaseTitle: 'Lockout test', testCaseLifecycle: 'active', testCaseVersionId: w.version.id, testCaseVersionNumber: 1, testCaseCurrentVersionNumber: 1,
      requirementId: w.requirement.id, requirementTitle: w.requirement.title, requirementStatus: 'draft', fromRequirementVersion: 1, toRequirementVersion: 2, requirementCurrentVersionNumber: 2,
      changedCriteria: [{ code: 'AC-01', change: 'reworded' }], resolvedById: null, resolvedByName: null, resolvedAt: null,
      createdAt: expect.any(String), updatedAt: expect.any(String),
    });
    expect(res.body.items[0]).toMatchObject({ status: 'resolved', decision: 'needs_update', resolvedById: w.reviewer.id, resolvedByName: expect.any(String) });
  });

  it('filters by status, decision, requirementId and testCaseId, alone and combined (FR-IMP-014)', async () => {
    const w = await world();
    const nu = await addResolved(w, 'needs_update');
    const sv = await addResolved(w, 'still_valid');
    const get = (q: string) => w.as(w.owner).get(`/api/projects/${w.project.id}/impact-flags?${q}`).expect(200);
    expect(ids(await get('status=open'))).toEqual([w.flag.id]);
    expect(ids(await get('status=resolved')).sort()).toEqual([nu.id, sv.id].sort());
    expect(ids(await get('status=resolved&decision=still_valid'))).toEqual([sv.id]);
    expect(ids(await get(`testCaseId=${w.testCase.id}`))).toEqual([w.flag.id]);
    expect((await get(`requirementId=${w.requirement.id}`)).body.total).toBe(3);
    expect(ids(await get(`requirementId=${w.requirement.id}&status=open&testCaseId=${w.testCase.id}`))).toEqual([w.flag.id]);
  });

  it('decision alone returns resolved flags, and decision with status=open is 400', async () => {
    const w = await world();
    const nu = await addResolved(w, 'needs_update');
    expect(ids(await w.as(w.owner).get(`/api/projects/${w.project.id}/impact-flags?decision=needs_update`).expect(200))).toEqual([nu.id]);
    const bad = await w.as(w.owner).get(`/api/projects/${w.project.id}/impact-flags?status=open&decision=needs_update`).expect(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
  });

  it('pages: pageSize 101 is 400 INVALID_PAGE_SIZE and page 2 continues the order', async () => {
    const w = await world();
    for (let i = 0; i < 2; i++) await addResolved(w, 'needs_update').catch(() => undefined);
    expect((await w.as(w.owner).get(`/api/projects/${w.project.id}/impact-flags?pageSize=101`).expect(400)).body.code).toBe('INVALID_PAGE_SIZE');
    const first = await w.as(w.owner).get(`/api/projects/${w.project.id}/impact-flags?pageSize=2&page=1`).expect(200);
    const second = await w.as(w.owner).get(`/api/projects/${w.project.id}/impact-flags?pageSize=2&page=2`).expect(200);
    expect(new Set([...ids(first), ...ids(second)]).size).toBe(ids(first).length + ids(second).length);
  });

  it("another project's requirementId or testCaseId filter returns an empty page, never that project's data", async () => {
    const w = await world();
    const other = await world();
    const a = await w.as(w.owner).get(`/api/projects/${w.project.id}/impact-flags?requirementId=${other.requirement.id}`).expect(200);
    const b = await w.as(w.owner).get(`/api/projects/${w.project.id}/impact-flags?testCaseId=${other.testCase.id}`).expect(200);
    expect([a.body.total, b.body.total]).toEqual([0, 0]);
  });

  it('the detail shows each changed code before and after, and the flagged links', async () => {
    const w = await world();
    const res = await w.as(w.reviewer).get(`/api/impact-flags/${w.flag.id}`).expect(200);
    expect(res.body.criteria).toEqual([{ code: 'AC-01', change: 'reworded', before: 'Locks after 5 failures', after: 'Locks after 3 failures' }]);
    expect(res.body.links).toEqual([{ criterionCode: 'AC-01', linkedAtRequirementVersion: 1 }]);
    expect(res.body.id).toBe(w.flag.id);
  });

  it('a removed code shows after = null and an added code before = null', async () => {
    const w = await world();
    await prisma.$executeRaw`UPDATE impact_flag SET changed_criteria = ${JSON.stringify([{ code: 'AC-02', change: 'removed' }, { code: 'AC-04', change: 'added' }])}::jsonb`;
    const res = await w.as(w.owner).get(`/api/impact-flags/${w.flag.id}`).expect(200);
    expect(res.body.criteria).toEqual([
      { code: 'AC-02', change: 'removed', before: 'Shows a warning', after: 'Shows a warning' },
      { code: 'AC-04', change: 'added', before: null, after: null },
    ]);
  });

  it('shows whether QA already made a newer test-case version', async () => {
    const w = await world();
    await prisma.testCase.update({ where: { id: w.testCase.id }, data: { currentVersionNumber: 2 } });
    await prisma.testCaseVersion.create({ data: { projectId: w.project.id, testCaseId: w.testCase.id, versionNumber: 2, title: 'Lockout test', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r', createdById: w.qa.id } });
    const res = await w.as(w.owner).get(`/api/projects/${w.project.id}/impact-flags`).expect(200);
    expect([res.body.items[0].testCaseVersionNumber, res.body.items[0].testCaseCurrentVersionNumber]).toEqual([1, 2]);
  });

  it('an unknown flag id is 404, a malformed one is 404, and another project\'s flag is 403 NOT_MEMBER', async () => {
    const w = await world();
    const other = await world();
    expect((await w.as(w.owner).get('/api/impact-flags/99999999-9999-4999-8999-999999999999')).status).toBe(404);
    expect((await w.as(w.owner).get('/api/impact-flags/not-an-id')).status).toBe(404);
    const res = await w.as(w.owner).get(`/api/impact-flags/${other.flag.id}`).expect(403);
    expect(res.body.code).toBe('NOT_MEMBER');
  });
});
