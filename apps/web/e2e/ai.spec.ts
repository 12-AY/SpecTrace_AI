import { test, expect, checkA11y, loginAs, firstProjectId } from './fixtures';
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
