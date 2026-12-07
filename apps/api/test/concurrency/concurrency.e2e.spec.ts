import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { Client } from 'pg';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api } from '../setup/http';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';

/**
 * NFR-REL-002: every race ends with exactly one winner and consistent rows.
 * Assertions are about outcomes and invariants, never about timing, so a slow machine cannot make them flaky.
 */
const ROUNDS = 20;
const rounds = Array.from({ length: ROUNDS }, (_, i) => i + 1);

describe('concurrency (NFR-REL-002)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let factory: Factory;
  let pg: Client;
  let projectId: string;
  const u: Record<string, string> = {};
  const as = (n: string) => cookieFor(app, u[n]);

  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    factory = new Factory(prisma);
    app = await createTestApp();
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); await pg.end(); });

  beforeEach(async () => {
    await truncateAll(pg);
    for (const n of ['owner', 'owner2', 'qa', 'qa2', 'rev', 'rev2', 're']) u[n] = (await factory.user({ email: `${n}@example.test` })).id;
    const { project } = await factory.project({ ownerId: u.owner });
    projectId = project.id;
    await factory.membership(projectId, u.owner2, ['owner']);
    await factory.membership(projectId, u.qa, ['qa_engineer']);
    await factory.membership(projectId, u.qa2, ['qa_engineer']);
    await factory.membership(projectId, u.rev, ['reviewer']);
    await factory.membership(projectId, u.rev2, ['reviewer']);
    await factory.membership(projectId, u.re, ['requirements_engineer']);
  });

  const statuses = (results: { status: number }[]) => results.map((r) => r.status).sort();
  const codes = (results: { body: { code?: string } }[]) => results.map((r) => r.body.code).filter(Boolean);

  it.each(rounds)('double review, round %i: one 201, one 409 ALREADY_REVIEWED, one review row, status matches the winner', async (round) => {
    const { version } = await factory.testCase({ projectId, createdById: u.qa, title: `Case ${round}` });
    const post = (who: string, decision: 'approved' | 'rejected') =>
      api(app, as(who)).post(`/api/test-case-versions/${version.id}/reviews`).send(decision === 'approved' ? { decision } : { decision, feedback: 'No' });
    const results = await Promise.all([post('rev', 'approved'), post('rev2', 'rejected')]);
    expect(statuses(results)).toEqual([201, 409]);
    expect(codes(results)).toEqual(['ALREADY_REVIEWED']);
    const reviews = await prisma.review.findMany({ where: { testCaseVersionId: version.id } });
    expect(reviews).toHaveLength(1);
    expect((await prisma.testCaseVersion.findUniqueOrThrow({ where: { id: version.id } })).status).toBe(reviews[0].decision);
    expect(await prisma.auditEvent.count({ where: { action: 'test_case_version.reviewed' } })).toBe(1);
  });

  it.each(rounds)('the same reviewer double-clicking, round %i: one review only', async (round) => {
    const { version } = await factory.testCase({ projectId, createdById: u.qa, title: `Case ${round}` });
    const post = () => api(app, as('rev')).post(`/api/test-case-versions/${version.id}/reviews`).send({ decision: 'approved' });
    const results = await Promise.all([post(), post(), post()]);
    expect(statuses(results)).toEqual([201, 409, 409]);
    expect(await prisma.review.count({ where: { testCaseVersionId: version.id } })).toBe(1);
  });

  it.each(rounds)('two owners demoting each other, round %i: one 200, one 409 LAST_OWNER, one owner left', async () => {
    await prisma.membership.updateMany({ where: { projectId, userId: { in: [u.owner, u.owner2] } }, data: { roles: ['owner'] } });
    const demote = (who: string, target: string) => api(app, as(who)).patch(`/api/projects/${projectId}/members/${u[target]}`).send({ roles: ['reviewer'] });
    const results = await Promise.all([demote('owner', 'owner2'), demote('owner2', 'owner')]);
    expect(statuses(results)).toEqual([200, 409]);
    expect(codes(results)).toEqual(['LAST_OWNER']);
    const owners = await prisma.membership.findMany({ where: { projectId, roles: { has: 'owner' } } });
    expect(owners).toHaveLength(1);
  });

  it.each(rounds)('two owners removing each other, round %i: one owner always remains', async () => {
    await prisma.membership.updateMany({ where: { projectId, userId: { in: [u.owner, u.owner2] } }, data: { roles: ['owner'] } });
    const remove = (who: string, target: string) => api(app, as(who)).delete(`/api/projects/${projectId}/members/${u[target]}`);
    const results = await Promise.all([remove('owner', 'owner2'), remove('owner2', 'owner')]);
    expect(statuses(results)).toEqual([200, 409]);
    expect(await prisma.membership.count({ where: { projectId, roles: { has: 'owner' } } })).toBe(1);
  });

  it.each(rounds)('identical requirement titles, round %i: one 201, one 409 DUPLICATE_TITLE, one row', async (round) => {
    const create = (title: string, who: string) =>
      api(app, as(who)).post(`/api/projects/${projectId}/requirements`).send({ title, statement: 's', criteria: [{ text: 'c' }] });
    // The second spelling differs only in case and spacing, which the unique title key treats as the same.
    const results = await Promise.all([create(`Login ${round}`, 're'), create(`  login   ${round} `, 'owner')]);
    expect(statuses(results)).toEqual([201, 409]);
    expect(codes(results)).toEqual(['DUPLICATE_TITLE']);
    expect(await prisma.requirement.count({ where: { projectId } })).toBe(1);
  });

  it.each(rounds)('identical test-case titles, round %i: both succeed (only requirement titles are unique), with distinct ids and version 1 each', async (round) => {
    const create = (who: string) =>
      api(app, as(who)).post(`/api/projects/${projectId}/test-cases`).send({ title: `Case ${round}`, steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r' });
    const results = await Promise.all([create('qa'), create('qa2')]);
    expect(statuses(results)).toEqual([201, 201]);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(2);
    expect(await prisma.testCaseVersion.count({ where: { projectId, versionNumber: 1 } })).toBe(2);
  });

  it.each(rounds)('two edits from the same requirement version, round %i: one 201, one 409 STALE_EDIT, versions contiguous, codes never reused', async () => {
    const { requirement } = await factory.requirement({ projectId, createdById: u.re, criteria: ['One'] });
    const edit = (who: string, text: string) =>
      api(app, as(who)).post(`/api/requirements/${requirement.id}/versions`).send({
        expectedVersion: 1, title: 'Same title', statement: 's', criteria: [{ code: 'AC-01', text: 'One' }, { text }],
      });
    const results = await Promise.all([edit('re', 'Two A'), edit('owner', 'Two B')]);
    expect(statuses(results)).toEqual([201, 409]);
    expect(codes(results)).toEqual(['STALE_EDIT']);
    const versions = await prisma.requirementVersion.findMany({ where: { requirementId: requirement.id }, orderBy: { versionNumber: 'asc' } });
    expect(versions.map((v) => v.versionNumber)).toEqual([1, 2]);
    const codesOfV2 = (await prisma.acceptanceCriterion.findMany({ where: { requirementVersionId: versions[1].id }, orderBy: { number: 'asc' } })).map((c) => c.code);
    expect(codesOfV2).toEqual(['AC-01', 'AC-02']);
    expect((await prisma.requirement.findUniqueOrThrow({ where: { id: requirement.id } })).currentVersionNumber).toBe(2);
  });

  it.each(rounds)('two edits from the same test-case version, round %i: one 201, one 409 STALE_EDIT, versions contiguous', async (round) => {
    const { testCase } = await factory.testCase({ projectId, createdById: u.qa, title: `Case ${round}` });
    const edit = (who: string, title: string) =>
      api(app, as(who)).post(`/api/test-cases/${testCase.id}/versions`).send({ expectedVersion: 1, title, steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r' });
    const results = await Promise.all([edit('qa', `Edit A ${round}`), edit('qa2', `Edit B ${round}`)]);
    expect(statuses(results)).toEqual([201, 409]);
    expect(codes(results)).toEqual(['STALE_EDIT']);
    const versions = await prisma.testCaseVersion.findMany({ where: { testCaseId: testCase.id }, orderBy: { versionNumber: 'asc' } });
    expect(versions.map((v) => v.versionNumber)).toEqual([1, 2]);
    const parent = await prisma.testCase.findUniqueOrThrow({ where: { id: testCase.id } });
    expect([parent.currentVersionNumber, parent.currentStatus]).toEqual([2, 'draft']);
  });

  it.each(rounds)('review racing an edit, round %i: either the review lands on v1 and v2 stays a draft, or it is refused as NOT_CURRENT', async (round) => {
    const { testCase, version } = await factory.testCase({ projectId, createdById: u.qa, title: `Case ${round}` });
    const review = api(app, as('rev')).post(`/api/test-case-versions/${version.id}/reviews`).send({ decision: 'approved' });
    const edit = api(app, as('qa')).post(`/api/test-cases/${testCase.id}/versions`).send({ expectedVersion: 1, title: `Case ${round}`, steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r' });
    const [r, e] = await Promise.all([review, edit]);
    expect(e.status).toBe(201);
    expect([201, 409]).toContain(r.status);
    if (r.status === 409) expect(r.body.code).toBe('NOT_CURRENT');
    const v2 = await prisma.testCaseVersion.findFirstOrThrow({ where: { testCaseId: testCase.id, versionNumber: 2 } });
    // An approval never carries to the new draft, whichever side won.
    expect(v2.status).toBe('draft');
    expect(await prisma.review.count({ where: { testCaseVersionId: v2.id } })).toBe(0);
  });

  describe('lock-holder harness (deterministic)', () => {
    /** A raw transaction holds the row lock; the request must wait for it and then lose to what the holder committed. */
    it('a review waits for a transaction that holds the test-case row, then gets ALREADY_REVIEWED', async () => {
      const { testCase, version } = await factory.testCase({ projectId, createdById: u.qa });
      const holder = await connect();
      let finished = false;
      try {
        await holder.query('BEGIN');
        await holder.query('SELECT id FROM test_case WHERE id = $1 FOR UPDATE', [testCase.id]);

        const pending = api(app, as('rev')).post(`/api/test-case-versions/${version.id}/reviews`).send({ decision: 'approved' }).then((r) => {
          finished = true;
          return r;
        });
        await new Promise((resolve) => setTimeout(resolve, 600));
        expect(finished).toBe(false); // it is waiting on the lock, not racing past it

        // The holder wins: its review and status change commit while the request waits.
        await holder.query(`INSERT INTO review(test_case_version_id, project_id, reviewer_id, decision) VALUES ($1, $2, $3, 'approved')`, [version.id, projectId, u.rev2]);
        await holder.query(`UPDATE test_case_version SET status = 'approved' WHERE id = $1`, [version.id]);
        await holder.query('COMMIT');

        const res = await pending;
        expect([res.status, res.body.code]).toEqual([409, 'ALREADY_REVIEWED']);
        expect(await prisma.review.count({ where: { testCaseVersionId: version.id } })).toBe(1);
      } finally {
        await holder.query('ROLLBACK').catch(() => undefined);
        await holder.end();
      }
    });

    it('a review waits on the lock and then succeeds when the holder rolls back', async () => {
      const { testCase, version } = await factory.testCase({ projectId, createdById: u.qa });
      const holder = await connect();
      let finished = false;
      try {
        await holder.query('BEGIN');
        await holder.query('SELECT id FROM test_case WHERE id = $1 FOR UPDATE', [testCase.id]);
        const pending = api(app, as('rev')).post(`/api/test-case-versions/${version.id}/reviews`).send({ decision: 'approved' }).then((r) => {
          finished = true;
          return r;
        });
        await new Promise((resolve) => setTimeout(resolve, 600));
        expect(finished).toBe(false);
        await holder.query('ROLLBACK');
        expect((await pending).status).toBe(201);
        expect(await prisma.review.count({ where: { testCaseVersionId: version.id } })).toBe(1);
      } finally {
        await holder.query('ROLLBACK').catch(() => undefined);
        await holder.end();
      }
    });
  });
});
