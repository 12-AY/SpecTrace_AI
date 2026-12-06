/**
 * Real database errors, as Prisma actually reports them, run through the mapper.
 * This is the test that proves the unit-tested mapping rules match reality.
 */
import { PrismaClient } from '@prisma/client';
import { titleKey } from '@spectrace/shared';
import { toErrorResponse } from '../../src/core/errors/to-error-response';
import { isBackstopViolation, isOpenFlagViolation } from '../../src/core/errors/prisma-errors';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
const factory = new Factory(prisma);
let pg: Awaited<ReturnType<typeof connect>>;

const thrown = async (fn: () => Promise<unknown>): Promise<unknown> => {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  throw new Error('expected the database to reject this');
};

beforeAll(async () => { pg = await connect(); });
afterAll(async () => { await pg.end(); await prisma.$disconnect(); });
beforeEach(async () => { await truncateAll(pg); });

describe('unique violations from model queries', () => {
  it('duplicate email gives EMAIL_TAKEN', async () => {
    await factory.user({ email: 'dup@example.test' });
    const r = toErrorResponse(await thrown(() => factory.user({ email: 'dup@example.test' })));
    expect(r).toMatchObject({ status: 409, body: { code: 'EMAIL_TAKEN' } });
  });
  it('duplicate normalized title gives DUPLICATE_TITLE', async () => {
    const { project, ownerId } = await factory.project();
    await factory.requirement({ projectId: project.id, createdById: ownerId, title: 'Login' });
    const err = await thrown(() => factory.requirement({ projectId: project.id, createdById: ownerId, title: 'LOGIN' }));
    expect(toErrorResponse(err).body.code).toBe('DUPLICATE_TITLE');
  });
  it('duplicate membership gives ALREADY_MEMBER', async () => {
    const { project, ownerId } = await factory.project();
    const err = await thrown(() => factory.membership(project.id, ownerId, ['reviewer']));
    expect(toErrorResponse(err).body.code).toBe('ALREADY_MEMBER');
  });
  it('second review gives ALREADY_REVIEWED', async () => {
    const { project, ownerId } = await factory.project({ ownerRoles: ['owner', 'reviewer'] });
    const author = await factory.user();
    const { version } = await factory.testCase({ projectId: project.id, createdById: author.id });
    await prisma.$transaction(async (tx) => {
      await tx.review.create({ data: { projectId: project.id, testCaseVersionId: version.id, reviewerId: ownerId, decision: 'approved' } });
      await tx.testCaseVersion.update({ where: { id: version.id }, data: { status: 'approved' } });
    });
    const err = await thrown(() => prisma.review.create({ data: { projectId: project.id, testCaseVersionId: version.id, reviewerId: ownerId, decision: 'rejected', feedback: 'again' } }));
    expect(toErrorResponse(err).body.code).toBe('ALREADY_REVIEWED');
  });
  it('second active job gives JOB_ALREADY_ACTIVE', async () => {
    const { project, ownerId } = await factory.project();
    const { requirement, version } = await factory.requirement({ projectId: project.id, createdById: ownerId });
    const job = () =>
      prisma.aiJob.create({ data: { projectId: project.id, requirementId: requirement.id, targetRequirementVersionId: version.id, requestedById: ownerId, type: 'generation', requestedCount: 3 } });
    await job();
    expect(toErrorResponse(await thrown(job)).body.code).toBe('JOB_ALREADY_ACTIVE');
  });
  it('a second open flag is recognised as the retryable open-flag violation, not an HTTP error', async () => {
    const { project, ownerId } = await factory.project();
    const { requirement } = await factory.requirement({ projectId: project.id, createdById: ownerId });
    await prisma.requirementVersion.create({ data: { projectId: project.id, requirementId: requirement.id, versionNumber: 2, title: 't', statement: 's', createdById: ownerId } });
    const { testCase, version } = await factory.testCase({ projectId: project.id, createdById: ownerId });
    const flag = () =>
      prisma.impactFlag.create({ data: { projectId: project.id, testCaseId: testCase.id, testCaseVersionId: version.id, requirementId: requirement.id, fromRequirementVersion: 1, toRequirementVersion: 2 } });
    await flag();
    const err = await thrown(flag);
    expect(isOpenFlagViolation(err)).toBe(true);
    expect(toErrorResponse(err).isServerFault).toBe(true);
  });
});

describe('unique violation from a raw query', () => {
  it('reports the constraint name and maps to EMAIL_TAKEN', async () => {
    await factory.user({ email: 'raw@example.test' });
    const err = await thrown(() =>
      prisma.$executeRaw`INSERT INTO users(id,email,password_hash,display_name,updated_at) VALUES (gen_random_uuid(),'raw@example.test','h','R',now())`,
    );
    expect(toErrorResponse(err).body.code).toBe('EMAIL_TAKEN');
  });
});

describe('foreign key and backstop errors', () => {
  it('a link into another project gives INVALID_REFERENCE (composite FK)', async () => {
    const a = await factory.project();
    const b = await factory.project();
    const { requirement } = await factory.requirement({ projectId: a.project.id, createdById: a.ownerId });
    const { version } = await factory.testCase({ projectId: b.project.id, createdById: b.ownerId });
    const err = await thrown(() =>
      prisma.testLink.create({ data: { projectId: b.project.id, testCaseVersionId: version.id, requirementId: requirement.id, linkedAtRequirementVersion: 1 } }),
    );
    expect(toErrorResponse(err).body.code).toBe('INVALID_REFERENCE');
  });
  it('an immutable-table update through a model query is recognised as a backstop (500, logged)', async () => {
    const { project, ownerId } = await factory.project();
    const { version } = await factory.requirement({ projectId: project.id, createdById: ownerId });
    const err = await thrown(() => prisma.requirementVersion.update({ where: { id: version.id }, data: { statement: 'tamper' } }));
    expect(isBackstopViolation(err)).toBe(true);
    expect(toErrorResponse(err)).toMatchObject({ status: 500, isServerFault: true, body: { code: 'INTERNAL_ERROR' } });
  });
  it('the same through a raw query', async () => {
    const { project, ownerId } = await factory.project();
    const { version } = await factory.requirement({ projectId: project.id, createdById: ownerId });
    const err = await thrown(() => prisma.$executeRaw`UPDATE requirement_version SET statement = 'tamper' WHERE id = ${version.id}::uuid`);
    expect(isBackstopViolation(err)).toBe(true);
    expect(toErrorResponse(err).status).toBe(500);
  });
  it('a lone review is rejected at commit and mapped as a backstop', async () => {
    const { project, ownerId } = await factory.project({ ownerRoles: ['owner', 'reviewer'] });
    const author = await factory.user();
    const { version } = await factory.testCase({ projectId: project.id, createdById: author.id });
    const err = await thrown(() =>
      prisma.$transaction((tx) => tx.review.create({ data: { projectId: project.id, testCaseVersionId: version.id, reviewerId: ownerId, decision: 'approved' } })),
    );
    expect(isBackstopViolation(err)).toBe(true);
  });
  it('titleKey from shared matches what the database accepts', async () => {
    const { project, ownerId } = await factory.project();
    await expect(factory.requirement({ projectId: project.id, createdById: ownerId, title: '  Mixed   CASE \t title ' })).resolves.toBeTruthy();
    expect(titleKey('  Mixed   CASE \t title ')).toBe('mixed case title');
  });
});
