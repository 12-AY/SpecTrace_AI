import { useState } from 'react';
import { Action, type MemberDto, Role, can } from '@spectrace/shared';
import { ApiError } from '../api/client';
import { useAddMember, useChangeRoles, useMe, useMembers, useRemoveMember } from '../api/hooks';
import { DataView } from '../ui/DataView';
import { ErrorSummary, SubmitButton, TextField } from '../ui/forms';
import { ALL_ROLES, ROLE_LABELS, roleList } from '../ui/labels';
import { Pagination } from '../ui/Pagination';
import { ResponsiveList, type Column } from '../ui/ResponsiveList';
import { useProjectContext } from './ProjectShell';

function RoleBoxes({ id, value, onChange }: { id: string; value: Role[]; onChange: (roles: Role[]) => void }) {
  return (
    <fieldset className="roles">
      <legend>Roles</legend>
      {ALL_ROLES.map((r) => (
        <label key={r} htmlFor={`${id}-${r}`}>
          <input
            id={`${id}-${r}`}
            type="checkbox"
            checked={value.includes(r)}
            onChange={(e) => onChange(e.target.checked ? [...value, r] : value.filter((x) => x !== r))}
          />
          {ROLE_LABELS[r]}
        </label>
      ))}
    </fieldset>
  );
}

const WARNINGS: Record<string, string> = { NO_REVIEWER: 'This project now has no Reviewer, so test cases cannot be approved.' };

function AddMemberForm({ pid }: { pid: string }) {
  const add = useAddMember(pid);
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<Role[]>([Role.REQUIREMENTS_ENGINEER]);
  const [summary, setSummary] = useState<string[]>([]);
  const [fieldError, setFieldError] = useState<string>();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSummary([]);
    setFieldError(undefined);
    if (roles.length === 0) return setSummary(['Choose at least one role']);
    try {
      await add.mutateAsync({ email, roles });
      setEmail('');
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'USER_NOT_FOUND' || err.code === 'ALREADY_MEMBER')) setFieldError(err.message);
      else setSummary([err instanceof ApiError ? err.message : 'Something went wrong']);
    }
  };

  return (
    <form onSubmit={submit} noValidate aria-label="Add member">
      <h2>Add member</h2>
      <ErrorSummary messages={summary} />
      <TextField id="member-email" label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={fieldError} />
      <RoleBoxes id="add" value={roles} onChange={setRoles} />
      <SubmitButton pending={add.isPending}>Add member</SubmitButton>
    </form>
  );
}

function MemberActions({ pid, member, canManage, isSelf }: { pid: string; member: MemberDto; canManage: boolean; isSelf: boolean }) {
  const change = useChangeRoles(pid);
  const remove = useRemoveMember(pid);
  const [editing, setEditing] = useState(false);
  const [roles, setRoles] = useState<Role[]>(member.roles);
  const [message, setMessage] = useState<string[]>([]);
  const fail = (err: unknown) => setMessage([err instanceof ApiError ? err.message : 'Something went wrong']);
  const warn = (codes: string[]) => setMessage(codes.map((c) => WARNINGS[c] ?? c));

  return (
    <div className="actions">
      {canManage && !editing && (
        <button type="button" onClick={() => setEditing(true)} aria-label={`Edit roles for ${member.displayName}`}>
          Edit roles
        </button>
      )}
      {(canManage || isSelf) && (
        <button
          type="button"
          disabled={remove.isPending}
          onClick={() => remove.mutate(member.userId, { onSuccess: (r) => warn(r.warnings), onError: fail })}
          aria-label={`${isSelf ? 'Leave' : 'Remove'} ${member.displayName}`}
        >
          {isSelf ? 'Leave' : 'Remove'}
        </button>
      )}
      {editing && (
        <div>
          <RoleBoxes id={`edit-${member.userId}`} value={roles} onChange={setRoles} />
          <button
            type="button"
            disabled={roles.length === 0 || change.isPending}
            onClick={() => change.mutate({ userId: member.userId, roles }, { onSuccess: (r) => { setEditing(false); warn(r.warnings); }, onError: fail })}
          >
            Save roles
          </button>
          <button type="button" onClick={() => { setEditing(false); setRoles(member.roles); }}>
            Cancel
          </button>
        </div>
      )}
      <ErrorSummary messages={message} />
    </div>
  );
}

export function MembersPage() {
  const project = useProjectContext();
  const me = useMe();
  const [page, setPage] = useState(1);
  const members = useMembers(project.id, page);
  const canManage = can(project.myRoles, Action.MEMBER_UPDATE) && project.status === 'active';
  const myId = me.data?.id;

  const columns: Column<MemberDto>[] = [
    { key: 'name', header: 'Name', primary: true, render: (m) => m.displayName },
    { key: 'email', header: 'Email', render: (m) => m.email },
    { key: 'roles', header: 'Roles', render: (m) => roleList(m.roles) },
    {
      key: 'actions',
      header: 'Actions',
      render: (m) => <MemberActions pid={project.id} member={m} canManage={canManage} isSelf={m.userId === myId} />,
    },
  ];

  return (
    <section>
      <h2>Members</h2>
      <DataView
        isLoading={members.isLoading}
        error={members.error}
        data={members.data}
        isEmpty={(d) => d.items.length === 0}
        emptyMessage="No members."
        onRetry={() => void members.refetch()}
      >
        {(d) => (
          <>
            <ResponsiveList rows={d.items} columns={columns} rowKey={(m) => m.userId} caption="Project members" />
            <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </>
        )}
      </DataView>
      {can(project.myRoles, Action.MEMBER_ADD) && project.status === 'active' && <AddMemberForm pid={project.id} />}
    </section>
  );
}
