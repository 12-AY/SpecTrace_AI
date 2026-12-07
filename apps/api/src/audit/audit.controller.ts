import { Controller, Get, Query } from '@nestjs/common';
import { Action, type AuditEventDto, type AuditEventListQuery, type Page, auditEventListQuerySchema } from '@spectrace/shared';
import { Authorize, Ctx } from '../authz/decorators/authorize';
import type { ProjectContext } from '../authz/request-context';
import { ZodValidationPipe } from '../core/validation/zod-validation.pipe';
import { AuditService } from './audit.service';

/** Route 43: read-only. This controller has no POST, PATCH or DELETE, and a test keeps it that way. */
@Controller('projects/:projectId/audit-events')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Authorize(Action.AUDIT_READ, { resource: 'project', param: 'projectId' })
  @Get()
  list(@Ctx() ctx: ProjectContext, @Query(new ZodValidationPipe(auditEventListQuerySchema)) query: AuditEventListQuery): Promise<Page<AuditEventDto>> {
    return this.audit.list(ctx.projectId, query);
  }
}
