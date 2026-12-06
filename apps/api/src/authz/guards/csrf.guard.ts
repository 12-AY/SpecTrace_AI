import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DomainError } from '../../core/errors/domain-error';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
export const CSRF_HEADER = 'x-requested-with';

/**
 * Cookie-session CSRF defence (FR-AUTH-012): every mutating request must carry a custom
 * header. Browsers do not let a cross-site form or simple request set it without a CORS
 * preflight, which the API only grants to the configured web origin. Runs before the
 * session guard, so a forged request without the header gets 403, not 401.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (!MUTATING.has(req.method)) return true;
    const value = req.headers[CSRF_HEADER];
    if (typeof value === 'string' && value.trim().length > 0) return true;
    throw new DomainError('CSRF_HEADER_MISSING');
  }
}
