import { z } from 'zod';
import {
  AI_JOB_STATUSES,
  AI_JOB_TYPES,
  AUDIT_ENTITY_TYPES,
  CRITERION_CHANGE_KINDS,
  IMPACT_FLAG_DECISIONS,
  IMPACT_FLAG_STATUSES,
  PROJECT_STATUSES,
  REQUIREMENT_STATUSES,
  REVIEW_DECISIONS,
  TEST_CASE_LIFECYCLES,
  TEST_CASE_SOURCES,
  TEST_CASE_VERSION_STATUSES,
} from '../enums';
import { JOB_ERROR_CODES, WARNING_CODES } from '../errors';
import { Role } from '../permissions';
import { analysisResultSchema, generationResultSchema } from './ai-job';

/**
 * Response schemas: the single source for the DTO types (dto.ts), the response-contract tests and docs/openapi.json.
 * Dates travel as ISO strings.
 */
const id = z.string();
const iso = z.string();
const nullableText = z.string().nullable();
const role = z.nativeEnum(Role);
const warning = z.enum(WARNING_CODES);
const requirementStatus = z.enum(REQUIREMENT_STATUSES);
const versionStatus = z.enum(TEST_CASE_VERSION_STATUSES);
const lifecycle = z.enum(TEST_CASE_LIFECYCLES);

/** Envelope of every list route. */
export const pageOf = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item), page: z.number().int(), pageSize: z.number().int(), total: z.number().int() });

export const userDtoSchema = z.object({ id, email: z.string(), displayName: z.string(), createdAt: iso });

export const projectDtoSchema = z.object({
  id,
  name: z.string(),
  description: nullableText,
  status: z.enum(PROJECT_STATUSES),
  createdAt: iso,
  updatedAt: iso,
  archivedAt: nullableText,
  /** The caller's roles in this project. */
  myRoles: z.array(role),
});

export const memberDtoSchema = z.object({ userId: id, email: z.string(), displayName: z.string(), roles: z.array(role), addedAt: iso });

/** Member changes that can leave the project in a state worth flagging (for example NO_REVIEWER). */
export const memberChangeResultSchema = z.object({ member: memberDtoSchema.nullable(), warnings: z.array(warning) });

export const criterionDtoSchema = z.object({ code: z.string(), text: z.string(), position: z.number().int() });

export const requirementVersionDtoSchema = z.object({
  id,
  requirementId: id,
  versionNumber: z.number().int(),
  title: z.string(),
  statement: z.string(),
  changeNote: nullableText,
  createdById: id,
  createdAt: iso,
  criteria: z.array(criterionDtoSchema),
});

/** One row of the version history (no criteria). */
export const requirementVersionSummaryDtoSchema = z.object({ id, versionNumber: z.number().int(), title: z.string(), changeNote: nullableText, createdById: id, createdAt: iso });

export const requirementListItemDtoSchema = z.object({
  id,
  title: z.string(),
  status: requirementStatus,
  currentVersionNumber: z.number().int(),
  criteriaCount: z.number().int(),
  hasStaleTests: z.boolean(),
  updatedAt: iso,
});

export const requirementDetailDtoSchema = z.object({
  id,
  projectId: id,
  title: z.string(),
  status: requirementStatus,
  currentVersionNumber: z.number().int(),
  createdById: id,
  createdAt: iso,
  updatedAt: iso,
  archivedAt: nullableText,
  currentVersion: requirementVersionDtoSchema,
  /** Latest 20 versions, newest first. The full history is route 18. */
  history: z.array(requirementVersionSummaryDtoSchema),
  linkedTestCount: z.number().int(),
});

export const requirementVersionResultSchema = z.object({ version: requirementVersionDtoSchema, flaggedCount: z.number().int(), warnings: z.array(warning) });

export const linkedTestCaseDtoSchema = z.object({
  id,
  title: z.string(),
  currentStatus: versionStatus,
  lifecycle,
  currentVersionNumber: z.number().int(),
  links: z.array(z.object({ criterionCode: nullableText, linkedAtRequirementVersion: z.number().int() })),
  /** Any open flag on any version of the test case (FR-IMP-017). */
  stale: z.boolean(),
  /** Open flags that concern this requirement. */
  openFlagsForThisRequirement: z.number().int(),
  updatedAt: iso,
});

export const testLinkDtoSchema = z.object({
  requirementId: id,
  requirementTitle: z.string(),
  /** Lets the web app mark a link to an archived requirement (FR-TC-018). */
  requirementStatus,
  criterionCode: nullableText,
  linkedAtRequirementVersion: z.number().int(),
});

export const testStepDtoSchema = z.object({ action: z.string(), expected: z.string() });

export const testCaseVersionDtoSchema = z.object({
  id,
  testCaseId: id,
  versionNumber: z.number().int(),
  title: z.string(),
  preconditions: nullableText,
  steps: z.array(testStepDtoSchema),
  expectedResult: z.string(),
  status: versionStatus,
  source: z.enum(TEST_CASE_SOURCES),
  aiJobId: nullableText,
  createdById: id,
  createdAt: iso,
  links: z.array(testLinkDtoSchema),
});

export const testCaseVersionSummaryDtoSchema = z.object({
  id,
  versionNumber: z.number().int(),
  title: z.string(),
  status: versionStatus,
  source: z.enum(TEST_CASE_SOURCES),
  createdById: id,
  createdAt: iso,
});

export const testCaseListItemDtoSchema = z.object({
  id,
  title: z.string(),
  currentStatus: versionStatus,
  lifecycle,
  currentVersionNumber: z.number().int(),
  createdById: id,
  /** True while an open impact flag exists. */
  stale: z.boolean(),
  updatedAt: iso,
});

export const testCaseDetailDtoSchema = z.object({
  id,
  projectId: id,
  lifecycle,
  currentVersionNumber: z.number().int(),
  currentStatus: versionStatus,
  createdById: id,
  createdAt: iso,
  updatedAt: iso,
  archivedAt: nullableText,
  stale: z.boolean(),
  currentVersion: testCaseVersionDtoSchema,
});

export const reviewDtoSchema = z.object({
  id,
  testCaseVersionId: id,
  reviewerId: id,
  reviewerName: z.string(),
  decision: z.enum(REVIEW_DECISIONS),
  feedback: nullableText,
  createdAt: iso,
});

export const reviewResultSchema = z.object({ review: reviewDtoSchema, versionStatus });

export const changedCriterionDtoSchema = z.object({ code: z.string(), change: z.enum(CRITERION_CHANGE_KINDS) });

/** One impact flag with the names a list needs (routes 35 and 36). */
export const impactFlagDtoSchema = z.object({
  id,
  status: z.enum(IMPACT_FLAG_STATUSES),
  decision: z.enum(IMPACT_FLAG_DECISIONS).nullable(),
  note: nullableText,
  testCaseId: id,
  testCaseTitle: z.string(),
  testCaseLifecycle: lifecycle,
  testCaseVersionId: id,
  testCaseVersionNumber: z.number().int(),
  /** If this is higher than testCaseVersionNumber, QA has already made a newer version (P1 plan C-11). */
  testCaseCurrentVersionNumber: z.number().int(),
  requirementId: id,
  requirementTitle: z.string(),
  requirementStatus,
  fromRequirementVersion: z.number().int(),
  toRequirementVersion: z.number().int(),
  requirementCurrentVersionNumber: z.number().int(),
  changedCriteria: z.array(changedCriterionDtoSchema),
  resolvedById: nullableText,
  resolvedByName: nullableText,
  resolvedAt: nullableText,
  createdAt: iso,
  updatedAt: iso,
});

export const impactFlagDetailDtoSchema = impactFlagDtoSchema.extend({
  /** Text of each changed code at the two requirement versions; null when the code is absent from that version. */
  criteria: z.array(z.object({ code: z.string(), change: z.enum(CRITERION_CHANGE_KINDS), before: nullableText, after: nullableText })),
  /** Links of the flagged test-case version to this requirement. */
  links: z.array(z.object({ criterionCode: nullableText, linkedAtRequirementVersion: z.number().int() })),
});

export const resolveImpactFlagResultSchema = z.object({
  flag: impactFlagDtoSchema,
  linksAdvanced: z.number().int(),
  /** Criterion codes whose link could not advance because the code no longer exists (still_valid only). */
  linksNotAdvanced: z.array(z.string()),
  testCaseArchived: z.boolean(),
});

/** One AI job as the list shows it (route 41). */
export const aiJobListItemDtoSchema = z.object({
  id,
  projectId: id,
  requirementId: id,
  requirementTitle: z.string(),
  targetRequirementVersionId: id,
  targetVersionNumber: z.number().int(),
  requirementCurrentVersionNumber: z.number().int(),
  type: z.enum(AI_JOB_TYPES),
  status: z.enum(AI_JOB_STATUSES),
  requestedCount: z.number().int().nullable(),
  attempts: z.number().int(),
  maxAttempts: z.number().int(),
  errorCode: z.enum(JOB_ERROR_CODES).nullable(),
  errorMessage: nullableText,
  provider: nullableText,
  model: nullableText,
  requestedById: id,
  requestedByName: z.string(),
  queuedAt: iso,
  startedAt: nullableText,
  finishedAt: nullableText,
  updatedAt: iso,
});

export const aiJobDtoSchema = aiJobListItemDtoSchema.extend({
  result: z.union([analysisResultSchema, generationResultSchema]).nullable(),
  /** Read from the test-case versions that carry this job's id, not from the stored JSON. */
  drafts: z.array(z.object({ testCaseId: id, testCaseVersionId: id, title: z.string(), status: versionStatus })),
});

export const failedJobSummaryDtoSchema = z.object({
  id,
  type: z.enum(AI_JOB_TYPES),
  errorCode: nullableText,
  finishedAt: nullableText,
  requirementId: id,
  requirementTitle: z.string(),
});

export const dashboardDtoSchema = z.object({
  requirementsByStatus: z.object({ draft: z.number().int(), active: z.number().int(), archived: z.number().int() }),
  pendingReviews: z.number().int(),
  staleTests: z.number().int(),
  failedJobs: z.object({ count7d: z.number().int(), latest: z.array(failedJobSummaryDtoSchema) }),
  uncoveredCriteria: z.number().int(),
  noEligibleReviewer: z.boolean(),
  draftsWithoutEligibleReviewer: z.number().int(),
  generatedAt: iso,
});

export const auditEventDtoSchema = z.object({
  id,
  entityType: z.enum(AUDIT_ENTITY_TYPES),
  entityId: id,
  action: z.string(),
  actorId: nullableText,
  actorName: nullableText,
  data: z.unknown(),
  createdAt: iso,
});
