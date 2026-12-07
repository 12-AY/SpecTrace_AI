import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddMemberInput,
  CreateProjectInput,
  CreateRequirementInput,
  AuditEventDto,
  CreateReviewInput,
  DashboardDto,
  ImpactFlagDetailDto,
  ImpactFlagDto,
  ResolveImpactFlagInput,
  ResolveImpactFlagResult,
  CreateTestCaseInput,
  EditTestCaseInput,
  EditRequirementInput,
  LinkedTestCaseDto,
  LoginInput,
  MemberChangeResult,
  MemberDto,
  Page,
  ProjectDto,
  RegisterInput,
  RequirementDetailDto,
  ReviewDto,
  ReviewResult,
  TestCaseDetailDto,
  TestCaseListItemDto,
  TestCaseVersionDto,
  TestCaseVersionSummaryDto,
  RequirementListItemDto,
  RequirementVersionResult,
  RequirementVersionSummaryDto,
  Role,
  UpdateProjectInput,
  UserDto,
} from '@spectrace/shared';
import { ApiError, del, get, patch, post, qs } from './client';
import { keys } from './keys';

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: () => get<UserDto>('/auth/me'),
    retry: false,
    staleTime: 60_000,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginInput) => post<UserDto>('/auth/login', input),
    onSuccess: (user) => qc.setQueryData(keys.me, user),
  });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RegisterInput) => post<UserDto>('/auth/register', input),
    onSuccess: (user) => qc.setQueryData(keys.me, user),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => post<void>('/auth/logout'),
    onSettled: () => qc.clear(),
  });
}

export function useProjects(page: number) {
  return useQuery({
    queryKey: keys.projects(page),
    queryFn: () => get<Page<ProjectDto>>(`/projects${qs({ page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
}

export function useProject(pid: string) {
  return useQuery({
    queryKey: keys.project(pid),
    queryFn: () => get<ProjectDto>(`/projects/${pid}`),
    retry: (count, err) => !(err instanceof ApiError && [403, 404].includes(err.status)) && count < 2,
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProjectInput) => post<ProjectDto>('/projects', input),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.projectsAll }),
  });
}

export function useUpdateProject(pid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProjectInput) => patch<ProjectDto>(`/projects/${pid}`, input),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: keys.project(pid) }), qc.invalidateQueries({ queryKey: keys.projectsAll })]),
  });
}

export function useMembers(pid: string, page: number) {
  return useQuery({
    queryKey: keys.members(pid, page),
    queryFn: () => get<Page<MemberDto>>(`/projects/${pid}/members${qs({ page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
}

function useMemberInvalidation(pid: string) {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: keys.membersAll(pid) }), qc.invalidateQueries({ queryKey: keys.project(pid) }), qc.invalidateQueries({ queryKey: keys.projectsAll })]);
}

export function useAddMember(pid: string) {
  const invalidate = useMemberInvalidation(pid);
  return useMutation({ mutationFn: (input: AddMemberInput) => post<MemberDto>(`/projects/${pid}/members`, input), onSuccess: invalidate });
}

export function useChangeRoles(pid: string) {
  const invalidate = useMemberInvalidation(pid);
  return useMutation({
    mutationFn: ({ userId, roles }: { userId: string; roles: Role[] }) => patch<MemberChangeResult>(`/projects/${pid}/members/${userId}`, { roles }),
    onSuccess: invalidate,
  });
}

export function useRemoveMember(pid: string) {
  const invalidate = useMemberInvalidation(pid);
  return useMutation({ mutationFn: (userId: string) => del<MemberChangeResult>(`/projects/${pid}/members/${userId}`), onSuccess: invalidate });
}

export interface RequirementFilters {
  page: number;
  search?: string;
  status?: string;
  hasStaleTests?: boolean;
  pageSize?: number;
}

export function useRequirements(pid: string, filters: RequirementFilters) {
  return useQuery({
    queryKey: keys.requirements(pid, filters),
    queryFn: () =>
      get<Page<RequirementListItemDto>>(
        `/projects/${pid}/requirements${qs({ ...filters, hasStaleTests: filters.hasStaleTests ? true : undefined, pageSize: filters.pageSize ?? 20 })}`,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useRequirement(rid: string) {
  return useQuery({
    queryKey: keys.requirement(rid),
    queryFn: () => get<RequirementDetailDto>(`/requirements/${rid}`),
    enabled: Boolean(rid),
    retry: (count, err) => !(err instanceof ApiError && [403, 404].includes(err.status)) && count < 2,
  });
}

export function useRequirementVersions(rid: string, page: number) {
  return useQuery({
    queryKey: keys.requirementVersions(rid, page),
    queryFn: () => get<Page<RequirementVersionSummaryDto>>(`/requirements/${rid}/versions${qs({ page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
}

export function useRequirementTests(rid: string, page: number) {
  return useQuery({
    queryKey: keys.requirementTests(rid, page),
    queryFn: () => get<Page<LinkedTestCaseDto>>(`/requirements/${rid}/test-cases${qs({ page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
}

export function useCreateRequirement(pid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRequirementInput) => post<RequirementDetailDto>(`/projects/${pid}/requirements`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.requirementsAll(pid) }),
  });
}

/** A requirement change can flag linked test cases, so test-case caches are dropped too. */
export function useEditRequirement(pid: string, rid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: EditRequirementInput) => post<RequirementVersionResult>(`/requirements/${rid}/versions`, input),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.requirement(rid) }),
        qc.invalidateQueries({ queryKey: keys.requirementsAll(pid) }),
        qc.invalidateQueries({ queryKey: ['test-cases', pid] }),
        qc.invalidateQueries({ queryKey: keys.flagsAll(pid) }),
        qc.invalidateQueries({ queryKey: keys.dashboard(pid) }),
      ]),
  });
}

export function useActivateRequirement(pid: string, rid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => post<RequirementDetailDto>(`/requirements/${rid}/activate`),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: keys.requirement(rid) }), qc.invalidateQueries({ queryKey: keys.requirementsAll(pid) })]),
  });
}

export interface TestCaseFilters {
  page: number;
  search?: string;
  status?: string;
  lifecycle?: string;
  stale?: boolean;
}

export function useTestCases(pid: string, filters: TestCaseFilters) {
  return useQuery({
    queryKey: keys.testCases(pid, filters),
    queryFn: () => get<Page<TestCaseListItemDto>>(`/projects/${pid}/test-cases${qs({ ...filters, stale: filters.stale ? true : undefined, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
}

export function useTestCase(tcid: string) {
  return useQuery({
    queryKey: keys.testCase(tcid),
    queryFn: () => get<TestCaseDetailDto>(`/test-cases/${tcid}`),
    retry: (count, err) => !(err instanceof ApiError && [403, 404].includes(err.status)) && count < 2,
  });
}

/** The version picker needs every version, so it asks for the largest page. */
export function useTestCaseVersions(tcid: string, page = 1) {
  return useQuery({
    queryKey: keys.testCaseVersions(tcid, page),
    queryFn: () => get<Page<TestCaseVersionSummaryDto>>(`/test-cases/${tcid}/versions${qs({ page, pageSize: 100 })}`),
  });
}

export function useTestCaseVersion(vid: string | undefined) {
  return useQuery({
    queryKey: keys.testCaseVersion(vid ?? ''),
    queryFn: () => get<TestCaseVersionDto>(`/test-case-versions/${vid}`),
    enabled: Boolean(vid),
    retry: (count, err) => !(err instanceof ApiError && [403, 404].includes(err.status)) && count < 2,
  });
}

export function useCreateTestCase(pid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTestCaseInput) => post<TestCaseDetailDto>(`/projects/${pid}/test-cases`, input),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['test-cases', pid] }), qc.invalidateQueries({ queryKey: ['requirement'] })]),
  });
}

export function useEditTestCase(pid: string, tcid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: EditTestCaseInput) => post<TestCaseVersionDto>(`/test-cases/${tcid}/versions`, input),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.testCase(tcid) }),
        qc.invalidateQueries({ queryKey: ['test-cases', pid] }),
        qc.invalidateQueries({ queryKey: ['requirement'] }),
      ]),
  });
}

export function useReviews(vid: string, page = 1) {
  return useQuery({
    queryKey: keys.reviews(vid, page),
    queryFn: () => get<Page<ReviewDto>>(`/test-case-versions/${vid}/reviews${qs({ page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
}

/** A review changes the test case's status everywhere it is shown: lists, queue, detail and requirement tabs. */
export function useCreateReview(pid: string, tcid: string, vid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReviewInput) => post<ReviewResult>(`/test-case-versions/${vid}/reviews`, input),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.testCase(tcid) }),
        qc.invalidateQueries({ queryKey: keys.testCaseVersion(vid) }),
        qc.invalidateQueries({ queryKey: ['test-cases', pid] }),
        qc.invalidateQueries({ queryKey: ['requirement'] }),
        qc.invalidateQueries({ queryKey: keys.dashboard(pid) }),
      ]),
  });
}

/** A change to anything a project shows (lifecycle, flags, status) refreshes every list, detail and the dashboard. */
function useInvalidateProject(pid: string) {
  const qc = useQueryClient();
  return () =>
    Promise.all(
      [keys.project(pid), keys.projectsAll, keys.requirementsAll(pid), ['requirement'], ['test-cases', pid], ['test-case'], keys.flagsAll(pid), ['flag'], keys.dashboard(pid), ['audit', pid]].map((queryKey) =>
        qc.invalidateQueries({ queryKey }),
      ),
    );
}

type Lifecycle = 'archive' | 'restore';

export function useProjectLifecycle(pid: string) {
  const invalidate = useInvalidateProject(pid);
  return useMutation({ mutationFn: (action: Lifecycle) => post<ProjectDto>(`/projects/${pid}/${action}`), onSuccess: invalidate });
}

export function useRequirementLifecycle(pid: string, rid: string) {
  const invalidate = useInvalidateProject(pid);
  return useMutation({ mutationFn: (action: Lifecycle) => post<RequirementDetailDto>(`/requirements/${rid}/${action}`), onSuccess: invalidate });
}

export function useTestCaseLifecycle(pid: string, tcid: string) {
  const invalidate = useInvalidateProject(pid);
  return useMutation({ mutationFn: (action: Lifecycle) => post<TestCaseDetailDto>(`/test-cases/${tcid}/${action}`), onSuccess: invalidate });
}

export interface FlagFilters {
  page: number;
  status?: string;
  decision?: string;
  requirementId?: string;
  testCaseId?: string;
}

export function useFlags(pid: string, filters: FlagFilters) {
  return useQuery({
    queryKey: keys.flags(pid, filters),
    queryFn: () => get<Page<ImpactFlagDto>>(`/projects/${pid}/impact-flags${qs({ ...filters, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
}

export function useFlag(id: string) {
  return useQuery({
    queryKey: keys.flag(id),
    queryFn: () => get<ImpactFlagDetailDto>(`/impact-flags/${id}`),
    retry: (count, err) => !(err instanceof ApiError && [403, 404].includes(err.status)) && count < 2,
  });
}

export function useResolveFlag(pid: string, id: string) {
  const invalidate = useInvalidateProject(pid);
  return useMutation({ mutationFn: (input: ResolveImpactFlagInput) => post<ResolveImpactFlagResult>(`/impact-flags/${id}/resolve`, input), onSuccess: invalidate });
}

export function useDashboard(pid: string) {
  return useQuery({ queryKey: keys.dashboard(pid), queryFn: () => get<DashboardDto>(`/projects/${pid}/dashboard`) });
}

export interface AuditFilters {
  page: number;
  entityType?: string;
  entityId?: string;
}

export function useAuditEvents(pid: string, filters: AuditFilters) {
  return useQuery({
    queryKey: keys.audit(pid, filters),
    queryFn: () => get<Page<AuditEventDto>>(`/projects/${pid}/audit-events${qs({ ...filters, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
}
