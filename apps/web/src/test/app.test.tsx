import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchMedia, me, mockApi, project, renderApp } from './helpers';

beforeEach(() => matchMedia(true));
afterEach(() => vi.unstubAllGlobals());

const unauth = { status: 401, body: { statusCode: 401, code: 'UNAUTHENTICATED', message: 'Sign in required' } };
const PID = '00000000-0000-4000-8000-000000000100';

describe('authentication', () => {
  it('an anonymous visitor to a project page is sent to /login', async () => {
    mockApi({ 'GET /auth/me': unauth });
    renderApp(`/projects/${PID}/members`);
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('login validates on the client without calling the server', async () => {
    const { calls } = mockApi({ 'GET /auth/me': unauth });
    renderApp('/login');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findAllByText(/valid email|Required/i)).not.toHaveLength(0);
    expect(calls.some((c) => c.url.endsWith('/auth/login'))).toBe(false);
  });

  it('a wrong password shows the server message in a focused alert', async () => {
    mockApi({
      'GET /auth/me': unauth,
      'POST /auth/login': { status: 401, body: { statusCode: 401, code: 'BAD_CREDENTIALS', message: 'Invalid email or password' } },
    });
    renderApp('/login');
    await userEvent.type(screen.getByLabelText('Email'), 'ann@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Invalid email or password');
    expect(alert).toHaveFocus();
  });

  it('a successful login goes to the projects page', async () => {
    let signedIn = false;
    mockApi({
      'GET /auth/me': () => (signedIn ? { body: me } : unauth),
      'POST /auth/login': () => { signedIn = true; return { body: me }; },
      'GET /projects': { body: { items: [], page: 1, pageSize: 20, total: 0 } },
    });
    renderApp('/login');
    await userEvent.type(screen.getByLabelText('Email'), 'ann@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'Str0ng!pass');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Projects' })).toBeInTheDocument();
  });

  it('register maps a server EMAIL_TAKEN error to the summary', async () => {
    mockApi({
      'GET /auth/me': unauth,
      'POST /auth/register': { status: 409, body: { statusCode: 409, code: 'EMAIL_TAKEN', message: 'That email is already registered' } },
    });
    renderApp('/register');
    await userEvent.type(screen.getByLabelText('Display name'), 'Ann');
    await userEvent.type(screen.getByLabelText('Email'), 'ann@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'Str0ng!pass');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already registered');
  });
});

describe('projects and the project shell', () => {
  const authed = { 'GET /auth/me': { body: me } };

  it('leaves focus at the top on first load, so Tab reaches the skip link, and moves it to main after navigating', async () => {
    mockApi({
      ...authed,
      'GET /projects': { body: { items: [], page: 1, pageSize: 20, total: 0 } },
      [`GET /projects/${PID}`]: { body: project(['qa_engineer']) },
      [`GET /projects/${PID}/members`]: { body: { items: [], page: 1, pageSize: 20, total: 0 } },
    });
    renderApp(`/projects/${PID}/members`);
    await screen.findByRole('navigation', { name: 'Project' });
    expect(document.body).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveFocus();

    await userEvent.click(screen.getByRole('link', { name: 'SpecTrace AI' }));
    await waitFor(() => expect(document.getElementById('main')).toHaveFocus());
  });

  it('a redirect during page load does not move focus past the skip link', async () => {
    mockApi({ ...authed, 'GET /projects': { body: { items: [], page: 1, pageSize: 20, total: 0 } } });
    renderApp('/');
    await screen.findByRole('heading', { name: 'Projects' });
    await userEvent.tab();
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveFocus();
  });

  it('lists projects with the caller\'s roles and an empty state when there are none', async () => {
    mockApi({ ...authed, 'GET /projects': { body: { items: [project(['owner', 'reviewer'])], page: 1, pageSize: 20, total: 1 } } });
    renderApp('/projects');
    expect(await screen.findByRole('link', { name: 'Banking' })).toBeInTheDocument();
    expect(screen.getByText('Owner, Reviewer')).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    mockApi({ ...authed, 'GET /projects': { body: { items: [], page: 1, pageSize: 20, total: 0 } } });
    renderApp('/projects');
    expect(await screen.findByText(/not in any project yet/)).toBeInTheDocument();
  });

  it('navigation follows the roles: a QA Engineer sees no Reviews, a Reviewer does', async () => {
    mockApi({ ...authed, [`GET /projects/${PID}`]: { body: project(['qa_engineer']) } });
    renderApp(`/projects/${PID}/members`);
    const nav = await screen.findByRole('navigation', { name: 'Project' });
    expect(nav).toHaveTextContent('Requirements');
    expect(nav).toHaveTextContent('Test cases');
    expect(nav).toHaveTextContent('Members');
    expect(nav).not.toHaveTextContent('Reviews');
  });

  it('a Reviewer sees the Reviews entry', async () => {
    mockApi({ ...authed, [`GET /projects/${PID}`]: { body: project(['reviewer']) }, [`GET /projects/${PID}/members`]: { body: { items: [], page: 1, pageSize: 20, total: 0 } } });
    renderApp(`/projects/${PID}/members`);
    expect(await screen.findByRole('link', { name: 'Reviews' })).toBeInTheDocument();
  });

  it('403 and 404 from the project show dedicated pages', async () => {
    mockApi({ ...authed, [`GET /projects/${PID}`]: { status: 403, body: { statusCode: 403, code: 'NOT_MEMBER', message: 'no' } } });
    renderApp(`/projects/${PID}/members`);
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument();
    vi.unstubAllGlobals();
    matchMedia(true);
    mockApi({ ...authed, [`GET /projects/${PID}`]: { status: 404, body: { statusCode: 404, code: 'NOT_FOUND', message: 'no' } } });
    renderApp(`/projects/${PID}/members`);
    await waitFor(() => expect(screen.getAllByRole('heading', { name: 'Not found' }).length).toBeGreaterThan(0));
  });

  it('only the Owner sees member management; others see the list read-only', async () => {
    const members = { items: [{ userId: 'u2', email: 'bob@example.test', displayName: 'Bob', roles: ['qa_engineer'], addedAt: '2026-01-01T00:00:00.000Z' }], page: 1, pageSize: 20, total: 1 };
    mockApi({ ...authed, [`GET /projects/${PID}`]: { body: project(['qa_engineer']) }, [`GET /projects/${PID}/members`]: { body: members } });
    renderApp(`/projects/${PID}/members`);
    expect(await screen.findByText('bob@example.test')).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Add member' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove Bob/ })).toBeNull();
  });

  it('the Owner can add a member and sees a server error on the email field', async () => {
    const members = { items: [], page: 1, pageSize: 20, total: 0 };
    mockApi({
      ...authed,
      [`GET /projects/${PID}`]: { body: project(['owner']) },
      [`GET /projects/${PID}/members`]: { body: members },
      [`POST /projects/${PID}/members`]: { status: 404, body: { statusCode: 404, code: 'USER_NOT_FOUND', message: 'No available user with that email' } },
    });
    renderApp(`/projects/${PID}/members`);
    await userEvent.type(await screen.findByLabelText('Email'), 'ghost@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Add member' }));
    expect(await screen.findByText('No available user with that email')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
  });
});
