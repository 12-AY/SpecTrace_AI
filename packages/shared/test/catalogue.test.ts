import {
  AUDIT_ACTIONS,
  AUDIT_ACTION_ENTITY,
  AUDIT_ENTITY_TYPES,
  Action,
  ERROR_CODES,
  ERROR_STATUS,
  JOB_ERROR_CODES,
  LIMITS,
  PERMISSIONS,
  Role,
  isAuditAction,
  statusOf,
} from '../src';

describe('error catalogue', () => {
  it('ERROR_CODES mirrors ERROR_STATUS keys', () => {
    for (const code of Object.keys(ERROR_STATUS)) expect((ERROR_CODES as Record<string, string>)[code]).toBe(code);
  });
  it('every status is a valid HTTP error status', () => {
    for (const status of Object.values(ERROR_STATUS)) expect(status).toBeGreaterThanOrEqual(400);
    for (const status of Object.values(ERROR_STATUS)) expect(status).toBeLessThan(600);
  });
  it.each([
    ['NOT_MEMBER', 403],
    ['FORBIDDEN_ROLE', 403],
    ['SELF_REVIEW', 403],
    ['NOT_FOUND', 404],
    ['STALE_EDIT', 409],
    ['LAST_OWNER', 409],
    ['RATE_LIMITED', 429],
    ['VALIDATION_FAILED', 400],
    ['BAD_CREDENTIALS', 401],
    ['UNAUTHENTICATED', 401],
  ] as const)('%s maps to %i', (code, status) => {
    expect(statusOf(code)).toBe(status);
  });
  it('job-level codes are never HTTP codes, except NOT_CURRENT which exists in both worlds by design', () => {
    for (const code of JOB_ERROR_CODES) {
      if (code !== 'NOT_CURRENT') expect(code in ERROR_STATUS).toBe(false);
    }
  });
});

describe('audit actions', () => {
  it('are unique, dot-notated and map to a known entity type', () => {
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
    for (const action of AUDIT_ACTIONS) {
      expect(action).toMatch(/^[a-z_]+\.[a-z_]+$/);
      expect(AUDIT_ENTITY_TYPES).toContain(AUDIT_ACTION_ENTITY[action]);
    }
  });
  it('isAuditAction guards unknown strings', () => {
    expect(isAuditAction('requirement.created')).toBe(true);
    expect(isAuditAction('requirement.exploded')).toBe(false);
    expect(isAuditAction('toString')).toBe(false);
  });
  it('covers every action the P0 design names', () => {
    for (const a of ['project.created', 'membership.added', 'membership.roles_changed', 'membership.removed', 'requirement.created', 'requirement.version_created', 'requirement.activated', 'test_case.created', 'test_case.version_created', 'test_case_version.reviewed']) {
      expect(isAuditAction(a)).toBe(true);
    }
  });
});

describe('limits (SRS 3.4.1)', () => {
  it('match the approved numbers', () => {
    expect(LIMITS.requirementTitle).toEqual({ min: 1, max: 200 });
    expect(LIMITS.requirementStatement).toEqual({ min: 1, max: 5000 });
    expect(LIMITS.criterionText).toEqual({ min: 1, max: 1000 });
    expect(LIMITS.criteriaPerRequirement).toEqual({ min: 1, max: 30 });
    expect(LIMITS.testCaseTitle.max).toBe(200);
    expect(LIMITS.steps.max).toBe(50);
    expect(LIMITS.stepText.max).toBe(1000);
    expect(LIMITS.expectedResult.max).toBe(2000);
    expect(LIMITS.feedback.max).toBe(2000);
    expect(LIMITS.projectName.max).toBe(200);
    expect(LIMITS.displayName.max).toBe(100);
    expect(LIMITS.generationCount.max).toBe(10);
    expect(LIMITS.pageSize).toEqual({ min: 1, max: 100, default: 20 });
  });
});

describe('permission matrix snapshot (NFR-MNT-003)', () => {
  // Hand-written from docs/PLATFORM_PERMISSIONS.md section 2. Changing the matrix must change this table in review.
  const O = Role.OWNER, RE = Role.REQUIREMENTS_ENGINEER, QA = Role.QA_ENGINEER, RV = Role.REVIEWER;
  const ALL = [O, RE, QA, RV];
  const EXPECTED: Record<Action, Role[]> = {
    PROJECT_READ: ALL, PROJECT_UPDATE: [O], PROJECT_ARCHIVE: [O], PROJECT_RESTORE: [O],
    MEMBER_READ: ALL, MEMBER_ADD: [O], MEMBER_UPDATE: [O], MEMBER_REMOVE: [O], MEMBER_LEAVE: ALL,
    REQUIREMENT_READ: ALL, REQUIREMENT_CREATE: [O, RE], REQUIREMENT_EDIT: [O, RE], REQUIREMENT_ACTIVATE: [O, RE],
    REQUIREMENT_ARCHIVE: [O, RE], REQUIREMENT_RESTORE: [O, RE],
    TEST_CASE_READ: ALL, TEST_CASE_CREATE: [O, QA], TEST_CASE_EDIT: [O, QA], TEST_CASE_ARCHIVE: [O, QA], TEST_CASE_RESTORE: [O, QA],
    REVIEW_READ: ALL, REVIEW_CREATE: [RV], FLAG_READ: ALL, FLAG_RESOLVE: [RV],
    AI_ANALYZE: [O, RE, QA], AI_GENERATE: [O, QA], AI_JOB_READ: ALL, DASHBOARD_READ: ALL, AUDIT_READ: ALL,
  };
  it('matches the reviewed table exactly', () => {
    for (const action of Object.values(Action)) {
      expect([...PERMISSIONS[action]].sort()).toEqual([...EXPECTED[action]].sort());
    }
    expect(Object.keys(EXPECTED).sort()).toEqual(Object.values(Action).sort());
  });
});
