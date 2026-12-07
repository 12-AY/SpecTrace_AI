import { Link } from 'react-router-dom';
import { Action, type RequirementListItemDto, REQUIREMENT_STATUSES, can } from '@spectrace/shared';
import { useRequirements } from '../api/hooks';
import { StatusBadge } from '../ui/badges';
import { DataView } from '../ui/DataView';
import { Pagination } from '../ui/Pagination';
import { ResponsiveList, type Column } from '../ui/ResponsiveList';
import { SearchBox, useUrlFilters } from '../ui/urlFilters';
import { useProjectContext } from './ProjectShell';

function RequirementFilters({ params, update }: { params: URLSearchParams; update: (changes: Record<string, string | undefined>) => void }) {
  return (
    <form className="filters" role="search" aria-label="Filter requirements" onSubmit={(e) => e.preventDefault()}>
      <SearchBox id="req-search" label="Search by title" value={params.get('search') ?? ''} onCommit={(v) => update({ search: v || undefined, page: undefined })} />
      <div className="field">
        <label htmlFor="req-status">Status</label>
        <select id="req-status" value={params.get('status') ?? ''} onChange={(e) => update({ status: e.target.value || undefined, page: undefined })}>
          <option value="">All</option>
          {REQUIREMENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s[0].toUpperCase() + s.slice(1)}
            </option>
          ))}
        </select>
      </div>
      <label className="check" htmlFor="req-stale">
        <input
          id="req-stale"
          type="checkbox"
          checked={params.get('hasStaleTests') === 'true'}
          onChange={(e) => update({ hasStaleTests: e.target.checked ? 'true' : undefined, page: undefined })}
        />
        Has stale tests
      </label>
    </form>
  );
}

export function RequirementsPage() {
  const project = useProjectContext();
  const { params, update, clear, page } = useUrlFilters();
  const filters = {
    page,
    search: params.get('search') ?? undefined,
    status: params.get('status') ?? undefined,
    hasStaleTests: params.get('hasStaleTests') === 'true',
  };
  const list = useRequirements(project.id, filters);
  const canCreate = can(project.myRoles, Action.REQUIREMENT_CREATE) && project.status === 'active';
  const filtered = Boolean(filters.search || filters.status || filters.hasStaleTests);

  const columns: Column<RequirementListItemDto>[] = [
    { key: 'title', header: 'Title', primary: true, render: (r) => <Link to={r.id}>{r.title}</Link> },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge value={r.status} /> },
    { key: 'version', header: 'Version', render: (r) => `v${r.currentVersionNumber}` },
    { key: 'criteria', header: 'Criteria', render: (r) => r.criteriaCount },
    { key: 'stale', header: 'Tests', render: (r) => (r.hasStaleTests ? <span className="badge badge-stale">Stale tests</span> : 'Up to date') },
    { key: 'updated', header: 'Updated', render: (r) => new Date(r.updatedAt).toLocaleDateString() },
  ];

  const createLink = canCreate ? <Link className="button" to="new">New requirement</Link> : undefined;

  return (
    <section>
      <div className="section-head">
        <h2>Requirements</h2>
        {createLink}
      </div>
      <RequirementFilters params={params} update={update} />
      <DataView
        isLoading={list.isLoading}
        error={list.error}
        data={list.data}
        isEmpty={(d) => d.items.length === 0}
        emptyMessage={filtered ? 'No requirements match these filters.' : 'This project has no requirements yet.'}
        emptyAction={filtered ? <button type="button" onClick={clear}>Clear filters</button> : createLink}
        onRetry={() => void list.refetch()}
      >
        {(d) => (
          <>
            <ResponsiveList rows={d.items} columns={columns} rowKey={(r) => r.id} caption="Requirements" />
            <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={(p) => update({ page: p > 1 ? String(p) : undefined })} />
          </>
        )}
      </DataView>
    </section>
  );
}
