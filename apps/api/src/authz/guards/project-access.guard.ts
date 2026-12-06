import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type Role, can } from '@spectrace/shared';
import { AppLogger } from '../../core/logging/app-logger';
import { DomainError } from '../../core/errors/domain-error';
import type { RequestWithId } from '../../core/logging/request-id.middleware';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AUTHORIZE, type AuthorizeMetadata } from '../decorators/authorize';
import { IS_AUTHENTICATED, IS_PUBLIC } from '../decorators/markers';
import { ResourceResolver } from '../resource-resolver';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Third global guard (after CSRF and session). Establishes the project, the caller's
 * membership and roles, and checks the action against the shared permission matrix.
 *
 * Order (PLATFORM_PERMISSIONS.md section 2): malformed or unknown id 404, not a member
 * 403 NOT_MEMBER, role not allowed 403 FORBIDDEN_ROLE. Roles are read from the database
 * on every request, never from the cookie (FR-X-007). A route with none of @Public,
 * @Authenticated or @Authorize is denied (FR-X-009).
 */
@Injectable()
export class ProjectAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly resolver: ResourceResolver,
    private readonly logger: AppLogger,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    if (this.reflector.getAllAndOverride<boolean>(IS_AUTHENTICATED, targets)) return true;

    const req = context.switchToHttp().getRequest<RequestWithId>();
    const meta = this.reflector.getAllAndOverride<AuthorizeMetadata | undefined>(AUTHORIZE, targets);
    if (!meta) {
      this.logger.warn('route has no authorization marker; denied by default', {
        requestId: req.id,
        method: req.method,
        route: req.originalUrl?.split('?')[0],
      });
      throw new DomainError('FORBIDDEN_ROLE');
    }

    const userId = req.ctx?.userId;
    if (!userId) throw new DomainError('UNAUTHENTICATED'); // SessionGuard always runs first; this is defence in depth

    const params = req.params as Record<string, string>;
    const id = params[meta.param];
    if (typeof id !== 'string' || !UUID.test(id)) throw new DomainError('NOT_FOUND'); // before any database call

    const projectId = await this.resolver.projectIdOf(meta.resource, id);
    if (!projectId) throw new DomainError('NOT_FOUND');

    const membership = await this.prisma.membership.findUnique({
      where: { projectId_userId: { projectId, userId } },
      select: { roles: true },
    });
    if (!membership) throw new DomainError('NOT_MEMBER');

    const roles = membership.roles as unknown as Role[];
    const action = typeof meta.action === 'function' ? meta.action({ userId, params }) : meta.action;
    if (!can(roles, action)) throw new DomainError('FORBIDDEN_ROLE');

    req.ctx = { userId, projectId, roles };
    return true;
  }
}
