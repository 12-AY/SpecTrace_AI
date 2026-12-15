import type { Prisma } from '@prisma/client';
import { type AiJobDto, type AiJobListItemDto, type JobErrorCode, analysisResultSchema, generationResultSchema } from '@spectrace/shared';

export const AI_JOB_LIST_INCLUDE = {
  requirement: { select: { title: true, currentVersionNumber: true } },
  targetVersion: { select: { versionNumber: true } },
  requestedBy: { select: { displayName: true } },
} satisfies Prisma.AiJobInclude;

export const AI_JOB_DETAIL_INCLUDE = {
  ...AI_JOB_LIST_INCLUDE,
  drafts: { select: { id: true, testCaseId: true, title: true, status: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.AiJobInclude;

type ListRow = Prisma.AiJobGetPayload<{ include: typeof AI_JOB_LIST_INCLUDE }>;
type DetailRow = Prisma.AiJobGetPayload<{ include: typeof AI_JOB_DETAIL_INCLUDE }>;

export function toAiJobListItem(j: ListRow): AiJobListItemDto {
  return {
    id: j.id,
    projectId: j.projectId,
    requirementId: j.requirementId,
    requirementTitle: j.requirement.title,
    targetRequirementVersionId: j.targetRequirementVersionId,
    targetVersionNumber: j.targetVersion.versionNumber,
    requirementCurrentVersionNumber: j.requirement.currentVersionNumber,
    type: j.type,
    status: j.status,
    requestedCount: j.requestedCount,
    attempts: j.attempts,
    maxAttempts: j.maxAttempts,
    errorCode: j.errorCode as JobErrorCode | null,
    errorMessage: j.errorMessage,
    provider: j.provider,
    model: j.model,
    requestedById: j.requestedById,
    requestedByName: j.requestedBy.displayName,
    queuedAt: j.queuedAt.toISOString(),
    startedAt: j.startedAt?.toISOString() ?? null,
    finishedAt: j.finishedAt?.toISOString() ?? null,
    updatedAt: j.updatedAt.toISOString(),
  };
}

/** A stored result that does not match its schema is a server bug: parse throws and the request is a logged 500. */
export function toAiJob(j: DetailRow): AiJobDto {
  const schema = j.type === 'analysis' ? analysisResultSchema : generationResultSchema;
  return {
    ...toAiJobListItem(j),
    result: j.result === null ? null : schema.parse(j.result),
    drafts: j.drafts.map((d) => ({ testCaseId: d.testCaseId, testCaseVersionId: d.id, title: d.title, status: d.status })),
  };
}
