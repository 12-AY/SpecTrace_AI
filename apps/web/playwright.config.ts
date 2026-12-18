import { defineConfig } from '@playwright/test';

/**
 * The API must already be running on :3000 against a migrated, empty E2E database (see docs/P1_EVIDENCE.md and the `e2e` CI job).
 * The web app is built and served by `vite preview`, which proxies /api to :3000, so every request is same-origin.
 */
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: './e2e/global-setup.ts',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { browserName: 'chromium', viewport: { width: 375, height: 812 } } },
    // Other engines are opt-in (PW_ALL_BROWSERS=1) so the default and CI runs stay Chromium-only.
    // Needs: npx playwright install firefox webkit
    ...(process.env.PW_ALL_BROWSERS
      ? [
          // Headless Firefox in CI has no GPU: the sign-in logo's WebGL context fails ("Failed to create WebGL context") and the content
          // process then crashed during the first axe scan. Switching WebGL off makes the logo fall back at once (OPEN_DEFECTS D-05).
          { name: 'firefox', use: { browserName: 'firefox' as const, viewport: { width: 1280, height: 800 }, launchOptions: { firefoxUserPrefs: { 'webgl.disabled': true } } } },
          { name: 'webkit', use: { browserName: 'webkit' as const, viewport: { width: 1280, height: 800 } } },
        ]
      : []),
  ],
  webServer: { command: 'npm run build && npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: !process.env.CI, timeout: 180_000 },
});
