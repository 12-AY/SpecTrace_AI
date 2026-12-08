import { test, expect, checkA11y, loginAs, apiAs, firstProjectId } from './fixtures';
import { reseed } from './reseed';

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => reseed());

test('dashboard shows figures and passes axe', async ({ page }) => {
  await loginAs(page, 'owner');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/dashboard`);
  await expect(page.getByText('Uncovered criteria')).toBeVisible();
  await checkA11y(page, 'dashboard');
});

test('flags list and detail pass axe', async ({ page }) => {
  await loginAs(page, 'owner');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/flags`);
  await page.getByRole('main').waitFor();
  await expect(page.getByRole('link', { name: /./ }).first()).toBeVisible();
  await checkA11y(page, 'flags');
  const flags = ((await (await apiAs(page, 'get', `/projects/${pid}/impact-flags?status=open`)).json()) as { items: { id: string }[] }).items;
  await page.goto(`/projects/${pid}/flags/${flags[0].id}`);
  await expect(page.getByText('Changed criteria')).toBeVisible();
  await checkA11y(page, 'flag detail');
});

test('audit and members pass axe', async ({ page }) => {
  await loginAs(page, 'owner');
  const pid = await firstProjectId(page);
  for (const path of ['audit', 'members']) {
    await page.goto(`/projects/${pid}/${path}`);
    await page.getByRole('main').waitFor();
    await checkA11y(page, path);
  }
});

test('reviewer resolves a flag as still valid and it leaves the Open tab', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  await loginAs(page, 'reviewer');
  const pid = await firstProjectId(page);
  const open = async () => ((await (await apiAs(page, 'get', `/projects/${pid}/impact-flags?status=open`)).json()) as { total: number; items: { id: string }[] });
  const before = await open();
  await page.goto(`/projects/${pid}/flags/${before.items[0].id}`);
  await page.getByRole('radio', { name: /still valid/i }).check();
  await page.getByRole('button', { name: 'Resolve' }).click();
  await expect(page.getByRole('status')).toContainText('Resolved');
  expect((await open()).total).toBe(before.total - 1);
});

test('re@ archives and restores a requirement', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'mutations run on desktop');
  await loginAs(page, 're');
  const pid = await firstProjectId(page);
  const created = (await (await apiAs(page, 'post', `/projects/${pid}/requirements`, { title: `Archive me ${Date.now()}`, statement: 's', criteria: [{ text: 'c' }] })).json()) as { id: string };
  page.on('dialog', (d) => void d.accept());
  await page.goto(`/projects/${pid}/requirements/${created.id}`);
  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible();
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('button', { name: 'Archive' })).toBeVisible();
});
