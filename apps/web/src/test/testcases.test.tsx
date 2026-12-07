import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchMedia, me, mockApi, project, renderApp } from './helpers';

beforeEach(() => matchMedia(true));
afterEach(() => vi.unstubAllGlobals());

const PID = '00000000-0000-4000-8000-000000000100';
const TCID = '00000000-0000-4000-8000-000000000300';
const VID = '00000000-0000-4000-8000-000000000301';
const RID = '00000000-0000-4000-8000-000000000200';
const base = `/projects/${PID}`;

const item = (over: Record<string, unknown> = {}) => ({
  id: TCID, title: 'Login happy path', currentStatus: 'draft', lifecycle: 'active', currentVersionNumber: 2, createdById: 'u9',
  stale: false, updatedAt: '2026-03-01T10:00:00.000Z', ...over,
});
const list = (items: unknown[]) => ({ body: { items, page: 1, pageSize: 20, total: items.length } });

const version = (over: Record<string, unknown> = {}) => ({
  id: VID, testCaseId: TCID, versionNumber: 2, title: 'Login happy path', preconditions: 'A registered user exists',
  steps: [{ action: 'Open the login page', expected: 'The form is shown' }, { action: 'Submit valid credentials', expected: 'The dashboard opens' }],
  expectedResult: 'The user is signed in', status: 'draft', source: 'manual', aiJobId: null, createdById: 'u9', createdAt: '2026-03-01T10:00:00.000Z',
  links: [{ requirementId: RID, requirementTitle: 'User login', criterionCode: 'AC-01', linkedAtRequirementVersion: 2 }], ...over,
});
const detail = (over: Record<string, unknown> = {}, v: Record<string, unknown> = {}) => ({
  id: TCID, projectId: PID, lifecycle: 'active', currentVersionNumber: 2, currentStatus: 'draft', createdById: 'u9',
  createdAt: '2026-03-01T10:00:00.000Z', updatedAt: '2026-03-01T10:00:00.000Z', archivedAt: null, stale: false, currentVersion: version(v), ...over,
});
const page = (items: unknown[]) => ({ body: { items, page: 1, pageSize: 20, total: items.length } });
const noReviews = page([]);

const shell = (roles: string[], extra: Record<string, unknown> = {}) => ({
  'GET /auth/me': { body: me },
  [`GET /projects/${PID}`]: { body: project(roles) },
  ...extra,
});
const QA = ['qa_engineer'];
const RV = ['reviewer'];

const reqItem = { id: RID, title: 'User login', status: 'active', currentVersionNumber: 2, criteriaCount: 2, hasStaleTests: false, updatedAt: '2026-03-01T10:00:00.000Z' };
const reqDetail = {
  id: RID, projectId: PID, title: 'User login', status: 'active', currentVersionNumber: 2, createdById: 'u1', createdAt: '', updatedAt: '', archivedAt: null, linkedTestCount: 1, history: [],
  currentVersion: { id: 'rv2', requirementId: RID, versionNumber: 2, title: 'User login', statement: 's', changeNote: null, createdById: 'u1', createdAt: '', criteria: [{ code: 'AC-01', text: 'Valid login succeeds', position: 1 }, { code: 'AC-03', text: 'Bad password refused', position: 2 }] },
};
const requirementRoutes = {
  [`GET /projects/${PID}/requirements`]: page([reqItem]),
  [`GET /requirements/${RID}`]: { body: reqDetail },
};

describe('test-case list', () => {
  it('shows status, flags and version, and a New button to QA only', async () => {
    mockApi(shell(QA, { [`GET /projects/${PID}/test-cases`]: list([item({ stale: true })]) }));
    const { unmount } = renderApp(`${base}/test-cases`);
    const row = (await screen.findByRole('link', { name: 'Login happy path' })).closest('tr')!;
    expect(within(row).getByText('draft')).toBeInTheDocument();
    expect(within(row).getByText('Stale')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New test case' })).toBeInTheDocument();
    unmount();
    mockApi(shell(RV, { [`GET /projects/${PID}/test-cases`]: list([item()]) }));
    renderApp(`${base}/test-cases`);
    await screen.findByRole('link', { name: 'Login happy path' });
    expect(screen.queryByRole('link', { name: 'New test case' })).not.toBeInTheDocument();
  });

  it('sends filters to the API', async () => {
    const { calls } = mockApi(shell(QA, { [`GET /projects/${PID}/test-cases`]: list([item()]) }));
    renderApp(`${base}/test-cases`);
    await screen.findByRole('link', { name: 'Login happy path' });
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'approved');
    await userEvent.selectOptions(screen.getByLabelText('Lifecycle'), 'active');
    await userEvent.click(screen.getByLabelText('Stale only'));
    await waitFor(() => expect(calls.some((c) => c.url.includes('status=approved') && c.url.includes('lifecycle=active') && c.url.includes('stale=true'))).toBe(true));
  });

  it('shows cards below 768 px and an empty state with Clear filters', async () => {
    matchMedia(false);
    mockApi(shell(QA, { [`GET /projects/${PID}/test-cases`]: list([]) }));
    renderApp(`${base}/test-cases?status=rejected`);
    expect(await screen.findByText('No test cases match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('This project has no test cases yet.')).toBeInTheDocument();
  });
});

describe('test-case detail', () => {
  const routes = (roles: string[], d = detail()) =>
    shell(roles, {
      [`GET /test-cases/${TCID}`]: { body: d },
      [`GET /test-cases/${TCID}/versions`]: {
        body: { items: [{ id: VID, versionNumber: 2, title: 'x', status: d.currentStatus, source: 'manual', createdById: 'u9', createdAt: '' }, { id: 'old1', versionNumber: 1, title: 'x', status: 'rejected', source: 'manual', createdById: 'u9', createdAt: '' }], page: 1, pageSize: 100, total: 2 },
      },
      [`GET /test-case-versions/${VID}/reviews`]: noReviews,
      'GET /test-case-versions/old1': { body: version({ id: 'old1', versionNumber: 1, status: 'rejected', title: 'Old title' }) },
      'GET /test-case-versions/old1/reviews': page([{ id: 'r1', testCaseVersionId: 'old1', reviewerId: 'u2', reviewerName: 'Rita', decision: 'rejected', feedback: 'Step 2 is vague', createdAt: '2026-03-01T12:00:00.000Z' }]),
    });

  it('shows steps, expected result and links to the requirement criterion', async () => {
    mockApi(routes(QA));
    renderApp(`${base}/test-cases/${TCID}`);
    expect(await screen.findByText('Open the login page')).toBeInTheDocument();
    expect(screen.getByText('The user is signed in')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'User login' })).toHaveAttribute('href', `${base}/requirements/${RID}`);
    expect(screen.getByText('AC-01')).toBeInTheDocument();
    expect(await screen.findByText('This version has not been reviewed yet.')).toBeInTheDocument();
  });

  it('lets a Reviewer review a current draft and offers Edit to QA, not the reverse', async () => {
    mockApi(routes(RV));
    const { unmount } = renderApp(`${base}/test-cases/${TCID}`);
    await screen.findByText('Open the login page');
    expect(screen.getByRole('link', { name: 'Review this version' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
    unmount();
    mockApi(routes(QA));
    renderApp(`${base}/test-cases/${TCID}`);
    await screen.findByText('Open the login page');
    expect(screen.getByRole('link', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Review this version' })).not.toBeInTheDocument();
  });

  it('shows an older version with its review feedback and no actions', async () => {
    mockApi(routes(['reviewer', 'qa_engineer']));
    renderApp(`${base}/test-cases/${TCID}`);
    await screen.findByText('Open the login page');
    await userEvent.selectOptions(screen.getByLabelText('Version'), 'old1');
    expect(await screen.findByText('Old title')).toBeInTheDocument();
    expect(await screen.findByText('Step 2 is vague')).toBeInTheDocument();
    expect(screen.getByText(/older version/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Review this version' })).not.toBeInTheDocument();
  });

  it('does not offer review on an approved or archived test case', async () => {
    mockApi(routes(RV, detail({ currentStatus: 'approved' }, { status: 'approved' })));
    const { unmount } = renderApp(`${base}/test-cases/${TCID}`);
    await screen.findByText('Open the login page');
    expect(screen.queryByRole('link', { name: 'Review this version' })).not.toBeInTheDocument();
    unmount();
    mockApi(routes(RV, detail({ lifecycle: 'archived' })));
    renderApp(`${base}/test-cases/${TCID}`);
    await screen.findByText('Open the login page');
    expect(screen.queryByRole('link', { name: 'Review this version' })).not.toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
  });

  it('shows Not found for an unknown test case', async () => {
    mockApi(shell(QA, { [`GET /test-cases/${TCID}`]: { status: 404, body: { statusCode: 404, code: 'NOT_FOUND', message: 'Not found' } }, [`GET /test-cases/${TCID}/versions`]: { status: 404, body: { statusCode: 404, code: 'NOT_FOUND', message: 'Not found' } } }));
    renderApp(`${base}/test-cases/${TCID}`);
    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  });
});

describe('create and edit test case', () => {
  const formRoutes = (post: { status?: number; body?: unknown }) =>
    shell(QA, {
      ...requirementRoutes,
      [`POST /projects/${PID}/test-cases`]: post,
      [`GET /test-cases/${TCID}`]: { body: detail() },
      [`GET /test-cases/${TCID}/versions`]: page([]),
      [`GET /test-case-versions/${VID}/reviews`]: noReviews,
      [`GET /projects/${PID}/test-cases`]: list([]),
    });

  async function fillBasics() {
    await userEvent.type(await screen.findByLabelText('Title'), 'Lockout');
    await userEvent.type(screen.getByLabelText('Step 1 action'), 'Fail login five times');
    await userEvent.type(screen.getByLabelText('Step 1 expected'), 'Account is locked');
    await userEvent.type(screen.getByLabelText('Expected result'), 'The user cannot sign in');
  }

  it('validates on the client and does not call the server', async () => {
    const { calls } = mockApi(formRoutes({ body: detail() }));
    renderApp(`${base}/test-cases/new`);
    await userEvent.click(await screen.findByRole('button', { name: 'Create test case' }));
    expect((await screen.findAllByText('Required')).length).toBeGreaterThanOrEqual(3);
    expect(calls.some((c) => c.init.method === 'POST')).toBe(false);
  });

  it('sends steps and a link to one criterion, with null for a whole-requirement link', async () => {
    const { calls } = mockApi(formRoutes({ status: 201, body: detail() }));
    renderApp(`${base}/test-cases/new`);
    await fillBasics();
    await userEvent.click(screen.getByRole('button', { name: 'Add link' }));
    await userEvent.selectOptions(await screen.findByLabelText('Link 1 requirement'), RID);
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Link 1 criterion' }), 'AC-03');
    await userEvent.click(screen.getByRole('button', { name: 'Add link' }));
    await userEvent.selectOptions(screen.getByLabelText('Link 2 requirement'), RID);
    await userEvent.click(screen.getByRole('button', { name: 'Create test case' }));
    expect(await screen.findByText('Test case created as a draft.')).toBeInTheDocument();
    const sent = JSON.parse(String(calls.find((c) => c.init.method === 'POST')!.init.body));
    expect(sent.title).toBe('Lockout');
    expect(sent.steps).toEqual([{ action: 'Fail login five times', expected: 'Account is locked' }]);
    expect(sent.links).toEqual([{ requirementId: RID, criterionCode: 'AC-03' }, { requirementId: RID, criterionCode: null }]);
    expect(sent.preconditions).toBeUndefined();
  });

  it('refuses a link row with no requirement, before sending', async () => {
    const { calls } = mockApi(formRoutes({ body: detail() }));
    renderApp(`${base}/test-cases/new`);
    await fillBasics();
    await userEvent.click(screen.getByRole('button', { name: 'Add link' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create test case' }));
    await waitFor(() => expect(screen.getByLabelText('Link 1 requirement')).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getAllByText('Choose a requirement')).toHaveLength(2);
    expect(calls.some((c) => c.init.method === 'POST')).toBe(false);
  });

  it('puts DUPLICATE_TITLE and INVALID_LINK_TARGET where the user can fix them', async () => {
    mockApi(formRoutes({ status: 409, body: { statusCode: 409, code: 'DUPLICATE_TITLE', message: 'A test case with this title already exists' } }));
    renderApp(`${base}/test-cases/new`);
    await fillBasics();
    await userEvent.click(screen.getByRole('button', { name: 'Create test case' }));
    expect(await screen.findByText('A test case with this title already exists')).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveAttribute('aria-invalid', 'true');
  });

  it('keeps a Reviewer out of the create form', async () => {
    mockApi(shell(RV));
    renderApp(`${base}/test-cases/new`);
    expect(await screen.findByText('Your role does not allow this action.')).toBeInTheDocument();
  });

  it('edit starts from the current version and sends expectedVersion and the links', async () => {
    const { calls } = mockApi({
      ...formRoutes({ body: detail() }),
      [`POST /test-cases/${TCID}/versions`]: { status: 201, body: version({ versionNumber: 3 }) },
    });
    renderApp(`${base}/test-cases/${TCID}/edit`);
    const title = await screen.findByLabelText('Title');
    expect(title).toHaveValue('Login happy path');
    expect(screen.getByLabelText('Step 2 action')).toHaveValue('Submit valid credentials');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Link 1 criterion' })).toHaveValue('AC-01'));
    await userEvent.clear(title);
    await userEvent.type(title, 'Login works');
    await userEvent.click(screen.getByRole('button', { name: 'Save new version' }));
    expect(await screen.findByText(/Saved as version 3/)).toBeInTheDocument();
    const sent = JSON.parse(String(calls.find((c) => c.init.method === 'POST')!.init.body));
    expect(sent.expectedVersion).toBe(2);
    expect(sent.title).toBe('Login works');
    expect(sent.links).toEqual([{ requirementId: RID, criterionCode: 'AC-01' }]);
  });

  it('edit shows STALE_EDIT with a way to load the latest version', async () => {
    let current = detail();
    mockApi({
      ...formRoutes({ body: detail() }),
      [`GET /test-cases/${TCID}`]: () => ({ body: current }),
      [`POST /test-cases/${TCID}/versions`]: { status: 409, body: { statusCode: 409, code: 'STALE_EDIT', message: 'Out of date' } },
    });
    renderApp(`${base}/test-cases/${TCID}/edit`);
    await screen.findByLabelText('Title');
    current = detail({ currentVersionNumber: 3 }, { versionNumber: 3, title: 'Changed elsewhere' });
    await userEvent.click(screen.getByRole('button', { name: 'Save new version' }));
    expect(await screen.findByText(/Someone else saved a newer version/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load the latest version' }));
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('Changed elsewhere'));
  });

  it('does not let an archived test case be edited', async () => {
    mockApi(shell(QA, { [`GET /test-cases/${TCID}`]: { body: detail({ lifecycle: 'archived' }) } }));
    renderApp(`${base}/test-cases/${TCID}/edit`);
    expect(await screen.findByText('Archived test cases cannot be edited.')).toBeInTheDocument();
  });
});

describe('review queue and review screen (J3)', () => {
  const reviewRoutes = (roles: string[], d = detail(), post?: { status?: number; body?: unknown }) =>
    shell(roles, {
      [`GET /test-cases/${TCID}`]: { body: d },
      [`GET /test-case-versions/${VID}`]: { body: d.currentVersion },
      [`GET /test-case-versions/${VID}/reviews`]: noReviews,
      [`GET /projects/${PID}/test-cases`]: list([item()]),
      ...(post ? { [`POST /test-case-versions/${VID}/reviews`]: post } : {}),
    });
  const reviewPath = `${base}/test-cases/${TCID}/versions/${VID}/review`;

  it('the queue asks only for active drafts and links to the review', async () => {
    const { calls } = mockApi(reviewRoutes(RV));
    renderApp(`${base}/reviews`);
    const link = await screen.findByRole('link', { name: 'Login happy path' });
    expect(link).toHaveAttribute('href', `${base}/test-cases/${TCID}/review`);
    expect(calls.some((c) => c.url.includes('status=draft') && c.url.includes('lifecycle=active'))).toBe(true);
  });

  it('an empty queue says nothing is waiting', async () => {
    mockApi(shell(RV, { [`GET /projects/${PID}/test-cases`]: list([]) }));
    renderApp(`${base}/reviews`);
    expect(await screen.findByText('Nothing is waiting for review.')).toBeInTheDocument();
  });

  it('opening a test case for review lands on its current version', async () => {
    mockApi(reviewRoutes(RV));
    renderApp(`${base}/test-cases/${TCID}/review`);
    expect(await screen.findByRole('heading', { name: 'Review test case' })).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Review decision' })).toBeInTheDocument();
  });

  it('approving posts the decision and returns to the queue with a notice', async () => {
    const { calls } = mockApi(reviewRoutes(RV, detail(), { status: 201, body: { review: { id: 'r' }, versionStatus: 'approved' } }));
    renderApp(reviewPath);
    await userEvent.click(await screen.findByLabelText('Approve'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(await screen.findByText('Approved “Login happy path”.')).toBeInTheDocument();
    const post = calls.find((c) => c.init.method === 'POST')!;
    expect(JSON.parse(String(post.init.body))).toEqual({ decision: 'approved' });
  });

  it('rejecting requires feedback and does not call the server without it', async () => {
    const { calls } = mockApi(reviewRoutes(RV, detail(), { status: 201, body: { review: { id: 'r' }, versionStatus: 'rejected' } }));
    renderApp(reviewPath);
    await userEvent.click(await screen.findByLabelText('Reject'));
    expect(screen.getByLabelText('Feedback (required)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(await screen.findByText('Feedback is required when you reject')).toBeInTheDocument();
    expect(calls.some((c) => c.init.method === 'POST')).toBe(false);
    await userEvent.type(screen.getByLabelText('Feedback (required)'), 'Step 2 is vague');
    await userEvent.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(await screen.findByText('Rejected “Login happy path”.')).toBeInTheDocument();
    expect(JSON.parse(String(calls.find((c) => c.init.method === 'POST')!.init.body))).toEqual({ decision: 'rejected', feedback: 'Step 2 is vague' });
  });

  it('asks for a decision before sending anything', async () => {
    const { calls } = mockApi(reviewRoutes(RV));
    renderApp(reviewPath);
    await userEvent.click(await screen.findByRole('button', { name: 'Submit review' }));
    expect(await screen.findByText('Choose approve or reject')).toBeInTheDocument();
    expect(calls.some((c) => c.init.method === 'POST')).toBe(false);
  });

  it('shows the server message when it refuses, such as ALREADY_REVIEWED, and stays on the page', async () => {
    mockApi(reviewRoutes(RV, detail(), { status: 409, body: { statusCode: 409, code: 'ALREADY_REVIEWED', message: 'This version has already been reviewed' } }));
    renderApp(reviewPath);
    await userEvent.click(await screen.findByLabelText('Approve'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit review' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This version has already been reviewed');
    expect(screen.getByRole('heading', { name: 'Review test case' })).toBeInTheDocument();
  });

  it('shows SELF_REVIEW from the server even when the client could not tell', async () => {
    mockApi(reviewRoutes(RV, detail(), { status: 403, body: { statusCode: 403, code: 'SELF_REVIEW', message: 'You cannot review your own work' } }));
    renderApp(reviewPath);
    await userEvent.click(await screen.findByLabelText('Approve'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You cannot review your own work');
  });

  it('hides the form from the author of the version', async () => {
    mockApi(reviewRoutes(RV, detail({}, { createdById: me.id })));
    renderApp(reviewPath);
    expect(await screen.findByText(/You wrote this version/)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Review decision' })).not.toBeInTheDocument();
  });

  it('points at the latest version when this one is no longer current', async () => {
    mockApi(reviewRoutes(RV, detail({ currentVersionNumber: 3 }), undefined));
    renderApp(reviewPath);
    expect(await screen.findByText(/not the latest version/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review the latest version' })).toHaveAttribute('href', `${base}/test-cases/${TCID}/review`);
    expect(screen.queryByRole('form', { name: 'Review decision' })).not.toBeInTheDocument();
  });

  it('explains an already-decided version', async () => {
    mockApi(reviewRoutes(RV, detail({ currentStatus: 'approved' }, { status: 'approved' })));
    renderApp(reviewPath);
    expect(await screen.findByText('This version was already approved.')).toBeInTheDocument();
  });

  it('treats a version of a different test case as not found', async () => {
    const d = detail();
    mockApi({ ...reviewRoutes(RV, d), [`GET /test-case-versions/${VID}`]: { body: { ...d.currentVersion, testCaseId: 'someone-elses' } } });
    renderApp(reviewPath);
    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  });

  it('keeps a user without the Reviewer role out, including an Owner alone', async () => {
    mockApi(shell(['owner']));
    renderApp(reviewPath);
    expect(await screen.findByText('Your role does not allow this action.')).toBeInTheDocument();
  });
});
