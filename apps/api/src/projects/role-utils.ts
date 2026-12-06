import { Role } from '@spectrace/shared';

const ORDER = Object.values(Role);

/** Canonical order (owner, requirements engineer, QA, reviewer) so responses and audit data are deterministic. */
export const sortRoles = (roles: readonly Role[]): Role[] => [...roles].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));

export const hasRole = (roles: readonly Role[], role: Role): boolean => roles.includes(role);
