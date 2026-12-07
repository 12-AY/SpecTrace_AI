import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { flagWorld, type FlagWorld } from '../impact/world';
import { createTestApp } from '../setup/test-app';

/**
 * P1 races (P1 plan section 5.3). Every round asserts the outcome set and the database invariants.
 * Nothing may return 500, and a deadlock would show up as 500 (Postgres 40P01) or as a test timeout.
 */
const ROUNDS = 20;
const rounds = Array.from({ length: ROUNDS }, (_, i) => i + 1);

describe('concurrency, P1 (NFR-REL-002)', () => {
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

  const resolve = (w: FlagWorld, who: { id: string }, body: Record<string, unknown>) => w.as(who).post(`/api/impact-flags/${w.flag.id}/resolve`).send({ expectedToVersion: 2, ...body });
  /** A relevant edit from version 2: rewords AC-01 again, so the open flag is merged (or a new one opened). */
  const edit = (w: FlagWorld, text: string, who = w.re) =>
    w.as(who).post(`/api/requirements/${w.requirement.id}/versions`).send({
      expectedVersion: 2, title: w.requirement.title, statement: 'Statement',
      criteria: [{ code: 'AC-01', text }, { code: 'AC-02', text: 'Shows a warning' }, { code: 'AC-03', text: 'Unlocks after 15 minutes' }],
    });
  const noServerError = (results: { status: number }[]) => expect(results.map((r) => r.status).filter((s) => s >= 500)).toEqual([]);

  it.each(rounds)('double resolve, round %i: one 200, one 409 ALREADY_RESOLVED, one resolved event', async () => {
    const w = await world();
    const second = await factory.user();
    await factory.membership(w.project.id, second.id, ['reviewer']);
    const results = await Promise.all([resolve(w, w.reviewer, { decision: 'still_valid' }), resolve(w, second, { decision: 'needs_update', note: 'n' })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe('ALREADY_RESOLVED');
    expect(await prisma.auditEvent.count({ where: { action: 'impact_flag.resolved' } })).toBe(1);
    expect(await prisma.impactFlag.count({ where: { status: 'open' } })).toBe(0);
  });

  it.each(rounds)('resolve against an edit that merges into the same flag, round %i: no 500, no deadlock, consistent flags', async () => {
    const w = await world();
    const [r, e] = await Promise.all([resolve(w, w.reviewer, { decision: 'still_valid' }), edit(w, `Locks after 2 failures ${Math.random()}`)]);
    noServerError([r, e]);
    expect(e.status).toBe(201);
    const flags = await prisma.impactFlag.findMany({ orderBy: { createdAt: 'asc' } });
    if (r.status === 200) {
      // The resolve won: the old flag is closed at 1->2 and the edit opened a fresh one.
      expect(flags.map((f) => [f.status, f.fromRequirementVersion, f.toRequirementVersion])).toEqual([['resolved', 1, 2], ['open', 2, 3]]);
    } else {
      // The edit merged first, so the reviewer's view (to=2) was stale and nothing was resolved.
      expect([r.status, r.body.code]).toEqual([409, 'STALE_EDIT']);
      expect(flags.map((f) => [f.status, f.fromRequirementVersion, f.toRequirementVersion])).toEqual([['open', 1, 3]]);
    }
  });

  it.each(rounds)('resolve obsolete against the archive route, round %i: archived once, one archive event, no 500', async () => {
    const w = await world();
    const [r, a] = await Promise.all([resolve(w, w.reviewer, { decision: 'obsolete', note: 'Gone' }), w.as(w.qa).post(`/api/test-cases/${w.testCase.id}/archive`)]);
    noServerError([r, a]);
    expect(r.status).toBe(200);
    expect([200, 409]).toContain(a.status);
    if (a.status === 409) expect(a.body.code).toBe('ALREADY_ARCHIVED');
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: w.testCase.id } })).lifecycle).toBe('archived');
    expect(await prisma.auditEvent.count({ where: { action: 'test_case.archived' } })).toBe(1);
  });

  it.each(rounds)('requirement archive against an edit, round %i: never an edit on an archived row, no 500', async () => {
    const w = await world();
    const [a, e] = await Promise.all([w.as(w.re).post(`/api/requirements/${w.requirement.id}/archive`), edit(w, `Locks after 2 failures ${Math.random()}`)]);
    noServerError([a, e]);
    expect(a.status).toBe(200);
    expect([201, 409]).toContain(e.status);
    if (e.status === 409) expect(e.body.code).toBe('REQUIREMENT_ARCHIVED');
    expect((await prisma.requirement.findUniqueOrThrow({ where: { id: w.requirement.id } })).status).toBe('archived');
    expect(await prisma.requirementVersion.count({ where: { requirementId: w.requirement.id } })).toBe(e.status === 201 ? 3 : 2);
  });

  it.each(rounds)('test-case archive against a review of its draft, round %i: either the review lands first or it is TEST_CASE_ARCHIVED; no 500', async () => {
    const w = await world();
    const [a, r] = await Promise.all([
      w.as(w.qa).post(`/api/test-cases/${w.testCase.id}/archive`),
      w.as(w.reviewer).post(`/api/test-case-versions/${w.version.id}/reviews`).send({ decision: 'approved' }),
    ]);
    noServerError([a, r]);
    expect(a.status).toBe(200);
    expect([201, 409]).toContain(r.status);
    if (r.status === 409) expect(r.body.code).toBe('TEST_CASE_ARCHIVED');
    expect(await prisma.review.count()).toBe(r.status === 201 ? 1 : 0);
  });

  it.each(rounds)('project archive against a requirement edit, round %i: the edit either commits whole or is PROJECT_ARCHIVED', async () => {
    const w = await world();
    const [a, e] = await Promise.all([w.as(w.owner).post(`/api/projects/${w.project.id}/archive`), edit(w, `Locks after 2 failures ${Math.random()}`)]);
    noServerError([a, e]);
    expect(a.status).toBe(200);
    expect([201, 409]).toContain(e.status);
    if (e.status === 409) expect(e.body.code).toBe('PROJECT_ARCHIVED');
    const versions = await prisma.requirementVersion.count({ where: { requirementId: w.requirement.id } });
    expect(versions).toBe(e.status === 201 ? 3 : 2);
    // A committed edit has its flag work in the same transaction: either both exist or neither.
    const flagTouched = await prisma.auditEvent.count({ where: { action: { in: ['impact_flag.opened', 'impact_flag.merged'] } } });
    expect(flagTouched).toBe(e.status === 201 ? 1 : 0);
  });

  it.each(rounds)('three-way race, round %i: resolve, a relevant edit and a test-case edit finish without a 500 or a deadlock', async () => {
    const w = await world();
    const testCaseEdit = w.as(w.qa).post(`/api/test-cases/${w.testCase.id}/versions`).send({
      expectedVersion: 1, title: 'Lockout test', steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r', links: [{ requirementId: w.requirement.id, criterionCode: 'AC-01' }],
    });
    const results = await Promise.all([resolve(w, w.reviewer, { decision: 'still_valid' }), edit(w, `Locks after 2 failures ${Math.random()}`), testCaseEdit]);
    noServerError(results);
    expect(results[1].status).toBe(201);
    expect([201, 409]).toContain(results[2].status);
    // The unique key is per version, so there is never more than one open flag for a (version, requirement).
    const open = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT test_case_version_id, requirement_id FROM impact_flag WHERE status='open' GROUP BY 1, 2 HAVING count(*) > 1) d`;
    expect(open[0].n).toBe(0);
  });

  describe('lock-holder harness (deterministic)', () => {
    it('a resolve waits for a transaction holding the flag row, then loses with ALREADY_RESOLVED', async () => {
      const w = await world();
      const holder = await connect();
      let finished = false;
      try {
        await holder.query('BEGIN');
        await holder.query('SELECT id FROM impact_flag WHERE id = $1 FOR UPDATE', [w.flag.id]);
        const pending = resolve(w, w.reviewer, { decision: 'still_valid' }).then((r) => {
          finished = true;
          return r;
        });
        await new Promise((resolveTimer) => setTimeout(resolveTimer, 600));
        expect(finished).toBe(false);
        await holder.query(
          `UPDATE impact_flag SET status='resolved', open_marker=NULL, decision='needs_update', note='holder', resolved_by_id=$2, resolved_at=now(), updated_at=now() WHERE id=$1`,
          [w.flag.id, w.owner.id],
        );
        await holder.query('COMMIT');
        const res = await pending;
        expect([res.status, res.body.code]).toEqual([409, 'ALREADY_RESOLVED']);
        expect((await prisma.impactFlag.findUniqueOrThrow({ where: { id: w.flag.id } })).decision).toBe('needs_update');
      } finally {
        await holder.query('ROLLBACK').catch(() => undefined);
        await holder.end();
      }
    });

    it('a relevant requirement edit waits for a holder of the open flag row, then merges into it', async () => {
      const w = await world();
      const holder = await connect();
      let finished = false;
      try {
        await holder.query('BEGIN');
        await holder.query('SELECT id FROM impact_flag WHERE id = $1 FOR UPDATE', [w.flag.id]);
        const pending = edit(w, 'Locks after 2 failures').then((r) => {
          finished = true;
          return r;
        });
        await new Promise((resolveTimer) => setTimeout(resolveTimer, 600));
        expect(finished).toBe(false);
        await holder.query('COMMIT');
        expect((await pending).status).toBe(201);
        const flags = await prisma.impactFlag.findMany();
        expect(flags.map((f) => [f.status, f.fromRequirementVersion, f.toRequirementVersion])).toEqual([['open', 1, 3]]);
      } finally {
        await holder.query('ROLLBACK').catch(() => undefined);
        await holder.end();
      }
    });

    it('a project archive waits for an in-flight resolve that holds the project lock', async () => {
      const w = await world();
      const holder = await connect();
      let archived = false;
      try {
        await holder.query('BEGIN');
        await holder.query('SELECT id FROM project WHERE id = $1 FOR SHARE', [w.project.id]);
        const pending = w.as(w.owner).post(`/api/projects/${w.project.id}/archive`).then((r) => {
          archived = true;
          return r;
        });
        await new Promise((resolveTimer) => setTimeout(resolveTimer, 600));
        expect(archived).toBe(false);
        await holder.query('COMMIT');
        expect((await pending).status).toBe(200);
      } finally {
        await holder.query('ROLLBACK').catch(() => undefined);
        await holder.end();
      }
      expect((await resolve(w, w.reviewer, { decision: 'still_valid' })).body.code).toBe('PROJECT_ARCHIVED');
    });
  });
});
