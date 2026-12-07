import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  Action,
  type CreateTestCaseInput,
  type EditTestCaseInput,
  type Page,
  type PaginationQuery,
  type TestCaseDetailDto,
  type TestCaseListItemDto,
  type TestCaseListQuery,
  type TestCaseVersionDto,
  type TestCaseVersionSummaryDto,
  createTestCaseSchema,
  editTestCaseSchema,
  paginationQuerySchema,
  testCaseListQuerySchema,
} from '@spectrace/shared';
import { Authorize, Ctx } from '../authz/decorators/authorize';
import type { ProjectContext } from '../authz/request-context';
import { ZodValidationPipe } from '../core/validation/zod-validation.pipe';
import { TestCasesService } from './test-cases.service';

const inProject = { resource: 'project', param: 'projectId' } as const;
const testCase = { resource: 'testCase', param: 'id' } as const;
const version = { resource: 'testCaseVersion', param: 'id' } as const;

/** Routes 25 and 26. */
@Controller('projects/:projectId/test-cases')
export class ProjectTestCasesController {
  constructor(private readonly testCases: TestCasesService) {}

  @Authorize(Action.TEST_CASE_READ, inProject)
  @Get()
  list(@Ctx() ctx: ProjectContext, @Query(new ZodValidationPipe(testCaseListQuerySchema)) query: TestCaseListQuery): Promise<Page<TestCaseListItemDto>> {
    return this.testCases.list(ctx.projectId, query);
  }

  @Authorize(Action.TEST_CASE_CREATE, inProject)
  @Post()
  create(@Ctx() ctx: ProjectContext, @Body(new ZodValidationPipe(createTestCaseSchema)) body: CreateTestCaseInput): Promise<TestCaseDetailDto> {
    return this.testCases.create(ctx.projectId, ctx.userId, body);
  }
}

/** Routes 27, 28 and 30. */
@Controller('test-cases/:id')
export class TestCasesController {
  constructor(private readonly testCases: TestCasesService) {}

  @Authorize(Action.TEST_CASE_READ, testCase)
  @Get()
  get(@Ctx() ctx: ProjectContext, @Param('id') id: string): Promise<TestCaseDetailDto> {
    return this.testCases.get(ctx.projectId, id);
  }

  @Authorize(Action.TEST_CASE_READ, testCase)
  @Get('versions')
  versions(
    @Ctx() ctx: ProjectContext,
    @Param('id') id: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQuery,
  ): Promise<Page<TestCaseVersionSummaryDto>> {
    return this.testCases.versions(ctx.projectId, id, query);
  }

  @Authorize(Action.TEST_CASE_EDIT, testCase)
  @Post('versions')
  edit(
    @Ctx() ctx: ProjectContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(editTestCaseSchema)) body: EditTestCaseInput,
  ): Promise<TestCaseVersionDto> {
    return this.testCases.edit(ctx.projectId, ctx.userId, id, body);
  }
}

/** Routes 31 and 32: archive and restore. They return 200 with the detail, like activate (P1 plan C-12). */
@Controller('test-cases/:id')
export class TestCaseLifecycleController {
  constructor(private readonly testCases: TestCasesService) {}

  @Authorize(Action.TEST_CASE_ARCHIVE, testCase)
  @HttpCode(200)
  @Post('archive')
  archive(@Ctx() ctx: ProjectContext, @Param('id') id: string): Promise<TestCaseDetailDto> {
    return this.testCases.archive(ctx.projectId, ctx.userId, id);
  }

  @Authorize(Action.TEST_CASE_RESTORE, testCase)
  @HttpCode(200)
  @Post('restore')
  restore(@Ctx() ctx: ProjectContext, @Param('id') id: string): Promise<TestCaseDetailDto> {
    return this.testCases.restore(ctx.projectId, ctx.userId, id);
  }
}

/** Route 29. */
@Controller('test-case-versions/:id')
export class TestCaseVersionsController {
  constructor(private readonly testCases: TestCasesService) {}

  @Authorize(Action.TEST_CASE_READ, version)
  @Get()
  get(@Ctx() ctx: ProjectContext, @Param('id') id: string): Promise<TestCaseVersionDto> {
    return this.testCases.version(ctx.projectId, id);
  }
}
