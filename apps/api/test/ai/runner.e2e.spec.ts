import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { RecoveryService } from '../../src/ai/recovery.service';
import { InProcessRunner } from '../../src/ai/runners/in-process.runner';
import { JOB_RUNNER } from '../../src/ai/runners/job-runner';
import { CONFIG, loadConfig } from '../../src/core/config/env';
import { connect, truncateAll } from '../setup/db';
import { createTestApp } from '../setup/test-app';
import { aiWorld, manualRunnerOf } from './world';

const until = async (check: () => Promise<boolean>, ms = 5000) => {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
};

describe('AI job runners and restart recovery', () => {
  let prisma: PrismaClient;
  let pg: Awaited<ReturnType<typeof connect>>;

  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
  });
  afterAll(async () => { await prisma.$disconnect(); await pg.end(); });
  beforeEach(async () => { await truncateAll(pg); });

  const inProcessApp = (delayMs: number) =>
    createTestApp((b) => b.overrideProvider(CONFIG).useValue({ ...loadConfig(), AI_RUNNER: 'in-process', LLM_MOCK_DELAY_MS: delayMs }));

  it('the in-process runner answers 202 without waiting for the provider, then completes the job', async () => {
    const app = await inProcessApp(700);
    try {
      const w = await aiWorld(app, prisma);
      const started = Date.now();
      const { body } = await w.analyse().expect(202);
      expect(Date.now() - started).toBeLessThan(500);
      await until(async () => (await w.job(body.id)).status === 'completed');
    } finally {
      await app.close();
    }
  });

  it('app.close() aborts the attempt in flight, which writes nothing and is left for recovery', async () => {
    const app = await inProcessApp(30_000);
    const w = await aiWorld(app, prisma);
    const { body } = await w.analyse().expect(202);
    await until(async () => (await w.job(body.id)).status === 'processing');
    await app.close();
    expect(await w.job(body.id)).toMatchObject({ status: 'processing', attempts: 1, errorCode: null });
  });

  it('never runs more than AI_CONCURRENCY attempts at once, and runs every job', async () => {
    let running = 0;
    let most = 0;
    const done: string[] = [];
    const runner = new InProcessRunner(
      {
        runAttempt: async (id) => {
          most = Math.max(most, ++running);
          await new Promise((r) => setTimeout(r, 20));
          running--;
          done.push(id);
          return { kind: 'completed' };
        },
      },
      2,
      { error: () => undefined },
    );
    ['a', 'b', 'c', 'd', 'e'].forEach((id) => runner.enqueue(id));
    await until(async () => done.length === 5);
    expect(most).toBe(2);
    await runner.stop();
  });

  it('runs a retry after its delay and survives an attempt that throws', async () => {
    const calls: string[] = [];
    const errors: string[] = [];
    const runner = new InProcessRunner(
      {
        runAttempt: async (id) => {
          calls.push(id);
          if (id === 'broken') throw new Error('database gone');
          return calls.filter((c) => c === id).length === 1 ? { kind: 'retry', delayMs: 10 } : { kind: 'completed' };
        },
      },
      1,
      { error: (msg) => errors.push(String(msg)) },
    );
    runner.enqueue('broken');
    runner.enqueue('flaky');
    await until(async () => calls.filter((c) => c === 'flaky').length === 2);
    expect(errors).toHaveLength(1);
    await runner.stop();
  });

  describe('recovery at boot', () => {
    let app: INestApplication;
    beforeAll(async () => { app = await createTestApp(); });
    afterAll(async () => { await app.close(); });

    it('re-queues interrupted jobs with attempts left, fails exhausted ones, and enqueues the queue oldest first', async () => {
      const w = await aiWorld(app, prisma);
      const second = await w.factory.requirement({ projectId: w.project.id, createdById: w.people.re });
      const base = { projectId: w.project.id, requestedById: w.people.qa };
      const first = { ...base, requirementId: w.req.requirement.id, targetRequirementVersionId: w.req.version.id };
      const other = { ...base, requirementId: second.requirement.id, targetRequirementVersionId: second.version.id };
      const interrupted = await w.factory.aiJob({ ...first, status: 'processing', attempts: 1, queuedAt: new Date('2026-02-01') });
      const exhausted = await w.factory.aiJob({ ...first, type: 'generation', status: 'processing', attempts: 3 });
      const waiting = await w.factory.aiJob({ ...other, status: 'queued', queuedAt: new Date('2026-01-01') });

      const runner = app.get<ReturnType<typeof manualRunnerOf>>(JOB_RUNNER);
      runner.enqueued.length = 0;
      await app.get(RecoveryService).recoverAtBoot();

      expect(await w.job(exhausted.id)).toMatchObject({ status: 'failed', errorCode: 'WORKER_ERROR', activeMarker: null });
      expect(await prisma.auditEvent.findMany({ where: { action: 'ai_job.failed' } })).toMatchObject([{ entityId: exhausted.id, data: { via: 'recovery', attempts: 3 } }]);
      expect(await w.job(interrupted.id)).toMatchObject({ status: 'queued', attempts: 1, activeMarker: true });
      expect(runner.enqueued).toEqual([waiting.id, interrupted.id]);
      await runner.drain();
      expect(await prisma.aiJob.count({ where: { activeMarker: true } })).toBe(0);
    });
  });
});
