import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, loginAs, firstProjectId } from './fixtures';
import { reseed } from './reseed';

/**
 * Diagnostic probe for the Firefox crash inside axe on the requirement page with AI results (OPEN_DEFECTS D-05).
 * Runs only when FF_PROBE=1 (the on-demand `firefox-probe` CI job). It never fails the job: it prints what each scan variant did.
 */
test.skip(!process.env.FF_PROBE, 'diagnostic, on demand');
test.describe.configure({ mode: 'serial' });

const REQUIREMENT = '00000000-0000-4000-8000-000000001003';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function attempt(page: Page, name: string, scan: (b: AxeBuilder) => AxeBuilder) {
  const t0 = Date.now();
  try {
    const { violations } = await scan(new AxeBuilder({ page }).withTags(TAGS)).analyze();
    console.log(`PROBE ${name}: ok in ${Date.now() - t0} ms, ${violations.length} violation groups, serious or critical ${violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')).length}`);
    return true;
  } catch (e) {
    console.log(`PROBE ${name}: FAILED in ${Date.now() - t0} ms: ${String(e).split('\n')[0]}`);
    return false;
  }
}

test('probe', async ({ page }) => {
  test.setTimeout(240_000);
  reseed();
  page.on('crash', () => console.log('PROBE page crash event'));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`PROBE console ${m.type()}: ${m.text().slice(0, 160)}`));
  await loginAs(page, 'qa');
  const pid = await firstProjectId(page);
  await page.goto(`/projects/${pid}/requirements/${REQUIREMENT}`);
  await page.getByRole('button', { name: /Analyse version/ }).click();
  await expect(page.getByText('completed', { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Number of drafts').fill('2');
  await page.getByRole('button', { name: 'Generate test drafts' }).click();
  await expect(page.getByRole('list', { name: 'Generated drafts' }).getByRole('link')).toHaveCount(2, { timeout: 20_000 });
  await page.waitForTimeout(4000);
  console.log(`PROBE page has ${await page.evaluate(() => document.getElementsByTagName('*').length)} elements, ${await page.evaluate(() => document.getAnimations().length)} running animations`);

  const fresh = async () => {
    await page.reload();
    await expect(page.getByRole('list', { name: 'Generated drafts' }).getByRole('link')).toHaveCount(2, { timeout: 20_000 });
  };
  const variants: [string, (b: AxeBuilder) => AxeBuilder][] = [
    ['all rules, settled page', (b) => b],
    ['color-contrast off', (b) => b.disableRules(['color-contrast'])],
    ['only color-contrast', (b) => b.withRules(['color-contrast'])],
    ['only the main region', (b) => b.include('#main')],
    ['only the AI panel', (b) => b.include('.ai-panel')],
  ];
  for (const [name, scan] of variants) {
    if (page.isClosed()) break;
    const ok = await attempt(page, name, scan);
    if (!ok) {
      try {
        await fresh();
      } catch (e) {
        console.log(`PROBE could not reload after the crash: ${String(e).split('\n')[0]}`);
        break;
      }
    }
  }
  // A scan of the same page right after a fresh load.
  if (!page.isClosed()) {
    await fresh();
    await attempt(page, 'all rules, right after a reload', (b) => b);
  }
});
