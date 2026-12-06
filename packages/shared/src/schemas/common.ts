import { z } from 'zod';
import { titleKey } from '../title-key';

export const uuidSchema = z.string().uuid();

/** Trimmed string with 1..max characters after trim (blank is rejected). */
export function requiredText(max: number) {
  return z.string().trim().min(1, 'Required').max(max, `At most ${max} characters`);
}

export function optionalText(max: number) {
  return z.string().trim().max(max, `At most ${max} characters`).optional();
}

/** Criterion code as it appears in the API: AC-01, AC-12, AC-100. */
export const criterionCodeSchema = z.string().regex(/^AC-\d{2,}$/, 'Expected a code like AC-01');

/** Query-string boolean: only the literal strings "true" and "false". */
export const queryBoolean = z.enum(['true', 'false']).transform((v) => v === 'true');

/** Equality used to detect duplicate criterion texts: trim, collapse whitespace, lowercase. */
export const normalizeText = titleKey;
