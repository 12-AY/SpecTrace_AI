import { Link, useParams } from 'react-router-dom';
import { AI_JOB_STATUSES, AI_JOB_TYPES, type AiJobListItemDto } from '@spectrace/shared';
import { useAiJob, useAiJobs } from '../api/ai';
import { ApiError } from '../api/client';
import { StatusBadge } from '../ui/badges';
import { DataView, ErrorState } from '../ui/DataView';
import { Pagination } from '../ui/Pagination';
import { ResponsiveList, type Column } from '../ui/ResponsiveList';
import { useUrlFilters } from '../ui/urlFilters';
import { JobOutcome, jobTypeLabel } from './AiJobParts';
import { NotFound, useProjectContext } from './ProjectShell';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '—');

function Filter({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: readonly string[]; onChange: (v: string | undefined) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  );
}

export function AiJobsPage() {
  const project = useProjectContext();
  const { params, update, page } = useUrlFilters();
  const status = params.get('status') ?? '';
  const type = params.get('type') ?? '';
  const q = useAiJobs(project.id, { page, status: status || undefined, type: type || undefined });
  const columns: Column<AiJobListItemDto>[] = [
    { key: 'type', header: 'Job', primary: true, render: (j) => <Link to={j.id}>{jobTypeLabel(j.type)}</Link> },
    { key: 'requirement', header: 'Requirement', render: (j) => j.requirementTitle },
    { key: 'version', header: 'Version', render: (j) => `v${j.targetVersionNumber}` },
    { key: 'status', header: 'Status', render: (j) => <StatusBadge value={j.status} /> },
    { key: 'by', header: 'Requested by', render: (j) => j.requestedByName },
    { key: 'queued', header: 'Queued', render: (j) => when(j.queuedAt) },
    { key: 'error', header: 'Error', render: (j) => j.errorCode ?? '—' },
  ];
  return (
    <section>
      <h2>AI jobs</h2>
      <div className="filters">
        <Filter id="job-status" label="Status" value={status} options={AI_JOB_STATUSES} onChange={(v) => update({ status: v, page: undefined })} />
        <Filter id="job-type" label="Type" value={type} options={AI_JOB_TYPES} onChange={(v) => update({ type: v, page: undefined })} />
      </div>
      <DataView isLoading={q.isLoading} error={q.error} data={q.data} isEmpty={(d) => d.items.length === 0} emptyMessage="No AI jobs here. Start one from a requirement page." onRetry={() => void q.refetch()}>
        {(d) => (
          <>
            <ResponsiveList rows={d.items} columns={columns} rowKey={(j) => j.id} caption="AI jobs" />
            <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={(p) => update({ page: String(p) })} />
          </>
        )}
      </DataView>
    </section>
  );
}

export function AiJobDetailPage() {
  const project = useProjectContext();
  const { jobId = '' } = useParams();
  const q = useAiJob(jobId);
  if (q.isLoading) return <div className="state loading" aria-busy="true" role="status">Loading…</div>;
  if (q.error instanceof ApiError && [403, 404].includes(q.error.status)) return <NotFound />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const job = q.data;
  if (job.projectId !== project.id) return <NotFound />;
  return (
    <section>
      <Link to={`/projects/${project.id}/ai-jobs`}>← All AI jobs</Link>
      <header className="section-head">
        <h2>{jobTypeLabel(job.type)}</h2>
        <span role="status">
          <StatusBadge value={job.status} />
        </span>
      </header>
      <p>
        <Link to={`/projects/${project.id}/requirements/${job.requirementId}`}>{job.requirementTitle}</Link>, version {job.targetVersionNumber}
      </p>
      <dl className="stats">
        <div>
          <dt>Requested by</dt>
          <dd>{job.requestedByName}</dd>
        </div>
        <div>
          <dt>Attempts</dt>
          <dd>
            {job.attempts} of {job.maxAttempts}
          </dd>
        </div>
        <div>
          <dt>Model</dt>
          <dd>{job.model ? `${job.model} (${job.provider})` : '—'}</dd>
        </div>
        <div>
          <dt>Queued</dt>
          <dd>{when(job.queuedAt)}</dd>
        </div>
        <div>
          <dt>Finished</dt>
          <dd>{when(job.finishedAt)}</dd>
        </div>
      </dl>
      <JobOutcome job={job} />
    </section>
  );
}
