import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { type Resolver, useFieldArray, useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Action, LIMITS, type RequirementDetailDto, can, createRequirementSchema, editRequirementSchema } from '@spectrace/shared';
import { ApiError } from '../api/client';
import { useCreateRequirement, useEditRequirement, useRequirement } from '../api/hooks';
import { ErrorState } from '../ui/DataView';
import { ErrorSummary, SubmitButton, TextArea, TextField } from '../ui/forms';
import { applyServerErrors } from '../ui/serverErrors';
import { useProjectContext } from './ProjectShell';
import { NotFound } from './ProjectShell';

interface FormValues {
  title: string;
  statement: string;
  changeNote?: string;
  criteria: { code?: string; text: string }[];
}

const FIELDS = ['title', 'statement', 'changeNote', 'criteria'] as const;
const editFormSchema = editRequirementSchema.omit({ expectedVersion: true });

function fromDetail(r: RequirementDetailDto): FormValues {
  return {
    title: r.currentVersion.title,
    statement: r.currentVersion.statement,
    changeNote: '',
    criteria: r.currentVersion.criteria.map((c) => ({ code: c.code, text: c.text })),
  };
}

interface FormProps {
  pid: string;
  existing?: RequirementDetailDto;
  onReload?: () => Promise<RequirementDetailDto | undefined>;
}

function RequirementForm({ pid, existing, onReload }: FormProps) {
  const navigate = useNavigate();
  const create = useCreateRequirement(pid);
  const edit = useEditRequirement(pid, existing?.id ?? '');
  const [summary, setSummary] = useState<string[]>([]);
  const [stale, setStale] = useState(false);
  const editing = Boolean(existing);
  const base = `/projects/${pid}/requirements`;

  const form = useForm<FormValues>({
    resolver: (editing ? zodResolver(editFormSchema) : zodResolver(createRequirementSchema)) as unknown as Resolver<FormValues>,
    defaultValues: existing ? fromDetail(existing) : { title: '', statement: '', criteria: [{ text: '' }] },
  });
  const { register, handleSubmit, setError, reset, control, formState: { errors, isSubmitting } } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'criteria' });
  const pending = create.isPending || edit.isPending || isSubmitting;

  const onSubmit = handleSubmit(async (values) => {
    setSummary([]);
    try {
      if (existing) {
        const result = await edit.mutateAsync({
          expectedVersion: existing.currentVersionNumber,
          title: values.title,
          statement: values.statement,
          changeNote: values.changeNote || undefined,
          criteria: values.criteria,
        });
        const notice =
          `Saved as version ${result.version.versionNumber}.` +
          (result.flaggedCount > 0 ? ` ${result.flaggedCount} linked test case${result.flaggedCount === 1 ? '' : 's'} flagged for review.` : '');
        navigate(`${base}/${existing.id}`, { state: { notice } });
      } else {
        const created = await create.mutateAsync({ title: values.title, statement: values.statement, criteria: values.criteria.map((c) => ({ text: c.text })) });
        navigate(`${base}/${created.id}`, { state: { notice: 'Requirement created as a draft.' } });
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'STALE_EDIT') return setStale(true);
      if (err instanceof ApiError && err.code === 'DUPLICATE_TITLE') {
        return setError('title', { type: 'server', message: err.message });
      }
      setSummary(applyServerErrors(err, setError, FIELDS));
    }
  });

  const loadLatest = async () => {
    const latest = await onReload?.();
    if (latest) reset(fromDetail(latest));
    setStale(false);
    setSummary([]);
  };

  const criteriaError = errors.criteria?.root?.message ?? errors.criteria?.message;

  return (
    <form onSubmit={onSubmit} noValidate aria-label={editing ? 'Edit requirement' : 'New requirement'}>
      {stale && (
        <div className="error-summary" role="alert">
          <p>Someone else saved a newer version of this requirement while you were editing. Your changes were not saved.</p>
          <button type="button" onClick={() => void loadLatest()}>Load the latest version</button>
        </div>
      )}
      <ErrorSummary messages={summary} />
      <TextField id="req-title" label="Title" maxLength={LIMITS.requirementTitle.max} error={errors.title?.message} {...register('title')} />
      <TextArea id="req-statement" label="Statement" rows={5} error={errors.statement?.message} {...register('statement')} />

      <fieldset className="criteria">
        <legend>Acceptance criteria</legend>
        {criteriaError && <p className="field-error" role="alert">{criteriaError}</p>}
        <ol>
          {fields.map((field, index) => (
            <li key={field.id} className="criterion-row">
              {field.code && <span className="chip" aria-label={`Code ${field.code}`}>{field.code}</span>}
              <TextArea
                id={`criterion-${index}`}
                label={`Criterion ${index + 1}`}
                rows={2}
                error={errors.criteria?.[index]?.text?.message}
                {...register(`criteria.${index}.text` as const)}
              />
              <button type="button" className="secondary" onClick={() => remove(index)} disabled={fields.length <= LIMITS.criteriaPerRequirement.min} aria-label={`Remove criterion ${index + 1}`}>
                Remove
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="secondary" onClick={() => append({ text: '' })} disabled={fields.length >= LIMITS.criteriaPerRequirement.max}>
          Add criterion
        </button>
      </fieldset>

      {editing && (
        <TextField
          id="req-change-note"
          label="Change note (optional)"
          hint="Shown in the version history."
          maxLength={LIMITS.changeNote.max}
          error={errors.changeNote?.message}
          {...register('changeNote')}
        />
      )}

      <div className="actions">
        <SubmitButton pending={pending}>{editing ? 'Save new version' : 'Create requirement'}</SubmitButton>
        <Link className="button secondary" to={existing ? `${base}/${existing.id}` : base}>Cancel</Link>
      </div>
    </form>
  );
}

export function RequirementCreatePage() {
  const project = useProjectContext();
  if (!can(project.myRoles, Action.REQUIREMENT_CREATE)) return <NotAllowed />;
  if (project.status === 'archived') return <ErrorState error={new ApiError(409, 'PROJECT_ARCHIVED', 'This project is archived and read-only.')} />;
  return (
    <section>
      <h2>New requirement</h2>
      <RequirementForm pid={project.id} />
    </section>
  );
}

export function RequirementEditPage() {
  const project = useProjectContext();
  const { requirementId = '' } = useParams();
  const query = useRequirement(requirementId);

  if (!can(project.myRoles, Action.REQUIREMENT_EDIT)) return <NotAllowed />;
  if (query.isLoading) return <div className="state loading" aria-busy="true" role="status">Loading…</div>;
  if (query.error instanceof ApiError && [403, 404].includes(query.error.status)) return <NotFound />;
  if (query.error || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (query.data.status === 'archived' || project.status === 'archived') {
    return <ErrorState error={new ApiError(409, 'REQUIREMENT_ARCHIVED', 'Archived requirements cannot be edited.')} />;
  }
  return (
    <section>
      <h2>Edit requirement</h2>
      <RequirementForm
        // A new key after reload makes the form start from the latest data.
        key={query.data.currentVersionNumber}
        pid={project.id}
        existing={query.data}
        onReload={async () => (await query.refetch()).data}
      />
    </section>
  );
}

function NotAllowed() {
  return (
    <div className="state" role="alert">
      <p>Your role does not allow this action.</p>
    </div>
  );
}
