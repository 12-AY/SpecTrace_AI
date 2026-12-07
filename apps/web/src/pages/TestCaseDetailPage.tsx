import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Action, can } from '@spectrace/shared';
import { ApiError } from '../api/client';
import { LifecycleButton } from '../ui/Lifecycle';
import { useTestCaseLifecycle, useTestCase, useTestCaseVersion, useTestCaseVersions } from '../api/hooks';
import { StatusBadge } from '../ui/badges';
import { ErrorState } from '../ui/DataView';
import { NotFound, useProjectContext } from './ProjectShell';
import { ReviewHistory, TestCaseVersionView } from './TestCaseParts';

export function TestCaseDetailPage() {
  const project = useProjectContext();
  const { testCaseId = '' } = useParams();
  const lifecycle = useTestCaseLifecycle(project.id, testCaseId);
  const [params, setParams] = useSearchParams();
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  const query = useTestCase(testCaseId);
  const versions = useTestCaseVersions(testCaseId);
  const picked = params.get('version') ?? undefined;
  const other = useTestCaseVersion(picked && picked !== query.data?.currentVersion.id ? picked : undefined);

  if (query.isLoading) return <div className="state loading" aria-busy="true" role="status">Loading…</div>;
  if (query.error instanceof ApiError && [403, 404].includes(query.error.status)) return <NotFound />;
  if (query.error || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const t = query.data;
  const shown = picked && picked !== t.currentVersion.id && other.data ? other.data : t.currentVersion;
  const viewingCurrent = shown.id === t.currentVersion.id;
  const writable = project.status === 'active' && t.lifecycle === 'active';
  const canEdit = writable && can(project.myRoles, Action.TEST_CASE_EDIT);
  const canReview = writable && viewingCurrent && shown.status === 'draft' && can(project.myRoles, Action.REVIEW_CREATE);

  return (
    <section>
      <Link to={`/projects/${project.id}/test-cases`}>← All test cases</Link>
      {notice && <p className="notice" role="status">{notice}</p>}
      <header className="section-head">
        <h2>{t.currentVersion.title}</h2>
        <StatusBadge value={t.currentStatus} />
        {t.stale && <span className="badge badge-stale">Stale</span>}
        {t.lifecycle === 'archived' && <span className="badge badge-archived">Archived</span>}
      </header>
      <div className="actions">
        {canEdit && <Link className="button" to="edit">Edit</Link>}
        {project.status === 'active' && can(project.myRoles, t.lifecycle === 'archived' ? Action.TEST_CASE_RESTORE : Action.TEST_CASE_ARCHIVE) && (
          <LifecycleButton archived={t.lifecycle === 'archived'} noun="test case" run={lifecycle.mutateAsync} pending={lifecycle.isPending} />
        )}
        {canReview && <Link className="button" to={`versions/${shown.id}/review`}>Review this version</Link>}
      </div>

      {versions.data && versions.data.items.length > 1 && (
        <div className="field">
          <label htmlFor="tc-version">Version</label>
          <select
            id="tc-version"
            value={shown.id}
            onChange={(e) => setParams(e.target.value === t.currentVersion.id ? {} : { version: e.target.value }, { replace: true })}
          >
            {versions.data.items.map((v) => (
              <option key={v.id} value={v.id}>
                {`v${v.versionNumber} · ${v.status}${v.id === t.currentVersion.id ? ' (current)' : ''}`}
              </option>
            ))}
          </select>
        </div>
      )}
      {!viewingCurrent && <p className="notice" role="status">You are viewing an older version. It cannot be edited or reviewed.</p>}
      {picked && !viewingCurrent && other.isLoading ? (
        <div className="state loading" aria-busy="true" role="status">Loading…</div>
      ) : (
        <>
          <TestCaseVersionView version={shown} projectId={project.id} />
          <ReviewHistory versionId={shown.id} />
        </>
      )}
    </section>
  );
}
