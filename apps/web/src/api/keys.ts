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
  testCases: (pid: string, filters: object) => ['test-cases', pid, filters] as const,
  testCase: (tcid: string) => ['test-case', tcid] as const,
  testCaseVersions: (tcid: string, page: number) => ['test-case', tcid, 'versions', page] as const,
  testCaseVersion: (vid: string) => ['test-case-version', vid] as const,
  reviews: (vid: string, page: number) => ['test-case-version', vid, 'reviews', page] as const,
  requirementTests: (rid: string, page: number) => ['requirement', rid, 'tests', page] as const,
};
