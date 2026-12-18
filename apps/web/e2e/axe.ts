import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Fails on serious and critical WCAG 2.1 A/AA violations (NFR-USA-001); lesser ones are printed. */
export async function checkA11y(page: Page, label = page.url()) {
  // Scan a settled page: let running animations (the result lists slide in) finish first. In CI, Firefox crashed inside axe
  // when the scan ran while they were still moving, and a half-faded element would also give a wrong contrast reading.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))).then(() => undefined));
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const summary = (v: (typeof violations)[number]) => `${v.id} (${v.impact}): ${v.help} - ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`;
  const minor = violations.filter((v) => !['serious', 'critical'].includes(v.impact ?? ''));
  if (minor.length) console.warn(`axe, minor findings on ${label}:\n  ${minor.map(summary).join('\n  ')}`);
  expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')).map(summary), `axe on ${label}`).toEqual([]);
}
