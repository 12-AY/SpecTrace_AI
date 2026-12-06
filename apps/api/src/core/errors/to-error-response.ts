import { HttpException } from '@nestjs/common';
import { type ApiErrorBody, type ErrorCode, type FieldError, pickErrorCode, statusOf, toFieldErrors } from '@spectrace/shared';
import { ZodError } from 'zod';
import { DomainError, defaultMessage } from './domain-error';
import { isBackstopViolation, isForeignKeyViolation, isRecordNotFound, uniqueViolationCode } from './prisma-errors';

export interface ErrorResponse {
  status: number;
  body: ApiErrorBody;
  /** True when the failure is a server bug that must be logged with its stack. */
  isServerFault: boolean;
}

function build(code: ErrorCode, message?: string, errors?: FieldError[], isServerFault = false): ErrorResponse {
  return {
    status: statusOf(code),
    body: { statusCode: statusOf(code), code, message: message ?? defaultMessage(code), ...(errors?.length ? { errors } : {}) },
    isServerFault,
  };
}

function fromHttpStatus(status: number): ErrorCode {
  if (status === 401) return 'UNAUTHENTICATED';
  if (status === 403) return 'FORBIDDEN_ROLE';
  if (status === 404) return 'NOT_FOUND';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'INTERNAL_ERROR';
  return 'VALIDATION_FAILED';
}

/**
 * Pure mapping from any thrown value to the uniform error body (IR-API-002).
 * Server faults never leak their message, stack or SQL (NFR-SEC-003).
 */
export function toErrorResponse(exception: unknown): ErrorResponse {
  if (exception instanceof DomainError) return build(exception.code, exception.message, exception.errors);

  if (exception instanceof ZodError) {
    return build(pickErrorCode(exception), undefined, toFieldErrors(exception));
  }

  if (isBackstopViolation(exception)) return build('INTERNAL_ERROR', undefined, undefined, true);

  const unique = uniqueViolationCode(exception);
  if (unique) return build(unique);
  if (isForeignKeyViolation(exception)) return build('INVALID_REFERENCE');
  if (isRecordNotFound(exception)) return build('NOT_FOUND');

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const code = fromHttpStatus(status);
    return build(code, code === 'INTERNAL_ERROR' ? undefined : defaultMessage(code), undefined, status >= 500);
  }

  // Body-parser failures (malformed JSON, payload too large) carry a numeric status and a type.
  const parseLike = exception as { status?: unknown; type?: unknown };
  if (typeof parseLike?.status === 'number' && parseLike.status >= 400 && parseLike.status < 500) {
    const message = parseLike.type === 'entity.too.large' ? 'Request body too large' : 'Malformed request body';
    return build('VALIDATION_FAILED', message);
  }

  return build('INTERNAL_ERROR', undefined, undefined, true);
}
