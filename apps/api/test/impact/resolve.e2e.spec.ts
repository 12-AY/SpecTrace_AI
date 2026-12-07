import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditWriter } from '../../src/audit/audit.writer';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { createTestApp } from '../setup/test-app';
import { type FlagWorld, flagWorld } from './world';

describe('flag resolve (route 37, FR-IMP-009..017)', () => {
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

  const resolve = (w: FlagWorld, body: Record<string, unknown>, who = w.reviewer, flagId = w.flag.id) =>
    w.as(who).post(`/api/impact-flags/${flagId}/resolve`).send({ expectedToVersion: 2, ...body });
  const flagRow = () => prisma.impactFlag.findFirstOrThrow();
  const linkRows = () => prisma.testLink.findMany({ orderBy: [{ criterionCode: 'asc' }] });

  it('still_valid: 200, the flag is resolved with the decision, resolver and time, and the open marker is cleared', async () => {
    const w = await world();
    const res = await resolve(w, { decision: 'still_valid' }).expect(200);
    expect(res.body).toMatchObject({ linksAdvanced: 1, linksNotAdvanced: [], testCaseArchived: false });
    expect(res.body.flag).toMatchObject({ id: w.flag.id, status: 'resolved', decision: 'still_valid', note: null, resolvedById: w.reviewer.id });
    expect(res.body.flag.resolvedAt).not.toBeNull();
    const row = await flagRow();
    expect([row.status, row.openMarker, row.decision, row.resolvedById]).toEqual(['resolved', null, 'still_valid', w.reviewer.id]);
    const [event] = await prisma.auditEvent.findMany({ where: { action: 'impact_flag.resolved' } });
    expect(event).toMatchObject({ actorId: w.reviewer.id, entityId: w.flag.id, data: { decision: 'still_valid', toRequirementVersion: 2, linksAdvanced: 1, testCaseArchived: false } });
  });

  it("still_valid advances only this version's links to this requirement, with one test_link.advanced per link (FR-IMP-012)", async () => {
    const w = await world();
    // A second link of the same version to the whole requirement, a link of another test case, and a link to another requirement.
    const whole = await factory.link({ projectId: w.project.id, testCaseVersionId: w.version.id, requirementId: w.requirement.id, code: null, linkedAt: 1 });
    const other = await factory.testCase({ projectId: w.project.id, createdById: w.qa.id, title: 'Other case' });
    const otherLink = await factory.link({ projectId: w.project.id, testCaseVersionId: other.version.id, requirementId: w.requirement.id, code: 'AC-01', linkedAt: 1 });
    const { requirement: r2 } = await factory.requirement({ projectId: w.project.id, createdById: w.re.id, criteria: ['Elsewhere'] });
    const elsewhere = await factory.link({ projectId: w.project.id, testCaseVersionId: w.version.id, requirementId: r2.id, code: 'AC-01', linkedAt: 1 });
    const res = await resolve(w, { decision: 'still_valid' }).expect(200);
    expect(res.body.linksAdvanced).toBe(2);
    const byId = new Map((await linkRows()).map((l) => [l.id, l.linkedAtRequirementVersion]));
    expect([byId.get(w.link.id), byId.get(whole.id), byId.get(otherLink.id), byId.get(elsewhere.id)]).toEqual([2, 2, 1, 1]);
    const events = await prisma.auditEvent.findMany({ where: { action: 'test_link.advanced' } });
    expect(events.map((e) => e.entityId).sort()).toEqual([w.link.id, whole.id].sort());
    expect(events[0]).toMatchObject({ entityType: 'test_link', actorId: w.reviewer.id, data: { flagId: w.flag.id, from: 1, to: 2 } });
  });

  it('still_valid advances to the current version when an irrelevant edit happened after the flag', async () => {
    const w = await world();
    await factory.requirementVersion({
      requirementId: w.requirement.id, createdById: w.re.id,
      criteria: [{ code: 'AC-01', text: 'Locks after 3 failures' }, { code: 'AC-02', text: 'Shows a banner' }, { code: 'AC-03', text: 'Unlocks after 15 minutes' }],
    });
    const res = await resolve(w, { decision: 'still_valid' }).expect(200);
    expect(res.body.flag.toRequirementVersion).toBe(2);
    expect((await prisma.testLink.findUniqueOrThrow({ where: { id: w.link.id } })).linkedAtRequirementVersion).toBe(3);
  });

  it('still_valid leaves links whose code was removed and reports them in linksNotAdvanced', async () => {
    const w = await world();
    const gone = await factory.link({ projectId: w.project.id, testCaseVersionId: w.version.id, requirementId: w.requirement.id, code: 'AC-02', linkedAt: 1 });
    await factory.requirementVersion({ requirementId: w.requirement.id, createdById: w.re.id, criteria: [{ code: 'AC-01', text: 'Locks after 3 failures' }, { code: 'AC-03', text: 'Unlocks after 15 minutes' }] });
    const res = await resolve(w, { decision: 'still_valid' }).expect(200);
    expect(res.body).toMatchObject({ linksAdvanced: 1, linksNotAdvanced: ['AC-02'] });
    expect((await prisma.testLink.findUniqueOrThrow({ where: { id: gone.id } })).linkedAtRequirementVersion).toBe(1);
    expect((await prisma.testLink.findUniqueOrThrow({ where: { id: w.link.id } })).linkedAtRequirementVersion).toBe(3);
    expect((await flagRow()).status).toBe('resolved');
  });

  it('still_valid with a link that is already at the current version does not trip the link guard', async () => {
    const w = await world();
    await prisma.testLink.update({ where: { id: w.link.id }, data: { linkedAtRequirementVersion: 2 } });
    const res = await resolve(w, { decision: 'still_valid' }).expect(200);
    expect(res.body.linksAdvanced).toBe(0);
    expect(await prisma.auditEvent.count({ where: { action: 'test_link.advanced' } })).toBe(0);
  });

  it('the test case stops being stale when its last open flag is resolved (FR-IMP-017)', async () => {
    const w = await world();
    expect((await w.as(w.qa).get(`/api/test-cases/${w.testCase.id}`).expect(200)).body.stale).toBe(true);
    await resolve(w, { decision: 'still_valid' }).expect(200);
    expect((await w.as(w.qa).get(`/api/test-cases/${w.testCase.id}`).expect(200)).body.stale).toBe(false);
  });

  it('needs_update and obsolete need a non-blank note, and a rejected request changes nothing (FR-IMP-010)', async () => {
    const w = await world();
    for (const decision of ['needs_update', 'obsolete']) {
      for (const note of [undefined, '', '   ']) {
        const res = await resolve(w, { decision, ...(note === undefined ? {} : { note }) }).expect(400);
        expect(res.body.code).toBe('VALIDATION_FAILED');
      }
    }
    expect((await flagRow()).status).toBe('open');
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: w.testCase.id } })).lifecycle).toBe('active');
  });

  it('needs_update closes the flag and changes nothing else; QA\'s next edit is a reviewable draft (PERM 6C case 16)', async () => {
    const w = await world();
    await factory.approve(w.version.id, w.reviewer.id);
    const res = await resolve(w, { decision: 'needs_update', note: 'Step 2 must change to 3 failures' }).expect(200);
    expect(res.body).toMatchObject({ linksAdvanced: 0, testCaseArchived: false });
    expect((await prisma.testLink.findUniqueOrThrow({ where: { id: w.link.id } })).linkedAtRequirementVersion).toBe(1);
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: w.testCase.id } })).lifecycle).toBe('active');
    const listed = await w.as(w.owner).get(`/api/projects/${w.project.id}/impact-flags?status=resolved&decision=needs_update`).expect(200);
    expect(listed.body.items.map((f: { id: string }) => f.id)).toEqual([w.flag.id]);
    const v2 = await w.as(w.qa).post(`/api/test-cases/${w.testCase.id}/versions`).send({
      expectedVersion: 1, title: 'Lockout test', steps: [{ action: 'Fail login 3 times', expected: 'Locked' }], expectedResult: 'Locked',
      links: [{ requirementId: w.requirement.id, criterionCode: 'AC-01' }],
    }).expect(201);
    expect(v2.body.status).toBe('draft');
    expect((await w.as(w.reviewer).post(`/api/test-case-versions/${v2.body.id}/reviews`).send({ decision: 'approved' })).status).toBe(201);
  });

  it('obsolete archives the test case and writes test_case.archived {via: impact_flag} (FR-IMP-013)', async () => {
    const w = await world();
    const res = await resolve(w, { decision: 'obsolete', note: 'The feature was removed' }).expect(200);
    expect(res.body).toMatchObject({ testCaseArchived: true, linksAdvanced: 0 });
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: w.testCase.id } })).lifecycle).toBe('archived');
    const [event] = await prisma.auditEvent.findMany({ where: { action: 'test_case.archived' } });
    expect(event).toMatchObject({ entityId: w.testCase.id, actorId: w.reviewer.id, data: { via: 'impact_flag', flagId: w.flag.id } });
  });

  it('obsolete on an already archived test case resolves the flag without a second archive event', async () => {
    const w = await world();
    await factory.archiveTestCase(w.testCase.id);
    const res = await resolve(w, { decision: 'obsolete', note: 'Gone' }).expect(200);
    expect(res.body.testCaseArchived).toBe(false);
    expect((await flagRow()).status).toBe('resolved');
    expect(await prisma.auditEvent.count({ where: { action: 'test_case.archived' } })).toBe(0);
  });

  it("obsolete leaves the test case's other open flags open (Q-3)", async () => {
    const w = await world();
    // A second open flag on the same test case: the old version keeps its flag, the new current version gets one.
    const v2 = await prisma.testCaseVersion.create({ data: { projectId: w.project.id, testCaseId: w.testCase.id, versionNumber: 2, title: 'Lockout test', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r', createdById: w.qa.id } });
    await prisma.testCase.update({ where: { id: w.testCase.id }, data: { currentVersionNumber: 2 } });
    const other = await factory.flag({ projectId: w.project.id, testCaseId: w.testCase.id, testCaseVersionId: v2.id, requirementId: w.requirement.id });
    await resolve(w, { decision: 'obsolete', note: 'Gone' }).expect(200);
    expect((await prisma.impactFlag.findUniqueOrThrow({ where: { id: other.id } })).status).toBe('open');
  });

  it('resolving an already resolved flag is 409 ALREADY_RESOLVED and writes nothing more (FR-IMP-011)', async () => {
    const w = await world();
    await resolve(w, { decision: 'still_valid' }).expect(200);
    const events = await prisma.auditEvent.count();
    expect((await resolve(w, { decision: 'needs_update', note: 'Too late' }).expect(409)).body.code).toBe('ALREADY_RESOLVED');
    expect(await prisma.auditEvent.count()).toBe(events);
    expect((await flagRow()).decision).toBe('still_valid');
  });

  it('resolving in an archived project is 409 PROJECT_ARCHIVED', async () => {
    const w = await world();
    await factory.archiveProject(w.project.id);
    expect((await resolve(w, { decision: 'still_valid' }).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
    expect((await flagRow()).status).toBe('open');
  });

  it('resolving is allowed on an archived requirement and on an archived test case (FR-IMP-015)', async () => {
    const w = await world();
    await factory.archiveRequirement(w.requirement.id);
    await factory.archiveTestCase(w.testCase.id);
    const res = await resolve(w, { decision: 'needs_update', note: 'Still resolvable' }).expect(200);
    expect(res.body.flag.status).toBe('resolved');
  });

  it('no decision changes any test-case version status (FR-IMP-016)', async () => {
    for (const body of [{ decision: 'still_valid' }, { decision: 'needs_update', note: 'n' }, { decision: 'obsolete', note: 'n' }]) {
      await truncateAll(pg);
      const w = await world();
      await factory.approve(w.version.id, w.reviewer.id);
      await resolve(w, body).expect(200);
      expect((await prisma.testCaseVersion.findUniqueOrThrow({ where: { id: w.version.id } })).status).toBe('approved');
    }
  });

  it('an expectedToVersion that no longer matches is 409 STALE_EDIT and changes nothing (Q-1)', async () => {
    const w = await world();
    const res = await resolve(w, { decision: 'still_valid', expectedToVersion: 3 }).expect(409);
    expect(res.body.code).toBe('STALE_EDIT');
    expect((await flagRow()).status).toBe('open');
    expect((await prisma.testLink.findUniqueOrThrow({ where: { id: w.link.id } })).linkedAtRequirementVersion).toBe(1);
    expect((await resolve(w, { decision: 'still_valid' }, w.reviewer).expect(200)).body.flag.status).toBe('resolved');
  });

  it('a missing expectedToVersion is a 400', async () => {
    const w = await world();
    const res = await w.as(w.reviewer).post(`/api/impact-flags/${w.flag.id}/resolve`).send({ decision: 'still_valid' }).expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('only a Reviewer may resolve: Owner alone, RE and QA get FORBIDDEN_ROLE, an outsider NOT_MEMBER (FR-IMP-009)', async () => {
    const w = await world();
    for (const who of [w.owner, w.re, w.qa]) expect((await resolve(w, { decision: 'still_valid' }, who).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
    const stranger = await factory.user();
    expect((await resolve(w, { decision: 'still_valid' }, stranger).expect(403)).body.code).toBe('NOT_MEMBER');
    expect((await flagRow()).status).toBe('open');
  });

  it('a QA+Reviewer may resolve a flag on their own test case (Q-10)', async () => {
    const w = await world();
    await prisma.membership.update({ where: { projectId_userId: { projectId: w.project.id, userId: w.qa.id } }, data: { roles: ['qa_engineer', 'reviewer'] } });
    expect((await resolve(w, { decision: 'still_valid' }, w.qa).expect(200)).body.flag.resolvedById).toBe(w.qa.id);
  });

  it('a failing audit write rolls back the resolve and its side effects (NFR-REL-001)', async () => {
    const w = await world();
    const writer = app.get(AuditWriter);
    const original = writer.record.bind(writer);
    const spy = jest.spyOn(writer, 'record').mockImplementation(async (tx, event) => {
      if (event.action === 'impact_flag.resolved') throw new Error('injected failure');
      return original(tx, event);
    });
    try {
      expect((await resolve(w, { decision: 'still_valid' })).status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    expect((await flagRow()).status).toBe('open');
    expect((await prisma.testLink.findUniqueOrThrow({ where: { id: w.link.id } })).linkedAtRequirementVersion).toBe(1);
    expect(await prisma.auditEvent.count({ where: { action: 'test_link.advanced' } })).toBe(0);
  });

  it('two resolves at once: one 200, one 409 ALREADY_RESOLVED, one set of side effects', async () => {
    const w = await world();
    const other = await factory.user();
    await factory.membership(w.project.id, other.id, ['reviewer']);
    const results = await Promise.all([resolve(w, { decision: 'still_valid' }), resolve(w, { decision: 'needs_update', note: 'n' }, other)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe('ALREADY_RESOLVED');
    expect(await prisma.auditEvent.count({ where: { action: 'impact_flag.resolved' } })).toBe(1);
  });
});
