import { Link } from 'react-router-dom';
import { Action, type TestCaseListItemDto, TEST_CASE_LIFECYCLES, TEST_CASE_VERSION_STATUSES, can } from '@spectrace/shared';
import { useTestCases } from '../api/hooks';
import { StatusBadge } from '../ui/badges';
import { DataView } from '../ui/DataView';
import { Pagination } from '../ui/Pagination';
import { ResponsiveList, type Column } from '../ui/ResponsiveList';
import { SearchBox, useUrlFilters } from '../ui/urlFilters';
import { useProjectContext } from './ProjectShell';

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export const testCaseColumns = (to: (t: TestCaseListItemDto) => string): Column<TestCaseListItemDto>[] => [
  { key: 'title', header: 'Title', primary: true, render: (t) => <Link to={to(t)}>{t.title}</Link> },
  { key: 'status', header: 'Status', render: (t) => <StatusBadge value={t.currentStatus} /> },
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
  { key: 'version', header: 'Version', render: (t) => `v${t.currentVersionNumber}` },
  { key: 'updated', header: 'Updated', render: (t) => new Date(t.updatedAt).toLocaleDateString() },
];

export function TestCasesPage() {
  const project = useProjectContext();
  const { params, update, clear, page } = useUrlFilters();
  const filters = {
    page,
    search: params.get('search') ?? undefined,
    status: params.get('status') ?? undefined,
    lifecycle: params.get('lifecycle') ?? undefined,
    stale: params.get('stale') === 'true',
  };
  const list = useTestCases(project.id, filters);
  const canCreate = can(project.myRoles, Action.TEST_CASE_CREATE) && project.status === 'active';
  const filtered = Boolean(filters.search || filters.status || filters.lifecycle || filters.stale);
  const createLink = canCreate ? <Link className="button" to="new">New test case</Link> : undefined;

  return (
    <section>
      <div className="section-head">
        <h2>Test cases</h2>
        {createLink}
      </div>
      <form className="filters" role="search" aria-label="Filter test cases" onSubmit={(e) => e.preventDefault()}>
        <SearchBox id="tc-search" label="Search by title" value={params.get('search') ?? ''} onCommit={(v) => update({ search: v || undefined, page: undefined })} />
        <div className="field">
          <label htmlFor="tc-status">Status</label>
          <select id="tc-status" value={params.get('status') ?? ''} onChange={(e) => update({ status: e.target.value || undefined, page: undefined })}>
            <option value="">All</option>
            {TEST_CASE_VERSION_STATUSES.map((s) => (
              <option key={s} value={s}>{cap(s)}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="tc-lifecycle">Lifecycle</label>
          <select id="tc-lifecycle" value={params.get('lifecycle') ?? ''} onChange={(e) => update({ lifecycle: e.target.value || undefined, page: undefined })}>
            <option value="">All</option>
            {TEST_CASE_LIFECYCLES.map((s) => (
              <option key={s} value={s}>{cap(s)}</option>
            ))}
          </select>
        </div>
        <label className="check" htmlFor="tc-stale">
          <input id="tc-stale" type="checkbox" checked={params.get('stale') === 'true'} onChange={(e) => update({ stale: e.target.checked ? 'true' : undefined, page: undefined })} />
          Stale only
        </label>
      </form>
      <DataView
        isLoading={list.isLoading}
        error={list.error}
        data={list.data}
        isEmpty={(d) => d.items.length === 0}
        emptyMessage={filtered ? 'No test cases match these filters.' : 'This project has no test cases yet.'}
        emptyAction={filtered ? <button type="button" onClick={clear}>Clear filters</button> : createLink}
        onRetry={() => void list.refetch()}
      >
        {(d) => (
          <>
            <ResponsiveList rows={d.items} columns={testCaseColumns((t) => t.id)} rowKey={(t) => t.id} caption="Test cases" />
            <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={(p) => update({ page: p > 1 ? String(p) : undefined })} />
          </>
        )}
      </DataView>
    </section>
  );
}
