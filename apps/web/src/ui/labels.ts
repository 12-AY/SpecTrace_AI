import { Role } from '@spectrace/shared';

export const ROLE_LABELS: Record<Role, string> = {
  [Role.OWNER]: 'Owner',
  [Role.REQUIREMENTS_ENGINEER]: 'Requirements Engineer',
  [Role.QA_ENGINEER]: 'QA Engineer',
  [Role.REVIEWER]: 'Reviewer',
};
export const ALL_ROLES = [Role.OWNER, Role.REQUIREMENTS_ENGINEER, Role.QA_ENGINEER, Role.REVIEWER] as const;
export const roleList = (roles: readonly Role[]) => roles.map((r) => ROLE_LABELS[r]).join(', ');
