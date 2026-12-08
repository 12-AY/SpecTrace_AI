import { expect, test as base, type Page } from '@playwright/test';
import { checkA11y } from './axe';

export const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'Demo!pass-dev-only-1';
export const PERSONAS = ['owner', 're', 'qa', 'reviewer', 'qarev', 'outsider'] as const;
export type Persona = (typeof PERSONAS)[number];

/** Signs in through the real login form. */
export async function loginAs(page: Page, persona: Persona) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${persona}@spectrace.test`);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: /sign in|log in/i }).click();
  await expect(page).toHaveURL(/\/projects/);
}

/** Calls the API with the page's own cookies, as a browser tool outside the UI would. */
export const apiAs = async (page: Page, method: 'get' | 'post' | 'patch', path: string, data?: unknown) =>
  page.request[method](`/api${path}`, { data, headers: { 'x-requested-with': 'e2e' } });

/** Seeded project A, the one with the demo data (apps/api/src/seed/seed.ts). */
export const firstProjectId = async (_page?: Page): Promise<string> => '00000000-0000-4000-8000-000000000100';

export const test = base;
export { expect, checkA11y };
