/** Response shapes shared by the API and the web app. Each type is inferred from its schema in schemas/responses.ts. */
import type { z } from 'zod';
import type { AiJobStatus } from './enums';
import type * as A from './schemas/ai-job';
import type * as R from './schemas/responses';

export type UserDto = z.infer<typeof R.userDtoSchema>;
export type ProjectDto = z.infer<typeof R.projectDtoSchema>;
export type MemberDto = z.infer<typeof R.memberDtoSchema>;
export type MemberChangeResult = z.infer<typeof R.memberChangeResultSchema>;
export type CriterionDto = z.infer<typeof R.criterionDtoSchema>;
export type RequirementVersionDto = z.infer<typeof R.requirementVersionDtoSchema>;
export type RequirementVersionSummaryDto = z.infer<typeof R.requirementVersionSummaryDtoSchema>;
export type RequirementListItemDto = z.infer<typeof R.requirementListItemDtoSchema>;
export type RequirementDetailDto = z.infer<typeof R.requirementDetailDtoSchema>;
export type RequirementVersionResult = z.infer<typeof R.requirementVersionResultSchema>;
export type LinkedTestCaseDto = z.infer<typeof R.linkedTestCaseDtoSchema>;
export type TestLinkDto = z.infer<typeof R.testLinkDtoSchema>;
export type TestStepDto = z.infer<typeof R.testStepDtoSchema>;
export type TestCaseVersionDto = z.infer<typeof R.testCaseVersionDtoSchema>;
export type TestCaseVersionSummaryDto = z.infer<typeof R.testCaseVersionSummaryDtoSchema>;
export type TestCaseListItemDto = z.infer<typeof R.testCaseListItemDtoSchema>;
export type TestCaseDetailDto = z.infer<typeof R.testCaseDetailDtoSchema>;
export type ReviewDto = z.infer<typeof R.reviewDtoSchema>;
export type ReviewResult = z.infer<typeof R.reviewResultSchema>;
export type ChangedCriterionDto = z.infer<typeof R.changedCriterionDtoSchema>;
export type ImpactFlagDto = z.infer<typeof R.impactFlagDtoSchema>;
export type ImpactFlagDetailDto = z.infer<typeof R.impactFlagDetailDtoSchema>;
export type ResolveImpactFlagResult = z.infer<typeof R.resolveImpactFlagResultSchema>;
export type AiJobListItemDto = z.infer<typeof R.aiJobListItemDtoSchema>;
export type AiJobDto = z.infer<typeof R.aiJobDtoSchema>;
export type AnalysisResult = z.infer<typeof A.analysisResultSchema>;
export type GenerationResult = z.infer<typeof A.generationResultSchema>;
export type FailedJobSummaryDto = z.infer<typeof R.failedJobSummaryDtoSchema>;
export type DashboardDto = z.infer<typeof R.dashboardDtoSchema>;
export type AuditEventDto = z.infer<typeof R.auditEventDtoSchema>;

export type { AiJobStatus };
