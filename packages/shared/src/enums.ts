/** Enums mirroring the Postgres enums (docs/PLATFORM_ERD.md section 1). Role lives in permissions.ts. */
export const PROJECT_STATUSES = ['active', 'archived'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const REQUIREMENT_STATUSES = ['draft', 'active', 'archived'] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];

export const TEST_CASE_LIFECYCLES = ['active', 'archived'] as const;
export type TestCaseLifecycle = (typeof TEST_CASE_LIFECYCLES)[number];

export const TEST_CASE_VERSION_STATUSES = ['draft', 'approved', 'rejected'] as const;
export type TestCaseVersionStatus = (typeof TEST_CASE_VERSION_STATUSES)[number];

export const TEST_CASE_SOURCES = ['manual', 'ai'] as const;
export type TestCaseSource = (typeof TEST_CASE_SOURCES)[number];

export const REVIEW_DECISIONS = ['approved', 'rejected'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export const IMPACT_FLAG_STATUSES = ['open', 'resolved'] as const;
export type ImpactFlagStatus = (typeof IMPACT_FLAG_STATUSES)[number];

export const IMPACT_FLAG_DECISIONS = ['still_valid', 'needs_update', 'obsolete'] as const;
export type ImpactFlagDecision = (typeof IMPACT_FLAG_DECISIONS)[number];

export const AI_JOB_TYPES = ['analysis', 'generation'] as const;
export type AiJobType = (typeof AI_JOB_TYPES)[number];

export const AI_JOB_STATUSES = ['queued', 'processing', 'completed', 'failed'] as const;
export type AiJobStatus = (typeof AI_JOB_STATUSES)[number];

export const AUDIT_ENTITY_TYPES = [
  'project',
  'membership',
  'requirement',
  'requirement_version',
  'test_case',
  'test_case_version',
  'test_link',
  'review',
  'impact_flag',
  'ai_job',
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

/** What changed for one acceptance-criterion code between two requirement versions (impact diff, FR-IMP-002). */
export const CRITERION_CHANGE_KINDS = ['added', 'removed', 'reworded'] as const;
export type CriterionChangeKind = (typeof CRITERION_CHANGE_KINDS)[number];
