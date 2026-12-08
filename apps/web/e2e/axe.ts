import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Fails on serious and critical WCAG 2.1 A/AA violations (NFR-USA-001); lesser ones are printed. */
export async function checkA11y(page: Page, label = page.url()) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const summary = (v: (typeof violations)[number]) => `${v.id} (${v.impact}): ${v.help} - ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`;
  const minor = violations.filter((v) => !['serious', 'critical'].includes(v.impact ?? ''));
  if (minor.length) console.warn(`axe, minor findings on ${label}:\n  ${minor.map(summary).join('\n  ')}`);
  expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')).map(summary), `axe on ${label}`).toEqual([]);
}
