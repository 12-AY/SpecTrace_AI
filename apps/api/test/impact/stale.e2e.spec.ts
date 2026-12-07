import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { createTestApp } from '../setup/test-app';
import { flagWorld } from './world';

describe('stale predicates and list filters (P1-2f, FR-IMP-017, FR-REQ-014, FR-TC-008)', () => {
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

  it('hasStaleTests=true lists a requirement with an open flag on an active test case', async () => {
    const w = await world();
    const res = await w.as(w.owner).get(`/api/projects/${w.project.id}/requirements?hasStaleTests=true`).expect(200);
    expect(ids(res)).toEqual([w.requirement.id]);
    expect(res.body.items[0].hasStaleTests).toBe(true);
  });

  it('an open flag on an archived test case does not make hasStaleTests true (P1 plan C-5)', async () => {
    const w = await world();
    await factory.archiveTestCase(w.testCase.id);
    const stale = await w.as(w.owner).get(`/api/projects/${w.project.id}/requirements?hasStaleTests=true`).expect(200);
    expect(stale.body.items).toEqual([]);
    const all = await w.as(w.owner).get(`/api/projects/${w.project.id}/requirements`).expect(200);
    expect(all.body.items[0].hasStaleTests).toBe(false);
  });

  it('hasStaleTests=false is the complement', async () => {
    const w = await world();
    const { requirement: calm } = await factory.requirement({ projectId: w.project.id, createdById: w.re.id });
    const fresh = await w.as(w.owner).get(`/api/projects/${w.project.id}/requirements?hasStaleTests=false`).expect(200);
    expect(ids(fresh)).toEqual([calm.id]);
  });

  it('a test case whose old version holds the only open flag is still stale (FR-IMP-017, FR-TC-008)', async () => {
    const w = await world();
    await prisma.testCase.update({ where: { id: w.testCase.id }, data: { currentVersionNumber: 2 } });
    await prisma.testCaseVersion.create({ data: { projectId: w.project.id, testCaseId: w.testCase.id, versionNumber: 2, title: 'Lockout test', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r', createdById: w.qa.id } });
    const list = await w.as(w.qa).get(`/api/projects/${w.project.id}/test-cases?stale=true`).expect(200);
    expect(ids(list)).toEqual([w.testCase.id]);
    expect((await w.as(w.qa).get(`/api/test-cases/${w.testCase.id}`).expect(200)).body.stale).toBe(true);
    const clean = await w.as(w.qa).get(`/api/projects/${w.project.id}/test-cases?stale=false`).expect(200);
    expect(clean.body.items).toEqual([]);
  });

  it('route 20 stale means any open flag on the test case, and openFlagsForThisRequirement counts only this requirement\'s', async () => {
    const w = await world();
    const { requirement: other } = await factory.requirement({ projectId: w.project.id, createdById: w.re.id });
    await factory.requirementVersion({ requirementId: other.id, createdById: w.re.id, criteria: [{ code: 'AC-01', text: 'Changed' }] });
    await factory.link({ projectId: w.project.id, testCaseVersionId: w.version.id, requirementId: other.id, code: 'AC-01' });
    await factory.resolvedFlag({ projectId: w.project.id, testCaseId: w.testCase.id, testCaseVersionId: w.version.id, requirementId: other.id, resolvedById: w.reviewer.id });
    const mine = await w.as(w.owner).get(`/api/requirements/${w.requirement.id}/test-cases`).expect(200);
    expect(mine.body.items[0]).toMatchObject({ id: w.testCase.id, stale: true, openFlagsForThisRequirement: 1 });
    // The other requirement's flag is resolved, but the test case is still stale because of the open flag on the first.
    const theirs = await w.as(w.owner).get(`/api/requirements/${other.id}/test-cases`).expect(200);
    expect(theirs.body.items[0]).toMatchObject({ id: w.testCase.id, stale: true, openFlagsForThisRequirement: 0 });
  });

  it('resolving the last flag clears stale in all three places', async () => {
    const w = await world();
    const places = async () => [
      (await w.as(w.owner).get(`/api/projects/${w.project.id}/requirements?hasStaleTests=true`)).body.items.length,
      (await w.as(w.owner).get(`/api/projects/${w.project.id}/test-cases?stale=true`)).body.items.length,
      (await w.as(w.owner).get(`/api/requirements/${w.requirement.id}/test-cases`)).body.items[0].stale,
    ];
    expect(await places()).toEqual([1, 1, true]);
    await w.as(w.reviewer).post(`/api/impact-flags/${w.flag.id}/resolve`).send({ decision: 'still_valid', expectedToVersion: 2 }).expect(200);
    expect(await places()).toEqual([0, 0, false]);
  });
});
