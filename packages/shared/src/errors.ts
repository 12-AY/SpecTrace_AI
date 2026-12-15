/**
 * Error code catalogue (docs/SDD.md section 2). One source of truth for the
 * API filter, the OpenAPI document and the web UI.
 */
export const ERROR_STATUS = {
  CSRF_HEADER_MISSING: 403,
  UNAUTHENTICATED: 401,
  NOT_FOUND: 404,
  NOT_MEMBER: 403,
  FORBIDDEN_ROLE: 403,
  VALIDATION_FAILED: 400,
  INVALID_PAGE_SIZE: 400,
  WEAK_PASSWORD: 400,
  INVALID_LINK_TARGET: 400,
  INVALID_REFERENCE: 400,
  BAD_CREDENTIALS: 401,
  EMAIL_TAKEN: 409,
  USER_NOT_FOUND: 404,
  ALREADY_MEMBER: 409,
  LAST_OWNER: 409,
  PROJECT_ARCHIVED: 409,
  DUPLICATE_TITLE: 409,
  STALE_EDIT: 409,
  INVALID_TRANSITION: 409,
  REQUIREMENT_ARCHIVED: 409,
  TEST_CASE_ARCHIVED: 409,
  SELF_REVIEW: 403,
  ALREADY_REVIEWED: 409,
  NOT_CURRENT: 409,
  ALREADY_ARCHIVED: 409,
  NOT_ARCHIVED: 409,
  ALREADY_RESOLVED: 409,
  JOB_ALREADY_ACTIVE: 409,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** Runtime constant so callers can write ERROR_CODES.STALE_EDIT. */
export const ERROR_CODES = Object.fromEntries(Object.keys(ERROR_STATUS).map((k) => [k, k])) as {
  [K in ErrorCode]: K;
};

export function statusOf(code: ErrorCode): number {
  return ERROR_STATUS[code];
}

/** Job-level codes stored on ai_job.error_code. Never returned as HTTP statuses. */
export const JOB_ERROR_CODES = [
  'INVALID_OUTPUT',
  'PROVIDER_TIMEOUT',
  'PROVIDER_ERROR',
  'NOT_CURRENT',
  'TARGET_ARCHIVED',
  'NO_VALID_CRITERIA',
  'WORKER_ERROR',
] as const;
export type JobErrorCode = (typeof JOB_ERROR_CODES)[number];

/** The only text ever stored in ai_job.error_message (FR-AI-014): provider output never reaches it. */
export const JOB_ERROR_MESSAGES: Record<JobErrorCode, string> = {
  INVALID_OUTPUT: 'The AI response did not match the expected format.',
  PROVIDER_TIMEOUT: 'The AI provider did not respond within 60 seconds.',
  PROVIDER_ERROR: 'The AI provider returned an error.',
  NOT_CURRENT: 'The requirement changed before the drafts were saved. Request generation again on the current version.',
  TARGET_ARCHIVED: 'The project or requirement was archived before the result was saved.',
  NO_VALID_CRITERIA: 'None of the generated drafts cited a criterion of this requirement version.',
  WORKER_ERROR: 'The job stopped because of a server error or restart.',
};

/** Warnings carried in successful response bodies. */
export const WARNING_CODES = ['NO_REVIEWER', 'NO_CRITERIA_CHANGE'] as const;
export type WarningCode = (typeof WARNING_CODES)[number];

/** Uniform error body (IR-API-002). */
export interface ApiErrorBody {
  statusCode: number;
  code: ErrorCode;
  message: string;
  errors?: FieldError[];
}

export interface FieldError {
  path: string;
  message: string;
}
