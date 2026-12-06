import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { parse } from 'cookie';
import { SESSION_COOKIE, SessionService } from '../../auth/session.service';
import { DomainError } from '../../core/errors/domain-error';
import type { RequestWithId } from '../../core/logging/request-id.middleware';
import { IS_PUBLIC } from '../decorators/markers';

/** Requires a valid session on every route that is not @Public, and records the user id (FR-AUTH-011). */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<RequestWithId>();
    const cookies = parse(req.headers.cookie ?? '');
    const userId = this.sessions.verify(cookies[SESSION_COOKIE]);
    if (!userId) throw new DomainError('UNAUTHENTICATED');

    req.ctx = { ...req.ctx, userId };
    return true;
  }
}
