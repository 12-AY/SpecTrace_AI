/**
 * Permission matrix as data (PLATFORM_PERMISSIONS.md section 2).
 * The API enforces it; the web app may only use it to hide buttons.
 * Values of Role match the Postgres enum `project_role`.
 */
export enum Role {
  OWNER = 'owner',
  REQUIREMENTS_ENGINEER = 'requirements_engineer',
  QA_ENGINEER = 'qa_engineer',
  REVIEWER = 'reviewer',
}

export enum Action {
  PROJECT_READ = 'PROJECT_READ',
  PROJECT_UPDATE = 'PROJECT_UPDATE',
  PROJECT_ARCHIVE = 'PROJECT_ARCHIVE',
  PROJECT_RESTORE = 'PROJECT_RESTORE',
  MEMBER_READ = 'MEMBER_READ',
  MEMBER_ADD = 'MEMBER_ADD',
  MEMBER_UPDATE = 'MEMBER_UPDATE',
  /** Removing someone else. Leaving yourself is MEMBER_LEAVE. */
  MEMBER_REMOVE = 'MEMBER_REMOVE',
  MEMBER_LEAVE = 'MEMBER_LEAVE',
  REQUIREMENT_READ = 'REQUIREMENT_READ',
  REQUIREMENT_CREATE = 'REQUIREMENT_CREATE',
  REQUIREMENT_EDIT = 'REQUIREMENT_EDIT',
  REQUIREMENT_ACTIVATE = 'REQUIREMENT_ACTIVATE',
  REQUIREMENT_ARCHIVE = 'REQUIREMENT_ARCHIVE',
  REQUIREMENT_RESTORE = 'REQUIREMENT_RESTORE',
  TEST_CASE_READ = 'TEST_CASE_READ',
  TEST_CASE_CREATE = 'TEST_CASE_CREATE',
  TEST_CASE_EDIT = 'TEST_CASE_EDIT',
  TEST_CASE_ARCHIVE = 'TEST_CASE_ARCHIVE',
  TEST_CASE_RESTORE = 'TEST_CASE_RESTORE',
  REVIEW_READ = 'REVIEW_READ',
  REVIEW_CREATE = 'REVIEW_CREATE',
  FLAG_READ = 'FLAG_READ',
  FLAG_RESOLVE = 'FLAG_RESOLVE',
  AI_ANALYZE = 'AI_ANALYZE',
  AI_GENERATE = 'AI_GENERATE',
  AI_JOB_READ = 'AI_JOB_READ',
  DASHBOARD_READ = 'DASHBOARD_READ',
  AUDIT_READ = 'AUDIT_READ',
}

const { OWNER: O, REQUIREMENTS_ENGINEER: RE, QA_ENGINEER: QA, REVIEWER: RV } = Role;
const ALL: readonly Role[] = [O, RE, QA, RV];

export const PERMISSIONS: Readonly<Record<Action, readonly Role[]>> = {
  [Action.PROJECT_READ]: ALL,
  [Action.PROJECT_UPDATE]: [O],
  [Action.PROJECT_ARCHIVE]: [O],
  [Action.PROJECT_RESTORE]: [O],
  [Action.MEMBER_READ]: ALL,
  [Action.MEMBER_ADD]: [O],
  [Action.MEMBER_UPDATE]: [O],
  [Action.MEMBER_REMOVE]: [O],
  [Action.MEMBER_LEAVE]: ALL,
  [Action.REQUIREMENT_READ]: ALL,
  [Action.REQUIREMENT_CREATE]: [O, RE],
  [Action.REQUIREMENT_EDIT]: [O, RE],
  [Action.REQUIREMENT_ACTIVATE]: [O, RE],
  [Action.REQUIREMENT_ARCHIVE]: [O, RE],
  [Action.REQUIREMENT_RESTORE]: [O, RE],
  [Action.TEST_CASE_READ]: ALL,
  [Action.TEST_CASE_CREATE]: [O, QA],
  [Action.TEST_CASE_EDIT]: [O, QA],
  [Action.TEST_CASE_ARCHIVE]: [O, QA],
  [Action.TEST_CASE_RESTORE]: [O, QA],
  [Action.REVIEW_READ]: ALL,
  // Owner alone cannot review (decision D2). Owner + Reviewer can.
  [Action.REVIEW_CREATE]: [RV],
  [Action.FLAG_READ]: ALL,
  [Action.FLAG_RESOLVE]: [RV],
  [Action.AI_ANALYZE]: [O, RE, QA],
  [Action.AI_GENERATE]: [O, QA],
  [Action.AI_JOB_READ]: ALL,
  [Action.DASHBOARD_READ]: ALL,
  [Action.AUDIT_READ]: ALL,
};

/** A member may hold several roles; permissions are the union. */
export function can(roles: readonly Role[], action: Action): boolean {
  const allowed = PERMISSIONS[action];
  return roles.some((r) => allowed.includes(r));
}
