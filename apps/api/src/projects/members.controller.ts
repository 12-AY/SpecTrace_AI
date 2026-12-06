import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  Action,
  type AddMemberInput,
  type MemberChangeResult,
  type MemberDto,
  type Page,
  type PaginationQuery,
  type UpdateMemberRolesInput,
  addMemberSchema,
  paginationQuerySchema,
  updateMemberRolesSchema,
} from '@spectrace/shared';
import { Authorize, Ctx } from '../authz/decorators/authorize';
import type { ProjectContext } from '../authz/request-context';
import { UuidParamPipe } from '../core/validation/uuid-param.pipe';
import { ZodValidationPipe } from '../core/validation/zod-validation.pipe';
import { MembersService } from './members.service';

const project = { resource: 'project', param: 'projectId' } as const;

@Controller('projects/:projectId/members')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Authorize(Action.MEMBER_READ, project)
  @Get()
  list(@Ctx() ctx: ProjectContext, @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQuery): Promise<Page<MemberDto>> {
    return this.members.list(ctx.projectId, query);
  }

  @Authorize(Action.MEMBER_ADD, project)
  @Post()
  add(@Ctx() ctx: ProjectContext, @Body(new ZodValidationPipe(addMemberSchema)) body: AddMemberInput): Promise<MemberDto> {
    return this.members.add(ctx.projectId, ctx.userId, body);
  }

  @Authorize(Action.MEMBER_UPDATE, project)
  @Patch(':userId')
  changeRoles(
    @Ctx() ctx: ProjectContext,
    @Param('userId', UuidParamPipe) userId: string,
    @Body(new ZodValidationPipe(updateMemberRolesSchema)) body: UpdateMemberRolesInput,
  ): Promise<MemberChangeResult> {
    return this.members.changeRoles(ctx.projectId, ctx.userId, userId, body.roles);
  }

  /** Returns 200 with warnings (not 204) so NO_REVIEWER can be carried (SDD gap G-3). Removing yourself is leaving. */
  @Authorize(({ userId, params }) => (params.userId === userId ? Action.MEMBER_LEAVE : Action.MEMBER_REMOVE), project)
  @HttpCode(200)
  @Delete(':userId')
  remove(@Ctx() ctx: ProjectContext, @Param('userId', UuidParamPipe) userId: string): Promise<MemberChangeResult> {
    return this.members.remove(ctx.projectId, ctx.userId, userId);
  }
}
