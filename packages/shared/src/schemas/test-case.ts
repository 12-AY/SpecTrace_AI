import { z } from 'zod';
import { TEST_CASE_LIFECYCLES, TEST_CASE_VERSION_STATUSES } from '../enums';
import { LIMITS } from '../limits';
import { paginationQuerySchema } from '../pagination';
import { criterionCodeSchema, optionalText, queryBoolean, requiredText, uuidSchema } from './common';

const step = z
  .object({
    action: requiredText(LIMITS.stepText.max),
    expected: requiredText(LIMITS.stepText.max),
  })
  .strict();

/** A link to a requirement, optionally narrowed to one criterion code (null = whole requirement). */
export const linkSchema = z
  .object({ requirementId: uuidSchema, criterionCode: criterionCodeSchema.nullable().default(null) })
  .strict();
export type LinkInput = z.infer<typeof linkSchema>;

const links = z.array(linkSchema).max(LIMITS.links.max).superRefine((items, ctx) => {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    const key = `${item.requirementId}|${item.criterionCode ?? ''}`;
    if (seen.has(key)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Duplicate link', path: [index] });
    }
    seen.add(key);
  });
});

const content = {
  title: requiredText(LIMITS.testCaseTitle.max),
  preconditions: optionalText(LIMITS.preconditions.max),
  steps: z.array(step).min(LIMITS.steps.min, 'Add at least one step').max(LIMITS.steps.max),
  expectedResult: requiredText(LIMITS.expectedResult.max),
};

export const createTestCaseSchema = z.object({ ...content, links: links.default([]) });
export type CreateTestCaseInput = z.infer<typeof createTestCaseSchema>;

/** Edit saves a new draft version. If `links` is omitted the previous version's links are copied (FR-TC-011). */
export const editTestCaseSchema = z.object({
  expectedVersion: z.number().int().min(1),
  ...content,
  links: links.optional(),
});
export type EditTestCaseInput = z.infer<typeof editTestCaseSchema>;

export const testCaseListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(TEST_CASE_VERSION_STATUSES).optional(),
  lifecycle: z.enum(TEST_CASE_LIFECYCLES).optional(),
  requirementId: uuidSchema.optional(),
  search: z.string().trim().max(LIMITS.search.max).optional(),
  stale: queryBoolean.optional(),
});
export type TestCaseListQuery = z.infer<typeof testCaseListQuerySchema>;
