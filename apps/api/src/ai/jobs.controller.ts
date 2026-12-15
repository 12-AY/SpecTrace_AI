import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { Action, type AiJobDto, type AiJobListItemDto, type AiJobListQuery, type CreateGenerationJobInput, type Page, aiJobListQuerySchema, createGenerationJobSchema } from '@spectrace/shared';
import type { Response } from 'express';
import { Authorize, Ctx } from '../authz/decorators/authorize';
import type { ProjectContext } from '../authz/request-context';
import { ZodValidationPipe } from '../core/validation/zod-validation.pipe';
import { JobsService } from './jobs.service';

/** 202 with the queued job and where to poll it. */
function accepted(res: Response, job: AiJobDto): AiJobDto {
  res.setHeader('Location', `/api/ai-jobs/${job.id}`);
  return job;
}

/** Routes 38 and 39. */
@Controller('requirement-versions/:id')
export class RequirementVersionJobsController {
  constructor(private readonly jobs: JobsService) {}

  @Authorize(Action.AI_ANALYZE, { resource: 'requirementVersion', param: 'id' })
  @HttpCode(202)
  @Post('analysis-jobs')
  async analyse(@Ctx() ctx: ProjectContext, @Param('id') id: string, @Res({ passthrough: true }) res: Response): Promise<AiJobDto> {
    return accepted(res, await this.jobs.request(ctx.projectId, ctx.userId, id, { type: 'analysis' }));
  }

  @Authorize(Action.AI_GENERATE, { resource: 'requirementVersion', param: 'id' })
  @HttpCode(202)
  @Post('generation-jobs')
  async generate(
    @Ctx() ctx: ProjectContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createGenerationJobSchema)) body: CreateGenerationJobInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AiJobDto> {
    return accepted(res, await this.jobs.request(ctx.projectId, ctx.userId, id, { type: 'generation', count: body.count }));
  }
}

/** Route 40. */
@Controller('ai-jobs/:id')
export class AiJobsController {
  constructor(private readonly jobs: JobsService) {}

  @Authorize(Action.AI_JOB_READ, { resource: 'aiJob', param: 'id' })
  @Get()
  get(@Ctx() ctx: ProjectContext, @Param('id') id: string): Promise<AiJobDto> {
    return this.jobs.get(ctx.projectId, id);
  }
}

/** Route 41. */
@Controller('projects/:projectId/ai-jobs')
export class ProjectAiJobsController {
  constructor(private readonly jobs: JobsService) {}

  @Authorize(Action.AI_JOB_READ, { resource: 'project', param: 'projectId' })
  @Get()
  list(@Ctx() ctx: ProjectContext, @Query(new ZodValidationPipe(aiJobListQuerySchema)) query: AiJobListQuery): Promise<Page<AiJobListItemDto>> {
    return this.jobs.list(ctx.projectId, query);
  }
}
