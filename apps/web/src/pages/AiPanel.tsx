import { Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Action, LIMITS, type AiJobListItemDto, type ProjectDto, type RequirementDetailDto, can, createGenerationJobSchema } from '@spectrace/shared';
import { isFinished, useAiJob, useAiJobs, useRequestAiJob } from '../api/ai';
import { ApiError } from '../api/client';
import { StatusBadge } from '../ui/badges';
import { ErrorSummary, SubmitButton, TextField } from '../ui/forms';
import { JobOutcome, jobTypeLabel } from './AiJobParts';

const { min, max } = LIMITS.generationCount;

function LatestJob({ summary }: { summary: AiJobListItemDto }) {
  const { data } = useAiJob(summary.id);
  const status = data?.status ?? summary.status;
  return (
    <article className="ai-job">
      <p>
        <Link to={`/projects/${summary.projectId}/ai-jobs/${summary.id}`}>
          {jobTypeLabel(summary.type)} of version {summary.targetVersionNumber}
        </Link>{' '}
        <span role="status">
          <StatusBadge value={status} />
          {!isFinished(status) && <span className="sr-only"> {jobTypeLabel(summary.type)} is running</span>}
        </span>
      </p>
      {data && <JobOutcome job={data} />}
    </article>
  );
}

interface Props {
  project: ProjectDto;
  requirement: RequirementDetailDto;
}

function Panel({ project, requirement }: Props) {
  const canAnalyse = can(project.myRoles, Action.AI_ANALYZE);
  const canGenerate = can(project.myRoles, Action.AI_GENERATE);
  const jobs = useAiJobs(project.id, { page: 1, requirementId: requirement.id });
  const request = useRequestAiJob(project.id, requirement.currentVersion.id);
  const [count, setCount] = useState('3');
  const [countError, setCountError] = useState<string>();
  const [failure, setFailure] = useState<{ message: string; activeType?: 'analysis' | 'generation' }>();

  const items = jobs.data?.items ?? [];
  const latest = (['analysis', 'generation'] as const).flatMap((type) => items.find((j) => j.type === type) ?? []);
  const active = failure?.activeType && items.find((j) => j.type === failure.activeType && !isFinished(j.status));

  const send = (input: Parameters<typeof request.mutate>[0]) => {
    setFailure(undefined);
    request.mutate(input, {
      onError: (e) =>
        setFailure({
          message: e instanceof ApiError ? e.message : 'Something went wrong',
          activeType: e instanceof ApiError && e.code === 'JOB_ALREADY_ACTIVE' ? input.type : undefined,
        }),
    });
  };

  const generate = (event: FormEvent) => {
    event.preventDefault();
    const parsed = createGenerationJobSchema.safeParse({ count: Number(count) });
    setCountError(parsed.success ? undefined : `Enter a whole number from ${min} to ${max}`);
    if (parsed.success) send({ type: 'generation', count: parsed.data.count });
  };

  return (
    <section className="ai-panel" aria-labelledby="ai-heading">
      <h3 id="ai-heading">
        <Sparkles size={18} aria-hidden="true" /> AI assistant
      </h3>
      <ErrorSummary messages={failure ? [failure.message] : []} />
      {active && (
        <p>
          <Link to={`/projects/${project.id}/ai-jobs/${active.id}`}>View the running job</Link>
        </p>
      )}
      <div className="ai-controls">
        {canAnalyse && (
          <button type="button" disabled={request.isPending} onClick={() => send({ type: 'analysis' })}>
            Analyse version {requirement.currentVersionNumber}
          </button>
        )}
        {canGenerate && (
          <form onSubmit={generate} noValidate className="ai-generate">
            <TextField id="ai-count" label="Number of drafts" type="number" min={min} max={max} value={count} onChange={(e) => setCount(e.target.value)} hint={`From ${min} to ${max}`} error={countError} />
            <SubmitButton pending={request.isPending}>Generate test drafts</SubmitButton>
          </form>
        )}
      </div>
      {latest.map((j) => (
        <LatestJob key={j.id} summary={j} />
      ))}
    </section>
  );
}

/** AI actions for a requirement, shown to the roles that may use them while nothing is archived. */
export function AiPanel({ project, requirement }: Props) {
  const allowed = can(project.myRoles, Action.AI_ANALYZE) || can(project.myRoles, Action.AI_GENERATE);
  if (!allowed || project.status === 'archived' || requirement.status === 'archived') return null;
  return <Panel project={project} requirement={requirement} />;
}
