import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import type { AiJobDto, AiJobListItemDto, AiJobStatus, Page } from '@spectrace/shared';
import { ApiError, get, post, qs } from './client';
import { keys } from './keys';

export interface AiJobFilters {
  page: number;
  status?: string;
  type?: string;
  requirementId?: string;
}

export const isFinished = (status: AiJobStatus) => status === 'completed' || status === 'failed';

/** FR-AI-019: every 2 s, then every 5 s after 30 s, and not at all once the job is finished. */
export function pollInterval(status: AiJobStatus | undefined, elapsedMs: number): number | false {
  if (status && isFinished(status)) return false;
  return elapsedMs < 30_000 ? 2000 : 5000;
}

export function useAiJobs(pid: string, filters: AiJobFilters) {
  return useQuery({
    queryKey: keys.aiJobs(pid, filters),
    queryFn: () => get<Page<AiJobListItemDto>>(`/projects/${pid}/ai-jobs${qs({ ...filters, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
}

/** One job, polled until it finishes. When it finishes while on screen, whatever it changed is refetched. */
export function useAiJob(id: string) {
  const qc = useQueryClient();
  const startedAt = useRef({ id, time: Date.now() });
  if (startedAt.current.id !== id) startedAt.current = { id, time: Date.now() };

  const query = useQuery({
    queryKey: keys.aiJob(id),
    queryFn: () => get<AiJobDto>(`/ai-jobs/${id}`),
    refetchInterval: (q) => (q.state.error ? false : pollInterval(q.state.data?.status, Date.now() - startedAt.current.time)),
    retry: (count, err) => !(err instanceof ApiError && [403, 404].includes(err.status)) && count < 2,
  });

  const job = query.data;
  const unfinished = useRef<string | null>(null);
  useEffect(() => {
    if (!job) return;
    if (!isFinished(job.status)) {
      unfinished.current = job.id;
      return;
    }
    if (unfinished.current !== job.id) return;
    unfinished.current = null;
    const label = job.type === 'analysis' ? 'Analysis' : 'Test generation';
    if (job.status === 'completed') toast.success(`${label} finished`);
    else toast.error(`${label} failed`);
    for (const queryKey of [['test-cases', job.projectId], keys.requirement(job.requirementId), keys.dashboard(job.projectId), keys.aiJobsAll(job.projectId)]) {
      void qc.invalidateQueries({ queryKey });
    }
  }, [job, qc]);

  return query;
}

/** Routes 38 and 39. No optimistic update: the job appears when the server has accepted it. */
export function useRequestAiJob(pid: string, versionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { type: 'analysis' } | { type: 'generation'; count: number }) =>
      input.type === 'analysis'
        ? post<AiJobDto>(`/requirement-versions/${versionId}/analysis-jobs`)
        : post<AiJobDto>(`/requirement-versions/${versionId}/generation-jobs`, { count: input.count }),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.aiJobsAll(pid) }),
  });
}
