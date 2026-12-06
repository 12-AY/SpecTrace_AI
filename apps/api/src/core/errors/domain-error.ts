import { type ErrorCode, type FieldError, statusOf } from '@spectrace/shared';

const DEFAULT_MESSAGES: Record<ErrorCode, string> = {
  CSRF_HEADER_MISSING: 'Missing X-Requested-With header',
  UNAUTHENTICATED: 'Sign in required',
  NOT_FOUND: 'Not found',
  NOT_MEMBER: 'You are not a member of this project',
  FORBIDDEN_ROLE: 'Your role does not allow this action',
  VALIDATION_FAILED: 'Validation failed',
  INVALID_PAGE_SIZE: 'pageSize must be between 1 and 100',
  WEAK_PASSWORD: 'Password does not meet the policy',
  INVALID_LINK_TARGET: 'A link target is invalid',
  INVALID_REFERENCE: 'A referenced item is invalid',
  BAD_CREDENTIALS: 'Invalid email or password',
  EMAIL_TAKEN: 'That email is already registered',
  USER_NOT_FOUND: 'No available user with that email',
  ALREADY_MEMBER: 'Already a member of this project',
  LAST_OWNER: 'A project must keep at least one Owner',
  PROJECT_ARCHIVED: 'This project is archived',
  DUPLICATE_TITLE: 'A requirement with this title already exists',
  STALE_EDIT: 'This item changed since you opened it. Reload and try again',
  INVALID_TRANSITION: 'This change is not allowed from the current status',
  REQUIREMENT_ARCHIVED: 'This requirement is archived',
  TEST_CASE_ARCHIVED: 'This test case is archived',
  SELF_REVIEW: 'You cannot review your own work',
  ALREADY_REVIEWED: 'This version has already been reviewed',
  NOT_CURRENT: 'This is not the current version',
  ALREADY_ARCHIVED: 'Already archived',
  NOT_ARCHIVED: 'Not archived',
  ALREADY_RESOLVED: 'Already resolved',
  JOB_ALREADY_ACTIVE: 'A job for this version is already running',
  RATE_LIMITED: 'Too many requests. Try again later',
  INTERNAL_ERROR: 'Something went wrong',
};

export function defaultMessage(code: ErrorCode): string {
  return DEFAULT_MESSAGES[code];
}

/** Expected, business-rule failure. The HTTP status comes from the shared catalogue. */
export class DomainError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message?: string,
    readonly errors?: FieldError[],
  ) {
    super(message ?? defaultMessage(code));
    this.name = 'DomainError';
    this.status = statusOf(code);
  }
}
