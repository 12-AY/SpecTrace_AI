import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pollInterval } from '../api/ai';
import { matchMedia, me, mockApi, project, renderApp } from './helpers';

beforeEach(() => matchMedia(true));
afterEach(() => vi.unstubAllGlobals());

const PID = '00000000-0000-4000-8000-000000000100';
const RID = '00000000-0000-4000-8000-000000000200';
const VID = '00000000-0000-4000-8000-000000000201';
const JID = '00000000-0000-4000-8000-000000000600';
const base = `/projects/${PID}`;
const page = (items: unknown[]) => ({ body: { items, page: 1, pageSize: 20, total: items.length } });

const requirement = (over: Record<string, unknown> = {}) => ({
  id: RID, projectId: PID, title: 'Password reset', status: 'active', currentVersionNumber: 1, createdById: 'u1',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', archivedAt: null, history: [], linkedTestCount: 0,
  currentVersion: { id: VID, requirementId: RID, versionNumber: 1, title: 'Password reset', statement: 'S', changeNote: null, createdById: 'u1', createdAt: '2026-01-01T00:00:00.000Z', criteria: [{ code: 'AC-01', text: 'Expires', position: 1 }] },
  ...over,
});

const job = (over: Record<string, unknown> = {}) => ({
  id: JID, projectId: PID, requirementId: RID, requirementTitle: 'Password reset', targetRequirementVersionId: VID, targetVersionNumber: 1,
  requirementCurrentVersionNumber: 1, type: 'analysis', status: 'completed', requestedCount: null, attempts: 1, maxAttempts: 3,
  errorCode: null, errorMessage: null, provider: 'mock', model: 'mock-1', requestedById: 'u1', requestedByName: 'Ann',
  queuedAt: '2026-03-01T10:00:00.000Z', startedAt: '2026-03-01T10:00:01.000Z', finishedAt: '2026-03-01T10:00:02.000Z', updatedAt: '2026-03-01T10:00:02.000Z',
  result: { findings: [], droppedCodes: [] }, drafts: [], ...over,
});

const shell = (roles: string[], extra: Parameters<typeof mockApi>[0] = {}, projectOver: Record<string, unknown> = {}) => ({
  'GET /auth/me': { body: me },
  [`GET /projects/${PID}`]: { body: project(roles, projectOver) },
  ...extra,
});
const detail = (jobs: unknown[], over: Record<string, unknown> = {}) => ({
  [`GET /requirements/${RID}`]: { body: requirement(over) },
  [`GET /projects/${PID}/ai-jobs`]: page(jobs),
});

describe('polling (FR-AI-019)', () => {
  it('is every 2 s, then every 5 s after 30 s, and stops once the job is finished', () => {
    expect(pollInterval(undefined, 0)).toBe(2000);
    expect(pollInterval('queued', 29_999)).toBe(2000);
    expect(pollInterval('processing', 30_000)).toBe(5000);
    expect(pollInterval('completed', 1000)).toBe(false);
    expect(pollInterval('failed', 60_000)).toBe(false);
  });
});

describe('AI panel on a requirement', () => {
  it('shows analysis and generation to QA, analysis only to a Requirements Engineer', async () => {
    mockApi(shell(['qa_engineer'], detail([])));
    const first = renderApp(`${base}/requirements/${RID}`);
    expect(await screen.findByRole('button', { name: 'Analyse version 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generate test drafts' })).toBeInTheDocument();
    first.unmount();

    mockApi(shell(['requirements_engineer'], detail([])));
    renderApp(`${base}/requirements/${RID}`);
    expect(await screen.findByRole('button', { name: 'Analyse version 1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generate test drafts' })).not.toBeInTheDocument();
  });

  it.each([
    ['a Reviewer', ['reviewer'], {}, {}],
    ['an archived project', ['qa_engineer'], { status: 'archived' }, {}],
    ['an archived requirement', ['qa_engineer'], {}, { status: 'archived' }],
  ])('is hidden for %s', async (_name, roles, projectOver, requirementOver) => {
    mockApi(shell(roles, detail([], requirementOver), projectOver));
    renderApp(`${base}/requirements/${RID}`);
    await screen.findByRole('heading', { name: 'Password reset' });
    expect(screen.queryByRole('heading', { name: 'AI assistant' })).not.toBeInTheDocument();
  });

  it('refuses a count outside 1-10 before sending', async () => {
    const { calls } = mockApi(shell(['qa_engineer'], detail([])));
    renderApp(`${base}/requirements/${RID}`);
    const user = userEvent.setup();
    const field = await screen.findByLabelText('Number of drafts');
    await user.clear(field);
    await user.type(field, '11');
    await user.click(screen.getByRole('button', { name: 'Generate test drafts' }));
    expect(await screen.findByText('Enter a whole number from 1 to 10')).toBeInTheDocument();
    expect(calls.some((c) => c.init.method === 'POST')).toBe(false);
  });

  it('shows the server message and a link to the running job on JOB_ALREADY_ACTIVE', async () => {
    const running = job({ status: 'processing', result: null, finishedAt: null });
    mockApi(
      shell(['qa_engineer'], {
        ...detail([running]),
        [`GET /ai-jobs/${JID}`]: { body: running },
        [`POST /requirement-versions/${VID}/analysis-jobs`]: { status: 409, body: { statusCode: 409, code: 'JOB_ALREADY_ACTIVE', message: 'A job for this version is already running' } },
      }),
    );
    renderApp(`${base}/requirements/${RID}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Analyse version 1' }));
    expect(await screen.findByText('A job for this version is already running')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View the running job' })).toHaveAttribute('href', `${base}/ai-jobs/${JID}`);
  });
});

describe('AI job page', () => {
  const open = (body: unknown, roles = ['reviewer']) => {
    mockApi(shell(roles, { [`GET /ai-jobs/${JID}`]: { body } }));
    return renderApp(`${base}/ai-jobs/${JID}`);
  };

  it('renders model output containing HTML as literal text and creates no element (FR-AI-018)', async () => {
    const issue = '<img src=x onerror=alert(1)><script>alert(1)</script>';
    const { container } = open(job({ result: { findings: [{ criterion: 'AC-01', issue }], droppedCodes: [] } }));
    expect(await screen.findByText(issue, { exact: false })).toBeInTheDocument();
    expect(container.querySelector('img, script')).toBeNull();
  });

  it('shows the code and fixed message of a failed job', async () => {
    open(job({ status: 'failed', result: null, errorCode: 'PROVIDER_TIMEOUT', errorMessage: 'The AI provider did not respond within 60 seconds.' }));
    expect(await screen.findByText('PROVIDER_TIMEOUT')).toBeInTheDocument();
    expect(screen.getByText(/did not respond within 60 seconds/)).toBeInTheDocument();
  });

  it('links each generated draft to its review screen', async () => {
    open(
      job({
        type: 'generation', requestedCount: 1,
        result: { requested: 1, versionIds: ['v9'], testCaseIds: ['t9'], droppedDrafts: 0, droppedCodes: [] },
        drafts: [{ testCaseId: 't9', testCaseVersionId: 'v9', title: 'Check AC-01', status: 'draft' }],
      }),
    );
    expect(await screen.findByRole('link', { name: 'Check AC-01' })).toHaveAttribute('href', `${base}/test-cases/t9/versions/v9/review`);
  });

  it('shows not found for a job of another project', async () => {
    open(job({ projectId: 'another-project' }));
    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  });
});

describe('AI jobs list', () => {
  it('keeps its filters in the request, and renders cards on a narrow screen', async () => {
    matchMedia(false);
    const { calls } = mockApi(shell(['reviewer'], { [`GET /projects/${PID}/ai-jobs`]: page([job()]) }));
    renderApp(`${base}/ai-jobs?status=failed`);
    expect(await screen.findByRole('list', { name: 'AI jobs' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'generation');
    await waitFor(() => expect(calls.some((c) => c.url.includes('status=failed') && c.url.includes('type=generation'))).toBe(true));
  });
});
