import { PrismaClient, type ImpactFlagDecision, type Prisma, type ProjectRole } from '@prisma/client';
import { titleKey } from '@spectrace/shared';

let counter = 0;
const next = () => ++counter;

/** Builds rows that satisfy every CHECK and trigger. Tests use these instead of the demo seed. */
export class Factory {
  constructor(readonly prisma: PrismaClient) {}

  user(overrides: { email?: string; displayName?: string } = {}) {
    const n = next();
    return this.prisma.user.create({
      data: { email: overrides.email ?? `user${n}@example.test`, passwordHash: 'not-a-real-hash', displayName: overrides.displayName ?? `User ${n}` },
    });
  }

  /** Project with its creator as Owner (plus any extra roles). */
  async project(opts: { ownerId?: string; ownerRoles?: ProjectRole[]; name?: string; archived?: boolean } = {}) {
    const ownerId = opts.ownerId ?? (await this.user()).id;
    const project = await this.prisma.project.create({
      data: {
        name: opts.name ?? `Project ${next()}`,
        createdById: ownerId,
        status: opts.archived ? 'archived' : 'active',
        archivedAt: opts.archived ? new Date() : null,
      },
    });
    await this.prisma.membership.create({ data: { projectId: project.id, userId: ownerId, roles: opts.ownerRoles ?? ['owner'] } });
    return { project, ownerId };
  }

  membership(projectId: string, userId: string, roles: ProjectRole[]) {
    return this.prisma.membership.create({ data: { projectId, userId, roles } });
  }

  /** Requirement with version 1 and criteria AC-01..AC-nn. */
  async requirement(opts: { projectId: string; createdById: string; title?: string; criteria?: string[] }) {
    const title = opts.title ?? `Requirement ${next()}`;
    const criteria = opts.criteria ?? ['First criterion'];
    const requirement = await this.prisma.requirement.create({
      data: {
        projectId: opts.projectId,
        title,
        titleKey: titleKey(title),
        createdById: opts.createdById,
        nextCriterionNumber: criteria.length + 1,
      },
    });
    const version = await this.prisma.requirementVersion.create({
      data: { projectId: opts.projectId, requirementId: requirement.id, versionNumber: 1, title, statement: 'Statement', createdById: opts.createdById },
    });
    await this.prisma.acceptanceCriterion.createMany({
      data: criteria.map((text, i) => ({
        requirementVersionId: version.id,
        number: i + 1,
        code: `AC-${String(i + 1).padStart(2, '0')}`,
        text,
        position: i + 1,
      })),
    });
    return { requirement, version };
  }

  /** Test case with a draft version 1 (the mirror trigger fills current_status). */
  async testCase(opts: { projectId: string; createdById: string; title?: string }) {
    const title = opts.title ?? `Test case ${next()}`;
    const testCase = await this.prisma.testCase.create({ data: { projectId: opts.projectId, title, createdById: opts.createdById } });
    const version = await this.prisma.testCaseVersion.create({
      data: {
        projectId: opts.projectId,
        testCaseId: testCase.id,
        versionNumber: 1,
        title,
        steps: [{ action: 'Do it', expected: 'It works' }],
        expectedResult: 'Works',
        createdById: opts.createdById,
      },
    });
    return { testCase, version };
  }

  /**
   * Adds the next version of a requirement with the given criteria (code, text) and keeps the parent's counters in step.
   * The parent is bumped first, as the real service does.
   */
  async requirementVersion(opts: { requirementId: string; createdById: string; criteria: { code: string; text: string }[]; title?: string; statement?: string }) {
    const parent = await this.prisma.requirement.findUniqueOrThrow({ where: { id: opts.requirementId } });
    const versionNumber = parent.currentVersionNumber + 1;
    const highest = Math.max(parent.nextCriterionNumber - 1, ...opts.criteria.map((c) => Number(c.code.slice(3))));
    await this.prisma.requirement.update({ where: { id: parent.id }, data: { currentVersionNumber: versionNumber, nextCriterionNumber: highest + 1 } });
    const version = await this.prisma.requirementVersion.create({
      data: { projectId: parent.projectId, requirementId: parent.id, versionNumber, title: opts.title ?? parent.title, statement: opts.statement ?? 'Statement', createdById: opts.createdById },
    });
    await this.prisma.acceptanceCriterion.createMany({
      data: opts.criteria.map((c, i) => ({ requirementVersionId: version.id, number: Number(c.code.slice(3)), code: c.code, text: c.text, position: i + 1 })),
    });
    return version;
  }

  /** A link from a test-case version to a requirement (and optionally one criterion code). */
  async link(opts: { projectId: string; testCaseVersionId: string; requirementId: string; code?: string | null; linkedAt?: number }) {
    return this.prisma.testLink.create({
      data: {
        projectId: opts.projectId,
        testCaseVersionId: opts.testCaseVersionId,
        requirementId: opts.requirementId,
        criterionCode: opts.code ?? null,
        linkedAtRequirementVersion: opts.linkedAt ?? 1,
      },
    });
  }

  /** Approves a draft in the order the database requires: the review first, then the status change, in one transaction. */
  async approve(testCaseVersionId: string, reviewerId: string, decision: 'approved' | 'rejected' = 'approved') {
    const version = await this.prisma.testCaseVersion.findUniqueOrThrow({ where: { id: testCaseVersionId } });
    await this.prisma.$transaction([
      this.prisma.review.create({
        data: { projectId: version.projectId, testCaseVersionId, reviewerId, decision, feedback: decision === 'rejected' ? 'Needs work' : null },
      }),
      this.prisma.testCaseVersion.update({ where: { id: testCaseVersionId }, data: { status: decision } }),
    ]);
  }

  /** An open flag on a test-case version for a requirement change from..to. */
  flag(opts: { projectId: string; testCaseId: string; testCaseVersionId: string; requirementId: string; from?: number; to?: number; changed?: { code: string; change: 'added' | 'removed' | 'reworded' }[] }) {
    return this.prisma.impactFlag.create({
      data: {
        projectId: opts.projectId,
        testCaseId: opts.testCaseId,
        testCaseVersionId: opts.testCaseVersionId,
        requirementId: opts.requirementId,
        fromRequirementVersion: opts.from ?? 1,
        toRequirementVersion: opts.to ?? 2,
        changedCriteria: opts.changed ?? [{ code: 'AC-01', change: 'reworded' }],
      },
    });
  }

  /** The same, already resolved with the given decision (the note is required unless still_valid). */
  resolvedFlag(opts: Parameters<Factory['flag']>[0] & { resolvedById: string; decision?: ImpactFlagDecision; note?: string }) {
    const decision = opts.decision ?? 'needs_update';
    return this.prisma.impactFlag.create({
      data: {
        projectId: opts.projectId,
        testCaseId: opts.testCaseId,
        testCaseVersionId: opts.testCaseVersionId,
        requirementId: opts.requirementId,
        fromRequirementVersion: opts.from ?? 1,
        toRequirementVersion: opts.to ?? 2,
        changedCriteria: opts.changed ?? [{ code: 'AC-01', change: 'reworded' }],
        status: 'resolved',
        openMarker: null,
        decision,
        note: decision === 'still_valid' ? (opts.note ?? null) : (opts.note ?? 'Needs a rewrite'),
        resolvedById: opts.resolvedById,
        resolvedAt: new Date(),
      },
    });
  }

  archiveTestCase(id: string) {
    return this.prisma.testCase.update({ where: { id }, data: { lifecycle: 'archived', archivedAt: new Date() } });
  }

  async archiveRequirement(id: string) {
    const r = await this.prisma.requirement.findUniqueOrThrow({ where: { id } });
    return this.prisma.requirement.update({ where: { id }, data: { statusBeforeArchive: r.status, status: 'archived', archivedAt: new Date() } });
  }

  archiveProject(id: string) {
    return this.prisma.project.update({ where: { id }, data: { status: 'archived', archivedAt: new Date() } });
  }

  /**
   * An AI job in any state; a failed one by default. Only queued and processing jobs hold the active marker, and the
   * columns that go with each state (result, error code, finished_at) are filled as the CHECKs require.
   */
  aiJob(opts: {
    projectId: string;
    requirementId: string;
    targetRequirementVersionId: string;
    requestedById: string;
    status?: 'queued' | 'processing' | 'completed' | 'failed';
    errorCode?: string;
    finishedAt?: Date;
    type?: 'analysis' | 'generation';
    attempts?: number;
    queuedAt?: Date;
    result?: Prisma.InputJsonValue;
    requestedCount?: number;
  }) {
    const type = opts.type ?? 'analysis';
    const status = opts.status ?? 'failed';
    const active = status === 'queued' || status === 'processing';
    const placeholderId = '00000000-0000-4000-8000-000000000000';
    const defaultResult =
      type === 'analysis'
        ? { findings: [], droppedCodes: [] }
        : { requested: 3, versionIds: [placeholderId], testCaseIds: [placeholderId], droppedDrafts: 0, droppedCodes: [] };
    return this.prisma.aiJob.create({
      data: {
        projectId: opts.projectId,
        requirementId: opts.requirementId,
        targetRequirementVersionId: opts.targetRequirementVersionId,
        requestedById: opts.requestedById,
        type,
        requestedCount: type === 'generation' ? (opts.requestedCount ?? 3) : null,
        status,
        attempts: opts.attempts ?? (status === 'queued' ? 0 : 1),
        activeMarker: active ? true : null,
        result: status === 'completed' ? (opts.result ?? defaultResult) : undefined,
        errorCode: status === 'failed' ? (opts.errorCode ?? 'PROVIDER_ERROR') : null,
        queuedAt: opts.queuedAt,
        startedAt: status === 'queued' ? null : new Date(),
        finishedAt: active ? null : (opts.finishedAt ?? new Date()),
      },
    });
  }
}
