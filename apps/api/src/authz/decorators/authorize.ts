import { ExecutionContext, SetMetadata, createParamDecorator } from '@nestjs/common';
import type { Action } from '@spectrace/shared';
import type { RequestWithId } from '../../core/logging/request-id.middleware';
import type { ProjectContext } from '../request-context';

export const AUTHORIZE = 'authz:authorize';

/** Kinds of resource whose project can be looked up by id (PLATFORM_PERMISSIONS.md section 3.2). */
export type ResourceKind = 'project' | 'requirement' | 'requirementVersion' | 'testCase' | 'testCaseVersion' | 'impactFlag' | 'aiJob';

/** Most routes name one action. Route 14 chooses by caller: leaving yourself is MEMBER_LEAVE, removing someone else is MEMBER_REMOVE. */
export type ActionSelector = Action | ((input: { userId: string; params: Record<string, string> }) => Action);

export interface AuthorizeOptions {
  /** What the path parameter identifies. The guard resolves it to a project. */
  resource: ResourceKind;
  /** Name of the path parameter, e.g. 'projectId' or 'id'. */
  param: string;
}

export interface AuthorizeMetadata extends AuthorizeOptions {
  action: ActionSelector;
}

/** Project-scoped route: the guard resolves the project, loads the caller's roles and checks `can(roles, action)`. */
export const Authorize = (action: ActionSelector, options: AuthorizeOptions) =>
  SetMetadata(AUTHORIZE, { action, ...options } satisfies AuthorizeMetadata);

/** The project, user and roles the guard established. Only valid on @Authorize routes. */
export const Ctx = createParamDecorator((_data: unknown, context: ExecutionContext): ProjectContext => {
  const req = context.switchToHttp().getRequest<RequestWithId>();
  return req.ctx as ProjectContext;
});
