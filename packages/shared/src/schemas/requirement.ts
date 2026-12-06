import { z } from 'zod';
import { REQUIREMENT_STATUSES } from '../enums';
import { LIMITS } from '../limits';
import { paginationQuerySchema } from '../pagination';
import { criterionCodeSchema, normalizeText, optionalText, queryBoolean, requiredText } from './common';

const criterionText = requiredText(LIMITS.criterionText.max);

/** Create: clients never supply codes (FR-REQ-008). Unknown keys, including `code`, are rejected. */
const newCriterion = z.object({ text: criterionText }).strict();

/** Edit: a code keeps or rewords an existing criterion; no code adds a new one (SDD 3.3). */
const editCriterion = z.object({ code: criterionCodeSchema.optional(), text: criterionText }).strict();

function rejectDuplicateTexts(items: { text: string }[], ctx: z.RefinementCtx) {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    const key = normalizeText(item.text);
    if (seen.has(key)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Duplicate criterion', path: [index, 'text'] });
    }
    seen.add(key);
  });
}

const criteriaCount = { min: LIMITS.criteriaPerRequirement.min, max: LIMITS.criteriaPerRequirement.max };

export const createRequirementSchema = z.object({
  title: requiredText(LIMITS.requirementTitle.max),
  statement: requiredText(LIMITS.requirementStatement.max),
  criteria: z
    .array(newCriterion)
    .min(criteriaCount.min, 'Add at least one acceptance criterion')
    .max(criteriaCount.max)
    .superRefine(rejectDuplicateTexts),
});
export type CreateRequirementInput = z.infer<typeof createRequirementSchema>;

export const editRequirementSchema = z.object({
  expectedVersion: z.number().int().min(1),
  title: requiredText(LIMITS.requirementTitle.max),
  statement: requiredText(LIMITS.requirementStatement.max),
  changeNote: optionalText(LIMITS.changeNote.max),
  criteria: z
    .array(editCriterion)
    .min(criteriaCount.min, 'Keep at least one acceptance criterion')
    .max(criteriaCount.max)
    .superRefine((items, ctx) => {
      rejectDuplicateTexts(items, ctx);
      const codes = new Set<string>();
      items.forEach((item, index) => {
        if (!item.code) return;
        if (codes.has(item.code)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Duplicate code', path: [index, 'code'] });
        }
        codes.add(item.code);
      });
    }),
});
export type EditRequirementInput = z.infer<typeof editRequirementSchema>;

export const requirementListQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(LIMITS.search.max).optional(),
  status: z.enum(REQUIREMENT_STATUSES).optional(),
  hasStaleTests: queryBoolean.optional(),
});
export type RequirementListQuery = z.infer<typeof requirementListQuerySchema>;
