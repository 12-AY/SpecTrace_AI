import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { JOB_ERROR_MESSAGES } from '@spectrace/shared';
import { AuditWriter } from '../../src/audit/audit.writer';
import { connect, truncateAll } from '../setup/db';
import { api } from '../setup/http';
import { createTestApp } from '../setup/test-app';
import { aiWorld, manualRunnerOf } from './world';

describe('AI job routes (38-41)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let pg: Awaited<ReturnType<typeof connect>>;

  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    app = await createTestApp();
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); await pg.end(); });
  beforeEach(async () => { await truncateAll(pg); });
  afterEach(() => jest.restoreAllMocks());

  const world = () => aiWorld(app, prisma);

  it('analysis on the current version returns 202 with a queued job, a Location header and an ai_job.requested event', async () => {
    const w = await world();
    const res = await w.analyse().expect(202);
    expect(res.body).toMatchObject({ type: 'analysis', status: 'queued', result: null, drafts: [], attempts: 0, targetVersionNumber: 1, requestedById: w.people.qa });
    expect(res.headers.location).toBe(`/api/ai-jobs/${res.body.id}`);
    expect(manualRunnerOf(app).enqueued).toContain(res.body.id);
    const events = await prisma.auditEvent.findMany({ where: { action: 'ai_job.requested' } });
    expect(events).toMatchObject([{ entityId: res.body.id, actorId: w.people.qa }]);
  });

  it('analysis on an older version returns 202, generation on it is 409 NOT_CURRENT', async () => {
    const w = await world();
    await w.bumpRequirement();
    await w.analyse().expect(202);
    expect((await w.generate().expect(409)).body.code).toBe('NOT_CURRENT');
  });

  it('generation with count 3 returns 202 and stores requested_count 3', async () => {
    const w = await world();
    const res = await w.generate(3).expect(202);
    expect(res.body).toMatchObject({ type: 'generation', requestedCount: 3 });
    expect((await w.job(res.body.id)).requestedCount).toBe(3);
  });

  it('generation with count 0, 11 or missing is 400 VALIDATION_FAILED and writes nothing', async () => {
    const w = await world();
    for (const count of [0, 11, undefined]) {
      expect((await w.generate(count ?? null).expect(400)).body.code).toBe('VALIDATION_FAILED');
    }
    expect(await prisma.aiJob.count()).toBe(0);
  });

  it('a second active request of the same type on a version is 409 JOB_ALREADY_ACTIVE; the other type is 202', async () => {
    const w = await world();
    await w.analyse().expect(202);
    expect((await w.analyse().expect(409)).body.code).toBe('JOB_ALREADY_ACTIVE');
    await w.generate().expect(202);
    expect(await prisma.aiJob.count()).toBe(2);
    expect(await prisma.auditEvent.count({ where: { action: 'ai_job.requested' } })).toBe(2);
  });

  it('a new request is accepted once the previous job of that version and type is finished', async () => {
    const w = await world();
    await w.analyse().expect(202);
    await manualRunnerOf(app).drain();
    await w.analyse().expect(202);
  });

  it('requests on an archived requirement are 409 REQUIREMENT_ARCHIVED; in an archived project 409 PROJECT_ARCHIVED', async () => {
    const w = await world();
    await w.factory.archiveRequirement(w.req.requirement.id);
    expect((await w.analyse().expect(409)).body.code).toBe('REQUIREMENT_ARCHIVED');
    expect((await w.generate().expect(409)).body.code).toBe('REQUIREMENT_ARCHIVED');
    await w.factory.archiveProject(w.project.id);
    expect((await w.analyse().expect(409)).body.code).toBe('PROJECT_ARCHIVED');
    expect(await prisma.aiJob.count()).toBe(0);
  });

  it('generation on a non-current version of an archived requirement gives NOT_CURRENT before REQUIREMENT_ARCHIVED', async () => {
    const w = await world();
    await w.bumpRequirement();
    await w.factory.archiveRequirement(w.req.requirement.id);
    expect((await w.generate().expect(409)).body.code).toBe('NOT_CURRENT');
    expect((await w.analyse().expect(409)).body.code).toBe('REQUIREMENT_ARCHIVED');
  });

  it('a request that fails after the insert writes nothing and enqueues nothing', async () => {
    const w = await world();
    const before = manualRunnerOf(app).enqueued.length;
    jest.spyOn(app.get(AuditWriter), 'record').mockRejectedValueOnce(new Error('audit down'));
    await w.analyse().expect(500);
    expect(await prisma.aiJob.count()).toBe(0);
    expect(manualRunnerOf(app).enqueued.length).toBe(before);
  });

  it('GET /api/ai-jobs/:id returns the finished job with its result and the drafts read from the relation', async () => {
    const w = await world();
    const { body } = await w.generate(2).expect(202);
    await manualRunnerOf(app).drain();
    const res = await api(app, w.as('rev')).get(`/api/ai-jobs/${body.id}`).expect(200);
    expect(res.body).toMatchObject({ status: 'completed', provider: 'mock', model: 'mock-1', requirementTitle: w.req.version.title });
    expect(res.body.drafts).toHaveLength(2);
    expect(res.body.result.versionIds.sort()).toEqual(res.body.drafts.map((d: { testCaseVersionId: string }) => d.testCaseVersionId).sort());
  });

  it('the job list filters by status, type and requirementId, newest first, with the envelope', async () => {
    const w = await world();
    const base = { projectId: w.project.id, requirementId: w.req.requirement.id, targetRequirementVersionId: w.req.version.id, requestedById: w.people.qa };
    const old = await w.factory.aiJob({ ...base, status: 'failed', queuedAt: new Date('2026-01-01') });
    const done = await w.factory.aiJob({ ...base, status: 'completed', type: 'generation', queuedAt: new Date('2026-02-01') });
    const list = async (query: string) => (await api(app, w.as('rev')).get(`/api/projects/${w.project.id}/ai-jobs${query}`).expect(200)).body;
    const all = await list('');
    expect(all).toMatchObject({ page: 1, pageSize: 20, total: 2 });
    expect(all.items.map((j: { id: string }) => j.id)).toEqual([done.id, old.id]);
    expect((await list('?status=failed')).items).toMatchObject([{ id: old.id }]);
    expect((await list('?type=generation')).items).toMatchObject([{ id: done.id }]);
    expect((await list(`?requirementId=${w.req.requirement.id}`)).total).toBe(2);
    expect((await list('?requirementId=00000000-0000-4000-8000-000000000000')).total).toBe(0);
  });

  it('errorMessage on a job the worker failed is the fixed message for its code', async () => {
    const w = await world();
    await w.bumpRequirement();
    const { body } = await w.analyse().expect(202);
    await w.factory.archiveRequirement(w.req.requirement.id);
    await manualRunnerOf(app).drain();
    const res = await api(app, w.as('qa')).get(`/api/ai-jobs/${body.id}`).expect(200);
    expect(res.body).toMatchObject({ status: 'failed', errorCode: 'TARGET_ARCHIVED', errorMessage: JOB_ERROR_MESSAGES.TARGET_ARCHIVED, result: null });
  });
});
