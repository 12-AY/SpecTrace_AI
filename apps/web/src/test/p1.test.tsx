import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchMedia, me, mockApi, project, renderApp } from './helpers';

beforeEach(() => matchMedia(true));
afterEach(() => vi.unstubAllGlobals());

const PID = '00000000-0000-4000-8000-000000000100';
const FID = '00000000-0000-4000-8000-000000000500';
const base = `/projects/${PID}`;
const page = (items: unknown[]) => ({ body: { items, page: 1, pageSize: 20, total: items.length } });
const shell = (roles: string[], extra: Record<string, unknown> = {}) => ({
  'GET /auth/me': { body: me },
  [`GET /projects/${PID}`]: { body: project(roles) },
  ...extra,
});

const flag = (over: Record<string, unknown> = {}) => ({
  id: FID, status: 'open', decision: null, note: null, testCaseId: 't1', testCaseTitle: 'Login happy path', testCaseLifecycle: 'active', testCaseVersionId: 'v1',
  testCaseVersionNumber: 1, testCaseCurrentVersionNumber: 1, requirementId: 'r1', requirementTitle: 'User login', requirementStatus: 'active',
  fromRequirementVersion: 1, toRequirementVersion: 2, requirementCurrentVersionNumber: 2, changedCriteria: [{ code: 'AC-02', change: 'removed' }],
  resolvedById: null, resolvedByName: null, resolvedAt: null, createdAt: '2026-03-01T10:00:00.000Z', ...over,
});
const flagDetail = { ...flag(), criteria: [{ code: 'AC-02', change: 'removed', before: 'Lockout after 5 tries', after: null }], links: [] };

describe('flags', () => {
  it('lists open flags with the changed criteria', async () => {
    const { calls } = mockApi(shell(['reviewer'], { [`GET /projects/${PID}/impact-flags`]: page([flag()]) }));
    renderApp(`${base}/flags`);
    expect(await screen.findByText(/AC-02 removed/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('status=open'))).toBe(true);
  });

  it('a Reviewer resolves a flag and sees what happened', async () => {
    const { calls } = mockApi(
      shell(['reviewer'], {
        [`GET /impact-flags/${FID}`]: { body: flagDetail },
        [`POST /impact-flags/${FID}/resolve`]: { body: { flag: flag({ status: 'resolved', decision: 'obsolete' }), linksAdvanced: 0, linksNotAdvanced: [], testCaseArchived: true } },
      }),
    );
    renderApp(`${base}/flags/${FID}`);
    const user = userEvent.setup();
    await user.click(await screen.findByLabelText(/obsolete/));
    await user.click(screen.getByRole('button', { name: 'Resolve' }));
    expect(await screen.findByText('Required', { selector: '.field-error' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Note'), 'Replaced by AC-04');
    await user.click(screen.getByRole('button', { name: 'Resolve' }));
    expect(await screen.findByText(/test case was archived/)).toBeInTheDocument();
    const post = calls.find((c) => c.init.method === 'POST')!;
    expect(JSON.parse(String(post.init.body))).toEqual({ decision: 'obsolete', note: 'Replaced by AC-04', expectedToVersion: 2 });
  });

  it('shows no resolve form to a QA engineer', async () => {
    mockApi(shell(['qa_engineer'], { [`GET /impact-flags/${FID}`]: { body: flagDetail } }));
    renderApp(`${base}/flags/${FID}`);
    await screen.findByText('Changed criteria');
    expect(screen.queryByRole('button', { name: 'Resolve' })).not.toBeInTheDocument();
  });
});

describe('dashboard and audit', () => {
  it('warns when the project has no Reviewer', async () => {
    mockApi(
      shell(['owner'], {
        [`GET /projects/${PID}/dashboard`]: {
          body: { requirementsByStatus: { draft: 1, active: 2, archived: 0 }, pendingReviews: 3, staleTests: 1, failedJobs: { count7d: 0, latest: [] }, uncoveredCriteria: 4, noEligibleReviewer: true, draftsWithoutEligibleReviewer: 2, generatedAt: '' },
        },
      }),
    );
    renderApp(`${base}/dashboard`);
    expect(await screen.findByText(/has no Reviewer/)).toBeInTheDocument();
    expect(screen.getByText('Uncovered criteria')).toBeInTheDocument();
  });

  it('lists audit events', async () => {
    mockApi(shell(['owner'], { [`GET /projects/${PID}/audit-events`]: page([{ id: 'e1', entityType: 'impact_flag', entityId: FID, action: 'impact_flag.opened', actorId: null, actorName: 'Ann', data: {}, createdAt: '2026-03-01T10:00:00.000Z' }]) }));
    renderApp(`${base}/audit`);
    expect(await screen.findByText('impact_flag.opened')).toBeInTheDocument();
  });
});

describe('lifecycle and reviewer prompt', () => {
  it('the Owner archives the project after confirming', async () => {
    vi.stubGlobal('confirm', () => true);
    const { calls } = mockApi(shell(['owner'], { [`POST /projects/${PID}/archive`]: { body: project(['owner'], { status: 'archived' }) }, [`GET /projects/${PID}/requirements`]: page([]) }));
    renderApp(`${base}/requirements`);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/archive') && c.init.method === 'POST')).toBe(true));
  });

  it('offers to add the creator as Reviewer after creating a project', async () => {
    const { calls } = mockApi({
      'GET /auth/me': { body: me },
      'GET /projects': page([]),
      'POST /projects': { body: project(['owner'], { name: 'Alpha' }) },
      [`PATCH /projects/${PID}/members/${me.id}`]: { body: { member: {}, warnings: [] } },
    });
    renderApp('/projects');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New project' }));
    await user.type(screen.getByLabelText('Project name'), 'Alpha');
    await user.click(screen.getByRole('button', { name: 'Create project' }));
    await user.click(await screen.findByRole('button', { name: 'Add me as Reviewer' }));
    const patch = calls.find((c) => c.init.method === 'PATCH')!;
    expect(JSON.parse(String(patch.init.body))).toEqual({ roles: ['owner', 'reviewer'] });
  });
});
