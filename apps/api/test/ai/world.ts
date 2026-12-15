import type { INestApplication } from '@nestjs/common';
import { PrismaClient, type ProjectRole } from '@prisma/client';
import { JobProcessor } from '../../src/ai/job-processor.service';
import { LLM_PROVIDER } from '../../src/ai/providers/llm-provider';
import type { MockProvider } from '../../src/ai/providers/mock.provider';
import { JOB_RUNNER } from '../../src/ai/runners/job-runner';
import type { ManualRunner } from '../../src/ai/runners/manual.runner';
import { Factory } from '../factories';
import { api } from '../setup/http';
import { cookieFor } from '../setup/session';

export const mockOf = (app: INestApplication) => app.get<MockProvider>(LLM_PROVIDER);
export const manualRunnerOf = (app: INestApplication) => app.get<ManualRunner>(JOB_RUNNER);
export const processorOf = (app: INestApplication) => app.get(JobProcessor);

/** A project with an RE, a QA engineer and a reviewer, and one requirement with two criteria. */
export async function aiWorld(app: INestApplication, prisma: PrismaClient) {
  const factory = new Factory(prisma);
  const { project, ownerId } = await factory.project();
  const people: Record<string, string> = { owner: ownerId };
  const roles: Record<string, ProjectRole[]> = { re: ['requirements_engineer'], qa: ['qa_engineer'], rev: ['reviewer'], qarev: ['qa_engineer', 'reviewer'] };
  for (const [name, r] of Object.entries(roles)) {
    people[name] = (await factory.user()).id;
    await factory.membership(project.id, people[name], r);
  }
  const req = await factory.requirement({ projectId: project.id, createdById: people.re, criteria: ['The link expires after 1 hour', 'The link works only once'] });
  const as = (who: string) => cookieFor(app, people[who]);

  const analyse = (who = 'qa', versionId = req.version.id) => api(app, as(who)).post(`/api/requirement-versions/${versionId}/analysis-jobs`);
  const generate = (count: unknown = 2, who = 'qa', versionId = req.version.id) =>
    api(app, as(who)).post(`/api/requirement-versions/${versionId}/generation-jobs`).send({ count });
  /** A new requirement version, which makes the first one non-current. */
  const bumpRequirement = () =>
    factory.requirementVersion({ requirementId: req.requirement.id, createdById: people.re, criteria: [{ code: 'AC-01', text: 'The link expires after 2 hours' }] });
  const job = (id: string) => prisma.aiJob.findUniqueOrThrow({ where: { id } });

  return { project, people, req, factory, as, analyse, generate, bumpRequirement, job };
}
