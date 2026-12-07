import type { Requirement, TestCaseVersion, TestLink } from '@prisma/client';
import type { TestCaseVersionDto, TestCaseVersionSummaryDto, TestStepDto } from '@spectrace/shared';

export type LinkRow = TestLink & { requirement: Pick<Requirement, 'title' | 'status'> };

export const toTestCaseVersionDto = (v: TestCaseVersion & { links: LinkRow[] }): TestCaseVersionDto => ({
  id: v.id,
  testCaseId: v.testCaseId,
  versionNumber: v.versionNumber,
  title: v.title,
  preconditions: v.preconditions,
  steps: v.steps as unknown as TestStepDto[],
  expectedResult: v.expectedResult,
  status: v.status,
  source: v.source,
  aiJobId: v.aiJobId,
  createdById: v.createdById,
  createdAt: v.createdAt.toISOString(),
  links: [...v.links]
    .sort((a, b) => a.requirementId.localeCompare(b.requirementId) || (a.criterionCode ?? '').localeCompare(b.criterionCode ?? ''))
    .map((l) => ({
      requirementId: l.requirementId,
      requirementTitle: l.requirement.title,
      requirementStatus: l.requirement.status,
      criterionCode: l.criterionCode,
      linkedAtRequirementVersion: l.linkedAtRequirementVersion,
    })),
});

export const toTestCaseVersionSummary = (v: TestCaseVersion): TestCaseVersionSummaryDto => ({
  id: v.id,
  versionNumber: v.versionNumber,
  title: v.title,
  status: v.status,
  source: v.source,
  createdById: v.createdById,
  createdAt: v.createdAt.toISOString(),
});
