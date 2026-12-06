import type { ErrorCode } from '@spectrace/shared';

/**
 * Maps database errors to API error codes. Unit-tested because Prisma reports
 * unique violations as column lists (model queries) or as a constraint name in the
 * message (raw queries).
 */
export interface UniqueRule {
  code: ErrorCode;
  /** Columns that must all appear in meta.target, or the constraint-name fragment. */
  columns: string[];
  constraint: string;
}

const UNIQUE_RULES: UniqueRule[] = [
  { code: 'EMAIL_TAKEN', columns: ['email'], constraint: 'users_email_key' },
  { code: 'DUPLICATE_TITLE', columns: ['project_id', 'title_key'], constraint: 'requirement_project_id_title_key_key' },
  { code: 'ALREADY_MEMBER', columns: ['project_id', 'user_id'], constraint: 'membership_pkey' },
  { code: 'ALREADY_REVIEWED', columns: ['test_case_version_id'], constraint: 'review_test_case_version_id_key' },
  { code: 'ALREADY_REVIEWED', columns: ['project_id', 'test_case_version_id'], constraint: 'review_project_id_test_case_version_id_key' },
  { code: 'JOB_ALREADY_ACTIVE', columns: ['target_requirement_version_id', 'type', 'active_marker'], constraint: 'ai_job_target_requirement_version_id_type_active_marker_key' },
];

/** Open-flag uniqueness is retried by the flag service, not mapped to an HTTP error. */
export const OPEN_FLAG_CONSTRAINT = 'impact_flag_test_case_version_id_requirement_id_open_marker_key';

interface ErrorLike {
  code?: unknown;
  message?: unknown;
  meta?: { target?: unknown; code?: unknown; message?: unknown };
}

function asErrorLike(err: unknown): ErrorLike {
  return err && typeof err === 'object' ? (err as ErrorLike) : {};
}

/** Postgres reports `Key (col_a, col_b)=(values) already exists.`; the values are never forwarded to clients. */
const KEY_COLUMNS = /Key \(([^)]+)\)=/;

function uniqueTargets(err: ErrorLike): { columns: string[]; text: string } {
  const target = err.meta?.target;
  let columns = Array.isArray(target) ? target.map(String) : typeof target === 'string' ? [target] : [];
  if (columns.length === 0 && typeof err.meta?.message === 'string') {
    const match = KEY_COLUMNS.exec(err.meta.message);
    if (match) columns = match[1].split(',').map((c) => c.trim());
  }
  const text = [err.message, err.meta?.message].filter((x) => typeof x === 'string').join(' ') + ' ' + columns.join(' ');
  return { columns, text };
}

export function isUniqueViolation(err: unknown): boolean {
  const e = asErrorLike(err);
  return e.code === 'P2002' || (e.code === 'P2010' && e.meta?.code === '23505');
}

/** The API error code for a unique violation, or null if it is not one we map (a service bug). */
export function uniqueViolationCode(err: unknown): ErrorCode | null {
  if (!isUniqueViolation(err)) return null;
  const { columns, text } = uniqueTargets(asErrorLike(err));
  for (const rule of UNIQUE_RULES) {
    const byColumns = rule.columns.every((c) => columns.includes(c)) && columns.length === rule.columns.length;
    const byConstraint = text.includes(rule.constraint);
    if (byColumns || byConstraint) return rule.code;
  }
  return null;
}

export function isOpenFlagViolation(err: unknown): boolean {
  if (!isUniqueViolation(err)) return false;
  const { columns, text } = uniqueTargets(asErrorLike(err));
  const cols = ['test_case_version_id', 'requirement_id', 'open_marker'];
  return text.includes(OPEN_FLAG_CONSTRAINT) || (columns.length === cols.length && cols.every((c) => columns.includes(c)));
}

/**
 * A database backstop (trigger or deferred check) fired. Always a service bug.
 * Detected by SQLSTATE ST001 or by the "ST001:" message prefix every trigger uses,
 * because a failure at COMMIT surfaces without the SQLSTATE.
 */
export function isBackstopViolation(err: unknown): boolean {
  const e = asErrorLike(err);
  const text = [e.message, e.meta?.message, e.meta?.code].filter((x) => typeof x === 'string').join(' ');
  return /\bST001\b/.test(text) || e.code === 'ST001';
}

export function isForeignKeyViolation(err: unknown): boolean {
  const e = asErrorLike(err);
  return e.code === 'P2003' || (e.code === 'P2010' && e.meta?.code === '23503');
}

export function isRecordNotFound(err: unknown): boolean {
  return asErrorLike(err).code === 'P2025';
}
