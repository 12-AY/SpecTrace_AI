import { NavLink, Outlet, useOutletContext, useParams } from 'react-router-dom';
import { Action, type ProjectDto, can } from '@spectrace/shared';
import { ApiError } from '../api/client';
import { useProject } from '../api/hooks';
import { StatusBadge } from '../ui/badges';
import { ErrorState } from '../ui/DataView';

export const useProjectContext = () => useOutletContext<ProjectDto>();

export function Forbidden() {
  return (
    <div className="state" role="alert">
      <h1>No access</h1>
      <p>You are not a member of this project.</p>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="state" role="alert">
      <h1>Not found</h1>
      <p>That page does not exist.</p>
    </div>
  );
}

/** Navigation entries and the action that makes each visible. Cosmetic: the server decides (IR-UI-007). */
export const NAV = [
  { to: 'requirements', label: 'Requirements', action: Action.REQUIREMENT_READ },
  { to: 'test-cases', label: 'Test cases', action: Action.TEST_CASE_READ },
  { to: 'reviews', label: 'Reviews', action: Action.REVIEW_CREATE },
  { to: 'members', label: 'Members', action: Action.MEMBER_READ },
] as const;

export function ProjectShell() {
  const { projectId = '' } = useParams();
  const project = useProject(projectId);

  if (project.isLoading) return <div className="state loading" aria-busy="true" role="status">Loading…</div>;
  if (project.error instanceof ApiError && project.error.status === 403) return <Forbidden />;
  if (project.error instanceof ApiError && project.error.status === 404) return <NotFound />;
  if (project.error || !project.data) return <ErrorState error={project.error} onRetry={() => void project.refetch()} />;

  const p = project.data;
  return (
    <div className="project">
      <header className="project-header">
        <h1>{p.name}</h1>
        {p.status === 'archived' && <StatusBadge value="archived" />}
      </header>
      <nav className="project-nav" aria-label="Project">
        {NAV.filter((n) => can(p.myRoles, n.action)).map((n) => (
          <NavLink key={n.to} to={n.to}>
            {n.label}
          </NavLink>
        ))}
      </nav>
      <Outlet context={p} />
    </div>
  );
}
