import { defineConfig } from '@playwright/test';

// The smoke test drives a running stack (web, API, worker, Postgres, Redis) in replay mode.
// It never needs a provider key. Start the stack first; see docs/ACCEPTANCE_MATRIX.md.
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  timeout: 240_000,
  expect: { timeout: 15_000 },
  retries: process.env['CI'] ? 1 : 0,
  workers: 1,
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:3000',
    // Locally use the installed Chrome; CI installs Chromium with `playwright install`.
    channel: process.env['CI'] ? undefined : 'chrome',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
