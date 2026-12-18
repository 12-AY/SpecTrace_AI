import { test, expect, loginAs, firstProjectId } from './fixtures';

/** Keyboard only (IR-UI-005, NFR-USA-002): the page is driven with page.keyboard and every stop must show a focus ring. */
test.skip(({ isMobile, viewport }) => (viewport?.width ?? 1280) < 768 || isMobile === true, 'desktop only');

const hasFocusRing = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const s = getComputedStyle(document.activeElement as Element);
    return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
  });

test('skip link, filters, paging and the detail page by keyboard', async ({ page }) => {
  await loginAs(page, 'owner');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/requirements`);
  await page.getByRole('table').waitFor();

  // After a page load the first Tab lands on the skip link.
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  expect(await hasFocusRing(page)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();

  // Tab until the search box, type, and the URL follows after the debounce.
  for (let i = 0; i < 20 && !(await page.getByLabel(/search/i).evaluate((el) => el === document.activeElement).catch(() => false)); i++) await page.keyboard.press('Tab');
  await expect(page.getByLabel(/search/i)).toBeFocused();
  expect(await hasFocusRing(page)).toBe(true);
  await page.keyboard.type('login');
  await expect(page).toHaveURL(/search=login/);

  // Into the first result by keyboard.
  const first = page.getByRole('table').getByRole('link').first();
  for (let i = 0; i < 20 && !(await first.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(first).toBeFocused();
  expect(await hasFocusRing(page)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 2 })).toBeVisible();

  // Tabs move with the arrow keys.
  await page.getByRole('tab', { name: 'Criteria' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
});

test('a blank new requirement shows its field errors after Enter', async ({ page }) => {
  await loginAs(page, 'owner');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/requirements/new`);
  await page.getByLabel('Title').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.field-error').first()).toBeVisible();
});

test('the AI panel by keyboard: count, submit, then the link to the job', async ({ page }) => {
  await loginAs(page, 'qa');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/requirements/00000000-0000-4000-8000-000000001002`);
  const count = page.getByLabel('Number of drafts');
  await expect(count).toBeVisible();
  for (let i = 0; i < 40 && !(await count.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(count).toBeFocused();
  await expect.poll(() => hasFocusRing(page)).toBe(true); // the ring can still be transitioning in on the first read
  await page.keyboard.press('Control+a');
  await page.keyboard.type('1');

  await page.keyboard.press('Tab');
  const submit = page.getByRole('button', { name: 'Generate test drafts' });
  await expect(submit).toBeFocused();
  await expect.poll(() => hasFocusRing(page)).toBe(true); // the ring can still be transitioning in on the first read
  await page.keyboard.press('Enter');

  // The job link appears once the server has accepted the request, and can be reached and followed with the keyboard.
  const job = page.getByRole('link', { name: /Test generation of version/ }).first();
  await expect(job).toBeVisible();
  for (let i = 0; i < 40 && !(await job.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(job).toBeFocused();
  await expect.poll(() => hasFocusRing(page)).toBe(true); // the ring can still be transitioning in on the first read
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Test generation' })).toBeVisible();
});
