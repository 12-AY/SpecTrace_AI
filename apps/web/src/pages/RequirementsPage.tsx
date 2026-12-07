import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Action, type RequirementListItemDto, REQUIREMENT_STATUSES, can } from '@spectrace/shared';
import { useRequirements } from '../api/hooks';
import { StatusBadge } from '../ui/badges';
import { DataView } from '../ui/DataView';
import { Pagination } from '../ui/Pagination';
import { ResponsiveList, type Column } from '../ui/ResponsiveList';
import { useProjectContext } from './ProjectShell';

const SEARCH_DELAY_MS = 300;

/** Search box that writes to the URL only after the user pauses typing. */
function RequirementFilters({ params, update }: { params: URLSearchParams; update: (changes: Record<string, string | undefined>) => void }) {
  const urlSearch = params.get('search') ?? '';
  const [text, setText] = useState(urlSearch);

  // Follow the URL when it changes from outside (back button, link).
  useEffect(() => setText(urlSearch), [urlSearch]);
  useEffect(() => {
    if (text === urlSearch) return;
    const timer = setTimeout(() => update({ search: text.trim() || undefined, page: undefined }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, urlSearch, update]);

  return (
    <form className="filters" role="search" aria-label="Filter requirements" onSubmit={(e) => e.preventDefault()}>
      <div className="field">
        <label htmlFor="req-search">Search by title</label>
        <input id="req-search" type="search" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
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
  const [params, setParams] = useSearchParams();

  const update = (changes: Record<string, string | undefined>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v === undefined) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );

  const page = Math.max(1, Number(params.get('page')) || 1);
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
        emptyAction={filtered ? <button type="button" onClick={() => setParams({}, { replace: true })}>Clear filters</button> : createLink}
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
