import { Controller, Get } from '@nestjs/common';
import { Action, type DashboardDto } from '@spectrace/shared';
import { Authorize, Ctx } from '../authz/decorators/authorize';
import type { ProjectContext } from '../authz/request-context';
import { DashboardService } from './dashboard.service';

/** Route 42. */
@Controller('projects/:projectId/dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Authorize(Action.DASHBOARD_READ, { resource: 'project', param: 'projectId' })
  @Get()
  get(@Ctx() ctx: ProjectContext): Promise<DashboardDto> {
    return this.dashboard.get(ctx.projectId);
  }
}
