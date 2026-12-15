import { useState } from 'react';
import { Link } from 'react-router-dom';
import { type AuditEventDto } from '@spectrace/shared';
import { useAuditEvents, useDashboard } from '../api/hooks';
import { DataView } from '../ui/DataView';
import { Pagination } from '../ui/Pagination';
import { ResponsiveList, type Column } from '../ui/ResponsiveList';
import { useProjectContext } from './ProjectShell';

export function DashboardPage() {
  const project = useProjectContext();
  const q = useDashboard(project.id);
  const base = `/projects/${project.id}`;
  return (
    <section>
      <h2>Dashboard</h2>
      <DataView isLoading={q.isLoading} error={q.error} data={q.data} isEmpty={() => false} emptyMessage="" onRetry={() => void q.refetch()}>
        {(d) => (
          <>
            {d.noEligibleReviewer && (
              <p role="alert" className="notice">
                This project has no Reviewer. {d.draftsWithoutEligibleReviewer} draft test case(s) cannot be reviewed. <Link to={`${base}/members`}>Manage members</Link>
              </p>
            )}
            <dl className="stats">
              <div>
                <dt>Requirements</dt>
                <dd>{d.requirementsByStatus.draft} draft, {d.requirementsByStatus.active} active, {d.requirementsByStatus.archived} archived</dd>
              </div>
              <div>
                <dt>Pending reviews</dt>
                <dd><Link to={`${base}/reviews`}>{d.pendingReviews}</Link></dd>
              </div>
              <div>
                <dt>Stale tests</dt>
                <dd><Link to={`${base}/flags`}>{d.staleTests}</Link></dd>
              </div>
              <div>
                <dt>Uncovered criteria</dt>
                <dd>{d.uncoveredCriteria}</dd>
              </div>
              <div>
                <dt>Failed AI jobs (7 days)</dt>
                <dd>{d.failedJobs.count7d}</dd>
              </div>
            </dl>
            {d.failedJobs.latest.length > 0 && (
              <ul aria-label="Latest failed jobs">
                {d.failedJobs.latest.map((j) => (
                  <li key={j.id}>
                    <Link to={`${base}/ai-jobs/${j.id}`}>{j.requirementTitle}</Link>: {j.errorCode ?? 'failed'}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </DataView>
    </section>
  );
}

export function AuditPage() {
  const project = useProjectContext();
  const [page, setPage] = useState(1);
  const q = useAuditEvents(project.id, { page });
  const columns: Column<AuditEventDto>[] = [
    { key: 'at', header: 'When', primary: true, render: (e) => new Date(e.createdAt).toLocaleString() },
    { key: 'action', header: 'Action', render: (e) => e.action },
    { key: 'entity', header: 'Entity', render: (e) => e.entityType.replace(/_/g, ' ') },
    { key: 'actor', header: 'By', render: (e) => e.actorName ?? 'System' },
  ];
  return (
    <section>
      <h2>Audit log</h2>
      <DataView isLoading={q.isLoading} error={q.error} data={q.data} isEmpty={(d) => d.items.length === 0} emptyMessage="No events yet." onRetry={() => void q.refetch()}>
        {(d) => (
          <>
            <ResponsiveList rows={d.items} columns={columns} rowKey={(e) => e.id} caption="Audit events" />
            <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </>
        )}
      </DataView>
    </section>
  );
}
