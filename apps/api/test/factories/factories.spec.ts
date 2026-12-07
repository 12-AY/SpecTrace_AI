import { PrismaClient } from '@prisma/client';
import { Factory } from './index';
import { connect, truncateAll } from '../setup/db';

/** The factories must build rows that satisfy every CHECK and trigger, or the suites built on them prove nothing. */
describe('test factories (P1-0)', () => {
  let prisma: PrismaClient;
  let factory: Factory;
  let pg: Awaited<ReturnType<typeof connect>>;
  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    factory = new Factory(prisma);
  });
  afterAll(async () => { await prisma.$disconnect(); await pg.end(); });
  beforeEach(async () => { await truncateAll(pg); });

  async function world() {
    const owner = await factory.user();
    const reviewer = await factory.user();
    const { project } = await factory.project({ ownerId: owner.id });
    await factory.membership(project.id, reviewer.id, ['reviewer']);
    const { requirement } = await factory.requirement({ projectId: project.id, createdById: owner.id, criteria: ['One', 'Two'] });
    const { testCase, version } = await factory.testCase({ projectId: project.id, createdById: owner.id });
    return { owner, reviewer, project, requirement, testCase, version };
  }

  it('requirementVersion adds version 2 with its criteria and advances the parent counters', async () => {
    const w = await world();
    const v2 = await factory.requirementVersion({ requirementId: w.requirement.id, createdById: w.owner.id, criteria: [{ code: 'AC-01', text: 'One' }, { code: 'AC-03', text: 'Three' }] });
    expect(v2.versionNumber).toBe(2);
    const parent = await prisma.requirement.findUniqueOrThrow({ where: { id: w.requirement.id } });
    expect([parent.currentVersionNumber, parent.nextCriterionNumber]).toEqual([2, 4]);
    expect(await prisma.acceptanceCriterion.count({ where: { requirementVersionId: v2.id } })).toBe(2);
  });

  it('link, flag and resolvedFlag build rows the constraints accept', async () => {
    const w = await world();
    await factory.requirementVersion({ requirementId: w.requirement.id, createdById: w.owner.id, criteria: [{ code: 'AC-01', text: 'One!' }, { code: 'AC-02', text: 'Two' }] });
    await factory.link({ projectId: w.project.id, testCaseVersionId: w.version.id, requirementId: w.requirement.id, code: 'AC-01' });
    const open = await factory.flag({ projectId: w.project.id, testCaseId: w.testCase.id, testCaseVersionId: w.version.id, requirementId: w.requirement.id });
    expect(open.status).toBe('open');
    const { testCase: tc2, version: tv2 } = await factory.testCase({ projectId: w.project.id, createdById: w.owner.id });
    const done = await factory.resolvedFlag({ projectId: w.project.id, testCaseId: tc2.id, testCaseVersionId: tv2.id, requirementId: w.requirement.id, resolvedById: w.reviewer.id, decision: 'still_valid' });
    expect([done.status, done.decision, done.note]).toEqual(['resolved', 'still_valid', null]);
  });

  it('approve inserts the review first and the status change second, both committing', async () => {
    const w = await world();
    await factory.approve(w.version.id, w.reviewer.id);
    expect((await prisma.testCaseVersion.findUniqueOrThrow({ where: { id: w.version.id } })).status).toBe('approved');
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: w.testCase.id } })).currentStatus).toBe('approved');
    expect(await prisma.review.count()).toBe(1);
  });

  it('the archive helpers satisfy the lifecycle and status CHECKs, and a requirement remembers its prior status', async () => {
    const w = await world();
    await factory.archiveTestCase(w.testCase.id);
    const r = await factory.archiveRequirement(w.requirement.id);
    expect([r.status, r.statusBeforeArchive]).toEqual(['archived', 'draft']);
    await factory.archiveProject(w.project.id);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: w.project.id } })).status).toBe('archived');
  });

  it('aiJob builds a finished job, failed by default', async () => {
    const w = await world();
    const rv = await prisma.requirementVersion.findFirstOrThrow({ where: { requirementId: w.requirement.id } });
    const job = await factory.aiJob({ projectId: w.project.id, requirementId: w.requirement.id, targetRequirementVersionId: rv.id, requestedById: w.owner.id });
    expect([job.status, job.errorCode, job.activeMarker]).toEqual(['failed', 'PROVIDER_ERROR', null]);
    const gen = await factory.aiJob({ projectId: w.project.id, requirementId: w.requirement.id, targetRequirementVersionId: rv.id, requestedById: w.owner.id, type: 'generation', status: 'completed' });
    expect([gen.type, gen.requestedCount, gen.status]).toEqual(['generation', 3, 'completed']);
  });
});
