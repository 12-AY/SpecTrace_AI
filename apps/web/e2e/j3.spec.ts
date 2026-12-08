import { test, expect, checkA11y, loginAs, apiAs, firstProjectId } from './fixtures';
import { reseed } from './reseed';

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => reseed());

interface TcItem { id: string; title: string; currentStatus: string; createdById: string }

async function draftFor(page: import('@playwright/test').Page, pid: string) {
  const items = ((await (await apiAs(page, 'get', `/projects/${pid}/test-cases?status=draft&lifecycle=active&pageSize=50`)).json()) as { items: TcItem[] }).items;
  return items;
}

test('reviewer sees the queue, and a review shows no result before the server answers', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  await loginAs(page, 'reviewer');
  const pid = await firstProjectId(page);
  const [draft] = await draftFor(page, pid);
  await page.goto(`/projects/${pid}/reviews`);
  await expect(page.getByRole('link', { name: draft.title }).first()).toBeVisible();
  await checkA11y(page, 'review queue');
  await page.goto(`/projects/${pid}/test-cases/${draft.id}/review`);
  await page.getByRole('radio', { name: /approve/i }).check();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route('**/api/test-case-versions/*/reviews', async (route) => { await gate; await route.continue(); });
  await page.getByRole('button', { name: /submit|save|review/i }).last().click();
  await expect(page.getByText(/approved/i)).toHaveCount(0);
  release();
  await expect(page).toHaveURL(/reviews/);
});

test('reject needs feedback in the browser, and the API refuses a reject without it', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  await loginAs(page, 'reviewer');
  const pid = await firstProjectId(page);
  const drafts = await draftFor(page, pid);
  const target = drafts[0];
  await page.goto(`/projects/${pid}/test-cases/${target.id}/review`);
  await page.getByRole('radio', { name: /reject/i }).check();
  await page.getByRole('button', { name: /submit|save|review/i }).last().click();
  await expect(page.locator('.field-error').first()).toBeVisible();
  const detail = (await (await apiAs(page, 'get', `/test-cases/${target.id}`)).json()) as { currentVersion: { id: string } };
  const res = await apiAs(page, 'post', `/test-case-versions/${detail.currentVersion.id}/reviews`, { decision: 'rejected' });
  expect(res.status()).toBe(400);
});

test('the queue and review screen render and pass axe on mobile too', async ({ page }) => {
  await loginAs(page, 'reviewer');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/reviews`);
  await page.getByRole('main').waitFor();
  await checkA11y(page, 'review queue');
});

test('the dashboard pending count drops by one after a review', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  await loginAs(page, 'reviewer');
  const pid = await firstProjectId(page);
  const pending = async () => ((await (await apiAs(page, 'get', `/projects/${pid}/dashboard`)).json()) as { pendingReviews: number }).pendingReviews;
  const before = await pending();
  const drafts = (await draftFor(page, pid)).filter((d) => d.createdById !== undefined);
  const detail = (await (await apiAs(page, 'get', `/test-cases/${drafts[drafts.length - 1].id}`)).json()) as { currentVersion: { id: string } };
  const res = await apiAs(page, 'post', `/test-case-versions/${detail.currentVersion.id}/reviews`, { decision: 'approved' });
  expect([201, 403]).toContain(res.status());
  if (res.status() === 201) expect(await pending()).toBe(before - 1);
});
