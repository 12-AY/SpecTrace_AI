import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { type Resolver, useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Action, LIMITS, type CreateReviewInput, can, createReviewSchema } from '@spectrace/shared';
import { ApiError } from '../api/client';
import { useCreateReview, useMe, useTestCase, useTestCases, useTestCaseVersion } from '../api/hooks';
import { DataView, ErrorState } from '../ui/DataView';
import { ErrorSummary, SubmitButton, TextArea } from '../ui/forms';
import { Pagination } from '../ui/Pagination';
import { ResponsiveList } from '../ui/ResponsiveList';
import { useUrlFilters } from '../ui/urlFilters';
import { NotFound, useProjectContext } from './ProjectShell';
import { ReviewHistory, TestCaseVersionView } from './TestCaseParts';
import { testCaseColumns } from './TestCasesPage';

/** J3 queue: test cases whose current version is a draft and that are not archived. */
export function ReviewQueuePage() {
  const project = useProjectContext();
  const { page, update } = useUrlFilters();
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  const list = useTestCases(project.id, { page, status: 'draft', lifecycle: 'active' });
  const columns = testCaseColumns((t) => `/projects/${project.id}/test-cases/${t.id}/review`);

  return (
    <section>
      <h2>Review queue</h2>
      {notice && <p className="notice" role="status">{notice}</p>}
      <DataView
        isLoading={list.isLoading}
        error={list.error}
        data={list.data}
        isEmpty={(d) => d.items.length === 0}
        emptyMessage="Nothing is waiting for review."
        onRetry={() => void list.refetch()}
      >
        {(d) => (
          <>
            <ResponsiveList rows={d.items} columns={columns} rowKey={(t) => t.id} caption="Test cases waiting for review" />
            <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={(p) => update({ page: p > 1 ? String(p) : undefined })} />
          </>
        )}
      </DataView>
    </section>
  );
}

/** The queue links to the test case; this finds its current version and opens that version's review screen. */
export function ReviewRedirect() {
  const project = useProjectContext();
  const { testCaseId = '' } = useParams();
  const query = useTestCase(testCaseId);
  if (query.isLoading) return <div className="state loading" aria-busy="true" role="status">Loading…</div>;
  if (query.error instanceof ApiError && [403, 404].includes(query.error.status)) return <NotFound />;
  if (query.error || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <Navigate to={`/projects/${project.id}/test-cases/${testCaseId}/versions/${query.data.currentVersion.id}/review`} replace />;
}

const DECISION_ERROR = 'Choose approve or reject';

function ReviewPanel({ pid, tcid, vid, onDone }: { pid: string; tcid: string; vid: string; onDone: (decision: string) => void }) {
  const create = useCreateReview(pid, tcid, vid);
  const [summary, setSummary] = useState<string[]>([]);
  type Values = { decision: '' | 'approved' | 'rejected'; feedback: string };
  const schemaResolver = zodResolver(createReviewSchema) as unknown as Resolver<Values>;
  const { register, handleSubmit, watch, formState: { errors } } = useForm<Values>({
    defaultValues: { decision: '', feedback: '' },
    resolver: async (values, ctx, opts) => {
      if (!values.decision) return { values: {}, errors: { decision: { type: 'required', message: DECISION_ERROR } } };
      const result = await schemaResolver(values, ctx, opts);
      if (result.errors.feedback) return { values: {}, errors: { feedback: { type: 'required', message: 'Feedback is required when you reject' } } };
      return result;
    },
  });
  const rejecting = watch('decision') === 'rejected';

  const onSubmit = handleSubmit(async (values) => {
    setSummary([]);
    try {
      const input = (values.decision === 'approved' ? { decision: 'approved', feedback: values.feedback || undefined } : { decision: 'rejected', feedback: values.feedback }) as CreateReviewInput;
      await create.mutateAsync(input);
      onDone(values.decision);
    } catch (err) {
      setSummary([err instanceof ApiError ? err.message : 'Something went wrong']);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Review decision">
      <h3>Your decision</h3>
      <ErrorSummary messages={summary} />
      <fieldset className="roles" aria-describedby={errors.decision ? 'decision-error' : undefined}>
        <legend>Decision</legend>
        <label htmlFor="decision-approved">
          <input id="decision-approved" type="radio" value="approved" {...register('decision')} /> Approve
        </label>
        <label htmlFor="decision-rejected">
          <input id="decision-rejected" type="radio" value="rejected" {...register('decision')} /> Reject
        </label>
      </fieldset>
      {errors.decision && <p id="decision-error" className="field-error">{errors.decision.message}</p>}
      <TextArea
        id="review-feedback"
        label={rejecting ? 'Feedback (required)' : 'Feedback (optional)'}
        rows={4}
        maxLength={LIMITS.feedback.max}
        error={errors.feedback?.message}
        {...register('feedback')}
      />
      <SubmitButton pending={create.isPending}>Submit review</SubmitButton>
    </form>
  );
}

export function ReviewPage() {
  const project = useProjectContext();
  const navigate = useNavigate();
  const { testCaseId = '', versionId = '' } = useParams();
  const me = useMe();
  const tc = useTestCase(testCaseId);
  const version = useTestCaseVersion(versionId);

  if (!can(project.myRoles, Action.REVIEW_CREATE)) {
    return <div className="state" role="alert"><p>Your role does not allow this action.</p></div>;
  }
  if (tc.isLoading || version.isLoading) return <div className="state loading" aria-busy="true" role="status">Loading…</div>;
  const notFound = [tc.error, version.error].some((e) => e instanceof ApiError && [403, 404].includes(e.status));
  // A version id from another test case or project is "not found", never shown (SDD section 5).
  if (notFound || (version.data && version.data.testCaseId !== testCaseId)) return <NotFound />;
  if (tc.error || version.error || !tc.data || !version.data) return <ErrorState error={tc.error ?? version.error} onRetry={() => { void tc.refetch(); void version.refetch(); }} />;

  const t = tc.data;
  const v = version.data;
  const back = `/projects/${project.id}/reviews`;
  let blocked: string | undefined;
  let latest = false;
  if (project.status === 'archived') blocked = 'This project is archived and read-only.';
  else if (t.lifecycle === 'archived') blocked = 'This test case is archived and cannot be reviewed.';
  else if (v.versionNumber !== t.currentVersionNumber) {
    blocked = 'This is not the latest version of the test case, so it can no longer be reviewed.';
    latest = true;
  } else if (v.status !== 'draft') blocked = `This version was already ${v.status}.`;
  else if (me.data && v.createdById === me.data.id) blocked = 'You wrote this version. A different reviewer has to decide on it.';

  return (
    <section>
      <Link to={back}>← Review queue</Link>
      <h2>Review test case</h2>
      <TestCaseVersionView version={v} projectId={project.id} />
      <ReviewHistory versionId={v.id} />
      {blocked ? (
        <div className="notice" role="status">
          <p>{blocked}</p>
          {latest && <Link to={`/projects/${project.id}/test-cases/${t.id}/review`}>Review the latest version</Link>}
        </div>
      ) : (
        <ReviewPanel
          pid={project.id}
          tcid={t.id}
          vid={v.id}
          onDone={(decision) => navigate(back, { state: { notice: `${decision === 'approved' ? 'Approved' : 'Rejected'} “${v.title}”.` } })}
        />
      )}
    </section>
  );
}
