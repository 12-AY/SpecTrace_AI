/** One place for query keys so mutations can invalidate precisely (SDD section 5). */
export const keys = {
  me: ['me'] as const,
  projects: (page = 1) => ['projects', page] as const,
  projectsAll: ['projects'] as const,
  project: (pid: string) => ['project', pid] as const,
  members: (pid: string, page = 1) => ['members', pid, page] as const,
  membersAll: (pid: string) => ['members', pid] as const,
  requirements: (pid: string, filters: object) => ['requirements', pid, filters] as const,
  requirementsAll: (pid: string) => ['requirements', pid] as const,
  requirement: (rid: string) => ['requirement', rid] as const,
  requirementVersions: (rid: string, page: number) => ['requirement', rid, 'versions', page] as const,
  requirementTests: (rid: string, page: number) => ['requirement', rid, 'tests', page] as const,
};
