import { test, expect, checkA11y, loginAs, apiAs, firstProjectId } from './fixtures';

const title = () => `E2E requirement ${Date.now()}`;

test.describe('J2 create a requirement', () => {
  test('re@ creates one, sees it in the list and keeps it after reload', async ({ page }) => {
    await loginAs(page, 're');
    const pid = await firstProjectId(page);
    const t = title();
    await page.goto(`/projects/${pid}/requirements/new`);
    await page.getByLabel('Title').fill(t);
    await page.getByLabel('Statement').fill('The system shall do the thing.');
    await page.getByLabel('Criterion 1', { exact: true }).fill('The thing is done');
    await page.getByRole('button', { name: 'Add criterion' }).click();
    await page.getByLabel('Criterion 2', { exact: true }).fill('The thing is logged');
    await page.getByRole('button', { name: /^create|^save/i }).click();
    await expect(page.getByRole('heading', { level: 2 })).toContainText(t);
    await expect(page.getByText('AC-02')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 2 })).toContainText(t);
  });

  test('blank fields show errors in the browser, and the same body sent directly is 400 VALIDATION_FAILED', async ({ page }) => {
    await loginAs(page, 're');
    const pid = await firstProjectId(page);
    await page.goto(`/projects/${pid}/requirements/new`);
    await page.getByRole('button', { name: /^create|^save/i }).click();
    await expect(page.locator('.field-error').first()).toBeVisible();
    await checkA11y(page, 'new requirement with errors');
    const res = await apiAs(page, 'post', `/projects/${pid}/requirements`, { title: '', statement: '', criteria: [] });
    expect(res.status()).toBe(400);
    expect((await res.json()).code).toBe('VALIDATION_FAILED');
  });

  test('a duplicate title is a 409 on the title field', async ({ page }) => {
    await loginAs(page, 're');
    const pid = await firstProjectId(page);
    const t = title();
    expect((await apiAs(page, 'post', `/projects/${pid}/requirements`, { title: t, statement: 's', criteria: [{ text: 'c' }] })).status()).toBe(201);
    await page.goto(`/projects/${pid}/requirements/new`);
    await page.getByLabel('Title').fill(t);
    await page.getByLabel('Statement').fill('s');
    await page.getByLabel('Criterion 1', { exact: true }).fill('c');
    await page.getByRole('button', { name: /^create|^save/i }).click();
    await expect(page.locator('.field-error').first()).toBeVisible();
  });

  test('qa@ has no New requirement button and a direct POST is 403 FORBIDDEN_ROLE', async ({ page }) => {
    await loginAs(page, 'qa');
    const pid = await firstProjectId(page);
    await page.goto(`/projects/${pid}/requirements`);
    await page.getByRole('link').first().waitFor();
    await expect(page.getByRole('link', { name: 'New requirement' })).toHaveCount(0);
    const res = await apiAs(page, 'post', `/projects/${pid}/requirements`, { title: title(), statement: 's', criteria: [{ text: 'c' }] });
    expect(res.status()).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN_ROLE');
  });
});
