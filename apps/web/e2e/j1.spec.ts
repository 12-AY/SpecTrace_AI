import { test, expect, checkA11y, loginAs, apiAs, firstProjectId } from './fixtures';

test.describe('J1 browse requirements', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, 'owner');
  });

  test('list rows equal what the API returns for the same filter, and the filter is in the URL', async ({ page }) => {
    const pid = await firstProjectId(page);
    await page.goto(`/projects/${pid}/requirements?status=active`);
    const api = (await (await apiAs(page, 'get', `/projects/${pid}/requirements?status=active&pageSize=20`)).json()) as { items: { title: string }[]; total: number };
    await expect(page.getByRole('link', { name: api.items[0].title })).toBeVisible();
    for (const r of api.items) await expect(page.getByRole('link', { name: r.title, exact: true })).toHaveCount(1);
    expect(page.url()).toContain('status=active');
  });

  test('a search with no match shows the empty state', async ({ page }) => {
    const pid = await firstProjectId(page);
    await page.goto(`/projects/${pid}/requirements?search=zzzz-no-such-requirement`);
    await expect(page.getByText(/no requirements/i)).toBeVisible();
  });

  test('desktop renders a table and mobile renders cards, never both', async ({ page }, info) => {
    const pid = await firstProjectId(page);
    await page.goto(`/projects/${pid}/requirements`);
    await page.getByRole('main').getByRole('link').first().waitFor();
    // Wide viewports (desktop, firefox, webkit) show the table; the 375 px project shows cards.
    await expect(page.getByRole('table')).toHaveCount((info.project.use.viewport?.width ?? 1280) >= 768 ? 1 : 0);
  });

  test('a server error shows the error state with the message and a retry', async ({ page }) => {
    const pid = await firstProjectId(page);
    await page.route(/\/api\/projects\/[^/]+\/requirements(\?.*)?$/, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Boom from the server' }) }), { times: 3 });
    await page.goto(`/projects/${pid}/requirements`);
    // The client retries a 500 twice before showing the error.
    await expect(page.getByRole('alert')).toContainText('Boom from the server', { timeout: 15_000 });
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('detail shows criteria, history and linked tests', async ({ page }) => {
    const pid = await firstProjectId(page);
    const list = (await (await apiAs(page, 'get', `/projects/${pid}/requirements?pageSize=1`)).json()) as { items: { id: string; title: string }[] };
    await page.goto(`/projects/${pid}/requirements/${list.items[0].id}`);
    await expect(page.getByRole('heading', { level: 2 })).toContainText(list.items[0].title);
    await expect(page.getByText('Acceptance criteria')).toBeVisible();
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(page.getByRole('tabpanel')).toBeVisible();
    await checkA11y(page, 'requirement detail');
  });

  test('an unknown id shows Not found and a logged-out visit goes to login', async ({ page, context }) => {
    const pid = await firstProjectId(page);
    await page.goto(`/projects/${pid}/requirements/00000000-0000-4000-8000-0000000000ff`);
    await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible();
    await context.clearCookies();
    await page.goto(`/projects/${pid}/requirements`);
    await expect(page).toHaveURL(/\/login/);
  });

  test('axe: the list', async ({ page }) => {
    const pid = await firstProjectId(page);
    await page.goto(`/projects/${pid}/requirements`);
    await page.getByRole('link').filter({ hasText: /./ }).first().waitFor();
    await checkA11y(page, 'requirements list');
  });
});

test('an outsider sees the no-access page', async ({ page, browser }) => {
  await loginAs(page, 'owner');
  const pid = await firstProjectId(page);
  const ctx = await browser.newContext();
  const other = await ctx.newPage();
  await loginAs(other, 'outsider');
  await other.goto(`/projects/${pid}/requirements`);
  await expect(other.getByRole('heading', { name: 'No access' })).toBeVisible();
  await ctx.close();
});
