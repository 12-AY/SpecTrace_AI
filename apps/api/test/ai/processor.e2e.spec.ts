import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { JOB_ERROR_MESSAGES } from '@spectrace/shared';
import { ProviderError } from '../../src/ai/providers/llm-provider';
import { CONFIG, loadConfig } from '../../src/core/config/env';
import { TestCasesService } from '../../src/test-cases/test-cases.service';
import { connect, truncateAll } from '../setup/db';
import { api } from '../setup/http';
import { createTestApp } from '../setup/test-app';
import { aiWorld, manualRunnerOf, mockOf, processorOf } from './world';

const draft = (criteria: string[], title = 'Draft') => ({ title, preconditions: null, steps: [{ action: 'a', expected: 'b' }], expectedResult: 'r', criteria });

describe('AI job processor', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let pg: Awaited<ReturnType<typeof connect>>;

  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    app = await createTestApp((b) => b.overrideProvider(CONFIG).useValue({ ...loadConfig(), LLM_TIMEOUT_MS: 200 }));
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); await pg.end(); });
  beforeEach(async () => {
    await truncateAll(pg);
    await manualRunnerOf(app).stop();
    manualRunnerOf(app).delays.length = 0;
    mockOf(app).script([]);
    mockOf(app).requests.length = 0;
  });
  afterEach(() => jest.restoreAllMocks());

  const world = () => aiWorld(app, prisma);
  const drain = () => manualRunnerOf(app).drain();
  const drafts = () => prisma.testCaseVersion.findMany({ where: { source: 'ai' }, include: { links: true } });

  it('a completed analysis stores the findings, provider and model, clears the active marker and writes ai_job.completed', async () => {
    const w = await world();
    const { body } = await w.analyse().expect(202);
    await drain();
    const job = await w.job(body.id);
    expect(job).toMatchObject({ status: 'completed', attempts: 1, provider: 'mock', model: 'mock-1', activeMarker: null, errorCode: null });
    expect(job.finishedAt).not.toBeNull();
    // The mock reports the one criterion without a number in it.
    expect(job.result).toMatchObject({ findings: [{ criterion: 'AC-02' }], droppedCodes: [] });
    expect(await prisma.auditEvent.findMany({ where: { action: 'ai_job.completed' } })).toMatchObject([{ entityId: body.id, actorId: w.people.qa }]);
  });

  it('analysis findings that cite unknown codes are dropped and listed in droppedCodes', async () => {
    const w = await world();
    mockOf(app).script([{ json: { findings: [{ criterion: 'AC-01', issue: 'vague' }, { criterion: 'AC-99', issue: 'invented' }] } }]);
    const { body } = await w.analyse().expect(202);
    await drain();
    expect((await w.job(body.id)).result).toEqual({ findings: [{ criterion: 'AC-01', issue: 'vague' }], droppedCodes: ['AC-99'] });
  });

  it('a completed generation saves drafts with source ai, the requester as author, the job id and links at the target version', async () => {
    const w = await world();
    const { body } = await w.generate(2).expect(202);
    await drain();
    expect((await w.job(body.id)).status).toBe('completed');
    const saved = await drafts();
    expect(saved).toHaveLength(2);
    for (const v of saved) {
      expect(v).toMatchObject({ projectId: w.project.id, status: 'draft', source: 'ai', aiJobId: body.id, createdById: w.people.qa, versionNumber: 1 });
      expect(v.links).toMatchObject([{ requirementId: w.req.requirement.id, linkedAtRequirementVersion: 1 }]);
    }
    const events = await prisma.auditEvent.findMany({ where: { action: 'test_case.created' } });
    expect(events).toHaveLength(2);
    expect(events.every((e) => e.actorId === w.people.qa && (e.data as { aiJobId: string }).aiJobId === body.id)).toBe(true);
  });

  it('cited codes missing from the version are dropped, and a draft left with none is dropped', async () => {
    const w = await world();
    mockOf(app).script([{ json: { drafts: [draft(['AC-01', 'AC-99', 'AC-01']), draft(['AC-98'])] } }]);
    const { body } = await w.generate(2).expect(202);
    await drain();
    expect((await w.job(body.id)).result).toMatchObject({ requested: 2, droppedDrafts: 1, droppedCodes: ['AC-99', 'AC-98'] });
    const saved = await drafts();
    expect(saved).toHaveLength(1);
    expect(saved[0].links.map((l) => l.criterionCode)).toEqual(['AC-01']);
  });

  it('generation fails NO_VALID_CRITERIA at once and saves nothing when no draft keeps a valid code', async () => {
    const w = await world();
    mockOf(app).script([{ json: { drafts: [draft(['AC-99'])] } }]);
    const { body } = await w.generate(1).expect(202);
    await drain();
    expect(await w.job(body.id)).toMatchObject({ status: 'failed', errorCode: 'NO_VALID_CRITERIA', attempts: 1 });
    expect(await drafts()).toHaveLength(0);
  });

  it('invalid output is retried, then fails INVALID_OUTPUT and saves nothing', async () => {
    const w = await world();
    mockOf(app).script(Array(3).fill({ json: { nope: true } }));
    const { body } = await w.generate(1).expect(202);
    await drain();
    expect(await w.job(body.id)).toMatchObject({ status: 'failed', errorCode: 'INVALID_OUTPUT', attempts: 3, result: null });
    expect(await drafts()).toHaveLength(0);
  });

  it('a provider call is aborted after LLM_TIMEOUT_MS and counts as PROVIDER_TIMEOUT', async () => {
    const w = await world();
    mockOf(app).script(Array(3).fill({ hang: true }));
    const { body } = await w.analyse().expect(202);
    await drain();
    expect(await w.job(body.id)).toMatchObject({ status: 'failed', errorCode: 'PROVIDER_TIMEOUT', attempts: 3 });
  });

  it('a retryable failure re-queues with delays of 2000 then 4000 ms and fails after the third attempt', async () => {
    const w = await world();
    mockOf(app).script(Array(3).fill({ error: new ProviderError('http', 503) }));
    const { body } = await w.analyse().expect(202);
    await drain();
    expect(manualRunnerOf(app).delays).toEqual([2000, 4000]);
    expect(await w.job(body.id)).toMatchObject({ status: 'failed', errorCode: 'PROVIDER_ERROR', attempts: 3, activeMarker: null });
    expect(await prisma.auditEvent.count({ where: { action: 'ai_job.failed' } })).toBe(1);
  });

  it('two failures then a success completes the job with attempts 3', async () => {
    const w = await world();
    mockOf(app).script([{ error: new ProviderError('network') }, { error: new ProviderError('truncated') }]);
    const { body } = await w.analyse().expect(202);
    await drain();
    expect(await w.job(body.id)).toMatchObject({ status: 'completed', attempts: 3, errorCode: null, errorMessage: null });
  });

  it('a 400 from the provider fails at once with PROVIDER_ERROR', async () => {
    const w = await world();
    mockOf(app).script([{ error: new ProviderError('http', 400) }]);
    const { body } = await w.analyse().expect(202);
    await drain();
    expect(await w.job(body.id)).toMatchObject({ status: 'failed', errorCode: 'PROVIDER_ERROR', attempts: 1, errorMessage: `${JOB_ERROR_MESSAGES.PROVIDER_ERROR} (HTTP 400)` });
  });

  it.each(['requirement', 'project'] as const)('archiving the %s before the run fails the job TARGET_ARCHIVED and saves nothing', async (what) => {
    const w = await world();
    const { body } = await w.generate(1).expect(202);
    if (what === 'requirement') await w.factory.archiveRequirement(w.req.requirement.id);
    else await w.factory.archiveProject(w.project.id);
    await drain();
    expect(await w.job(body.id)).toMatchObject({ status: 'failed', errorCode: 'TARGET_ARCHIVED', attempts: 1 });
    expect(await drafts()).toHaveLength(0);
    expect(mockOf(app).requests).toHaveLength(0);
  });

  it('a requirement edit while the model is working fails generation NOT_CURRENT; analysis still completes', async () => {
    const w = await world();
    const generation = (await w.generate(1).expect(202)).body.id;
    const analysis = (await w.analyse().expect(202)).body.id;
    const llm = mockOf(app);
    const original = llm.complete.bind(llm);
    let edited = false;
    // The edit lands after the precheck and before the save, so only the save's own check can catch it.
    jest.spyOn(llm, 'complete').mockImplementation(async (request) => {
      const reply = await original(request);
      if (!edited) {
        edited = true;
        await w.bumpRequirement();
      }
      return reply;
    });
    await drain();
    expect(await w.job(generation)).toMatchObject({ status: 'failed', errorCode: 'NOT_CURRENT' });
    expect((await w.job(analysis)).status).toBe('completed');
    expect(await drafts()).toHaveLength(0);
  });

  it('an unexpected error in the save is retried as WORKER_ERROR and rolls back every draft', async () => {
    const w = await world();
    const service = app.get(TestCasesService);
    const original = service.createAiDraftInTx.bind(service);
    let calls = 0;
    jest.spyOn(service, 'createAiDraftInTx').mockImplementation((...args) => {
      calls += 1;
      // Fails on the second draft of the first attempt, after the first draft was inserted.
      return calls === 2 ? Promise.reject(new Error('disk full')) : original(...args);
    });
    const { body } = await w.generate(2).expect(202);
    await drain();
    expect(await w.job(body.id)).toMatchObject({ status: 'completed', attempts: 2 });
    expect(await drafts()).toHaveLength(2);
  });

  it('nothing stored on a failed job contains provider text, the prompt or the key', async () => {
    const w = await world();
    mockOf(app).script(Array(3).fill({ error: new Error('SECRET sk-live-123 provider said no') }));
    const { body } = await w.analyse().expect(202);
    await drain();
    const job = await w.job(body.id);
    expect(job).toMatchObject({ errorCode: 'WORKER_ERROR', errorMessage: JOB_ERROR_MESSAGES.WORKER_ERROR });
    expect(JSON.stringify(job)).not.toMatch(/SECRET|sk-live|untrusted/);
  });

  it('the provider receives only requirement text and criteria: no email, name, user id or project name', async () => {
    const w = await world();
    await w.generate(1).expect(202);
    await drain();
    const sent = JSON.stringify(mockOf(app).requests.map((r) => [r.system, r.user]));
    expect(sent).toContain('The link works only once');
    const users = await prisma.user.findMany();
    for (const secret of [...users.flatMap((u) => [u.email, u.displayName, u.id]), w.project.name, w.project.id, w.req.requirement.id]) {
      expect(sent).not.toContain(secret);
    }
  });

  it('a stale attempt writes nothing and leaves the newer attempt in charge', async () => {
    const w = await world();
    const { body } = await w.generate(1).expect(202);
    const llm = mockOf(app);
    const original = llm.complete.bind(llm);
    jest.spyOn(llm, 'complete').mockImplementationOnce(async (request) => {
      const reply = await original(request);
      // While attempt 1 waits, something re-queues the job and attempt 2 finishes it.
      await prisma.$executeRaw`UPDATE ai_job SET status = 'queued' WHERE id = ${body.id}::uuid`;
      expect(await processorOf(app).runAttempt(body.id)).toEqual({ kind: 'completed' });
      return reply;
    });
    expect(await processorOf(app).runAttempt(body.id)).toEqual({ kind: 'stale' });
    expect(await w.job(body.id)).toMatchObject({ status: 'completed', attempts: 2 });
    expect(await drafts()).toHaveLength(1);
  });

  it('two runners cannot both claim a job', async () => {
    const w = await world();
    const { body } = await w.generate(2).expect(202);
    const outcomes = await Promise.all([processorOf(app).runAttempt(body.id), processorOf(app).runAttempt(body.id)]);
    expect(outcomes.map((o) => o.kind).sort()).toEqual(['completed', 'not_claimed']);
    expect(await drafts()).toHaveLength(2);
  });

  it('SELF_REVIEW: the requester cannot review a draft the worker saved for them; another reviewer can', async () => {
    const w = await world();
    await w.generate(1, 'qarev').expect(202);
    await drain();
    const [saved] = await drafts();
    const review = (who: string) => api(app, w.as(who)).post(`/api/test-case-versions/${saved.id}/reviews`).send({ decision: 'approved' });
    expect((await review('qarev').expect(403)).body.code).toBe('SELF_REVIEW');
    await review('rev').expect(201);
  });

  it('a job failed by the worker is counted on the dashboard', async () => {
    const w = await world();
    mockOf(app).script([{ error: new ProviderError('http', 401) }]);
    const { body } = await w.analyse().expect(202);
    await drain();
    const res = await api(app, w.as('rev')).get(`/api/projects/${w.project.id}/dashboard`).expect(200);
    expect(res.body.failedJobs).toMatchObject({ count7d: 1, latest: [{ id: body.id, errorCode: 'PROVIDER_ERROR' }] });
  });
});
