import { PrismaClient } from '@prisma/client';
import { AuditWriter } from '../../src/audit/audit.writer';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';

describe('AuditWriter', () => {
  const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
  const factory = new Factory(prisma);
  const writer = new AuditWriter();
  let pg: Awaited<ReturnType<typeof connect>>;

  beforeAll(async () => { pg = await connect(); });
  afterAll(async () => { await pg.end(); await prisma.$disconnect(); });
  beforeEach(async () => { await truncateAll(pg); });

  it('writes the event inside the caller transaction', async () => {
    const { project, ownerId } = await factory.project();
    await prisma.$transaction((tx) =>
      writer.record(tx, { projectId: project.id, actorId: ownerId, entityType: 'project', entityId: project.id, action: 'project.created', data: { name: project.name } }),
    );
    const rows = await prisma.auditEvent.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'project.created', entityType: 'project', actorId: ownerId, projectId: project.id });
    expect(rows[0].data).toEqual({ name: project.name });
  });

  it('rolls the event back with the transaction', async () => {
    const { project, ownerId } = await factory.project();
    await expect(
      prisma.$transaction(async (tx) => {
        await writer.record(tx, { projectId: project.id, actorId: ownerId, entityType: 'project', entityId: project.id, action: 'project.updated' });
        throw new Error('later failure');
      }),
    ).rejects.toThrow('later failure');
    expect(await prisma.auditEvent.count()).toBe(0);
  });

  it('allows a system event with no actor and defaults data to {}', async () => {
    const { project } = await factory.project();
    await prisma.$transaction((tx) =>
      writer.record(tx, { projectId: project.id, actorId: null, entityType: 'project', entityId: project.id, action: 'project.archived' }),
    );
    const row = await prisma.auditEvent.findFirstOrThrow();
    expect(row.actorId).toBeNull();
    expect(row.data).toEqual({});
  });

  it('rejects an unknown action and does not write', async () => {
    const { project, ownerId } = await factory.project();
    await expect(
      prisma.$transaction((tx) =>
        writer.record(tx, { projectId: project.id, actorId: ownerId, entityType: 'project', entityId: project.id, action: 'project.exploded' as never }),
      ),
    ).rejects.toThrow(/Unknown audit action/);
    expect(await prisma.auditEvent.count()).toBe(0);
  });

  it('accepts test_link.advanced against test_link only', async () => {
    const { project, ownerId } = await factory.project();
    await prisma.$transaction((tx) =>
      writer.record(tx, { projectId: project.id, actorId: ownerId, entityType: 'test_link', entityId: project.id, action: 'test_link.advanced', data: { flagId: project.id, from: 1, to: 2 } }),
    );
    expect(await prisma.auditEvent.count({ where: { action: 'test_link.advanced', entityType: 'test_link' } })).toBe(1);
    await expect(
      prisma.$transaction((tx) =>
        writer.record(tx, { projectId: project.id, actorId: ownerId, entityType: 'impact_flag', entityId: project.id, action: 'test_link.advanced' }),
      ),
    ).rejects.toThrow(/not "impact_flag"/);
  });

  it('rejects an action recorded against the wrong entity type', async () => {
    const { project, ownerId } = await factory.project();
    await expect(
      prisma.$transaction((tx) =>
        writer.record(tx, { projectId: project.id, actorId: ownerId, entityType: 'requirement', entityId: project.id, action: 'project.created' }),
      ),
    ).rejects.toThrow(/not "requirement"/);
  });

  it('is append-only at the database level', async () => {
    const { project, ownerId } = await factory.project();
    await prisma.$transaction((tx) =>
      writer.record(tx, { projectId: project.id, actorId: ownerId, entityType: 'project', entityId: project.id, action: 'project.created' }),
    );
    await expect(prisma.auditEvent.deleteMany()).rejects.toBeDefined();
    expect(await prisma.auditEvent.count()).toBe(1);
  });
});
