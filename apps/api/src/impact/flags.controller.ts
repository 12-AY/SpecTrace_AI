import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  Action,
  type ImpactFlagDetailDto,
  type ImpactFlagDto,
  type ImpactFlagListQuery,
  type Page,
  type ResolveImpactFlagInput,
  type ResolveImpactFlagResult,
  impactFlagListQuerySchema,
  resolveImpactFlagSchema,
} from '@spectrace/shared';
import { Authorize, Ctx } from '../authz/decorators/authorize';
import type { ProjectContext } from '../authz/request-context';
import { ZodValidationPipe } from '../core/validation/zod-validation.pipe';
import { FlagsService } from './flags.service';

/** Route 35. */
@Controller('projects/:projectId/impact-flags')
export class ProjectImpactFlagsController {
  constructor(private readonly flags: FlagsService) {}

  @Authorize(Action.FLAG_READ, { resource: 'project', param: 'projectId' })
  @Get()
  list(@Ctx() ctx: ProjectContext, @Query(new ZodValidationPipe(impactFlagListQuerySchema)) query: ImpactFlagListQuery): Promise<Page<ImpactFlagDto>> {
    return this.flags.list(ctx.projectId, query);
  }
}

/** Routes 36 and 37. */
@Controller('impact-flags/:id')
export class ImpactFlagsController {
  constructor(private readonly flags: FlagsService) {}

  @Authorize(Action.FLAG_READ, { resource: 'impactFlag', param: 'id' })
  @Get()
  get(@Ctx() ctx: ProjectContext, @Param('id') id: string): Promise<ImpactFlagDetailDto> {
    return this.flags.get(ctx.projectId, id);
  }

  @Authorize(Action.FLAG_RESOLVE, { resource: 'impactFlag', param: 'id' })
  @HttpCode(200)
  @Post('resolve')
  resolve(
    @Ctx() ctx: ProjectContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(resolveImpactFlagSchema)) body: ResolveImpactFlagInput,
  ): Promise<ResolveImpactFlagResult> {
    return this.flags.resolve(ctx.projectId, ctx.userId, id, body);
  }
}
