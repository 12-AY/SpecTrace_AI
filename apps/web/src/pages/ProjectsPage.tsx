import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { type Resolver, useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { Role, type CreateProjectInput, type ProjectDto, createProjectSchema } from '@spectrace/shared';
import { useChangeRoles, useCreateProject, useMe, useProjects } from '../api/hooks';
import { StatusBadge } from '../ui/badges';
import { DataView } from '../ui/DataView';
import { ErrorSummary, SubmitButton, TextArea, TextField } from '../ui/forms';
import { roleList } from '../ui/labels';
import { Pagination } from '../ui/Pagination';
import { ResponsiveList, type Column } from '../ui/ResponsiveList';
import { applyServerErrors } from '../ui/serverErrors';

function ReviewerPrompt({ project, onDone }: { project: ProjectDto; onDone: () => void }) {
  const me = useMe();
  const change = useChangeRoles(project.id);
  const [summary, setSummary] = useState<string[]>([]);
  return (
    <div role="region" aria-label="Reviewer" className="notice">
      <p>{project.name} has no Reviewer yet. Add yourself as Reviewer so test cases can be approved?</p>
      <ErrorSummary messages={summary} />
      <button
        type="button"
        disabled={change.isPending || !me.data}
        onClick={() => change.mutate({ userId: me.data!.id, roles: [Role.OWNER, Role.REVIEWER] }, { onSuccess: onDone, onError: (e) => setSummary([e instanceof Error ? e.message : 'Something went wrong']) })}
      >
        Add me as Reviewer
      </button>{' '}
      <button type="button" onClick={onDone}>Not now</button>
    </div>
  );
}

function CreateProjectForm({ onCreated }: { onCreated: (p: ProjectDto) => void }) {
  const create = useCreateProject();
  const [summary, setSummary] = useState<string[]>([]);
  const { register, handleSubmit, setError, reset, formState: { errors } } = useForm<CreateProjectInput>({
    resolver: zodResolver(createProjectSchema) as Resolver<CreateProjectInput>,
  });
  const onSubmit = handleSubmit(async (values) => {
    setSummary([]);
    try {
      const created = await create.mutateAsync(values);
      reset();
      onCreated(created);
    } catch (err) {
      setSummary(applyServerErrors(err, setError, ['name', 'description']));
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate aria-label="New project">
      <ErrorSummary messages={summary} />
      <TextField id="name" label="Project name" error={errors.name?.message} {...register('name')} />
      <TextArea id="description" label="Description (optional)" error={errors.description?.message} {...register('description')} />
      <SubmitButton pending={create.isPending}>Create project</SubmitButton>
    </form>
  );
}

export function ProjectsPage() {
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [prompt, setPrompt] = useState<ProjectDto | null>(null);
  const projects = useProjects(page);

  const columns: Column<ProjectDto>[] = [
    { key: 'name', header: 'Name', primary: true, render: (p) => <Link to={`/projects/${p.id}/requirements`}>{p.name}</Link> },
    { key: 'roles', header: 'Your roles', render: (p) => roleList(p.myRoles) },
    { key: 'status', header: 'Status', render: (p) => <StatusBadge value={p.status} /> },
  ];

  return (
    <main>
      <h1>Projects</h1>
      {prompt && <ReviewerPrompt project={prompt} onDone={() => setPrompt(null)} />}
      {creating ? (
        <CreateProjectForm onCreated={(proj) => { setCreating(false); setPrompt(proj); }} />
      ) : (
        <button type="button" onClick={() => setCreating(true)}>
          New project
        </button>
      )}
      <DataView
        isLoading={projects.isLoading}
        error={projects.error}
        data={projects.data}
        isEmpty={(d) => d.items.length === 0}
        emptyMessage="You are not in any project yet. Create one to get started."
        onRetry={() => void projects.refetch()}
      >
        {(d) => (
          <>
            <ResponsiveList rows={d.items} columns={columns} rowKey={(p) => p.id} caption="Your projects" />
            <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </>
        )}
      </DataView>
    </main>
  );
}
