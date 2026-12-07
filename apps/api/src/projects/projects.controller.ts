import { Body, Controller, Get, HttpCode, Patch, Post, Query } from '@nestjs/common';
import {
  Action,
  type CreateProjectInput,
  type Page,
  type PaginationQuery,
  type ProjectDto,
  type UpdateProjectInput,
  createProjectSchema,
  paginationQuerySchema,
  updateProjectSchema,
} from '@spectrace/shared';
import { Authorize, Ctx } from '../authz/decorators/authorize';
import { CurrentUserId } from '../authz/decorators/current-user';
import { Authenticated } from '../authz/decorators/markers';
import type { ProjectContext } from '../authz/request-context';
import { ZodValidationPipe } from '../core/validation/zod-validation.pipe';
import { ProjectsService } from './projects.service';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Authenticated()
  @Post()
  create(@CurrentUserId() userId: string, @Body(new ZodValidationPipe(createProjectSchema)) body: CreateProjectInput): Promise<ProjectDto> {
    return this.projects.create(userId, body);
  }

  @Authenticated()
  @Get()
  list(@CurrentUserId() userId: string, @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQuery): Promise<Page<ProjectDto>> {
    return this.projects.listMine(userId, query);
  }

  @Authorize(Action.PROJECT_READ, { resource: 'project', param: 'projectId' })
  @Get(':projectId')
  get(@Ctx() ctx: ProjectContext): Promise<ProjectDto> {
    return this.projects.get(ctx.projectId, ctx.roles);
  }

  @Authorize(Action.PROJECT_UPDATE, { resource: 'project', param: 'projectId' })
  @Patch(':projectId')
  update(@Ctx() ctx: ProjectContext, @Body(new ZodValidationPipe(updateProjectSchema)) body: UpdateProjectInput): Promise<ProjectDto> {
    return this.projects.update(ctx.projectId, ctx.userId, ctx.roles, body);
  }

  @Authorize(Action.PROJECT_ARCHIVE, { resource: 'project', param: 'projectId' })
  @HttpCode(200)
  @Post(':projectId/archive')
  archive(@Ctx() ctx: ProjectContext): Promise<ProjectDto> {
    return this.projects.archive(ctx.projectId, ctx.userId, ctx.roles);
  }

  @Authorize(Action.PROJECT_RESTORE, { resource: 'project', param: 'projectId' })
  @HttpCode(200)
  @Post(':projectId/restore')
  restore(@Ctx() ctx: ProjectContext): Promise<ProjectDto> {
    return this.projects.restore(ctx.projectId, ctx.userId, ctx.roles);
  }
}
