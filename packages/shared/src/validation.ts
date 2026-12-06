import type { ZodError } from 'zod';
import type { ErrorCode, FieldError } from './errors';

/** Custom issues can name the API error code they map to (e.g. WEAK_PASSWORD). */
export type IssueErrorCode = Extract<ErrorCode, 'WEAK_PASSWORD' | 'INVALID_PAGE_SIZE'>;

export function customIssueParams(errorCode: IssueErrorCode) {
  return { errorCode };
}

/** Field-level errors for the response body: path is dot/bracket joined. */
export function toFieldErrors(error: ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    path: issue.path.reduce<string>((acc, seg) => (typeof seg === 'number' ? `${acc}[${seg}]` : acc ? `${acc}.${seg}` : String(seg)), ''),
    message: issue.message,
  }));
}

/** The error code for a failed parse: a specific one if any issue names it, else VALIDATION_FAILED. */
export function pickErrorCode(error: ZodError): ErrorCode {
  for (const issue of error.issues) {
    if (issue.code === 'custom') {
      const code = (issue.params as { errorCode?: IssueErrorCode } | undefined)?.errorCode;
      if (code) return code;
    }
  }
  return 'VALIDATION_FAILED';
}
