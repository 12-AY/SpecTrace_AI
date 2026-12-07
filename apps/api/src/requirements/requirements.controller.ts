import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  Action,
  type CreateRequirementInput,
  type EditRequirementInput,
  type LinkedTestCaseDto,
  type Page,
  type PaginationQuery,
  type RequirementDetailDto,
  type RequirementListItemDto,
  type RequirementListQuery,
  type RequirementVersionDto,
  type RequirementVersionResult,
  type RequirementVersionSummaryDto,
  createRequirementSchema,
  editRequirementSchema,
  paginationQuerySchema,
  requirementListQuerySchema,
} from '@spectrace/shared';
import { Authorize, Ctx } from '../authz/decorators/authorize';
import type { ProjectContext } from '../authz/request-context';
import { ZodValidationPipe } from '../core/validation/zod-validation.pipe';
import { RequirementsService } from './requirements.service';

const inProject = { resource: 'project', param: 'projectId' } as const;
const requirement = { resource: 'requirement', param: 'id' } as const;
const version = { resource: 'requirementVersion', param: 'id' } as const;

/** Routes 15 and 16. */
@Controller('projects/:projectId/requirements')
export class ProjectRequirementsController {
  constructor(private readonly requirements: RequirementsService) {}

  @Authorize(Action.REQUIREMENT_READ, inProject)
  @Get()
  list(
    @Ctx() ctx: ProjectContext,
    @Query(new ZodValidationPipe(requirementListQuerySchema)) query: RequirementListQuery,
  ): Promise<Page<RequirementListItemDto>> {
    return this.requirements.list(ctx.projectId, query);
  }

  @Authorize(Action.REQUIREMENT_CREATE, inProject)
  @Post()
  create(@Ctx() ctx: ProjectContext, @Body(new ZodValidationPipe(createRequirementSchema)) body: CreateRequirementInput): Promise<RequirementDetailDto> {
    return this.requirements.create(ctx.projectId, ctx.userId, body);
  }
}

/** Routes 17, 18, 20, 21 and 22. */
@Controller('requirements/:id')
export class RequirementsController {
  constructor(private readonly requirements: RequirementsService) {}

  @Authorize(Action.REQUIREMENT_READ, requirement)
  @Get()
  get(@Ctx() ctx: ProjectContext, @Param('id') id: string): Promise<RequirementDetailDto> {
    return this.requirements.get(ctx.projectId, id);
  }

  @Authorize(Action.REQUIREMENT_READ, requirement)
  @Get('versions')
  versions(
    @Ctx() ctx: ProjectContext,
    @Param('id') id: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQuery,
  ): Promise<Page<RequirementVersionSummaryDto>> {
    return this.requirements.versions(ctx.projectId, id, query);
  }

  @Authorize(Action.REQUIREMENT_READ, requirement)
  @Get('test-cases')
  testCases(
    @Ctx() ctx: ProjectContext,
    @Param('id') id: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQuery,
  ): Promise<Page<LinkedTestCaseDto>> {
    return this.requirements.linkedTestCases(ctx.projectId, id, query);
  }

  @Authorize(Action.REQUIREMENT_EDIT, requirement)
  @Post('versions')
  edit(
    @Ctx() ctx: ProjectContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(editRequirementSchema)) body: EditRequirementInput,
  ): Promise<RequirementVersionResult> {
    return this.requirements.edit(ctx.projectId, ctx.userId, id, body);
  }

  @Authorize(Action.REQUIREMENT_ACTIVATE, requirement)
  @HttpCode(200)
  @Post('activate')
  activate(@Ctx() ctx: ProjectContext, @Param('id') id: string): Promise<RequirementDetailDto> {
    return this.requirements.activate(ctx.projectId, ctx.userId, id);
  }

  @Authorize(Action.REQUIREMENT_ARCHIVE, requirement)
  @HttpCode(200)
  @Post('archive')
  archive(@Ctx() ctx: ProjectContext, @Param('id') id: string): Promise<RequirementDetailDto> {
    return this.requirements.archive(ctx.projectId, ctx.userId, id);
  }

  @Authorize(Action.REQUIREMENT_RESTORE, requirement)
  @HttpCode(200)
  @Post('restore')
  restore(@Ctx() ctx: ProjectContext, @Param('id') id: string): Promise<RequirementDetailDto> {
    return this.requirements.restore(ctx.projectId, ctx.userId, id);
  }
}

/** Route 19. */
@Controller('requirement-versions/:id')
export class RequirementVersionsController {
  constructor(private readonly requirements: RequirementsService) {}

  @Authorize(Action.REQUIREMENT_READ, version)
  @Get()
  get(@Ctx() ctx: ProjectContext, @Param('id') id: string): Promise<RequirementVersionDto> {
    return this.requirements.version(ctx.projectId, id);
  }
}
