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
  stale: boolean;
  updatedAt: string;
}

import type { TestCaseSource } from './enums';

export interface TestLinkDto {
  requirementId: string;
  requirementTitle: string;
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
