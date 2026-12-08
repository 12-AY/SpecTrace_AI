import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { type Resolver, useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router-dom';
import { Action, type ImpactFlagDto, type ResolveImpactFlagInput, type ResolveImpactFlagResult, can, resolveImpactFlagSchema } from '@spectrace/shared';
import { ApiError } from '../api/client';
import { useFlag, useFlags, useResolveFlag } from '../api/hooks';
import { StatusBadge } from '../ui/badges';
import { DataView, ErrorState } from '../ui/DataView';
import { ErrorSummary, SubmitButton, TextArea } from '../ui/forms';
import { Pagination } from '../ui/Pagination';
import { ResponsiveList, type Column } from '../ui/ResponsiveList';
import { useUrlFilters } from '../ui/urlFilters';
import { NotFound, useProjectContext } from './ProjectShell';

const TABS = [
  { id: 'open', label: 'Open', query: { status: 'open' } },
  { id: 'resolved', label: 'Resolved', query: { status: 'resolved' } },
  { id: 'needs_update', label: 'Needs update', query: { decision: 'needs_update' } },
] as const;

export function FlagsPage() {
  const project = useProjectContext();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('open');
  const [page, setPage] = useState(1);
  const flags = useFlags(project.id, { page, ...TABS.find((t) => t.id === tab)!.query });
  const columns: Column<ImpactFlagDto>[] = [
    { key: 'tc', header: 'Test case', primary: true, render: (f) => <Link to={f.id}>{f.testCaseTitle}</Link> },
    { key: 'req', header: 'Requirement', render: (f) => `${f.requirementTitle} (v${f.fromRequirementVersion} → v${f.toRequirementVersion})` },
    { key: 'codes', header: 'Changed criteria', render: (f) => f.changedCriteria.map((c) => `${c.code} ${c.change}`).join(', ') || '—' },
    { key: 'status', header: 'Status', render: (f) => <StatusBadge value={f.decision ?? f.status} /> },
  ];
  return (
    <section>
      <h2>Impact flags</h2>
      <div role="group" aria-label="Flag filter" className="tabs">
        {TABS.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} className={tab === t.id ? 'tab active' : 'tab'} onClick={() => { setTab(t.id); setPage(1); }}>
            {t.label}
          </button>
        ))}
      </div>
      <DataView isLoading={flags.isLoading} error={flags.error} data={flags.data} isEmpty={(d) => d.items.length === 0} emptyMessage="No flags here." onRetry={() => void flags.refetch()}>
        {(d) => (
          <>
            <ResponsiveList rows={d.items} columns={columns} rowKey={(f) => f.id} caption="Impact flags" />
            <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </>
        )}
      </DataView>
    </section>
  );
}

function ResolveForm({ flag, pid, onResolved }: { flag: ImpactFlagDto; pid: string; onResolved: (r: ResolveImpactFlagResult) => void }) {
  const resolve = useResolveFlag(pid, flag.id);
  const [summary, setSummary] = useState<string[]>([]);
  const { register, handleSubmit, watch, formState: { errors } } = useForm<ResolveImpactFlagInput>({
    resolver: zodResolver(resolveImpactFlagSchema) as Resolver<ResolveImpactFlagInput>,
    defaultValues: { decision: 'still_valid', note: '', expectedToVersion: flag.toRequirementVersion } as ResolveImpactFlagInput,
  });
  const decision = watch('decision');
  const onSubmit = handleSubmit(async (values) => {
    setSummary([]);
    try {
      onResolved(await resolve.mutateAsync(values));
    } catch (e) {
      setSummary([e instanceof ApiError ? (e.code === 'STALE_EDIT' ? 'The requirement changed again. Reload to see the latest changes.' : e.message) : 'Something went wrong']);
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate aria-label="Resolve flag">
      <ErrorSummary messages={summary} />
      <fieldset>
        <legend>Decision</legend>
        {(['still_valid', 'needs_update', 'obsolete'] as const).map((d) => (
          <label key={d}>
            <input type="radio" value={d} {...register('decision')} /> {d.replace(/_/g, ' ')}
          </label>
        ))}
      </fieldset>
      <input type="hidden" {...register('expectedToVersion', { valueAsNumber: true })} />
      <TextArea id="note" label={decision === 'still_valid' ? 'Note (optional)' : 'Note'} error={errors.note?.message} {...register('note')} />
      <SubmitButton pending={resolve.isPending}>Resolve</SubmitButton>
    </form>
  );
}

export function FlagDetailPage() {
  const project = useProjectContext();
  const { flagId = '' } = useParams();
  const query = useFlag(flagId);
  const [result, setResult] = useState<ResolveImpactFlagResult | null>(null);
  if (query.isLoading) return <div className="state loading" aria-busy="true" role="status">Loading…</div>;
  if (query.error instanceof ApiError && [403, 404].includes(query.error.status)) return <NotFound />;
  if (query.error || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const f = query.data;
  const canResolve = f.status === 'open' && project.status === 'active' && can(project.myRoles, Action.FLAG_RESOLVE);
  return (
    <section>
      <Link to={`/projects/${project.id}/flags`}>← All flags</Link>
      <header className="section-head">
        <h2>{f.testCaseTitle}</h2>
        <StatusBadge value={f.decision ?? f.status} />
      </header>
      <p>
        Requirement <Link to={`/projects/${project.id}/requirements/${f.requirementId}`}>{f.requirementTitle}</Link> changed from v{f.fromRequirementVersion} to v{f.toRequirementVersion}. Test case version {f.testCaseVersionNumber}
        {f.testCaseCurrentVersionNumber > f.testCaseVersionNumber && ` (a newer version ${f.testCaseCurrentVersionNumber} exists)`}.
      </p>
      {f.note && <p>Note: {f.note}</p>}
      <h3>Changed criteria</h3>
      <ul>
        {f.criteria.map((c) => (
          <li key={c.code}>
            <span className="chip">{c.code}</span> {c.change}
            {c.before && <div>Before: {c.before}</div>}
            {c.after && <div>After: {c.after}</div>}
          </li>
        ))}
      </ul>
      <p>
        <Link to={`/projects/${project.id}/test-cases/${f.testCaseId}`}>View test case</Link>
      </p>
      {result && (
        <p role="status" className="notice">
          Resolved as {result.flag.decision?.replace(/_/g, ' ')}.
          {result.linksAdvanced > 0 && ` ${result.linksAdvanced} link(s) advanced.`}
          {result.linksNotAdvanced.length > 0 && ` Not advanced (criterion removed): ${result.linksNotAdvanced.join(', ')}.`}
          {result.testCaseArchived && ' The test case was archived.'}
        </p>
      )}
      {canResolve && <ResolveForm flag={f} pid={project.id} onResolved={setResult} />}
    </section>
  );
}
