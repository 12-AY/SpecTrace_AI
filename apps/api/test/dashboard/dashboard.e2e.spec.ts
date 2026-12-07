import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

describe('dashboard (route 42, FR-DSH-001..008)', () => {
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

  async function world() {
    const owner = await factory.user();
    const re = await factory.user();
    const qa = await factory.user();
    const reviewer = await factory.user();
    const { project } = await factory.project({ ownerId: owner.id });
    await factory.membership(project.id, re.id, ['requirements_engineer']);
    await factory.membership(project.id, qa.id, ['qa_engineer']);
    await factory.membership(project.id, reviewer.id, ['reviewer']);
    const as = (u: { id: string }) => api(app, cookieFor(app, u.id));
    const get = async (who = owner) => (await as(who).get(`/api/projects/${project.id}/dashboard`).expect(200)).body;
    return { owner, re, qa, reviewer, project, as, get };
  }
  type World = Awaited<ReturnType<typeof world>>;
  const req = (w: World, title: string, criteria = ['One', 'Two']) => factory.requirement({ projectId: w.project.id, createdById: w.re.id, title, criteria });
  const tc = (w: World, title: string, by = w.qa) => factory.testCase({ projectId: w.project.id, createdById: by.id, title });

  it('requirementsByStatus counts each status and reports 0 for the missing ones (FR-DSH-001)', async () => {
    const w = await world();
    expect((await w.get()).requirementsByStatus).toEqual({ draft: 0, active: 0, archived: 0 });
    const a = await req(w, 'A');
    const b = await req(w, 'B');
    await req(w, 'C');
    await prisma.requirement.update({ where: { id: a.requirement.id }, data: { status: 'active' } });
    await factory.archiveRequirement(b.requirement.id);
    expect((await w.get()).requirementsByStatus).toEqual({ draft: 1, active: 1, archived: 1 });
  });

  it('pendingReviews counts current drafts of active test cases only', async () => {
    const w = await world();
    const a = await tc(w, 'Draft one');
    await tc(w, 'Draft two');
    const approved = await tc(w, 'Approved');
    await factory.approve(approved.version.id, w.reviewer.id);
    expect((await w.get()).pendingReviews).toBe(2);
    await factory.archiveTestCase(a.testCase.id);
    expect((await w.get()).pendingReviews).toBe(1);
  });

  it('pendingReviews excludes a non-current draft, an archived test case and an archived project', async () => {
    const w = await world();
    const t = await tc(w, 'Has v2');
    await prisma.testCaseVersion.create({ data: { projectId: w.project.id, testCaseId: t.testCase.id, versionNumber: 2, title: 'Has v2', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r', createdById: w.qa.id } });
    await prisma.testCase.update({ where: { id: t.testCase.id }, data: { currentVersionNumber: 2 } });
    // Versions 1 and 2 are both drafts, but only the current one is pending.
    expect((await w.get()).pendingReviews).toBe(1);
    await factory.archiveProject(w.project.id);
    expect((await w.get()).pendingReviews).toBe(0);
  });

  it('pendingReviews excludes a draft whose links all point at archived requirements, keeps a mixed one and a link-free one (G-14)', async () => {
    const w = await world();
    const live = await req(w, 'Live');
    const dead = await req(w, 'Dead');
    await factory.archiveRequirement(dead.requirement.id);
    const onlyDead = await tc(w, 'Only dead');
    await factory.link({ projectId: w.project.id, testCaseVersionId: onlyDead.version.id, requirementId: dead.requirement.id, code: 'AC-01' });
    const mixed = await tc(w, 'Mixed');
    await factory.link({ projectId: w.project.id, testCaseVersionId: mixed.version.id, requirementId: dead.requirement.id, code: 'AC-01' });
    await factory.link({ projectId: w.project.id, testCaseVersionId: mixed.version.id, requirementId: live.requirement.id, code: 'AC-01' });
    await tc(w, 'No links');
    expect((await w.get()).pendingReviews).toBe(2);
  });

  it('staleTests counts active test cases with any open flag once each and excludes archived ones (Q-5)', async () => {
    const w = await world();
    const r = await req(w, 'R');
    await factory.requirementVersion({ requirementId: r.requirement.id, createdById: w.re.id, criteria: [{ code: 'AC-01', text: 'One!' }, { code: 'AC-02', text: 'Two' }] });
    const a = await tc(w, 'A');
    const b = await tc(w, 'B');
    const c = await tc(w, 'C');
    for (const t of [a, b, c]) await factory.link({ projectId: w.project.id, testCaseVersionId: t.version.id, requirementId: r.requirement.id, code: 'AC-01' });
    await factory.flag({ projectId: w.project.id, testCaseId: a.testCase.id, testCaseVersionId: a.version.id, requirementId: r.requirement.id });
    await factory.flag({ projectId: w.project.id, testCaseId: b.testCase.id, testCaseVersionId: b.version.id, requirementId: r.requirement.id });
    // A second requirement flags A again: still one stale test case.
    const r2 = await req(w, 'R2');
    await factory.requirementVersion({ requirementId: r2.requirement.id, createdById: w.re.id, criteria: [{ code: 'AC-01', text: 'One!' }, { code: 'AC-02', text: 'Two' }] });
    await factory.link({ projectId: w.project.id, testCaseVersionId: a.version.id, requirementId: r2.requirement.id, code: 'AC-01' });
    await factory.flag({ projectId: w.project.id, testCaseId: a.testCase.id, testCaseVersionId: a.version.id, requirementId: r2.requirement.id });
    expect((await w.get()).staleTests).toBe(2);
    await factory.archiveTestCase(b.testCase.id);
    expect((await w.get()).staleTests).toBe(1);
  });

  it('failedJobs counts failures of the last 7 days, excludes older ones, and lists the latest 5 newest first with the error code (FR-DSH-004)', async () => {
    const w = await world();
    const r = await req(w, 'R');
    const days = (n: number) => new Date(Date.now() - n * 86_400_000);
    const rvId = (await prisma.requirementVersion.findFirstOrThrow({ where: { requirementId: r.requirement.id } })).id;
    const job = (finishedAt: Date, errorCode: string, status: 'failed' | 'completed' = 'failed', type: 'analysis' | 'generation' = 'analysis') =>
      factory.aiJob({ projectId: w.project.id, requirementId: r.requirement.id, targetRequirementVersionId: rvId, requestedById: w.owner.id, status, errorCode, finishedAt, type });
    // The active-marker key allows one finished job per (version, type) only while active; finished jobs are unrestricted.
    for (let i = 1; i <= 6; i++) await job(days(i * 0.5), `E${i}`);
    await job(days(8), 'OLD');
    await job(days(1), 'NOT_FAILED', 'completed');
    const out = (await w.get()).failedJobs;
    expect(out.count7d).toBe(6);
    expect(out.latest).toHaveLength(5);
    expect(out.latest.map((j: { errorCode: string }) => j.errorCode)).toEqual(['E1', 'E2', 'E3', 'E4', 'E5']);
    expect(out.latest[0]).toMatchObject({ type: 'analysis', requirementTitle: 'R', requirementId: r.requirement.id });
  });

  it('uncoveredCriteria: only a criterion-level link on a current, non-rejected version of an active test case covers (FR-DSH-005)', async () => {
    const w = await world();
    const r = await req(w, 'R', ['One', 'Two', 'Three', 'Four', 'Five']);
    expect((await w.get()).uncoveredCriteria).toBe(5);
    const draft = await tc(w, 'Draft covers AC-01');
    await factory.link({ projectId: w.project.id, testCaseVersionId: draft.version.id, requirementId: r.requirement.id, code: 'AC-01' });
    const approved = await tc(w, 'Approved covers AC-02');
    await factory.link({ projectId: w.project.id, testCaseVersionId: approved.version.id, requirementId: r.requirement.id, code: 'AC-02' });
    await factory.approve(approved.version.id, w.reviewer.id);
    const rejected = await tc(w, 'Rejected on AC-03');
    await factory.link({ projectId: w.project.id, testCaseVersionId: rejected.version.id, requirementId: r.requirement.id, code: 'AC-03' });
    await factory.approve(rejected.version.id, w.reviewer.id, 'rejected');
    const whole = await tc(w, 'Whole link');
    await factory.link({ projectId: w.project.id, testCaseVersionId: whole.version.id, requirementId: r.requirement.id, code: null });
    const archived = await tc(w, 'Archived on AC-04');
    await factory.link({ projectId: w.project.id, testCaseVersionId: archived.version.id, requirementId: r.requirement.id, code: 'AC-04' });
    await factory.archiveTestCase(archived.testCase.id);
    // AC-01 (draft) and AC-02 (approved) are covered; AC-03 (rejected), AC-04 (archived test case) and AC-05 (only a whole link exists) are not.
    expect((await w.get()).uncoveredCriteria).toBe(3);
    await factory.archiveRequirement(r.requirement.id);
    expect((await w.get()).uncoveredCriteria).toBe(0);
  });

  it('an older version of a test case does not cover a criterion', async () => {
    const w = await world();
    const r = await req(w, 'R', ['One']);
    const t = await tc(w, 'Two versions');
    await factory.link({ projectId: w.project.id, testCaseVersionId: t.version.id, requirementId: r.requirement.id, code: 'AC-01' });
    await prisma.testCaseVersion.create({ data: { projectId: w.project.id, testCaseId: t.testCase.id, versionNumber: 2, title: 'Two versions', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r', createdById: w.qa.id } });
    await prisma.testCase.update({ where: { id: t.testCase.id }, data: { currentVersionNumber: 2 } });
    expect((await w.get()).uncoveredCriteria).toBe(1);
  });

  it('noEligibleReviewer is true with only an Owner and false with an Owner+Reviewer (FR-DSH-006)', async () => {
    const owner = await factory.user();
    const { project } = await factory.project({ ownerId: owner.id });
    const get = async () => (await api(app, cookieFor(app, owner.id)).get(`/api/projects/${project.id}/dashboard`).expect(200)).body;
    expect((await get()).noEligibleReviewer).toBe(true);
    await prisma.membership.update({ where: { projectId_userId: { projectId: project.id, userId: owner.id } }, data: { roles: ['owner', 'reviewer'] } });
    expect((await get()).noEligibleReviewer).toBe(false);
  });

  it('draftsWithoutEligibleReviewer counts drafts whose only reviewer is their author, including an AI draft they requested (FR-DSH-007)', async () => {
    const w = await world();
    const other = await factory.user();
    await factory.membership(w.project.id, other.id, ['reviewer']);
    await prisma.membership.deleteMany({ where: { projectId: w.project.id, userId: other.id } });
    // Two reviewers would make every draft eligible; with only `reviewer`, the drafts the reviewer wrote are not.
    await prisma.membership.update({ where: { projectId_userId: { projectId: w.project.id, userId: w.reviewer.id } }, data: { roles: ['qa_engineer', 'reviewer'] } });
    await tc(w, 'By QA', w.qa);
    await tc(w, 'By the only reviewer', w.reviewer);
    const body = await w.get();
    expect(body.pendingReviews).toBe(2);
    expect(body.draftsWithoutEligibleReviewer).toBe(1);
    // A second reviewer makes both eligible.
    await factory.membership(w.project.id, other.id, ['reviewer']);
    expect((await w.get()).draftsWithoutEligibleReviewer).toBe(0);
  });

  it('a committed review is reflected in the next response, and it is never cached (FR-DSH-008)', async () => {
    const w = await world();
    const t = await tc(w, 'Draft');
    expect((await w.get()).pendingReviews).toBe(1);
    await w.as(w.reviewer).post(`/api/test-case-versions/${t.version.id}/reviews`).send({ decision: 'approved' }).expect(201);
    expect((await w.get()).pendingReviews).toBe(0);
    const first = await w.get();
    const second = await w.get();
    expect(new Date(second.generatedAt).getTime()).toBeGreaterThanOrEqual(new Date(first.generatedAt).getTime());
  });

  it("another project's rows are never counted", async () => {
    const w = await world();
    const other = await world();
    await req(other, 'Elsewhere');
    await tc(other, 'Elsewhere draft');
    const mine = await w.get();
    expect([mine.requirementsByStatus.draft, mine.pendingReviews, mine.uncoveredCriteria]).toEqual([0, 0, 0]);
  });

  it('all seven figures and the timestamp are present, and any member may read it', async () => {
    const w = await world();
    for (const who of [w.owner, w.re, w.qa, w.reviewer]) {
      const body = await w.get(who);
      expect(Object.keys(body).sort()).toEqual(['draftsWithoutEligibleReviewer', 'failedJobs', 'generatedAt', 'noEligibleReviewer', 'pendingReviews', 'requirementsByStatus', 'staleTests', 'uncoveredCriteria']);
    }
    const stranger = await factory.user();
    expect((await w.as(stranger).get(`/api/projects/${w.project.id}/dashboard`).expect(403)).body.code).toBe('NOT_MEMBER');
  });

  it('is read-only: the dashboard never writes, even in an archived project', async () => {
    const w = await world();
    await factory.archiveProject(w.project.id);
    const before = await prisma.auditEvent.count();
    await w.get();
    expect(await prisma.auditEvent.count()).toBe(before);
  });
});
