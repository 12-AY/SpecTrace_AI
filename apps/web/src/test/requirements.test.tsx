import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchMedia, me, mockApi, project, renderApp } from './helpers';

beforeEach(() => matchMedia(true));
afterEach(() => vi.unstubAllGlobals());

const PID = '00000000-0000-4000-8000-000000000100';
const RID = '00000000-0000-4000-8000-000000000200';
const base = `/projects/${PID}`;

const item = (over: Record<string, unknown> = {}) => ({
  id: RID, title: 'User login', status: 'active', currentVersionNumber: 2, criteriaCount: 2, hasStaleTests: false,
  updatedAt: '2026-03-01T10:00:00.000Z', ...over,
});
const list = (items: unknown[], total = items.length) => ({ body: { items, page: 1, pageSize: 20, total } });

const version = (n: number, over: Record<string, unknown> = {}) => ({
  id: `v${n}`, requirementId: RID, versionNumber: n, title: 'User login', statement: 'Users sign in with email.', changeNote: null,
  createdById: 'u1', createdAt: '2026-03-01T10:00:00.000Z',
  criteria: [{ code: 'AC-01', text: 'Valid login succeeds', position: 1 }, { code: 'AC-03', text: 'Bad password is refused', position: 2 }],
  ...over,
});
const detail = (over: Record<string, unknown> = {}) => ({
  id: RID, projectId: PID, title: 'User login', status: 'draft', currentVersionNumber: 2, createdById: 'u1',
  createdAt: '2026-03-01T10:00:00.000Z', updatedAt: '2026-03-01T10:00:00.000Z', archivedAt: null,
  currentVersion: version(2), history: [], linkedTestCount: 1, ...over,
});

const shell = (roles: string[], extra: Record<string, unknown> = {}) => ({
  'GET /auth/me': { body: me },
  [`GET /projects/${PID}`]: { body: project(roles) },
  ...extra,
});
const RE = ['requirements_engineer'];

describe('requirements list (J1)', () => {
  it('shows rows with status, version and a link to the detail page', async () => {
    mockApi(shell(RE, { [`GET /projects/${PID}/requirements`]: list([item()]) }));
    renderApp(`${base}/requirements`);
    const row = (await screen.findByRole('link', { name: 'User login' })).closest('tr')!;
    expect(within(row).getByText('active')).toBeInTheDocument();
    expect(within(row).getByText('v2')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New requirement' })).toBeInTheDocument();
  });

  it('renders cards instead of a table below 768 px', async () => {
    matchMedia(false);
    mockApi(shell(RE, { [`GET /projects/${PID}/requirements`]: list([item()]) }));
    renderApp(`${base}/requirements`);
    await screen.findByRole('link', { name: 'User login' });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Requirements' })).toBeInTheDocument();
  });

  it('hides "New requirement" from a Reviewer', async () => {
    mockApi(shell(['reviewer'], { [`GET /projects/${PID}/requirements`]: list([item()]) }));
    renderApp(`${base}/requirements`);
    await screen.findByRole('link', { name: 'User login' });
    expect(screen.queryByRole('link', { name: 'New requirement' })).not.toBeInTheDocument();
  });

  it('sends the search after a pause, the status at once, and keeps both in the URL-driven query', async () => {
    const { calls } = mockApi(shell(RE, { [`GET /projects/${PID}/requirements`]: list([item()]) }));
    renderApp(`${base}/requirements`);
    await screen.findByRole('link', { name: 'User login' });
    await userEvent.type(screen.getByLabelText('Search by title'), 'log');
    await waitFor(() => expect(calls.some((c) => c.url.includes('search=log'))).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'draft');
    await waitFor(() => expect(calls.some((c) => c.url.includes('status=draft') && c.url.includes('search=log'))).toBe(true));
    await userEvent.click(screen.getByLabelText('Has stale tests'));
    await waitFor(() => expect(calls.some((c) => c.url.includes('hasStaleTests=true'))).toBe(true));
    // Typing three letters must not have produced one request per letter.
    expect(calls.filter((c) => c.url.includes('search=')).every((c) => c.url.includes('search=log'))).toBe(true);
  });

  it('explains an empty filtered result and offers to clear the filters', async () => {
    mockApi(shell(RE, { [`GET /projects/${PID}/requirements`]: list([]) }));
    renderApp(`${base}/requirements?status=archived`);
    expect(await screen.findByText('No requirements match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('This project has no requirements yet.')).toBeInTheDocument();
  });

  it('shows a retry button when the list fails', async () => {
    mockApi(shell(RE, { [`GET /projects/${PID}/requirements`]: { status: 500, body: { statusCode: 500, code: 'INTERNAL_ERROR', message: 'Boom' } } }));
    renderApp(`${base}/requirements`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Boom');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('requirement detail', () => {
  const routes = (roles: string[], d = detail()) =>
    shell(roles, {
      [`GET /requirements/${RID}`]: { body: d },
      [`GET /requirements/${RID}/versions`]: { body: { items: [{ id: 'v2', versionNumber: 2, title: 'User login', changeNote: 'Tightened', createdById: 'u1', createdAt: '2026-03-02T10:00:00.000Z' }], page: 1, pageSize: 20, total: 1 } },
      [`GET /requirements/${RID}/test-cases`]: {
        body: { items: [{ id: 't1', title: 'Login happy path', currentStatus: 'approved', lifecycle: 'active', currentVersionNumber: 1, links: [{ criterionCode: 'AC-01', linkedAtRequirementVersion: 1 }], stale: true, updatedAt: '2026-03-02T10:00:00.000Z' }], page: 1, pageSize: 20, total: 1 },
      },
    });

  it('shows the statement and criteria with their stable codes', async () => {
    mockApi(routes(RE));
    renderApp(`${base}/requirements/${RID}`);
    expect(await screen.findByRole('heading', { name: 'User login' })).toBeInTheDocument();
    expect(screen.getByText('AC-03')).toBeInTheDocument();
    expect(screen.getByText('Bad password is refused', { exact: false })).toBeInTheDocument();
  });

  it('switches to history and linked tests with the keyboard-reachable tabs', async () => {
    mockApi(routes(RE));
    renderApp(`${base}/requirements/${RID}`);
    await screen.findByRole('heading', { name: 'User login' });
    await userEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(await screen.findByText('Tightened')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: /Linked tests/ }));
    expect(await screen.findByText('Login happy path')).toBeInTheDocument();
    expect(screen.getByText('Stale')).toBeInTheDocument();
  });

  it('offers Edit and Activate to an engineer on a draft, and neither to a reviewer', async () => {
    mockApi(routes(RE));
    const { unmount } = renderApp(`${base}/requirements/${RID}`);
    await screen.findByRole('heading', { name: 'User login' });
    expect(screen.getByRole('link', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activate' })).toBeInTheDocument();
    unmount();
    mockApi(routes(['reviewer']));
    renderApp(`${base}/requirements/${RID}`);
    await screen.findByRole('heading', { name: 'User login' });
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument();
  });

  it('shows Not found for an unknown requirement', async () => {
    mockApi(shell(RE, { [`GET /requirements/${RID}`]: { status: 404, body: { statusCode: 404, code: 'NOT_FOUND', message: 'Not found' } } }));
    renderApp(`${base}/requirements/${RID}`);
    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  });
});

describe('create requirement (J2)', () => {
  const createRoutes = (create: { status?: number; body?: unknown }) =>
    shell(RE, {
      [`POST /projects/${PID}/requirements`]: create,
      [`GET /requirements/${RID}`]: { body: detail() },
      [`GET /requirements/${RID}/versions`]: { body: { items: [], page: 1, pageSize: 20, total: 0 } },
      [`GET /projects/${PID}/requirements`]: list([]),
    });

  it('validates on the client and does not call the server', async () => {
    const { calls } = mockApi(createRoutes({ body: detail() }));
    renderApp(`${base}/requirements/new`);
    await userEvent.click(await screen.findByRole('button', { name: 'Create requirement' }));
    expect((await screen.findAllByText('Required')).length).toBeGreaterThanOrEqual(2);
    expect(calls.some((c) => c.init.method === 'POST')).toBe(false);
  });

  it('refuses duplicate criteria before sending', async () => {
    const { calls } = mockApi(createRoutes({ body: detail() }));
    renderApp(`${base}/requirements/new`);
    await userEvent.type(await screen.findByLabelText('Title'), 'Export');
    await userEvent.type(screen.getByLabelText('Statement'), 'Users export data.');
    await userEvent.type(screen.getByLabelText('Criterion 1'), 'Export works');
    await userEvent.click(screen.getByRole('button', { name: 'Add criterion' }));
    await userEvent.type(screen.getByLabelText('Criterion 2'), '  export   WORKS ');
    await userEvent.click(screen.getByRole('button', { name: 'Create requirement' }));
    expect(await screen.findByText('Duplicate criterion')).toBeInTheDocument();
    expect(calls.some((c) => c.init.method === 'POST')).toBe(false);
  });

  it('posts the criteria without codes and opens the new requirement', async () => {
    const { calls } = mockApi(createRoutes({ status: 201, body: detail() }));
    renderApp(`${base}/requirements/new`);
    await userEvent.type(await screen.findByLabelText('Title'), 'User login');
    await userEvent.type(screen.getByLabelText('Statement'), 'Users sign in.');
    await userEvent.type(screen.getByLabelText('Criterion 1'), 'Valid login succeeds');
    await userEvent.click(screen.getByRole('button', { name: 'Create requirement' }));
    expect(await screen.findByText('Requirement created as a draft.')).toBeInTheDocument();
    const post = calls.find((c) => c.init.method === 'POST')!;
    expect(JSON.parse(String(post.init.body))).toEqual({ title: 'User login', statement: 'Users sign in.', criteria: [{ text: 'Valid login succeeds' }] });
  });

  it('puts a DUPLICATE_TITLE conflict on the title field', async () => {
    mockApi(createRoutes({ status: 409, body: { statusCode: 409, code: 'DUPLICATE_TITLE', message: 'A requirement with this title already exists' } }));
    renderApp(`${base}/requirements/new`);
    await userEvent.type(await screen.findByLabelText('Title'), 'User login');
    await userEvent.type(screen.getByLabelText('Statement'), 'Users sign in.');
    await userEvent.type(screen.getByLabelText('Criterion 1'), 'Valid login succeeds');
    await userEvent.click(screen.getByRole('button', { name: 'Create requirement' }));
    expect(await screen.findByText('A requirement with this title already exists')).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveAttribute('aria-invalid', 'true');
  });

  it('maps server field errors the client did not catch', async () => {
    mockApi(createRoutes({ status: 400, body: { statusCode: 400, code: 'VALIDATION_FAILED', message: 'Invalid input', errors: [{ path: 'statement', message: 'Server says no' }] } }));
    renderApp(`${base}/requirements/new`);
    await userEvent.type(await screen.findByLabelText('Title'), 'User login');
    await userEvent.type(screen.getByLabelText('Statement'), 'Users sign in.');
    await userEvent.type(screen.getByLabelText('Criterion 1'), 'Valid login succeeds');
    await userEvent.click(screen.getByRole('button', { name: 'Create requirement' }));
    expect(await screen.findByText('Server says no')).toBeInTheDocument();
  });

  it('keeps a Reviewer out of the form', async () => {
    mockApi(shell(['reviewer']));
    renderApp(`${base}/requirements/new`);
    expect(await screen.findByText('Your role does not allow this action.')).toBeInTheDocument();
  });
});

describe('edit requirement (J2)', () => {
  const editRoutes = (post: { status?: number; body?: unknown } | (() => { status?: number; body?: unknown }), get = () => detail()) =>
    shell(RE, {
      [`GET /requirements/${RID}`]: () => ({ body: get() }),
      [`POST /requirements/${RID}/versions`]: post,
      [`GET /requirements/${RID}/versions`]: { body: { items: [], page: 1, pageSize: 20, total: 0 } },
      [`GET /projects/${PID}/requirements`]: list([]),
    });

  it('shows existing codes read-only and sends them back with expectedVersion', async () => {
    const { calls } = mockApi(editRoutes({ body: { version: version(3), flaggedCount: 2, warnings: [] } }));
    renderApp(`${base}/requirements/${RID}/edit`);
    const first = await screen.findByLabelText('Criterion 1');
    expect(screen.getByLabelText('Code AC-03')).toBeInTheDocument();
    await userEvent.clear(first);
    await userEvent.type(first, 'Valid login succeeds quickly');
    await userEvent.type(screen.getByLabelText('Change note (optional)'), 'Reworded');
    await userEvent.click(screen.getByRole('button', { name: 'Save new version' }));
    expect(await screen.findByText(/Saved as version 3\. 2 linked test cases flagged/)).toBeInTheDocument();
    const post = calls.find((c) => c.init.method === 'POST')!;
    const sent = JSON.parse(String(post.init.body));
    expect(sent.expectedVersion).toBe(2);
    expect(sent.changeNote).toBe('Reworded');
    expect(sent.criteria).toEqual([
      { code: 'AC-01', text: 'Valid login succeeds quickly' },
      { code: 'AC-03', text: 'Bad password is refused' },
    ]);
  });

  it('a new criterion is sent without a code', async () => {
    const { calls } = mockApi(editRoutes({ body: { version: version(3), flaggedCount: 0, warnings: [] } }));
    renderApp(`${base}/requirements/${RID}/edit`);
    await screen.findByLabelText('Criterion 1');
    await userEvent.click(screen.getByRole('button', { name: 'Add criterion' }));
    await userEvent.type(screen.getByLabelText('Criterion 3'), 'Lockout after five failures');
    await userEvent.click(screen.getByRole('button', { name: 'Save new version' }));
    await screen.findByText(/Saved as version 3\./);
    const sent = JSON.parse(String(calls.find((c) => c.init.method === 'POST')!.init.body));
    expect(sent.criteria[2]).toEqual({ text: 'Lockout after five failures' });
  });

  it('STALE_EDIT explains the conflict and reloads the latest version on request', async () => {
    let current = detail();
    mockApi(
      editRoutes({ status: 409, body: { statusCode: 409, code: 'STALE_EDIT', message: 'Out of date' } }, () => current),
    );
    renderApp(`${base}/requirements/${RID}/edit`);
    await userEvent.type(await screen.findByLabelText('Change note (optional)'), 'mine');
    current = detail({ currentVersionNumber: 3, currentVersion: version(3, { title: 'User login v3', criteria: [{ code: 'AC-01', text: 'Rewritten elsewhere', position: 1 }] }) });
    await userEvent.click(screen.getByRole('button', { name: 'Save new version' }));
    expect(await screen.findByText(/Someone else saved a newer version/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load the latest version' }));
    await waitFor(() => expect(screen.getByLabelText('Criterion 1')).toHaveValue('Rewritten elsewhere'));
    expect(screen.queryByText(/Someone else saved/)).not.toBeInTheDocument();
  });

  it('does not let an archived requirement be edited', async () => {
    mockApi(shell(RE, { [`GET /requirements/${RID}`]: { body: detail({ status: 'archived' }) } }));
    renderApp(`${base}/requirements/${RID}/edit`);
    expect(await screen.findByText('Archived requirements cannot be edited.')).toBeInTheDocument();
  });
});
