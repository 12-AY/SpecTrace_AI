import type { Role } from '@spectrace/shared';

/** Attached to the request by the guards. `projectId` and `roles` exist once ProjectAccessGuard has run. */
export interface RequestCtx {
  userId?: string;
  projectId?: string;
  roles?: Role[];
}

/** What a handler receives after ProjectAccessGuard succeeded on an @Authorize route. */
export interface ProjectContext {
  userId: string;
  projectId: string;
  roles: Role[];
}
