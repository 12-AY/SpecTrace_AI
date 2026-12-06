import type { AcceptanceCriterion, RequirementVersion } from '@prisma/client';
import type { CriterionDto, RequirementVersionDto, RequirementVersionSummaryDto } from '@spectrace/shared';

export const criterionCode = (n: number): string => `AC-${String(n).padStart(Math.max(2, String(n).length), '0')}`;

export const toCriterionDto = (c: AcceptanceCriterion): CriterionDto => ({ code: c.code, text: c.text, position: c.position });

export const toVersionDto = (v: RequirementVersion & { criteria: AcceptanceCriterion[] }): RequirementVersionDto => ({
  id: v.id,
  requirementId: v.requirementId,
  versionNumber: v.versionNumber,
  title: v.title,
  statement: v.statement,
  changeNote: v.changeNote,
  createdById: v.createdById,
  createdAt: v.createdAt.toISOString(),
  criteria: [...v.criteria].sort((a, b) => a.position - b.position).map(toCriterionDto),
});

export const toVersionSummary = (v: RequirementVersion): RequirementVersionSummaryDto => ({
  id: v.id,
  versionNumber: v.versionNumber,
  title: v.title,
  changeNote: v.changeNote,
  createdById: v.createdById,
  createdAt: v.createdAt.toISOString(),
});
