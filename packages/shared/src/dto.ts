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

import type { RequirementStatus, TestCaseLifecycle, TestCaseVersionStatus } from './enums';

export interface CriterionDto {
  code: string;
  text: string;
  position: number;
}

export interface RequirementVersionDto {
  id: string;
  requirementId: string;
  versionNumber: number;
  title: string;
  statement: string;
  changeNote: string | null;
  createdById: string;
  createdAt: string;
  criteria: CriterionDto[];
}

/** One row of the version history (no criteria). */
export interface RequirementVersionSummaryDto {
  id: string;
  versionNumber: number;
  title: string;
  changeNote: string | null;
  createdById: string;
  createdAt: string;
}

export interface RequirementListItemDto {
  id: string;
  title: string;
  status: RequirementStatus;
  currentVersionNumber: number;
  criteriaCount: number;
  hasStaleTests: boolean;
  updatedAt: string;
}

export interface RequirementDetailDto {
  id: string;
  projectId: string;
  title: string;
  status: RequirementStatus;
  currentVersionNumber: number;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  currentVersion: RequirementVersionDto;
  /** Latest 20 versions, newest first. The full history is route 18. */
  history: RequirementVersionSummaryDto[];
  linkedTestCount: number;
}

export interface RequirementVersionResult {
  version: RequirementVersionDto;
  flaggedCount: number;
  warnings: WarningCode[];
}

export interface LinkedTestCaseDto {
  id: string;
  title: string;
  currentStatus: TestCaseVersionStatus;
  lifecycle: TestCaseLifecycle;
  currentVersionNumber: number;
  links: { criterionCode: string | null; linkedAtRequirementVersion: number }[];
  /** Any open flag on any version of the test case (FR-IMP-017). */
  stale: boolean;
  /** Open flags that concern this requirement. */
  openFlagsForThisRequirement: number;
  updatedAt: string;
}

import type { TestCaseSource } from './enums';

export interface TestLinkDto {
  requirementId: string;
  requirementTitle: string;
  /** Lets the web app mark a link to an archived requirement (FR-TC-018). */
  requirementStatus: RequirementStatus;
  criterionCode: string | null;
  linkedAtRequirementVersion: number;
}

export interface TestStepDto {
  action: string;
  expected: string;
}

export interface TestCaseVersionDto {
  id: string;
  testCaseId: string;
  versionNumber: number;
  title: string;
  preconditions: string | null;
  steps: TestStepDto[];
  expectedResult: string;
  status: TestCaseVersionStatus;
  source: TestCaseSource;
  aiJobId: string | null;
  createdById: string;
  createdAt: string;
  links: TestLinkDto[];
}

export interface TestCaseVersionSummaryDto {
  id: string;
  versionNumber: number;
  title: string;
  status: TestCaseVersionStatus;
  source: TestCaseSource;
  createdById: string;
  createdAt: string;
}

export interface TestCaseListItemDto {
  id: string;
  title: string;
  currentStatus: TestCaseVersionStatus;
  lifecycle: TestCaseLifecycle;
  currentVersionNumber: number;
  createdById: string;
  /** True while an open impact flag exists. */
  stale: boolean;
  updatedAt: string;
}

export interface TestCaseDetailDto {
  id: string;
  projectId: string;
  lifecycle: TestCaseLifecycle;
  currentVersionNumber: number;
  currentStatus: TestCaseVersionStatus;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  stale: boolean;
  currentVersion: TestCaseVersionDto;
}

import type { ReviewDecision } from './enums';

export interface ReviewDto {
  id: string;
  testCaseVersionId: string;
  reviewerId: string;
  reviewerName: string;
  decision: ReviewDecision;
  feedback: string | null;
  createdAt: string;
}

export interface ReviewResult {
  review: ReviewDto;
  versionStatus: TestCaseVersionStatus;
}

import type { AiJobStatus, AiJobType, AuditEntityType, CriterionChangeKind, ImpactFlagDecision, ImpactFlagStatus } from './enums';

export interface ChangedCriterionDto {
  code: string;
  change: CriterionChangeKind;
}

/** One impact flag with the names a list needs (routes 35 and 36). */
export interface ImpactFlagDto {
  id: string;
  status: ImpactFlagStatus;
  decision: ImpactFlagDecision | null;
  note: string | null;
  testCaseId: string;
  testCaseTitle: string;
  testCaseLifecycle: TestCaseLifecycle;
  testCaseVersionId: string;
  testCaseVersionNumber: number;
  /** If this is higher than testCaseVersionNumber, QA has already made a newer version (P1 plan C-11). */
  testCaseCurrentVersionNumber: number;
  requirementId: string;
  requirementTitle: string;
  requirementStatus: RequirementStatus;
  fromRequirementVersion: number;
  toRequirementVersion: number;
  requirementCurrentVersionNumber: number;
  changedCriteria: ChangedCriterionDto[];
  resolvedById: string | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ImpactFlagDetailDto extends ImpactFlagDto {
  /** Text of each changed code at the two requirement versions; null when the code is absent from that version. */
  criteria: { code: string; change: CriterionChangeKind; before: string | null; after: string | null }[];
  /** Links of the flagged test-case version to this requirement. */
  links: { criterionCode: string | null; linkedAtRequirementVersion: number }[];
}

export interface ResolveImpactFlagResult {
  flag: ImpactFlagDto;
  linksAdvanced: number;
  /** Criterion codes whose link could not advance because the code no longer exists (still_valid only). */
  linksNotAdvanced: string[];
  testCaseArchived: boolean;
}

export interface FailedJobSummaryDto {
  id: string;
  type: AiJobType;
  errorCode: string | null;
  finishedAt: string | null;
  requirementId: string;
  requirementTitle: string;
}

export interface DashboardDto {
  requirementsByStatus: { draft: number; active: number; archived: number };
  pendingReviews: number;
  staleTests: number;
  failedJobs: { count7d: number; latest: FailedJobSummaryDto[] };
  uncoveredCriteria: number;
  noEligibleReviewer: boolean;
  draftsWithoutEligibleReviewer: number;
  generatedAt: string;
}

export interface AuditEventDto {
  id: string;
  entityType: AuditEntityType;
  entityId: string;
  action: string;
  actorId: string | null;
  actorName: string | null;
  data: unknown;
  createdAt: string;
}

export type { AiJobStatus };
