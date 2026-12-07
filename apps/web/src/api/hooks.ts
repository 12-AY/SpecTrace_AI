import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddMemberInput,
  CreateProjectInput,
  CreateRequirementInput,
  EditRequirementInput,
  LinkedTestCaseDto,
  LoginInput,
  MemberChangeResult,
  MemberDto,
  Page,
  ProjectDto,
  RegisterInput,
  RequirementDetailDto,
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
}

export function useRequirements(pid: string, filters: RequirementFilters) {
  return useQuery({
    queryKey: keys.requirements(pid, filters),
    queryFn: () =>
      get<Page<RequirementListItemDto>>(
        `/projects/${pid}/requirements${qs({ ...filters, hasStaleTests: filters.hasStaleTests ? true : undefined, pageSize: 20 })}`,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useRequirement(rid: string) {
  return useQuery({
    queryKey: keys.requirement(rid),
    queryFn: () => get<RequirementDetailDto>(`/requirements/${rid}`),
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
