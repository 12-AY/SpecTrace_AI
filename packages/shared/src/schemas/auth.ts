import { z } from 'zod';
import { LIMITS } from '../limits';
import { customIssueParams } from '../validation';
import { requiredText } from './common';

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email').max(LIMITS.email.max);

/** FR-AUTH-005: 8-128 characters with upper, lower, digit and symbol. Failures map to WEAK_PASSWORD. */
export const passwordSchema = z.string().superRefine((value, ctx) => {
  const problems: string[] = [];
  if (value.length < LIMITS.password.min) problems.push(`at least ${LIMITS.password.min} characters`);
  if (value.length > LIMITS.password.max) problems.push(`at most ${LIMITS.password.max} characters`);
  if (!/[A-Z]/.test(value)) problems.push('an uppercase letter');
  if (!/[a-z]/.test(value)) problems.push('a lowercase letter');
  if (!/[0-9]/.test(value)) problems.push('a digit');
  if (!/[^A-Za-z0-9]/.test(value)) problems.push('a symbol');
  if (problems.length > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Password needs ${problems.join(', ')}`,
      params: customIssueParams('WEAK_PASSWORD'),
    });
  }
});

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: requiredText(LIMITS.displayName.max),
});
export type RegisterInput = z.infer<typeof registerSchema>;

/** Login does not apply the password policy: old or odd passwords must reach the hash check. */
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Required').max(LIMITS.password.max),
});
export type LoginInput = z.infer<typeof loginSchema>;
