import { z } from 'zod';
import { CRITERION_CHANGE_KINDS, IMPACT_FLAG_DECISIONS, IMPACT_FLAG_STATUSES } from '../enums';
import { LIMITS } from '../limits';
import { paginationQuerySchema } from '../pagination';
import { criterionCodeSchema, optionalText, requiredText, uuidSchema } from './common';

/** One changed criterion inside a flag: the code and what happened to it. */
export const changedCriterionSchema = z.object({ code: criterionCodeSchema, change: z.enum(CRITERION_CHANGE_KINDS) });
export type ChangedCriterion = z.infer<typeof changedCriterionSchema>;

/**
 * Route 35. `decision` only makes sense for resolved flags, so it cannot be combined with status=open;
 * on its own it implies status=resolved (the "Needs update" tab).
 */
export const impactFlagListQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(IMPACT_FLAG_STATUSES).optional(),
    decision: z.enum(IMPACT_FLAG_DECISIONS).optional(),
    requirementId: uuidSchema.optional(),
    testCaseId: uuidSchema.optional(),
  })
  .refine((q) => !(q.decision && q.status === 'open'), { message: 'decision applies only to resolved flags', path: ['decision'] });
export type ImpactFlagListQuery = z.infer<typeof impactFlagListQuerySchema>;

/**
 * Route 37. A note is optional for still_valid and required for the other two decisions (FR-IMP-010).
 * `expectedToVersion` is the requirement version the reviewer looked at; if the flag was merged since, the server answers STALE_EDIT.
 */
const expectedToVersion = z.number().int().min(2);

export const resolveImpactFlagSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('still_valid'),
    // A blank note is stored as no note.
    note: optionalText(LIMITS.flagNote.max).transform((v) => (v ? v : undefined)),
    expectedToVersion,
  }),
  z.object({ decision: z.literal('needs_update'), note: requiredText(LIMITS.flagNote.max), expectedToVersion }),
  z.object({ decision: z.literal('obsolete'), note: requiredText(LIMITS.flagNote.max), expectedToVersion }),
]);
export type ResolveImpactFlagInput = z.infer<typeof resolveImpactFlagSchema>;
