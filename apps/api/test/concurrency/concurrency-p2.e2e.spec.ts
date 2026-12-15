import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { RecoveryService } from '../../src/ai/recovery.service';
import { aiWorld, manualRunnerOf, mockOf, processorOf } from '../ai/world';
import { connect, truncateAll } from '../setup/db';
import { api } from '../setup/http';
import { createTestApp } from '../setup/test-app';

/**
 * AI job races (P2 plan section 5.3). Every round asserts the outcome set and the database invariants. Nothing may
 * return 500, and a deadlock would show up as one, or as a job that ends in WORKER_ERROR instead of an allowed state.
 */
const ROUNDS = 20;
const rounds = Array.from({ length: ROUNDS }, (_, i) => i + 1);

describe('concurrency, P2 AI jobs (NFR-REL-002)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let pg: Awaited<ReturnType<typeof connect>>;

  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    app = await createTestApp();
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); await pg.end(); });
  beforeEach(async () => {
    await truncateAll(pg);
    await manualRunnerOf(app).stop();
    mockOf(app).script([]);
  });

  type World = Awaited<ReturnType<typeof aiWorld>>;
  const world = () => aiWorld(app, prisma);
  const run = (jobId: string) => processorOf(app).runAttempt(jobId);
  const drafts = () => prisma.testCaseVersion.count({ where: { source: 'ai' } });
  /** An edit through the real route that rewords both criteria. */
  const edit = (w: World) =>
    api(app, w.as('re'))
      .post(`/api/requirements/${w.req.requirement.id}/versions`)
      .send({
        expectedVersion: 1,
        title: w.req.version.title,
        statement: 'Statement',
        criteria: [{ code: 'AC-01', text: 'The link expires after 2 hours' }, { code: 'AC-02', text: 'The link works twice' }],
      });

  it.each(rounds)('two identical requests, round %i: one 202, one JOB_ALREADY_ACTIVE, one job', async () => {
    const w = await world();
    const results = await Promise.all([w.generate(1), w.generate(1, 'owner')]);
    expect(results.map((r) => r.status).sort()).toEqual([202, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe('JOB_ALREADY_ACTIVE');
    expect(await prisma.aiJob.count()).toBe(1);
    expect(await prisma.auditEvent.count({ where: { action: 'ai_job.requested' } })).toBe(1);
  });

  it.each(rounds)('analysis and generation on one version at once, round %i: both accepted', async () => {
    const w = await world();
    const results = await Promise.all([w.analyse(), w.generate(1)]);
    expect(results.map((r) => r.status)).toEqual([202, 202]);
    expect(await prisma.aiJob.count({ where: { activeMarker: true } })).toBe(2);
  });

  it.each(rounds)('generation request against a requirement edit, round %i: a job for the version current at the time, or NOT_CURRENT', async () => {
    const w = await world();
    const [requested, edited] = await Promise.all([w.generate(1), edit(w)]);
    expect(edited.status).toBe(201);
    if (requested.status === 202) expect(requested.body.targetVersionNumber).toBe(1);
    else {
      expect([requested.status, requested.body.code]).toEqual([409, 'NOT_CURRENT']);
      expect(await prisma.aiJob.count()).toBe(0);
    }
  });

  it.each(rounds)('double claim, round %i: one attempt runs and the drafts are saved once', async () => {
    const w = await world();
    const { body } = await w.generate(2).expect(202);
    const outcomes = await Promise.all([run(body.id), run(body.id)]);
    expect(outcomes.map((o) => o.kind).sort()).toEqual(['completed', 'not_claimed']);
    expect((await w.job(body.id)).attempts).toBe(1);
    expect(await drafts()).toBe(2);
  });

  it.each(rounds)('resolving a flag as obsolete against a worker save on the same requirement, round %i: both succeed', async () => {
    const w = await world();
    const version = await w.factory.requirementVersion({
      requirementId: w.req.requirement.id,
      createdById: w.people.re,
      criteria: [{ code: 'AC-01', text: 'The link expires after 2 hours' }, { code: 'AC-02', text: 'The link works only once' }],
    });
    const manual = await w.factory.testCase({ projectId: w.project.id, createdById: w.people.qa });
    await w.factory.link({ projectId: w.project.id, testCaseVersionId: manual.version.id, requirementId: w.req.requirement.id, code: 'AC-01' });
    const flag = await w.factory.flag({ projectId: w.project.id, testCaseId: manual.testCase.id, testCaseVersionId: manual.version.id, requirementId: w.req.requirement.id });
    const { body } = await w.generate(1, 'qa', version.id).expect(202);
    const [outcome, resolved] = await Promise.all([
      run(body.id),
      api(app, w.as('rev')).post(`/api/impact-flags/${flag.id}/resolve`).send({ decision: 'obsolete', note: 'Gone', expectedToVersion: 2 }),
    ]);
    expect(resolved.status).toBe(200);
    expect(outcome.kind).toBe('completed');
    expect(await drafts()).toBe(1);
  });

  it.each(rounds)('worker save against a requirement edit, round %i: every saved draft is flagged, or none is saved', async () => {
    const w = await world();
    const { body } = await w.generate(2).expect(202);
    const [, edited] = await Promise.all([run(body.id), edit(w)]);
    expect(edited.status).toBe(201);
    const job = await w.job(body.id);
    if (job.status === 'completed') {
      expect(await drafts()).toBe(2);
      expect(await prisma.impactFlag.count({ where: { status: 'open', fromRequirementVersion: 1, toRequirementVersion: 2 } })).toBe(2);
    } else {
      expect([job.status, job.errorCode]).toEqual(['failed', 'NOT_CURRENT']);
      expect(await drafts()).toBe(0);
    }
  });

  it.each(rounds)('worker save against a requirement archive, round %i: saved before it, or TARGET_ARCHIVED', async () => {
    const w = await world();
    const { body } = await w.generate(1).expect(202);
    const [, archived] = await Promise.all([run(body.id), api(app, w.as('re')).post(`/api/requirements/${w.req.requirement.id}/archive`)]);
    expect(archived.status).toBe(200);
    const job = await w.job(body.id);
    if (job.status === 'completed') expect(await drafts()).toBe(1);
    else {
      expect([job.status, job.errorCode]).toEqual(['failed', 'TARGET_ARCHIVED']);
      expect(await drafts()).toBe(0);
    }
  });

  it.each(rounds)('worker save against a project archive, round %i: saved before it, or TARGET_ARCHIVED', async () => {
    const w = await world();
    const { body } = await w.generate(1).expect(202);
    const [, archived] = await Promise.all([run(body.id), api(app, w.as('owner')).post(`/api/projects/${w.project.id}/archive`)]);
    expect(archived.status).toBe(200);
    const job = await w.job(body.id);
    if (job.status === 'completed') expect(await drafts()).toBe(1);
    else {
      expect([job.status, job.errorCode]).toEqual(['failed', 'TARGET_ARCHIVED']);
      expect(await drafts()).toBe(0);
    }
  });

  it.each(rounds)('recovery during an attempt, round %i: exactly one set of drafts', async () => {
    const w = await world();
    const { body } = await w.generate(2).expect(202);
    const first = run(body.id);
    await app.get(RecoveryService).recoverAtBoot();
    const outcomes = [await first, await run(body.id)];
    // Either recovery re-queued the running attempt (one of the two is then stale or finds nothing), or it came too late or too early.
    expect(outcomes.filter((o) => o.kind === 'completed')).toHaveLength(1);
    expect(await drafts()).toBe(2);
    expect((await w.job(body.id)).status).toBe('completed');
  });

  it.each(rounds)('a new request against the save that finishes the previous job, round %i: 202 or JOB_ALREADY_ACTIVE', async () => {
    const w = await world();
    const { body } = await w.analyse().expect(202);
    const [, again] = await Promise.all([run(body.id), w.analyse()]);
    expect([202, 409]).toContain(again.status);
    if (again.status === 409) expect(again.body.code).toBe('JOB_ALREADY_ACTIVE');
    expect(await prisma.aiJob.count({ where: { activeMarker: true } })).toBeLessThanOrEqual(1);
  });

  describe('lock-holder harness (deterministic)', () => {
    const pause = () => new Promise((done) => setTimeout(done, 600));

    /** Holds the requirement row in a raw transaction while `blocked` starts, checks that it waits, then lets `release` end the transaction. */
    async function whileLocked<T>(w: World, blocked: () => PromiseLike<T>, release: (holder: Awaited<ReturnType<typeof connect>>) => Promise<unknown>): Promise<T> {
      const holder = await connect();
      let finished = false;
      try {
        await holder.query('BEGIN');
        await holder.query('SELECT id FROM requirement WHERE id = $1 FOR UPDATE', [w.req.requirement.id]);
        const pending = Promise.resolve(blocked()).then((value) => {
          finished = true;
          return value;
        });
        await pause();
        expect(finished).toBe(false);
        await release(holder);
        return await pending;
      } finally {
        await holder.query('ROLLBACK').catch(() => undefined);
        await holder.end();
      }
    }

    it('the worker save waits behind a version bump, then fails NOT_CURRENT', async () => {
      const w = await world();
      const { body } = await w.generate(1).expect(202);
      const outcome = await whileLocked(w, () => run(body.id), async (holder) => {
        await holder.query('UPDATE requirement SET current_version_number = 2 WHERE id = $1', [w.req.requirement.id]);
        await holder.query('COMMIT');
      });
      expect(outcome.kind).toBe('failed');
      expect((await w.job(body.id)).errorCode).toBe('NOT_CURRENT');
      expect(await drafts()).toBe(0);
    });

    it('the worker save waits behind an archive, then fails TARGET_ARCHIVED', async () => {
      const w = await world();
      const { body } = await w.generate(1).expect(202);
      const outcome = await whileLocked(w, () => run(body.id), async (holder) => {
        await holder.query(`UPDATE requirement SET status_before_archive = status, status = 'archived', archived_at = now() WHERE id = $1`, [w.req.requirement.id]);
        await holder.query('COMMIT');
      });
      expect(outcome.kind).toBe('failed');
      expect((await w.job(body.id)).errorCode).toBe('TARGET_ARCHIVED');
      expect(await drafts()).toBe(0);
    });

    it('a generation request waits for the holder, then succeeds after it rolls back', async () => {
      const w = await world();
      const res = await whileLocked(w, () => w.generate(1), (holder) => holder.query('ROLLBACK'));
      expect(res.status).toBe(202);
    });
  });
});
