import { z } from 'zod';
import { AI_JOB_STATUSES, AI_JOB_TYPES } from '../enums';
import { LIMITS } from '../limits';
import { paginationQuerySchema } from '../pagination';
import { criterionCodeSchema, requiredText, uuidSchema } from './common';

const { min: minCount, max: maxCount } = LIMITS.generationCount;

/** Route 39 body. Route 38 takes no body. */
export const createGenerationJobSchema = z.object({ count: z.number().int().min(minCount).max(maxCount) }).strict();
export type CreateGenerationJobInput = z.infer<typeof createGenerationJobSchema>;

/** Route 41. */
export const aiJobListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(AI_JOB_STATUSES).optional(),
  type: z.enum(AI_JOB_TYPES).optional(),
  requirementId: uuidSchema.optional(),
});
export type AiJobListQuery = z.infer<typeof aiJobListQuerySchema>;

// ---------- stored results (ai_job.result) ----------

export const analysisFindingSchema = z.object({ criterion: criterionCodeSchema, issue: requiredText(LIMITS.findingText.max) });

export const analysisResultSchema = z.object({
  findings: z.array(analysisFindingSchema).max(LIMITS.analysisFindings.max),
  /** Codes the model cited that the analysed version does not have. */
  droppedCodes: z.array(z.string()),
});

const idList = z.array(uuidSchema).min(1).max(maxCount);

export const generationResultSchema = z.object({
  requested: z.number().int().min(minCount).max(maxCount),
  /** The created draft versions, and their test cases in the same order. */
  versionIds: idList,
  testCaseIds: idList,
  /** Drafts left out because none of their cited codes exists. */
  droppedDrafts: z.number().int().min(0),
  droppedCodes: z.array(z.string()),
});

// ---------- provider output (what the model must return) ----------
// Nullable instead of optional, so a strict JSON schema can require every key.

export const analysisOutputSchema = z.object({
  findings: z.array(z.object({ criterion: z.string(), issue: requiredText(LIMITS.findingText.max) })).max(LIMITS.analysisFindings.max),
});

export const generatedDraftSchema = z.object({
  title: requiredText(LIMITS.testCaseTitle.max),
  preconditions: z.string().trim().max(LIMITS.preconditions.max).nullable(),
  steps: z
    .array(z.object({ action: requiredText(LIMITS.stepText.max), expected: requiredText(LIMITS.stepText.max) }))
    .min(LIMITS.steps.min)
    .max(LIMITS.steps.max),
  expectedResult: requiredText(LIMITS.expectedResult.max),
  criteria: z.array(z.string()).min(1).max(LIMITS.criteriaPerRequirement.max),
});

export const generationOutputSchema = (count: number) => z.object({ drafts: z.array(generatedDraftSchema).min(1).max(count) });

export type AnalysisOutput = z.infer<typeof analysisOutputSchema>;
export type GeneratedDraft = z.infer<typeof generatedDraftSchema>;
