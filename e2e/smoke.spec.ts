// Task 6.1 browser smoke, in replay mode: a guest looks around, signs in with an email code,
// an admin starts the labelled liquidity-drain simulation, the alert arrives, and its event
// page shows the evidence and says it is a simulation.
//
// Needs: web on E2E_BASE_URL, API and worker running with DATA_MODE=replay, and an address in
// ADMIN_EMAILS given as E2E_EMAIL. The API writes the sign-in code to a git-ignored outbox file
// when no mail key is set; E2E_OUTBOX can point to it.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const EMAIL = process.env['E2E_EMAIL'];
const SCENARIO = 'liquidity-drain-demo';

const outboxCandidates = () => [
  process.env['E2E_OUTBOX'],
  resolve('apps/api/.local-outbox/last-email.txt'),
  resolve('.local-outbox/last-email.txt'),
];

/** The newest sign-in code in the outbox, read without printing it. */
function latestCode(since: number): string | null {
  const files = outboxCandidates()
    .filter((path): path is string => path !== undefined && existsSync(path))
    .filter((path) => statSync(path).mtimeMs >= since)
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  const first = files[0];
  if (!first) return null;
  return /\b(\d{6})\b/.exec(readFileSync(first, 'utf8'))?.[1] ?? null;
}

async function signInWithEmail(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  const requested = Date.now() - 2_000;
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();

  const holder: { code: string | null } = { code: null };
  await expect
    .poll(() => (holder.code = latestCode(requested)), { message: 'sign-in code in the outbox' })
    .not.toBeNull();
  await page.getByLabel('6-digit code').fill(holder.code ?? '');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'Watchlist' }).first()).toBeVisible();
}

async function stopRuns(request: APIRequestContext, origin: string) {
  const runs = (await (await request.get('/api/v1/admin/replay/runs')).json()) as {
    runs: { id: string; status: string }[];
  };
  for (const run of runs.runs.filter((r) => r.status === 'RUNNING' || r.status === 'STARTING')) {
    await request.post(`/api/v1/admin/replay/${run.id}/stop`, { headers: { Origin: origin } });
  }
  await expect
    .poll(async () => {
      const again = (await (await request.get('/api/v1/admin/replay/runs')).json()) as {
        runs: { status: string }[];
      };
      return again.runs.some((r) => r.status === 'RUNNING' || r.status === 'STARTING');
    })
    .toBe(false);
}

test.describe('replay-mode smoke', () => {
  test.skip(!EMAIL, 'set E2E_EMAIL to an address listed in ADMIN_EMAILS');

  test('guest, sign in, simulated drain alert, event page', async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? 'http://localhost:3000').origin;

    // A guest sees the landing page and gets a plain message for a bad address.
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Understand the risk');
    await page.getByPlaceholder('Paste a Solana token address').fill('not an address');
    await page.getByRole('button', { name: 'Check token' }).click();
    await expect(page.getByText('That is not a Solana token address')).toBeVisible();

    // Signed-in pages send a guest to sign in.
    await page.goto('/watchlist');
    await expect(page).toHaveURL(/\/login\?next=/);

    await signInWithEmail(page, EMAIL ?? '');

    // An admin starts the simulation; its alert goes to this account. Events left by earlier
    // runs are ignored: only a new one counts.
    await stopRuns(page.request, origin);
    const before = new Set(
      (
        (await (await page.request.get('/api/v1/notifications')).json()) as {
          data: { event: { id: string } }[];
        }
      ).data.map((n) => n.event.id),
    );
    const started = await page.request.post(`/api/v1/admin/replay/${SCENARIO}/start`, {
      data: { speed: 20 },
      headers: { Origin: origin },
    });
    expect(started.status()).toBe(201);

    try {
      // The drop is 16 simulated minutes in, so about 48 s at speed 20, then a confirmation fetch.
      let eventId = '';
      await expect
        .poll(
          async () => {
            const body = (await (await page.request.get('/api/v1/notifications')).json()) as {
              data: { event: { id: string; mint: string; severity: string } }[];
            };
            const hit = body.data.find(
              (n) =>
                !before.has(n.event.id) &&
                n.event.mint.startsWith('SIM-') &&
                n.event.severity === 'critical',
            );
            eventId = hit?.event.id ?? '';
            return eventId;
          },
          { message: 'critical simulated alert', timeout: 150_000, intervals: [3_000] },
        )
        .not.toBe('');
      // It is listed, labelled as a simulation.
      await page.goto('/alerts');
      await expect(page.getByText('Simulation').first()).toBeVisible();

      // The event page shows the evidence and the simulation label.
      await page.goto(`/alerts/events/${eventId}`);
      await expect(page.getByText('Simulation').first()).toBeVisible();
      await expect(page.getByRole('heading', { name: 'What we saw' })).toBeVisible();

      // The simulated token is on the watchlist, labelled.
      await page.goto('/watchlist');
      await expect(page.getByText('Simulation').first()).toBeVisible();
    } finally {
      await stopRuns(page.request, origin);
    }
  });
});
