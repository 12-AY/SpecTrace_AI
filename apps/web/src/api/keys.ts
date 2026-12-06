/** One place for query keys so mutations can invalidate precisely (SDD section 5). */
export const keys = {
  me: ['me'] as const,
  projects: (page = 1) => ['projects', page] as const,
  projectsAll: ['projects'] as const,
  project: (pid: string) => ['project', pid] as const,
  members: (pid: string, page = 1) => ['members', pid, page] as const,
  membersAll: (pid: string) => ['members', pid] as const,
};
