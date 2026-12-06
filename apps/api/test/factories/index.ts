import { PrismaClient, type ProjectRole } from '@prisma/client';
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
}
