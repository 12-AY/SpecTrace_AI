import type { Prisma } from '@prisma/client';
import { type ImpactFlagDto, changedCriterionSchema } from '@spectrace/shared';

/** What the list and detail queries load so one mapper serves both. */
export const flagInclude = {
  testCase: { select: { title: true, lifecycle: true, currentVersionNumber: true } },
  versionByCase: { select: { versionNumber: true } },
  requirement: { select: { title: true, status: true, currentVersionNumber: true } },
  resolvedBy: { select: { displayName: true } },
} satisfies Prisma.ImpactFlagInclude;

export type FlagRow = Prisma.ImpactFlagGetPayload<{ include: typeof flagInclude }>;

/** A malformed changed_criteria value is a bug in whatever wrote it, so the parse error is allowed to become a logged 500. */
export const toImpactFlagDto = (f: FlagRow): ImpactFlagDto => ({
  id: f.id,
  status: f.status,
  decision: f.decision,
  note: f.note,
  testCaseId: f.testCaseId,
  testCaseTitle: f.testCase.title,
  testCaseLifecycle: f.testCase.lifecycle,
  testCaseVersionId: f.testCaseVersionId,
  testCaseVersionNumber: f.versionByCase.versionNumber,
  testCaseCurrentVersionNumber: f.testCase.currentVersionNumber,
  requirementId: f.requirementId,
  requirementTitle: f.requirement.title,
  requirementStatus: f.requirement.status,
  fromRequirementVersion: f.fromRequirementVersion,
  toRequirementVersion: f.toRequirementVersion,
  requirementCurrentVersionNumber: f.requirement.currentVersionNumber,
  changedCriteria: changedCriterionSchema.array().parse(f.changedCriteria),
  resolvedById: f.resolvedById,
  resolvedByName: f.resolvedBy?.displayName ?? null,
  resolvedAt: f.resolvedAt?.toISOString() ?? null,
  createdAt: f.createdAt.toISOString(),
  updatedAt: f.updatedAt.toISOString(),
});
