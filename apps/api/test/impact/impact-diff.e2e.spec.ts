import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditWriter } from '../../src/audit/audit.writer';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

describe('impact diff inside the requirement edit (P1-2c, FR-IMP-002..008)', () => {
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

  /** Requirement R with three criteria, edited by `re`; helpers to make linked test cases. */
  async function world() {
    const owner = await factory.user();
    const re = await factory.user();
    const qa = await factory.user();
    const reviewer = await factory.user();
    const { project } = await factory.project({ ownerId: owner.id });
    await factory.membership(project.id, re.id, ['requirements_engineer']);
    await factory.membership(project.id, qa.id, ['qa_engineer']);
    await factory.membership(project.id, reviewer.id, ['reviewer']);
    const { requirement } = await factory.requirement({ projectId: project.id, createdById: re.id, criteria: ['Locks after 5 failures', 'Shows a warning', 'Unlocks after 15 minutes'] });
    const as = (u: { id: string }) => api(app, cookieFor(app, u.id));
    const testCaseLinked = async (title: string, codes: (string | null)[], opts: { linkedAt?: number } = {}) => {
      const { testCase, version } = await factory.testCase({ projectId: project.id, createdById: qa.id, title });
      for (const code of codes) await factory.link({ projectId: project.id, testCaseVersionId: version.id, requirementId: requirement.id, code, linkedAt: opts.linkedAt ?? 1 });
      return { testCase, version };
    };
    return { owner, re, qa, reviewer, project, requirement, as, testCaseLinked };
  }
  type World = Awaited<ReturnType<typeof world>>;

  const CRITERIA = [
    { code: 'AC-01', text: 'Locks after 5 failures' },
    { code: 'AC-02', text: 'Shows a warning' },
    { code: 'AC-03', text: 'Unlocks after 15 minutes' },
  ];
  /** Edit with a modifier that returns the new criteria list; expectedVersion defaults to the current one. */
  function edit(w: World, change: (c: { code?: string; text: string }[]) => { code?: string; text: string }[], extra: Record<string, unknown> = {}, who = w.re) {
    const run = async () => {
      const current = (await prisma.requirement.findUniqueOrThrow({ where: { id: w.requirement.id } })).currentVersionNumber;
      return w.as(who).post(`/api/requirements/${w.requirement.id}/versions`).send({
        expectedVersion: current, title: 'Requirement 1', statement: 'Statement', criteria: change(CRITERIA.map((x) => ({ ...x }))), ...extra,
      });
    };
    const done = run();
    // Same call style as supertest: `await edit(...).expect(201)` asserts the status and returns the response.
    return Object.assign(done, {
      expect: async (status: number) => {
        const res = await done;
        expect([res.status, res.body.code]).toEqual([status, res.status === status ? res.body.code : `unexpected ${res.status}`]);
        return res;
      },
    });
  }
  const reword = (code: string, text: string) => (c: { code?: string; text: string }[]) => c.map((x) => (x.code === code ? { ...x, text } : x));
  const flags = () => prisma.impactFlag.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const flagEvents = () => prisma.auditEvent.findMany({ where: { entityType: 'impact_flag' }, orderBy: { createdAt: 'asc' } });

  it('a statement-only edit flags nothing and warns NO_CRITERIA_CHANGE (FR-IMP-005/006/007)', async () => {
    const w = await world();
    await w.testCaseLinked('Whole link', [null]);
    await w.testCaseLinked('Criterion link', ['AC-01']);
    const res = await edit(w, (c) => c, { statement: 'A different statement' }).expect(201);
    expect(res.body).toMatchObject({ flaggedCount: 0, warnings: ['NO_CRITERIA_CHANGE'] });
    expect(await flags()).toEqual([]);
    expect(await flagEvents()).toEqual([]);
  });

  it('a reorder-only edit also warns NO_CRITERIA_CHANGE', async () => {
    const w = await world();
    await w.testCaseLinked('Whole link', [null]);
    const res = await edit(w, (c) => [c[2], c[1], c[0]]).expect(201);
    expect(res.body).toMatchObject({ flaggedCount: 0, warnings: ['NO_CRITERIA_CHANGE'] });
    expect(await flags()).toEqual([]);
  });

  it('rewording a linked criterion flags the criterion-level link, from N to N+1 (FR-IMP-002)', async () => {
    const w = await world();
    const t = await w.testCaseLinked('Lockout', ['AC-01']);
    const res = await edit(w, reword('AC-01', 'Locks after 3 failures')).expect(201);
    expect(res.body).toMatchObject({ flaggedCount: 1, warnings: [] });
    const [f] = await flags();
    expect(f).toMatchObject({
      testCaseId: t.testCase.id, testCaseVersionId: t.version.id, requirementId: w.requirement.id,
      fromRequirementVersion: 1, toRequirementVersion: 2, status: 'open', changedCriteria: [{ code: 'AC-01', change: 'reworded' }],
    });
  });

  it('removing a linked criterion flags it as removed', async () => {
    const w = await world();
    await w.testCaseLinked('Warning', ['AC-02']);
    await edit(w, (c) => c.filter((x) => x.code !== 'AC-02')).expect(201);
    expect((await flags())[0].changedCriteria).toEqual([{ code: 'AC-02', change: 'removed' }]);
  });

  it('adding a criterion does not flag criterion-level links (FR-IMP-004)', async () => {
    const w = await world();
    await w.testCaseLinked('Lockout', ['AC-01']);
    const res = await edit(w, (c) => [...c, { text: 'Logs the attempt' }]).expect(201);
    expect(res.body.flaggedCount).toBe(0);
    expect(res.body.warnings).toEqual([]);
    expect(await flags()).toEqual([]);
  });

  it('adding a criterion flags a whole-requirement link with [{code, added}] (FR-IMP-003)', async () => {
    const w = await world();
    await w.testCaseLinked('Whole', [null]);
    await edit(w, (c) => [...c, { text: 'Logs the attempt' }]).expect(201);
    expect((await flags())[0].changedCriteria).toEqual([{ code: 'AC-04', change: 'added' }]);
  });

  it('rewording an unlinked criterion flags whole links only', async () => {
    const w = await world();
    await w.testCaseLinked('Whole', [null]);
    await w.testCaseLinked('On AC-01', ['AC-01']);
    const res = await edit(w, reword('AC-03', 'Unlocks after 30 minutes')).expect(201);
    expect(res.body.flaggedCount).toBe(1);
    const all = await flags();
    expect(all).toHaveLength(1);
    expect(all[0].changedCriteria).toEqual([{ code: 'AC-03', change: 'reworded' }]);
  });

  it('a version with both a whole and a criterion link gets one flag listing every change', async () => {
    const w = await world();
    await w.testCaseLinked('Both', [null, 'AC-01']);
    await edit(w, (c) => [...reword('AC-02', 'Shows a banner')(c), { text: 'Logs the attempt' }]).expect(201);
    const all = await flags();
    expect(all).toHaveLength(1);
    expect(all[0].changedCriteria).toEqual([{ code: 'AC-02', change: 'reworded' }, { code: 'AC-04', change: 'added' }]);
  });

  it('flags only current versions of active test cases: an older version and an archived test case are not flagged', async () => {
    const w = await world();
    const old = await w.testCaseLinked('Has a newer version', ['AC-01']);
    // Make version 2 the current one, with a link to the same criterion.
    await prisma.testCase.update({ where: { id: old.testCase.id }, data: { currentVersionNumber: 2 } });
    const v2 = await prisma.testCaseVersion.create({
      data: { projectId: w.project.id, testCaseId: old.testCase.id, versionNumber: 2, title: 'Has a newer version', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r', createdById: w.qa.id },
    });
    await factory.link({ projectId: w.project.id, testCaseVersionId: v2.id, requirementId: w.requirement.id, code: 'AC-01' });
    const archived = await w.testCaseLinked('Archived', ['AC-01']);
    await factory.archiveTestCase(archived.testCase.id);
    const res = await edit(w, reword('AC-01', 'Locks after 3 failures')).expect(201);
    expect(res.body.flaggedCount).toBe(1);
    const all = await flags();
    expect(all.map((f) => f.testCaseVersionId)).toEqual([v2.id]);
  });

  it('flags draft, approved and rejected current versions alike and never changes their status (FR-IMP-016, P1 plan C-15)', async () => {
    const w = await world();
    const draft = await w.testCaseLinked('Draft', ['AC-01']);
    const approved = await w.testCaseLinked('Approved', ['AC-01']);
    const rejected = await w.testCaseLinked('Rejected', ['AC-01']);
    await factory.approve(approved.version.id, w.reviewer.id);
    await factory.approve(rejected.version.id, w.reviewer.id, 'rejected');
    const res = await edit(w, reword('AC-01', 'Locks after 3 failures')).expect(201);
    expect(res.body.flaggedCount).toBe(3);
    const statuses = await prisma.testCaseVersion.findMany({ where: { id: { in: [draft.version.id, approved.version.id, rejected.version.id] } }, orderBy: { title: 'asc' } });
    expect(statuses.map((v) => v.status)).toEqual(['approved', 'draft', 'rejected']);
  });

  it('a second relevant edit merges: one open flag, from kept, to moved, changes merged, impact_flag.merged written (FR-IMP-008)', async () => {
    const w = await world();
    await w.testCaseLinked('Whole', [null]);
    await edit(w, reword('AC-01', 'Locks after 3 failures')).expect(201);
    const res = await edit(w, (c) => [...reword('AC-01', 'Locks after 3 failures')(c).filter((x) => x.code !== 'AC-03'), { text: 'Logs the attempt' }]).expect(201);
    expect(res.body.flaggedCount).toBe(1);
    const all = await flags();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ fromRequirementVersion: 1, toRequirementVersion: 3, status: 'open' });
    // The reword was recorded against v1->v2; the second edit starts from the v2 text, so AC-01 is unchanged there.
    expect(all[0].changedCriteria).toEqual([{ code: 'AC-01', change: 'reworded' }, { code: 'AC-03', change: 'removed' }, { code: 'AC-04', change: 'added' }]);
    const events = (await flagEvents()).map((e) => e.action);
    expect(events).toEqual(['impact_flag.opened', 'impact_flag.merged']);
  });

  it('merge rules end to end: added then removed drops the code; reworded then removed shows removed', async () => {
    const w = await world();
    await w.testCaseLinked('Whole', [null]);
    await edit(w, (c) => [...reword('AC-02', 'Shows a banner')(c), { text: 'Logs the attempt' }]).expect(201); // AC-02 reworded, AC-04 added
    const v2 = (await prisma.requirementVersion.findFirstOrThrow({ where: { requirementId: w.requirement.id, versionNumber: 2 }, include: { criteria: true } })).criteria;
    const texts = Object.fromEntries(v2.map((x) => [x.code, x.text]));
    await edit(w, (c) => c.filter((x) => x.code !== 'AC-02' && x.code !== 'AC-04').map((x) => ({ ...x, text: texts[x.code!] }))).expect(201);
    const [f] = await flags();
    expect(f.changedCriteria).toEqual([{ code: 'AC-02', change: 'removed' }]);
  });

  it('a later statement-only edit leaves an open flag untouched', async () => {
    const w = await world();
    await w.testCaseLinked('Lockout', ['AC-01']);
    await edit(w, reword('AC-01', 'Locks after 3 failures')).expect(201);
    const before = (await flags())[0];
    const v2 = (await prisma.requirementVersion.findFirstOrThrow({ where: { requirementId: w.requirement.id, versionNumber: 2 }, include: { criteria: true } })).criteria;
    const res = await w.as(w.re).post(`/api/requirements/${w.requirement.id}/versions`).send({
      expectedVersion: 2, title: 'Requirement 1', statement: 'New statement', criteria: v2.sort((a, b) => a.number - b.number).map((x) => ({ code: x.code, text: x.text })),
    }).expect(201);
    expect(res.body).toMatchObject({ flaggedCount: 0, warnings: ['NO_CRITERIA_CHANGE'] });
    const after = (await flags())[0];
    expect([after.toRequirementVersion, after.updatedAt.getTime()]).toEqual([before.toRequirementVersion, before.updatedAt.getTime()]);
  });

  it('after a resolve, the next relevant edit opens a new flag: two rows, one resolved', async () => {
    const w = await world();
    const t = await w.testCaseLinked('Lockout', ['AC-01']);
    await edit(w, reword('AC-01', 'Locks after 3 failures')).expect(201);
    const [first] = await flags();
    await prisma.impactFlag.update({ where: { id: first.id }, data: { status: 'resolved', openMarker: null, decision: 'still_valid', resolvedById: w.reviewer.id, resolvedAt: new Date() } });
    const v2 = (await prisma.requirementVersion.findFirstOrThrow({ where: { requirementId: w.requirement.id, versionNumber: 2 }, include: { criteria: true } })).criteria;
    await w.as(w.re).post(`/api/requirements/${w.requirement.id}/versions`).send({
      expectedVersion: 2, title: 'Requirement 1', statement: 's',
      criteria: v2.sort((a, b) => a.number - b.number).map((x) => ({ code: x.code, text: x.code === 'AC-01' ? 'Locks after 2 failures' : x.text })),
    }).expect(201);
    const all = await flags();
    expect(all.map((f) => [f.status, f.fromRequirementVersion, f.toRequirementVersion])).toEqual([['resolved', 1, 2], ['open', 2, 3]]);
    expect(all.every((f) => f.testCaseVersionId === t.version.id)).toBe(true);
  });

  it('flaggedCount counts one per test case, opened and merged alike', async () => {
    const w = await world();
    await w.testCaseLinked('A', ['AC-01']);
    await w.testCaseLinked('B', ['AC-01']);
    expect((await edit(w, reword('AC-01', 'Locks after 3 failures')).expect(201)).body.flaggedCount).toBe(2);
    const v2 = (await prisma.requirementVersion.findFirstOrThrow({ where: { requirementId: w.requirement.id, versionNumber: 2 }, include: { criteria: true } })).criteria;
    const next = await w.as(w.re).post(`/api/requirements/${w.requirement.id}/versions`).send({
      expectedVersion: 2, title: 'Requirement 1', statement: 's',
      criteria: v2.sort((a, b) => a.number - b.number).map((x) => ({ code: x.code, text: x.code === 'AC-01' ? 'Locks after 2 failures' : x.text })),
    }).expect(201);
    expect(next.body.flaggedCount).toBe(2);
    expect(await prisma.impactFlag.count()).toBe(2);
  });

  it('the version audit carries flaggedCount and each flag has its own event with the editor as actor', async () => {
    const w = await world();
    await w.testCaseLinked('A', ['AC-01']);
    await edit(w, reword('AC-01', 'Locks after 3 failures')).expect(201);
    const version = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'requirement.version_created', entityId: w.requirement.id } });
    expect(version.data).toMatchObject({ from: 1, to: 2, flaggedCount: 1, criteriaChanges: { added: [], reworded: ['AC-01'], removed: [] } });
    const events = await flagEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: 'impact_flag.opened', actorId: w.re.id, entityId: (await flags())[0].id });
  });

  it('a failure after the diff rolls back the version, criteria, flags and audit (NFR-REL-001)', async () => {
    const w = await world();
    await w.testCaseLinked('A', ['AC-01']);
    const writer = app.get(AuditWriter);
    const original = writer.record.bind(writer);
    const spy = jest.spyOn(writer, 'record').mockImplementation(async (tx, event) => {
      if (event.action === 'requirement.version_created') throw new Error('injected failure');
      return original(tx, event);
    });
    try {
      const res = await edit(w, reword('AC-01', 'Locks after 3 failures'));
      expect(res.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    expect(await prisma.requirementVersion.count({ where: { requirementId: w.requirement.id } })).toBe(1);
    expect((await prisma.requirement.findUniqueOrThrow({ where: { id: w.requirement.id } })).currentVersionNumber).toBe(1);
    expect(await prisma.impactFlag.count()).toBe(0);
    expect(await prisma.auditEvent.count({ where: { entityType: 'impact_flag' } })).toBe(0);
  });

  it('STALE_EDIT, REQUIREMENT_ARCHIVED and INVALID_REFERENCE create no flags', async () => {
    const w = await world();
    await w.testCaseLinked('A', ['AC-01']);
    expect((await edit(w, reword('AC-01', 'x'), { expectedVersion: 7 }).expect(409)).body.code).toBe('STALE_EDIT');
    expect((await edit(w, (c) => [...c, { code: 'AC-99', text: 'ghost' }]).expect(400)).body.code).toBe('INVALID_REFERENCE');
    await factory.archiveRequirement(w.requirement.id);
    expect((await edit(w, reword('AC-01', 'x')).expect(409)).body.code).toBe('REQUIREMENT_ARCHIVED');
    expect(await prisma.impactFlag.count()).toBe(0);
  });

  it('two edits at once from version 1: one 201 with its flag, one 409 STALE_EDIT, no second flag', async () => {
    const w = await world();
    await w.testCaseLinked('A', ['AC-01']);
    const results = await Promise.all([edit(w, reword('AC-01', 'Locks after 3 failures')), edit(w, reword('AC-01', 'Locks after 2 failures'), {}, w.owner)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.impactFlag.count()).toBe(1);
  });
});
