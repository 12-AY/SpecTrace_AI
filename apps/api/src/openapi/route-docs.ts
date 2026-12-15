import { z } from 'zod';
import {
  type ErrorCode,
  addMemberSchema,
  aiJobDtoSchema,
  aiJobListItemDtoSchema,
  aiJobListQuerySchema,
  auditEventDtoSchema,
  auditEventListQuerySchema,
  createGenerationJobSchema,
  createProjectSchema,
  createRequirementSchema,
  createReviewSchema,
  createTestCaseSchema,
  dashboardDtoSchema,
  editRequirementSchema,
  editTestCaseSchema,
  impactFlagDetailDtoSchema,
  impactFlagDtoSchema,
  impactFlagListQuerySchema,
  linkedTestCaseDtoSchema,
  loginSchema,
  memberChangeResultSchema,
  memberDtoSchema,
  paginationQuerySchema,
  pageOf,
  projectDtoSchema,
  registerSchema,
  requirementDetailDtoSchema,
  requirementListItemDtoSchema,
  requirementListQuerySchema,
  requirementVersionDtoSchema,
  requirementVersionResultSchema,
  requirementVersionSummaryDtoSchema,
  resolveImpactFlagResultSchema,
  resolveImpactFlagSchema,
  reviewDtoSchema,
  reviewResultSchema,
  testCaseDetailDtoSchema,
  testCaseListItemDtoSchema,
  testCaseListQuerySchema,
  testCaseVersionDtoSchema,
  testCaseVersionSummaryDtoSchema,
  updateMemberRolesSchema,
  updateProjectSchema,
  userDtoSchema,
} from '@spectrace/shared';

/** Named schemas: they become components.schemas and the targets of the route table below. */
export const RESPONSE_SCHEMAS = {
  UserDto: userDtoSchema,
  ProjectDto: projectDtoSchema,
  MemberDto: memberDtoSchema,
  MemberChangeResult: memberChangeResultSchema,
  RequirementListItemDto: requirementListItemDtoSchema,
  RequirementDetailDto: requirementDetailDtoSchema,
  RequirementVersionDto: requirementVersionDtoSchema,
  RequirementVersionSummaryDto: requirementVersionSummaryDtoSchema,
  RequirementVersionResult: requirementVersionResultSchema,
  LinkedTestCaseDto: linkedTestCaseDtoSchema,
  TestCaseListItemDto: testCaseListItemDtoSchema,
  TestCaseDetailDto: testCaseDetailDtoSchema,
  TestCaseVersionDto: testCaseVersionDtoSchema,
  TestCaseVersionSummaryDto: testCaseVersionSummaryDtoSchema,
  ReviewDto: reviewDtoSchema,
  ReviewResult: reviewResultSchema,
  ImpactFlagDto: impactFlagDtoSchema,
  ImpactFlagDetailDto: impactFlagDetailDtoSchema,
  ResolveImpactFlagResult: resolveImpactFlagResultSchema,
  DashboardDto: dashboardDtoSchema,
  AuditEventDto: auditEventDtoSchema,
  AiJobDto: aiJobDtoSchema,
  AiJobListItemDto: aiJobListItemDtoSchema,
} as const;
export type ResponseName = keyof typeof RESPONSE_SCHEMAS;

export const REQUEST_SCHEMAS = {
  RegisterInput: registerSchema,
  LoginInput: loginSchema,
  CreateProjectInput: createProjectSchema,
  UpdateProjectInput: updateProjectSchema,
  AddMemberInput: addMemberSchema,
  UpdateMemberRolesInput: updateMemberRolesSchema,
  CreateRequirementInput: createRequirementSchema,
  EditRequirementInput: editRequirementSchema,
  CreateTestCaseInput: createTestCaseSchema,
  EditTestCaseInput: editTestCaseSchema,
  CreateReviewInput: createReviewSchema,
  ResolveImpactFlagInput: resolveImpactFlagSchema,
  CreateGenerationJobInput: createGenerationJobSchema,
} as const;
export type RequestName = keyof typeof REQUEST_SCHEMAS;

export const QUERY_SCHEMAS = {
  Pagination: paginationQuerySchema,
  RequirementListQuery: requirementListQuerySchema,
  TestCaseListQuery: testCaseListQuerySchema,
  ImpactFlagListQuery: impactFlagListQuerySchema,
  AuditEventListQuery: auditEventListQuerySchema,
  AiJobListQuery: aiJobListQuerySchema,
} as const;
export type QueryName = keyof typeof QUERY_SCHEMAS;

/** The response schema a route's success body must satisfy. */
export function successSchema(doc: RouteDoc): z.ZodTypeAny | null {
  if (!doc.ok.schema) return null;
  const item = RESPONSE_SCHEMAS[doc.ok.schema];
  return doc.ok.page ? pageOf(item) : item;
}

/**
 * - `session`: any signed-in user. `member`: needs a role in the project that owns the resource (by path project id or by resource id).
 * - `id` says the path carries a resource id, so an unknown one is 404.
 */
export interface RouteDoc {
  /** `${METHOD} ${path}` exactly as the route lister prints it. */
  key: string;
  /** Row number in docs/PERM section 2, where the route has one. */
  row?: number;
  summary: string;
  access: 'public' | 'session' | 'member';
  body?: RequestName;
  query?: QueryName;
  ok: { status: 200 | 201 | 202 | 204; schema?: ResponseName; page?: boolean };
  /** Codes beyond the ones every route of this kind has (see build.ts). */
  extra?: ErrorCode[];
}

const ARCH: ErrorCode[] = ['PROJECT_ARCHIVED'];

export const ROUTE_DOCS: RouteDoc[] = [
  { key: 'POST /api/auth/register', summary: 'Create an account and sign in', access: 'public', body: 'RegisterInput', ok: { status: 201, schema: 'UserDto' }, extra: ['WEAK_PASSWORD', 'EMAIL_TAKEN', 'RATE_LIMITED'] },
  { key: 'POST /api/auth/login', summary: 'Sign in', access: 'public', body: 'LoginInput', ok: { status: 200, schema: 'UserDto' }, extra: ['BAD_CREDENTIALS', 'RATE_LIMITED'] },
  { key: 'POST /api/auth/logout', summary: 'Sign out', access: 'public', ok: { status: 204 } },
  { key: 'GET /api/auth/me', summary: 'The signed-in user', access: 'session', ok: { status: 200, schema: 'UserDto' } },

  { key: 'POST /api/projects', summary: 'Create a project; the caller becomes its Owner', access: 'session', body: 'CreateProjectInput', ok: { status: 201, schema: 'ProjectDto' } },
  { key: 'GET /api/projects', summary: "The caller's projects", access: 'session', query: 'Pagination', ok: { status: 200, schema: 'ProjectDto', page: true } },
  { key: 'GET /api/projects/:projectId', row: 7, summary: 'Read a project', access: 'member', ok: { status: 200, schema: 'ProjectDto' } },
  { key: 'PATCH /api/projects/:projectId', row: 8, summary: 'Rename or describe a project', access: 'member', body: 'UpdateProjectInput', ok: { status: 200, schema: 'ProjectDto' }, extra: ARCH },
  { key: 'POST /api/projects/:projectId/archive', row: 9, summary: 'Archive a project', access: 'member', ok: { status: 200, schema: 'ProjectDto' }, extra: ['ALREADY_ARCHIVED'] },
  { key: 'POST /api/projects/:projectId/restore', row: 10, summary: 'Restore an archived project', access: 'member', ok: { status: 200, schema: 'ProjectDto' }, extra: ['NOT_ARCHIVED'] },

  { key: 'GET /api/projects/:projectId/members', row: 11, summary: 'List members', access: 'member', query: 'Pagination', ok: { status: 200, schema: 'MemberDto', page: true } },
  { key: 'POST /api/projects/:projectId/members', row: 12, summary: 'Add a member by email', access: 'member', body: 'AddMemberInput', ok: { status: 201, schema: 'MemberDto' }, extra: ['USER_NOT_FOUND', 'ALREADY_MEMBER', ...ARCH] },
  { key: 'PATCH /api/projects/:projectId/members/:userId', row: 13, summary: "Replace a member's roles. The body may carry a NO_REVIEWER warning.", access: 'member', body: 'UpdateMemberRolesInput', ok: { status: 200, schema: 'MemberChangeResult' }, extra: ['LAST_OWNER', ...ARCH] },
  { key: 'DELETE /api/projects/:projectId/members/:userId', row: 14, summary: 'Remove a member. The body may carry a NO_REVIEWER warning.', access: 'member', ok: { status: 200, schema: 'MemberChangeResult' }, extra: ['LAST_OWNER', ...ARCH] },

  { key: 'GET /api/projects/:projectId/requirements', row: 15, summary: 'List requirements', access: 'member', query: 'RequirementListQuery', ok: { status: 200, schema: 'RequirementListItemDto', page: true } },
  { key: 'POST /api/projects/:projectId/requirements', row: 16, summary: 'Create a requirement (version 1)', access: 'member', body: 'CreateRequirementInput', ok: { status: 201, schema: 'RequirementDetailDto' }, extra: ['DUPLICATE_TITLE', ...ARCH] },
  { key: 'GET /api/requirements/:id', row: 17, summary: 'Read a requirement with its current version', access: 'member', ok: { status: 200, schema: 'RequirementDetailDto' } },
  { key: 'GET /api/requirements/:id/versions', row: 18, summary: 'Version history', access: 'member', query: 'Pagination', ok: { status: 200, schema: 'RequirementVersionSummaryDto', page: true } },
  { key: 'GET /api/requirement-versions/:id', row: 19, summary: 'Read one requirement version', access: 'member', ok: { status: 200, schema: 'RequirementVersionDto' } },
  { key: 'GET /api/requirements/:id/test-cases', row: 20, summary: 'Test cases linked to the requirement', access: 'member', query: 'Pagination', ok: { status: 200, schema: 'LinkedTestCaseDto', page: true } },
  { key: 'POST /api/requirements/:id/versions', row: 21, summary: 'Edit a requirement (new version) and flag affected test cases. The body may carry a NO_CRITERIA_CHANGE warning.', access: 'member', body: 'EditRequirementInput', ok: { status: 201, schema: 'RequirementVersionResult' }, extra: ['STALE_EDIT', 'DUPLICATE_TITLE', 'REQUIREMENT_ARCHIVED', ...ARCH] },
  { key: 'POST /api/requirements/:id/activate', row: 22, summary: 'Activate a draft requirement', access: 'member', ok: { status: 200, schema: 'RequirementDetailDto' }, extra: ['INVALID_TRANSITION', 'REQUIREMENT_ARCHIVED', ...ARCH] },
  { key: 'POST /api/requirements/:id/archive', row: 23, summary: 'Archive a requirement', access: 'member', ok: { status: 200, schema: 'RequirementDetailDto' }, extra: ['ALREADY_ARCHIVED', ...ARCH] },
  { key: 'POST /api/requirements/:id/restore', row: 24, summary: 'Restore an archived requirement to the status it had', access: 'member', ok: { status: 200, schema: 'RequirementDetailDto' }, extra: ['NOT_ARCHIVED', ...ARCH] },

  { key: 'GET /api/projects/:projectId/test-cases', row: 25, summary: 'List test cases', access: 'member', query: 'TestCaseListQuery', ok: { status: 200, schema: 'TestCaseListItemDto', page: true } },
  { key: 'POST /api/projects/:projectId/test-cases', row: 26, summary: 'Create a test case (version 1, draft)', access: 'member', body: 'CreateTestCaseInput', ok: { status: 201, schema: 'TestCaseDetailDto' }, extra: ['INVALID_LINK_TARGET', ...ARCH] },
  { key: 'GET /api/test-cases/:id', row: 27, summary: 'Read a test case with its current version', access: 'member', ok: { status: 200, schema: 'TestCaseDetailDto' } },
  { key: 'GET /api/test-cases/:id/versions', row: 28, summary: 'Version history', access: 'member', query: 'Pagination', ok: { status: 200, schema: 'TestCaseVersionSummaryDto', page: true } },
  { key: 'GET /api/test-case-versions/:id', row: 29, summary: 'Read one test-case version', access: 'member', ok: { status: 200, schema: 'TestCaseVersionDto' } },
  { key: 'POST /api/test-cases/:id/versions', row: 30, summary: 'Edit a test case (new draft version)', access: 'member', body: 'EditTestCaseInput', ok: { status: 201, schema: 'TestCaseVersionDto' }, extra: ['STALE_EDIT', 'INVALID_LINK_TARGET', 'TEST_CASE_ARCHIVED', ...ARCH] },
  { key: 'POST /api/test-cases/:id/archive', row: 31, summary: 'Archive a test case', access: 'member', ok: { status: 200, schema: 'TestCaseDetailDto' }, extra: ['ALREADY_ARCHIVED', ...ARCH] },
  { key: 'POST /api/test-cases/:id/restore', row: 32, summary: 'Restore an archived test case', access: 'member', ok: { status: 200, schema: 'TestCaseDetailDto' }, extra: ['NOT_ARCHIVED', ...ARCH] },

  { key: 'POST /api/test-case-versions/:id/reviews', row: 33, summary: 'Approve or reject a draft version', access: 'member', body: 'CreateReviewInput', ok: { status: 201, schema: 'ReviewResult' }, extra: ['SELF_REVIEW', 'ALREADY_REVIEWED', 'NOT_CURRENT', 'TEST_CASE_ARCHIVED', ...ARCH] },
  { key: 'GET /api/test-case-versions/:id/reviews', row: 34, summary: 'Reviews of a version', access: 'member', query: 'Pagination', ok: { status: 200, schema: 'ReviewDto', page: true } },

  { key: 'GET /api/projects/:projectId/impact-flags', row: 35, summary: 'List impact flags', access: 'member', query: 'ImpactFlagListQuery', ok: { status: 200, schema: 'ImpactFlagDto', page: true } },
  { key: 'GET /api/impact-flags/:id', row: 36, summary: 'Read a flag with the before and after text of each changed criterion', access: 'member', ok: { status: 200, schema: 'ImpactFlagDetailDto' } },
  { key: 'POST /api/impact-flags/:id/resolve', row: 37, summary: 'Resolve a flag: still_valid, needs_update or obsolete', access: 'member', body: 'ResolveImpactFlagInput', ok: { status: 200, schema: 'ResolveImpactFlagResult' }, extra: ['ALREADY_RESOLVED', 'STALE_EDIT', ...ARCH] },

  { key: 'POST /api/requirement-versions/:id/analysis-jobs', row: 38, summary: 'Queue an AI analysis of a requirement version', access: 'member', ok: { status: 202, schema: 'AiJobDto' }, extra: ['REQUIREMENT_ARCHIVED', 'JOB_ALREADY_ACTIVE', ...ARCH] },
  { key: 'POST /api/requirement-versions/:id/generation-jobs', row: 39, summary: 'Queue AI generation of draft test cases from the current version', access: 'member', body: 'CreateGenerationJobInput', ok: { status: 202, schema: 'AiJobDto' }, extra: ['NOT_CURRENT', 'REQUIREMENT_ARCHIVED', 'JOB_ALREADY_ACTIVE', ...ARCH] },
  { key: 'GET /api/ai-jobs/:id', row: 40, summary: 'Read an AI job with its result and drafts', access: 'member', ok: { status: 200, schema: 'AiJobDto' } },
  { key: 'GET /api/projects/:projectId/ai-jobs', row: 41, summary: 'List AI jobs, newest first', access: 'member', query: 'AiJobListQuery', ok: { status: 200, schema: 'AiJobListItemDto', page: true } },

  { key: 'GET /api/projects/:projectId/dashboard', row: 42, summary: 'Dashboard counts, read from one consistent snapshot', access: 'member', ok: { status: 200, schema: 'DashboardDto' } },
  { key: 'GET /api/projects/:projectId/audit-events', row: 43, summary: 'Audit events, newest first', access: 'member', query: 'AuditEventListQuery', ok: { status: 200, schema: 'AuditEventDto', page: true } },
];
