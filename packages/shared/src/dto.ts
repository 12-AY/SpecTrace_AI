/** Response shapes shared by the API and the web app. */
export interface UserDto {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

import type { ProjectStatus } from './enums';
import type { Role } from './permissions';
import type { WarningCode } from './errors';

export interface ProjectDto {
  id: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  /** The caller's roles in this project. */
  myRoles: Role[];
}

export interface MemberDto {
  userId: string;
  email: string;
  displayName: string;
  roles: Role[];
  addedAt: string;
}

/** Member changes that can leave the project in a state worth flagging (for example NO_REVIEWER). */
export interface MemberChangeResult {
  member: MemberDto | null;
  warnings: WarningCode[];
}
