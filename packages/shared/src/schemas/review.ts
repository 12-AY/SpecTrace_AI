import { z } from 'zod';
import { LIMITS } from '../limits';
import { optionalText, requiredText } from './common';

/**
 * Approve: feedback optional. Reject: feedback required and non-blank (FR-REV-004/005).
 * Validation runs before service rules, so a self-reviewer rejecting without feedback gets 400.
 */
export const createReviewSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('approved'), feedback: optionalText(LIMITS.feedback.max) }),
  z.object({ decision: z.literal('rejected'), feedback: requiredText(LIMITS.feedback.max) }),
]);
export type CreateReviewInput = z.infer<typeof createReviewSchema>;
