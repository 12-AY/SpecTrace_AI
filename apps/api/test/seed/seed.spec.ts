import { PrismaClient } from '@prisma/client';
import { verify } from '@node-rs/argon2';
import { analysisResultSchema, generationResultSchema } from '@spectrace/shared';
import { makeDemoVariant } from '../../src/seed/demo-variant';
import { runSeed, SEED_IDS, SeedRefusedError } from '../../src/seed/seed';
import { connect, truncateAll } from '../setup/db';

describe('demo seed (DR-004, DR-005)', () => {
  let prisma: PrismaClient;
  let pg: Awaited<ReturnType<typeof connect>>;

  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
  });
  afterAll(async () => { await prisma.$disconnect(); await pg.end(); });
  beforeEach(async () => { await truncateAll(pg); });

  it('refuses to run in production and writes nothing', async () => {
    await expect(runSeed(prisma, { nodeEnv: 'production' })).rejects.toBeInstanceOf(SeedRefusedError);
    expect(await prisma.user.count()).toBe(0);
  });

  it('creates the dataset in ERD section 15 with fixed ids', async () => {
    const summary = await runSeed(prisma, { nodeEnv: 'test', password: 'Seed!pass-1' });
    expect(summary).toMatchObject({ users: 6, projects: 3, requirements: 27, testCases: 7, aiJobs: 3 });
    expect(summary.auditEvents).toBeGreaterThanOrEqual(40);

    const a = SEED_IDS.projects.a;
    const reqs = await prisma.requirement.groupBy({ by: ['status'], where: { projectId: a }, _count: true });
    const byStatus = Object.fromEntries(reqs.map((r) => [r.status, r._count]));
    expect(byStatus).toEqual({ active: 18, draft: 5, archived: 2 });

    expect((await prisma.project.findUniqueOrThrow({ where: { id: SEED_IDS.projects.c } })).status).toBe('archived');
    expect(await prisma.requirement.count({ where: { projectId: SEED_IDS.projects.b } })).toBe(2);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: SEED_IDS.users.owner } })).toMatchObject({ email: 'owner@spectrace.test' });
  });

  it('is deterministic: a second run on a clean database gives identical ids and timestamps', async () => {
    await runSeed(prisma, { nodeEnv: 'test', password: 'Seed!pass-1' });
    const snapshot = async () => ({
      reqs: (await prisma.requirement.findMany({ orderBy: { id: 'asc' }, select: { id: true, createdAt: true, title: true } })),
      audit: (await prisma.auditEvent.findMany({ orderBy: { id: 'asc' }, select: { id: true, action: true, createdAt: true } })),
    });
    const first = await snapshot();
    await truncateAll(pg);
    await runSeed(prisma, { nodeEnv: 'test', password: 'Seed!pass-1' });
    expect(await snapshot()).toEqual(first);
  });

  it('stores argon2id hashes that verify with the chosen password', async () => {
    await runSeed(prisma, { nodeEnv: 'test', password: 'Seed!pass-1' });
    const row = await prisma.user.findUniqueOrThrow({ where: { id: SEED_IDS.users.re } });
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verify(row.passwordHash, 'Seed!pass-1')).toBe(true);
  });

  describe('scenarios the journeys rely on', () => {
    beforeEach(async () => { await runSeed(prisma, { nodeEnv: 'test', password: 'Seed!pass-1' }); });
    const R1 = SEED_IDS.req(1);

    it('Login lockout has 3 versions: AC-02 reworded in v2, removed in v3 where AC-04 appears', async () => {
      const versions = await prisma.requirementVersion.findMany({ where: { requirementId: R1 }, orderBy: { versionNumber: 'asc' }, include: { criteria: { orderBy: { position: 'asc' } } } });
      expect(versions.map((v) => v.criteria.map((c) => c.code))).toEqual([['AC-01', 'AC-02', 'AC-03'], ['AC-01', 'AC-02', 'AC-03'], ['AC-01', 'AC-03', 'AC-04']]);
      expect(versions[0].criteria[1].text).not.toBe(versions[1].criteria[1].text);
      expect((await prisma.requirement.findUniqueOrThrow({ where: { id: R1 } })).currentVersionNumber).toBe(3);
    });
    it('Password reset has 2 versions', async () => {
      expect(await prisma.requirementVersion.count({ where: { requirementId: SEED_IDS.req(2) } })).toBe(2);
    });
    it('TC1 is approved with an open flag; TC4 resolved still_valid with its link advanced; TC5 archived as obsolete', async () => {
      const tc = (n: number) => prisma.testCase.findUniqueOrThrow({ where: { id: SEED_IDS.tc(n) } });
      expect(await tc(1)).toMatchObject({ currentStatus: 'approved', lifecycle: 'active' });
      expect(await prisma.impactFlag.count({ where: { testCaseId: SEED_IDS.tc(1), status: 'open' } })).toBe(1);
      const flag4 = await prisma.impactFlag.findFirstOrThrow({ where: { testCaseId: SEED_IDS.tc(4) } });
      expect(flag4).toMatchObject({ status: 'resolved', decision: 'still_valid' });
      expect((await prisma.testLink.findFirstOrThrow({ where: { testCaseVersion: { testCaseId: SEED_IDS.tc(4) } } })).linkedAtRequirementVersion).toBe(3);
      expect(await tc(5)).toMatchObject({ lifecycle: 'archived' });
      expect((await prisma.impactFlag.findFirstOrThrow({ where: { testCaseId: SEED_IDS.tc(5) } })).decision).toBe('obsolete');
    });
    it('the seeded flags follow the diff rules: TC1 lists only its removed criterion, TC4 is a whole-requirement link (P1-2i)', async () => {
      const flag1 = await prisma.impactFlag.findFirstOrThrow({ where: { testCaseId: SEED_IDS.tc(1) } });
      expect(flag1.changedCriteria).toEqual([{ code: 'AC-02', change: 'removed' }]);
      const link4 = await prisma.testLink.findFirstOrThrow({ where: { testCaseVersion: { testCaseId: SEED_IDS.tc(4) } } });
      expect(link4.criterionCode).toBeNull();
      const flag4 = await prisma.impactFlag.findFirstOrThrow({ where: { testCaseId: SEED_IDS.tc(4) } });
      expect(flag4.changedCriteria).toEqual([{ code: 'AC-02', change: 'removed' }, { code: 'AC-04', change: 'added' }]);
      expect(await prisma.auditEvent.count({ where: { action: 'test_link.advanced', entityId: link4.id } })).toBe(1);
    });
    it('every seeded flag was opened by the requirements engineer and carries a matching audit event', async () => {
      const opened = await prisma.auditEvent.findMany({ where: { action: 'impact_flag.opened' } });
      expect(opened.length).toBe(await prisma.impactFlag.count());
      expect(new Set(opened.map((e) => e.actorId))).toEqual(new Set([SEED_IDS.users.re]));
    });
    it('TC2 has a rejected v1 with feedback and a draft v2; TC3 is a draft by the Owner', async () => {
      const tc2 = await prisma.testCase.findUniqueOrThrow({ where: { id: SEED_IDS.tc(2) }, include: { versions: { orderBy: { versionNumber: 'asc' }, include: { review: true } } } });
      expect(tc2.versions.map((v) => v.status)).toEqual(['rejected', 'draft']);
      expect(tc2.versions[0].review?.feedback).toBeTruthy();
      expect(tc2.currentStatus).toBe('draft');
      const tc3 = await prisma.testCaseVersion.findFirstOrThrow({ where: { testCaseId: SEED_IDS.tc(3) } });
      expect(tc3).toMatchObject({ status: 'draft', createdById: SEED_IDS.users.owner });
    });
    it('seed: the generation job result lists the ids of TC6 v1 and TC7 v1, which carry its ai_job_id', async () => {
      const job = await prisma.aiJob.findUniqueOrThrow({ where: { id: SEED_IDS.jobs.generation } });
      const result = generationResultSchema.parse(job.result);
      const drafts = await prisma.testCaseVersion.findMany({ where: { aiJobId: job.id } });
      expect([...result.versionIds].sort()).toEqual(drafts.map((v) => v.id).sort());
      expect(result.testCaseIds).toEqual([SEED_IDS.tc(6), SEED_IDS.tc(7)]);
    });
    it('seed: every seeded job result parses with the shared result schemas', async () => {
      const jobs = await prisma.aiJob.findMany({ where: { status: 'completed' } });
      for (const job of jobs) {
        const schema = job.type === 'analysis' ? analysisResultSchema : generationResultSchema;
        expect(schema.safeParse(job.result).success).toBe(true);
      }
    });
    it('TC6 and TC7 are AI drafts of the completed generation job; one job failed with PROVIDER_TIMEOUT', async () => {
      const ai = await prisma.testCaseVersion.findMany({ where: { source: 'ai' } });
      expect(ai).toHaveLength(2);
      expect(ai.every((v) => v.aiJobId === SEED_IDS.jobs.generation && v.createdById === SEED_IDS.users.qarev)).toBe(true);
      expect(await prisma.aiJob.findUniqueOrThrow({ where: { id: SEED_IDS.jobs.failed } })).toMatchObject({ status: 'failed', errorCode: 'PROVIDER_TIMEOUT', attempts: 3, maxAttempts: 3, activeMarker: null });
    });
  });
});

describe('demo seed for a deployment', () => {
  let prisma: PrismaClient;
  let pg: Awaited<ReturnType<typeof connect>>;
  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
  });
  afterAll(async () => { await prisma.$disconnect(); await pg.end(); });
  beforeEach(async () => { await truncateAll(pg); });

  const titlesOfProjectA = async () =>
    (await prisma.requirement.findMany({ where: { projectId: SEED_IDS.projects.a }, orderBy: { id: 'asc' }, select: { title: true } })).map((r) => r.title);

  it('makes a variant with 23 distinct titles and the same 16/5/2 mix, different each time', () => {
    const one = makeDemoVariant(() => 0.1);
    const two = makeDemoVariant(() => 0.9);
    for (const v of [one, two]) {
      expect(new Set(v.titles).size).toBe(23);
      expect(v.titles).not.toContain('Login lockout');
      expect(v.titles).not.toContain('Password reset');
      expect(['active', 'draft', 'archived'].map((s) => v.statuses.filter((x) => x === s).length)).toEqual([16, 5, 2]);
    }
    expect(one.titles).not.toEqual(two.titles);
  });

  it('puts the variant into the data: other titles, still 18/5/2, still the fixed journey requirements', async () => {
    await runSeed(prisma, { nodeEnv: 'test', password: 'Seed!pass-1' });
    const fixed = await titlesOfProjectA();
    await truncateAll(pg);
    const summary = await runSeed(prisma, { nodeEnv: 'test', password: 'Seed!pass-1', variant: makeDemoVariant(() => 0.3) });
    expect(summary).toMatchObject({ requirements: 27, testCases: 7, aiJobs: 3 });
    const varied = await titlesOfProjectA();
    expect(varied).not.toEqual(fixed);
    expect(varied).toEqual(expect.arrayContaining(['Login lockout', 'Password reset']));
    const byStatus = Object.fromEntries((await prisma.requirement.groupBy({ by: ['status'], where: { projectId: SEED_IDS.projects.a }, _count: true })).map((r) => [r.status, r._count]));
    expect(byStatus).toEqual({ active: 18, draft: 5, archived: 2 });
  });

  it('seeds production only when asked to and given a password of its own', async () => {
    await expect(runSeed(prisma, { nodeEnv: 'production', allowProduction: true })).rejects.toBeInstanceOf(SeedRefusedError);
    expect(await prisma.user.count()).toBe(0);
    await runSeed(prisma, { nodeEnv: 'production', allowProduction: true, password: 'a-long-private-password' });
    const owner = await prisma.user.findUniqueOrThrow({ where: { id: SEED_IDS.users.owner } });
    expect(await verify(owner.passwordHash, 'a-long-private-password')).toBe(true);
  });
});
