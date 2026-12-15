import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Action, type LinkedTestCaseDto, type RequirementDetailDto, type RequirementVersionSummaryDto, can } from '@spectrace/shared';
import { ApiError } from '../api/client';
import { LifecycleButton } from '../ui/Lifecycle';
import { useActivateRequirement, useRequirementLifecycle, useRequirement, useRequirementTests, useRequirementVersions } from '../api/hooks';
import { StatusBadge } from '../ui/badges';
import { DataView, ErrorState } from '../ui/DataView';
import { ErrorSummary } from '../ui/forms';
import { Pagination } from '../ui/Pagination';
import { ResponsiveList, type Column } from '../ui/ResponsiveList';
import { AiPanel } from './AiPanel';
import { NotFound, useProjectContext } from './ProjectShell';

type Tab = 'criteria' | 'history' | 'tests';
const TABS: { id: Tab; label: string }[] = [
  { id: 'criteria', label: 'Criteria' },
  { id: 'history', label: 'History' },
  { id: 'tests', label: 'Linked tests' },
];

function CriteriaTab({ r }: { r: RequirementDetailDto }) {
  return (
    <>
      <p className="statement">{r.currentVersion.statement}</p>
      <h3>Acceptance criteria</h3>
      <ol className="criteria-list">
        {r.currentVersion.criteria.map((c) => (
          <li key={c.code}>
            <span className="chip">{c.code}</span> {c.text}
          </li>
        ))}
      </ol>
    </>
  );
}

function HistoryTab({ rid }: { rid: string }) {
  const [page, setPage] = useState(1);
  const versions = useRequirementVersions(rid, page);
  const columns: Column<RequirementVersionSummaryDto>[] = [
    { key: 'v', header: 'Version', primary: true, render: (v) => `v${v.versionNumber}` },
    { key: 'title', header: 'Title', render: (v) => v.title },
    { key: 'note', header: 'Change note', render: (v) => v.changeNote ?? '—' },
    { key: 'at', header: 'Saved', render: (v) => new Date(v.createdAt).toLocaleString() },
  ];
  return (
    <DataView isLoading={versions.isLoading} error={versions.error} data={versions.data} isEmpty={(d) => d.items.length === 0} emptyMessage="No versions." onRetry={() => void versions.refetch()}>
      {(d) => (
        <>
          <ResponsiveList rows={d.items} columns={columns} rowKey={(v) => v.id} caption="Version history" />
          <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
        </>
      )}
    </DataView>
  );
}

function LinkedTestsTab({ rid }: { rid: string }) {
  const [page, setPage] = useState(1);
  const tests = useRequirementTests(rid, page);
  const columns: Column<LinkedTestCaseDto>[] = [
    { key: 'title', header: 'Test case', primary: true, render: (t) => <Link to={`../../test-cases/${t.id}`} relative="path">{t.title}</Link> },
    { key: 'status', header: 'Status', render: (t) => <StatusBadge value={t.currentStatus} /> },
    { key: 'criteria', header: 'Criteria', render: (t) => t.links.map((l) => l.criterionCode ?? 'Whole requirement').join(', ') },
    {
      key: 'flags',
      header: 'Flags',
      render: (t) => (
        <>
          {t.stale && <span className="badge badge-stale">Stale</span>}
          {t.lifecycle === 'archived' && <span className="badge badge-archived">Archived</span>}
          {!t.stale && t.lifecycle !== 'archived' && '—'}
        </>
      ),
    },
  ];
  return (
    <DataView isLoading={tests.isLoading} error={tests.error} data={tests.data} isEmpty={(d) => d.items.length === 0} emptyMessage="No test cases are linked to this requirement." onRetry={() => void tests.refetch()}>
      {(d) => (
        <>
          <ResponsiveList rows={d.items} columns={columns} rowKey={(t) => t.id} caption="Linked test cases" />
          <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
        </>
      )}
    </DataView>
  );
}

export function RequirementDetailPage() {
  const project = useProjectContext();
  const { requirementId = '' } = useParams();
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice;
  const query = useRequirement(requirementId);
  const activate = useActivateRequirement(project.id, requirementId);
  const lifecycle = useRequirementLifecycle(project.id, requirementId);
  const [tab, setTab] = useState<Tab>('criteria');
  const [message, setMessage] = useState<string[]>([]);

  if (query.isLoading) return <div className="state loading" aria-busy="true" role="status">Loading…</div>;
  if (query.error instanceof ApiError && [403, 404].includes(query.error.status)) return <NotFound />;
  if (query.error || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const r = query.data;
  const writable = project.status === 'active' && r.status !== 'archived';
  const canEdit = writable && can(project.myRoles, Action.REQUIREMENT_EDIT);
  const canActivate = writable && r.status === 'draft' && can(project.myRoles, Action.REQUIREMENT_ACTIVATE);

  return (
    <section>
      <Link to={`/projects/${project.id}/requirements`}>← All requirements</Link>
      {notice && <p className="notice" role="status">{notice}</p>}
      <header className="section-head">
        <h2>{r.title}</h2>
        <StatusBadge value={r.status} />
        <span className="muted">Version {r.currentVersionNumber}</span>
      </header>
      <div className="actions">
        {canEdit && <Link className="button" to="edit">Edit</Link>}
        {project.status === 'active' && can(project.myRoles, r.status === 'archived' ? Action.REQUIREMENT_RESTORE : Action.REQUIREMENT_ARCHIVE) && (
          <LifecycleButton archived={r.status === 'archived'} noun="requirement" run={lifecycle.mutateAsync} pending={lifecycle.isPending} />
        )}
        <Link to={`/projects/${project.id}/flags`}>View flags</Link>
        {canActivate && (
          <button
            type="button"
            disabled={activate.isPending}
            onClick={() => activate.mutate(undefined, { onSuccess: () => setMessage([]), onError: (e) => setMessage([e instanceof ApiError ? e.message : 'Something went wrong']) })}
          >
            Activate
          </button>
        )}
      </div>
      <ErrorSummary messages={message} />

      <div role="tablist" aria-label="Requirement sections" className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={tab === t.id ? 'tab active' : 'tab'}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              const i = TABS.findIndex((x) => x.id === tab);
              if (e.key === 'ArrowRight') setTab(TABS[(i + 1) % TABS.length].id);
              if (e.key === 'ArrowLeft') setTab(TABS[(i + TABS.length - 1) % TABS.length].id);
            }}
          >
            {t.label}
            {t.id === 'tests' ? ` (${r.linkedTestCount})` : ''}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'criteria' && <CriteriaTab r={r} />}
        {tab === 'history' && <HistoryTab rid={r.id} />}
        {tab === 'tests' && <LinkedTestsTab rid={r.id} />}
      </div>
      <AiPanel project={project} requirement={r} />
    </section>
  );
}
