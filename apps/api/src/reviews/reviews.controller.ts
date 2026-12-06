import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  Action,
  type CreateReviewInput,
  type Page,
  type PaginationQuery,
  type ReviewDto,
  type ReviewResult,
  createReviewSchema,
  paginationQuerySchema,
} from '@spectrace/shared';
import { Authorize, Ctx } from '../authz/decorators/authorize';
import type { ProjectContext } from '../authz/request-context';
import { ZodValidationPipe } from '../core/validation/zod-validation.pipe';
import { ReviewsService } from './reviews.service';

const version = { resource: 'testCaseVersion', param: 'id' } as const;

/** Routes 33 and 34. */
@Controller('test-case-versions/:id/reviews')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Authorize(Action.REVIEW_CREATE, version)
  @Post()
  create(@Ctx() ctx: ProjectContext, @Param('id') id: string, @Body(new ZodValidationPipe(createReviewSchema)) body: CreateReviewInput): Promise<ReviewResult> {
    return this.reviews.create(ctx.projectId, ctx.userId, id, body);
  }

  @Authorize(Action.REVIEW_READ, version)
  @Get()
  list(@Ctx() ctx: ProjectContext, @Param('id') id: string, @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQuery): Promise<Page<ReviewDto>> {
    return this.reviews.list(ctx.projectId, id, query);
  }
}
