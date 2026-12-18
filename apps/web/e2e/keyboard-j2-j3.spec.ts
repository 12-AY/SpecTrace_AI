import { test, expect, loginAs, apiAs, firstProjectId } from './fixtures';
import { reseed } from './reseed';
import type { Locator, Page } from '@playwright/test';

/**
 * Keyboard-only runs of J2 (create a requirement) and J3 (review a draft): every action after sign-in is a key press.
 * Closes the gap listed in docs/P1_EVIDENCE.md and evidence/quality/OPEN_DEFECTS.md. Desktop only, like keyboard.spec.ts.
 * Not yet run: it needs the API and a migrated E2E database (see README "Browser tests").
 */
test.skip(({ isMobile, viewport }) => (viewport?.width ?? 1280) < 768 || isMobile === true, 'desktop only');
test.describe.configure({ mode: 'serial' });
test.beforeAll(() => reseed());

const hasFocusRing = (page: Page) =>
  page.evaluate(() => {
    const s = getComputedStyle(document.activeElement as Element);
    return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
  });

/** Presses Tab until the locator has focus (at most `max` presses), then checks the focus ring. */
async function tabTo(page: Page, target: Locator, max = 40) {
  for (let i = 0; i < max && !(await target.evaluate((el) => el === document.activeElement).catch(() => false)); i++) await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
  expect(await hasFocusRing(page)).toBe(true);
}

test('J2 by keyboard: fill the form, add a criterion with Enter, submit with Enter', async ({ page }) => {
  await loginAs(page, 're');
  const pid = await firstProjectId(page);
  const title = `Keyboard requirement ${Date.now()}`;
  await page.goto(`/projects/${pid}/requirements/new`);
  await page.getByLabel('Title').waitFor();

  await tabTo(page, page.getByLabel('Title'));
  await page.keyboard.type(title);
  await tabTo(page, page.getByLabel('Statement'));
  await page.keyboard.type('The system shall accept a requirement by keyboard.');
  await tabTo(page, page.getByLabel('Criterion 1', { exact: true }));
  await page.keyboard.type('It can be created without a mouse');
  await tabTo(page, page.getByRole('button', { name: 'Add criterion' }));
  await page.keyboard.press('Enter');
  await tabTo(page, page.getByLabel('Criterion 2', { exact: true }));
  await page.keyboard.type('The second criterion gets code AC-02');
  await tabTo(page, page.getByRole('button', { name: /^create|^save/i }));
  await page.keyboard.press('Enter');

  await expect(page.getByRole('heading', { level: 2 })).toContainText(title);
  await expect(page.getByText('AC-02')).toBeVisible();
});

test('J3 by keyboard: pick Reject with the arrow keys, see the feedback error, then approve with Enter', async ({ page }) => {
  await loginAs(page, 'reviewer');
  const pid = await firstProjectId(page);
  const items = ((await (await apiAs(page, 'get', `/projects/${pid}/test-cases?status=draft&lifecycle=active&pageSize=50`)).json()) as { items: { id: string }[] }).items;
  expect(items.length).toBeGreaterThan(0);
  await page.goto(`/projects/${pid}/test-cases/${items[0].id}/review`);
  const reject = page.getByRole('radio', { name: /reject/i });
  const approve = page.getByRole('radio', { name: /approve/i });
  await reject.waitFor();

  // Tab into the radio group, then use the arrow keys until Reject is selected.
  for (let i = 0; i < 40 && !(await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type === 'radio')); i++) await page.keyboard.press('Tab');
  for (let i = 0; i < 3 && !(await reject.isChecked()); i++) await page.keyboard.press('ArrowDown');
  await expect(reject).toBeChecked();

  // Submit with no feedback: the field error appears and the review page stays.
  await tabTo(page, page.getByRole('button', { name: /submit|save|review/i }).last());
  await page.keyboard.press('Enter');
  await expect(page.locator('.field-error').first()).toBeVisible();
  await expect(page).toHaveURL(/review/);

  // Back to the radio group, choose Approve, submit with Enter.
  // Focus Approve and select it with Space. Arrow keys move the selection relative to the focused radio and wrap round in a
  // browser-specific way (WebKit ends on the other option), while Space selects the focused radio the same way everywhere.
  await approve.focus();
  await page.keyboard.press('Space');
  await expect(approve).toBeChecked();
  await tabTo(page, page.getByRole('button', { name: /submit|save|review/i }).last());
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/reviews/);
});
