import type { Page } from '@playwright/test';
import { test, expect, checkA11y, loginAs, apiAs, firstProjectId } from './fixtures';
import { reseed } from './reseed';

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => reseed());

/** Seeded requirement 3 has no AI jobs yet (apps/api/src/seed/seed.ts). */
const REQUIREMENT = '00000000-0000-4000-8000-000000001003';

test('qa@ runs an analysis and generates drafts, and the pages pass axe', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  await loginAs(page, 'qa');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/requirements/${REQUIREMENT}`);

  await page.getByRole('button', { name: /Analyse version/ }).click();
  await expect(page.getByText('Analysis of version')).toBeVisible();
  await expect(page.getByText('completed', { exact: true })).toBeVisible({ timeout: 15_000 });

  await page.getByLabel('Number of drafts').fill('2');
  await page.getByRole('button', { name: 'Generate test drafts' }).click();
  await expect(page.getByRole('list', { name: 'Generated drafts' }).getByRole('link')).toHaveCount(2, { timeout: 15_000 });
  await checkA11y(page, 'requirement with AI results');

  await page.getByRole('link', { name: /Test generation of version/ }).click();
  await expect(page.getByText('mock-1 (mock)')).toBeVisible();
  await checkA11y(page, 'AI job');
});

test('the AI jobs list and the sign-in page pass axe', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await checkA11y(page, 'sign in');
  await loginAs(page, 'owner');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/ai-jobs`);
  await expect(page.getByRole('heading', { name: 'AI jobs' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Test generation' }).first()).toBeVisible();
  await checkA11y(page, 'AI jobs');
});

// ---------------------------------------------------------------------------------------------------------------------
// P2-5b: the AI journeys. They rely on the mock provider (LLM_PROVIDER=mock, the default) with LLM_MOCK_DELAY_MS=1500 set
// on the API, so a job is visibly queued or processing for a moment (see the e2e job in .github/workflows/ci.yml).
// ---------------------------------------------------------------------------------------------------------------------

const unique = (label: string) => `${label} ${Date.now()}`;
const FINISHED = /completed|failed/;

/** Creates an active-enough requirement through the API as re@ and returns its id and project. */
async function createRequirement(page: Page, title: string, statement: string) {
  const pid = await firstProjectId(page);
  const res = await apiAs(page, 'post', `/projects/${pid}/requirements`, {
    title,
    statement,
    criteria: [{ text: 'The response is fast' }, { text: 'Five failed attempts lock the account' }],
  });
  expect(res.status()).toBe(201);
  const body = (await res.json()) as { id: string };
  return { pid, id: body.id };
}

test('a generation request shows a running job, then drafts that appear in the review queue', async ({ page, browser }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  await loginAs(page, 'qa');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/requirements/00000000-0000-4000-8000-000000001004`);

  await page.getByLabel('Number of drafts').fill('2');
  await page.getByRole('button', { name: 'Generate test drafts' }).click();
  const state = page.getByRole('status').filter({ hasText: /queued|processing|completed/ }).first();
  await expect(state).toBeVisible();
  await expect(page.getByRole('list', { name: 'Generated drafts' }).getByRole('link')).toHaveCount(2, { timeout: 20_000 });

  const draftTitle = await page.getByRole('list', { name: 'Generated drafts' }).getByRole('link').first().innerText();

  const other = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport ?? undefined });
  try {
    const reviewerPage = await other.newPage();
    await loginAs(reviewerPage, 'reviewer');
    await reviewerPage.goto(`/projects/${pid}/reviews`);
    await expect(reviewerPage.getByRole('link', { name: draftTitle }).first()).toBeVisible();
  } finally {
    await other.close();
  }
});

test('polling stops at a terminal state: no ai-jobs request for 6 s after completion', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  await loginAs(page, 'qa');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/requirements/00000000-0000-4000-8000-000000001005`);
  await page.getByRole('button', { name: /Analyse version/ }).click();
  await expect(page.getByText(FINISHED).first()).toBeVisible({ timeout: 20_000 });

  // Let the final refetches after completion settle, then count requests for the job endpoint.
  await page.waitForTimeout(1500);
  const seen: string[] = [];
  page.on('request', (r) => {
    if (/\/api\/ai-jobs\/[0-9a-f-]{36}$/.test(new URL(r.url()).pathname)) seen.push(r.url());
  });
  await page.waitForTimeout(6000);
  expect(seen).toEqual([]);
});

test('an analysis renders its findings as text, including a hostile payload', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  await loginAs(page, 're');
  const { pid, id } = await createRequirement(page, unique('E2E html'), 'Shows a value. [[mock:html]]');
  let dialogs = 0;
  page.on('dialog', async (d) => {
    dialogs += 1;
    await d.dismiss();
  });
  await page.goto(`/projects/${pid}/requirements/${id}`);
  // re@ may analyse; qa@ may generate (PERM rows 38 and 39).
  await page.getByRole('button', { name: /Analyse version/ }).click();
  const findings = page.getByRole('list', { name: 'Findings' });
  await expect(findings).toBeVisible({ timeout: 20_000 });
  await expect(findings).toContainText('<img src=x onerror=alert(1)>');
  await expect(findings.locator('img, script')).toHaveCount(0);
  expect(dialogs).toBe(0);
});

test('a failed job shows its fixed message on the job page and in the dashboard failed list', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  test.setTimeout(90_000);
  await loginAs(page, 're');
  const title = unique('E2E failing');
  const { pid, id } = await createRequirement(page, title, 'Always fails. [[mock:error-500]]');
  await page.goto(`/projects/${pid}/requirements/${id}`);
  await page.getByRole('button', { name: /Analyse version/ }).click();
  // Three attempts with 2 s and 4 s backoff between them, plus the mock delay.
  await expect(page.getByText('failed', { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole('link', { name: /Analysis of version/ }).click();
  await expect(page.getByText('The AI provider returned an error.')).toBeVisible();
  await expect(page.getByText('PROVIDER_ERROR')).toBeVisible();
  await expect(page.getByText('3 of 3')).toBeVisible();

  await page.goto(`/projects/${pid}/dashboard`);
  await expect(page.getByRole('list', { name: 'Latest failed jobs' }).getByRole('link', { name: title })).toBeVisible();
});

test('AI controls are hidden for the Reviewer, and a direct request is refused', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  await loginAs(page, 'reviewer');
  const pid = await firstProjectId(page);
  const requirement = '00000000-0000-4000-8000-000000001006';
  await page.goto(`/projects/${pid}/requirements/${requirement}`);
  await expect(page.getByRole('heading', { level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'AI assistant' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Analyse version/ })).toHaveCount(0);
  const detail = (await (await apiAs(page, 'get', `/requirements/${requirement}`)).json()) as { currentVersion: { id: string } };
  const res = await apiAs(page, 'post', `/requirement-versions/${detail.currentVersion.id}/analysis-jobs`, {});
  expect(res.status()).toBe(403);
});

test('the requester cannot review their own AI draft; another reviewer approves it', async ({ page, browser }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  await loginAs(page, 'qarev');
  const pid = await firstProjectId(page);
  const list = (await (await apiAs(page, 'get', `/projects/${pid}/test-cases?search=${encodeURIComponent('AI draft 1')}&status=draft&lifecycle=active`)).json()) as { items: { id: string; title: string }[] };
  const draft = list.items[0];
  expect(draft.title).toContain('AI draft 1');
  await page.goto(`/projects/${pid}/test-cases/${draft.id}/review`);
  await expect(page.getByText('You wrote this version. A different reviewer has to decide on it.')).toBeVisible();
  const detail = (await (await apiAs(page, 'get', `/test-cases/${draft.id}`)).json()) as { currentVersion: { id: string } };
  const refused = await apiAs(page, 'post', `/test-case-versions/${detail.currentVersion.id}/reviews`, { decision: 'approved' });
  expect(refused.status()).toBe(403);
  expect((await refused.json()).code).toBe('SELF_REVIEW');

  // A second person, in a separate browser context.
  const other = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport ?? undefined });
  const reviewerPage = await other.newPage();
  try {
    await loginAs(reviewerPage, 'reviewer');
    await reviewerPage.goto(`/projects/${pid}/test-cases/${draft.id}/review`);
    await reviewerPage.getByRole('radio', { name: /approve/i }).check();
    await reviewerPage.getByRole('button', { name: /submit|save|review/i }).last().click();
    await expect(reviewerPage).toHaveURL(/reviews/);
    await expect(reviewerPage.getByText(/Approved/)).toBeVisible();
  } finally {
    await other.close();
  }
});

test('the requirement panel and the job page pass axe at both widths', async ({ page }) => {
  await loginAs(page, 'qa');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/requirements/00000000-0000-4000-8000-000000001002`);
  await expect(page.getByRole('heading', { name: 'AI assistant' })).toBeVisible();
  await checkA11y(page, 'requirement detail with the AI panel');
  const jobs = (await (await apiAs(page, 'get', `/projects/${pid}/ai-jobs?pageSize=1&status=completed`)).json()) as { items: { id: string }[] };
  await page.goto(`/projects/${pid}/ai-jobs/${jobs.items[0].id}`);
  await expect(page.getByRole('heading', { level: 2 })).toBeVisible();
  await checkA11y(page, 'AI job page');
});
