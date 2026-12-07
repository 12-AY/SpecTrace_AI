import type { INestApplication } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import type { Factory } from '../factories';
import { api } from '../setup/http';
import { cookieFor } from '../setup/session';

/**
 * One project with every persona, a requirement R (three criteria, now at version 2 after AC-01 was reworded),
 * and a test case T linked to AC-01 at version 1 with an open flag 1 -> 2. Shared by the flag read and resolve suites.
 */
export async function flagWorld(app: INestApplication, prisma: PrismaClient, factory: Factory) {
  const owner = await factory.user();
  const re = await factory.user();
  const qa = await factory.user();
  const reviewer = await factory.user();
  const { project } = await factory.project({ ownerId: owner.id });
  await factory.membership(project.id, re.id, ['requirements_engineer']);
  await factory.membership(project.id, qa.id, ['qa_engineer']);
  await factory.membership(project.id, reviewer.id, ['reviewer']);
  const { requirement } = await factory.requirement({ projectId: project.id, createdById: re.id, criteria: ['Locks after 5 failures', 'Shows a warning', 'Unlocks after 15 minutes'] });
  await factory.requirementVersion({
    requirementId: requirement.id,
    createdById: re.id,
    criteria: [{ code: 'AC-01', text: 'Locks after 3 failures' }, { code: 'AC-02', text: 'Shows a warning' }, { code: 'AC-03', text: 'Unlocks after 15 minutes' }],
  });
  const { testCase, version } = await factory.testCase({ projectId: project.id, createdById: qa.id, title: 'Lockout test' });
  const link = await factory.link({ projectId: project.id, testCaseVersionId: version.id, requirementId: requirement.id, code: 'AC-01', linkedAt: 1 });
  const flag = await factory.flag({ projectId: project.id, testCaseId: testCase.id, testCaseVersionId: version.id, requirementId: requirement.id, changed: [{ code: 'AC-01', change: 'reworded' }] });
  const as = (u: { id: string }) => api(app, cookieFor(app, u.id));
  return { owner, re, qa, reviewer, project, requirement, testCase, version, link, flag, as };
}
export type FlagWorld = Awaited<ReturnType<typeof flagWorld>>;
