import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { type Control, Controller, type FieldErrors, type Resolver, useFieldArray, useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Action, LIMITS, type TestCaseDetailDto, can, createTestCaseSchema, editTestCaseSchema } from '@spectrace/shared';
import { ApiError } from '../api/client';
import { useCreateTestCase, useEditTestCase, useRequirement, useRequirements, useTestCase } from '../api/hooks';
import { ErrorState } from '../ui/DataView';
import { ErrorSummary, SubmitButton, TextArea, TextField } from '../ui/forms';
import { applyServerErrors } from '../ui/serverErrors';
import { NotFound, useProjectContext } from './ProjectShell';

interface FormValues {
  title: string;
  preconditions?: string;
  steps: { action: string; expected: string }[];
  expectedResult: string;
  links: { requirementId: string; criterionCode: string | null }[];
}

const FIELDS = ['title', 'preconditions', 'steps', 'expectedResult', 'links'] as const;
const editFormSchema = editTestCaseSchema.omit({ expectedVersion: true });

/** The criterion select works in strings; the API wants null for "whole requirement" and no empty preconditions. */
const normalize = (v: FormValues): FormValues => ({
  ...v,
  preconditions: v.preconditions?.trim() ? v.preconditions : undefined,
  links: (v.links ?? []).map((l) => ({ requirementId: l.requirementId, criterionCode: l.criterionCode || null })),
});

const fromDetail = (t: TestCaseDetailDto): FormValues => ({
  title: t.currentVersion.title,
  preconditions: t.currentVersion.preconditions ?? '',
  steps: t.currentVersion.steps.map((s) => ({ ...s })),
  expectedResult: t.currentVersion.expectedResult,
  links: t.currentVersion.links.map((l) => ({ requirementId: l.requirementId, criterionCode: l.criterionCode })),
});

function LinkRow({ index, control, remove, errors, requirementOptions, selected, savedCode }: {
  index: number;
  control: Control<FormValues>;
  remove: () => void;
  errors: FieldErrors<FormValues>;
  requirementOptions: { id: string; title: string }[];
  selected?: string;
  savedCode?: string | null;
}) {
  const requirement = useRequirement(selected ?? '');
  const criteria = selected ? requirement.data?.currentVersion.criteria ?? [] : [];
  const missing = savedCode && selected && requirement.data && !criteria.some((c) => c.code === savedCode);
  const e = errors.links?.[index];
  return (
    <li className="link-row">
      <div className="field">
        <label htmlFor={`link-${index}-req`}>{`Link ${index + 1} requirement`}</label>
        {/* Controlled: the options load after the saved value is set, so an uncontrolled select would lose it. */}
        <Controller
          control={control}
          name={`links.${index}.requirementId` as const}
          render={({ field }) => (
            <select id={`link-${index}-req`} aria-invalid={e?.requirementId ? true : undefined} {...field} value={field.value ?? ''}>
              <option value="">Choose a requirement</option>
              {requirementOptions.map((r) => (
                <option key={r.id} value={r.id}>{r.title}</option>
              ))}
            </select>
          )}
        />
        {e?.requirementId && <p className="field-error">Choose a requirement</p>}
      </div>
      <div className="field">
        <label htmlFor={`link-${index}-code`}>{`Link ${index + 1} criterion`}</label>
        <Controller
          control={control}
          name={`links.${index}.criterionCode` as const}
          render={({ field }) => (
            <select id={`link-${index}-code`} {...field} value={field.value ?? ''}>
              <option value="">Whole requirement</option>
              {criteria.map((c) => (
                <option key={c.code} value={c.code}>{`${c.code} ${c.text.slice(0, 60)}`}</option>
              ))}
              {missing && <option value={savedCode ?? ''}>{`${savedCode} (no longer exists)`}</option>}
            </select>
          )}
        />
        {(e?.criterionCode?.message || e?.message) && <p className="field-error">{e.criterionCode?.message ?? e.message}</p>}
      </div>
      <button type="button" className="secondary" onClick={remove} aria-label={`Remove link ${index + 1}`}>Remove</button>
    </li>
  );
}

function LinksField({ pid, control, errors, watchLinks }: {
  pid: string;
  control: Control<FormValues>;
  errors: FieldErrors<FormValues>;
  watchLinks: FormValues['links'];
}) {
  const { fields, append, remove } = useFieldArray({ control, name: 'links' });
  // Up to 100 requirements fit in one request; archived ones cannot take new links.
  const reqs = useRequirements(pid, { page: 1, pageSize: 100 });
  const options = (reqs.data?.items ?? []).filter((r) => r.status !== 'archived').map((r) => ({ id: r.id, title: r.title }));
  const known = new Set(options.map((o) => o.id));
  // A saved link to an archived requirement must still show, or editing would silently drop it.
  const extra = watchLinks.filter((l) => l.requirementId && !known.has(l.requirementId)).map((l) => ({ id: l.requirementId, title: 'Archived or unlisted requirement' }));
  const all = [...options, ...extra.filter((e, i, a) => a.findIndex((x) => x.id === e.id) === i)];

  return (
    <fieldset className="criteria">
      <legend>Linked requirements</legend>
      {errors.links?.root?.message && <p className="field-error" role="alert">{errors.links.root.message}</p>}
      <ul className="links">
        {fields.map((field, index) => (
          <LinkRow
            key={field.id}
            index={index}
            control={control}
            remove={() => remove(index)}
            errors={errors}
            requirementOptions={all}
            selected={watchLinks[index]?.requirementId || undefined}
            savedCode={watchLinks[index]?.criterionCode}
          />
        ))}
      </ul>
      <button type="button" className="secondary" onClick={() => append({ requirementId: '', criterionCode: null })} disabled={fields.length >= LIMITS.links.max}>
        Add link
      </button>
    </fieldset>
  );
}

function TestCaseForm({ pid, existing, onReload }: { pid: string; existing?: TestCaseDetailDto; onReload?: () => Promise<TestCaseDetailDto | undefined> }) {
  const navigate = useNavigate();
  const create = useCreateTestCase(pid);
  const edit = useEditTestCase(pid, existing?.id ?? '');
  const [summary, setSummary] = useState<string[]>([]);
  const [stale, setStale] = useState(false);
  const editing = Boolean(existing);
  const base = `/projects/${pid}/test-cases`;

  const schemaResolver = (editing ? zodResolver(editFormSchema) : zodResolver(createTestCaseSchema)) as unknown as Resolver<FormValues>;
  const form = useForm<FormValues>({
    resolver: (values, ctx, opts) => schemaResolver(normalize(values), ctx, opts),
    defaultValues: existing ? fromDetail(existing) : { title: '', preconditions: '', steps: [{ action: '', expected: '' }], expectedResult: '', links: [] },
  });
  const { register, handleSubmit, setError, reset, control, watch, formState: { errors, isSubmitting } } = form;
  const steps = useFieldArray({ control, name: 'steps' });
  const pending = create.isPending || edit.isPending || isSubmitting;

  const onSubmit = handleSubmit(async (raw) => {
    setSummary([]);
    const values = normalize(raw);
    try {
      if (existing) {
        const saved = await edit.mutateAsync({ expectedVersion: existing.currentVersionNumber, ...values });
        navigate(`${base}/${existing.id}`, { state: { notice: `Saved as version ${saved.versionNumber}. It is a new draft and needs a review.` } });
      } else {
        const created = await create.mutateAsync(values);
        navigate(`${base}/${created.id}`, { state: { notice: 'Test case created as a draft.' } });
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'STALE_EDIT') return setStale(true);
      if (err instanceof ApiError && err.code === 'DUPLICATE_TITLE') return setError('title', { type: 'server', message: err.message });
      setSummary(applyServerErrors(err, setError, FIELDS));
    }
  });

  const loadLatest = async () => {
    const latest = await onReload?.();
    if (latest) reset(fromDetail(latest));
    setStale(false);
    setSummary([]);
  };

  const stepsError = errors.steps?.root?.message ?? errors.steps?.message;

  return (
    <form onSubmit={onSubmit} noValidate aria-label={editing ? 'Edit test case' : 'New test case'}>
      {editing && <p className="muted">Saving creates a new draft version. An approved version is never changed.</p>}
      {stale && (
        <div className="error-summary" role="alert">
          <p>Someone else saved a newer version of this test case while you were editing. Your changes were not saved.</p>
          <button type="button" onClick={() => void loadLatest()}>Load the latest version</button>
        </div>
      )}
      <ErrorSummary messages={summary} />
      <TextField id="tc-title" label="Title" maxLength={LIMITS.testCaseTitle.max} error={errors.title?.message} {...register('title')} />
      <TextArea id="tc-pre" label="Preconditions (optional)" rows={3} error={errors.preconditions?.message} {...register('preconditions')} />

      <fieldset className="criteria">
        <legend>Steps</legend>
        {stepsError && <p className="field-error" role="alert">{stepsError}</p>}
        <ol>
          {steps.fields.map((field, index) => (
            <li key={field.id} className="step-row">
              <TextArea id={`step-${index}-action`} label={`Step ${index + 1} action`} rows={2} error={errors.steps?.[index]?.action?.message} {...register(`steps.${index}.action` as const)} />
              <TextArea id={`step-${index}-expected`} label={`Step ${index + 1} expected`} rows={2} error={errors.steps?.[index]?.expected?.message} {...register(`steps.${index}.expected` as const)} />
              <button type="button" className="secondary" onClick={() => steps.remove(index)} disabled={steps.fields.length <= LIMITS.steps.min} aria-label={`Remove step ${index + 1}`}>
                Remove
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="secondary" onClick={() => steps.append({ action: '', expected: '' })} disabled={steps.fields.length >= LIMITS.steps.max}>
          Add step
        </button>
      </fieldset>

      <TextArea id="tc-expected" label="Expected result" rows={3} error={errors.expectedResult?.message} {...register('expectedResult')} />
      <LinksField pid={pid} control={control} errors={errors} watchLinks={watch('links') ?? []} />

      <div className="actions">
        <SubmitButton pending={pending}>{editing ? 'Save new version' : 'Create test case'}</SubmitButton>
        <Link className="button secondary" to={existing ? `${base}/${existing.id}` : base}>Cancel</Link>
      </div>
    </form>
  );
}

const NotAllowed = () => (
  <div className="state" role="alert">
    <p>Your role does not allow this action.</p>
  </div>
);

export function TestCaseCreatePage() {
  const project = useProjectContext();
  if (!can(project.myRoles, Action.TEST_CASE_CREATE)) return <NotAllowed />;
  if (project.status === 'archived') return <ErrorState error={new ApiError(409, 'PROJECT_ARCHIVED', 'This project is archived and read-only.')} />;
  return (
    <section>
      <h2>New test case</h2>
      <TestCaseForm pid={project.id} />
    </section>
  );
}

export function TestCaseEditPage() {
  const project = useProjectContext();
  const { testCaseId = '' } = useParams();
  const query = useTestCase(testCaseId);
  if (!can(project.myRoles, Action.TEST_CASE_EDIT)) return <NotAllowed />;
  if (query.isLoading) return <div className="state loading" aria-busy="true" role="status">Loading…</div>;
  if (query.error instanceof ApiError && [403, 404].includes(query.error.status)) return <NotFound />;
  if (query.error || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (query.data.lifecycle === 'archived' || project.status === 'archived') {
    return <ErrorState error={new ApiError(409, 'TEST_CASE_ARCHIVED', 'Archived test cases cannot be edited.')} />;
  }
  return (
    <section>
      <h2>Edit test case</h2>
      <TestCaseForm key={query.data.currentVersionNumber} pid={project.id} existing={query.data} onReload={async () => (await query.refetch()).data} />
    </section>
  );
}
