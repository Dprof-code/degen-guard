import { USER_LIMITS } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { memoryAlertStore } from '../alerts/memory.js';
import { buildApp } from '../app.js';
import { memoryAuthStore, memoryKeyValue } from '../auth/memory.js';
import { memoryPositionStore } from '../positions/memory.js';
import { fakeSystem } from '../test-support.js';

const ORIGIN = 'http://localhost:3000';
const MINT = 'So11111111111111111111111111111111111111112';
const UNKNOWN = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

async function setup() {
  const positions = memoryPositionStore();
  const alerts = memoryAlertStore();
  const sent: { text: string }[] = [];
  const sizes: { mint: string; sizeUsd: string }[] = [];
  const token = positions.knowToken(MINT);
  alerts.knowToken(MINT);
  positions.setPrice(MINT, '0.5');
  const app = await buildApp({
    logger: false,
    isProduction: false,
    system: fakeSystem(),
    auth: {
      store: memoryAuthStore().store,
      kv: memoryKeyValue(),
      mail: (email) => {
        sent.push(email);
        return Promise.resolve();
      },
      now: () => new Date('2026-12-09T12:00:00Z'),
      isProduction: false,
      adminEmails: [],
      appUrl: ORIGIN,
    },
    positions: {
      store: positions.store,
      enqueueAnalysis: () => Promise.resolve(),
      readRedis: () => Promise.resolve(null),
      analyzeAtSize: (mint, sizeUsd) => {
        sizes.push({ mint, sizeUsd });
        return Promise.resolve();
      },
      waitMs: 40,
      pollMs: 10,
    },
    alerts: { store: alerts.store },
  });
  const request = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    cookie?: string,
    payload?: object,
  ) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      ...(payload ? { payload } : {}),
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
    });
  const signIn = async (email: string) => {
    await request('POST', '/auth/email/start', undefined, { email });
    const code = /code is (\d{6})/.exec(sent.at(-1)?.text ?? '')?.[1] ?? '';
    const response = await request('POST', '/auth/email/verify', undefined, { email, code });
    return `dg_session=${String(response.cookies[0]?.value)}`;
  };
  const code = (response: { json: () => unknown }) =>
    (response.json() as { error: { code: string } }).error.code;
  return { app, request, signIn, sizes, alerts, token, code };
}

type Position = {
  id: string;
  quantity: string;
  entryPriceUsd: string | null;
  valueUsd: string | null;
  pnl: { usd: string; pct: number } | null;
  exitSizeUsd: string | null;
};

describe('positions', () => {
  it('needs a session', async () => {
    const { app, request } = await setup();
    expect((await request('GET', '/positions')).statusCode).toBe(401);
    expect(
      (await request('POST', '/positions', undefined, { mint: MINT, quantity: '1' })).statusCode,
    ).toBe(401);
    await app.close();
  });

  it('adds a position with an entry price and shows its value and profit', async () => {
    const { app, request, signIn, sizes } = await setup();
    const cookie = await signIn('a@example.com');
    const created = await request('POST', '/positions', cookie, {
      mint: MINT,
      quantity: '1000',
      entryPriceUsd: '0.25',
      note: 'first buy',
    });
    expect(created.statusCode).toBe(201);
    const body = created.json<Position>();
    expect(body).toMatchObject({ valueUsd: '500.00', exitSizeUsd: '500.00' });
    expect(body.pnl).toEqual({ usd: '250.00', pct: 100 });
    // The analysis for the position's own size is requested so exitability uses it.
    expect(sizes).toEqual([{ mint: MINT, sizeUsd: '500.00' }]);

    const list = await request('GET', '/positions', cookie);
    expect(list.json<{ data: Position[] }>().data).toHaveLength(1);
    await app.close();
  });

  it('shows no profit or loss without an entry price, and never zero', async () => {
    const { app, request, signIn } = await setup();
    const cookie = await signIn('a@example.com');
    const created = await request('POST', '/positions', cookie, { mint: MINT, quantity: '1000' });
    const body = created.json<Position>();
    expect(body.entryPriceUsd).toBeNull();
    expect(body.pnl).toBeNull();
    expect(body.valueUsd).toBe('500.00');
    await app.close();
  });

  it('shows a loss as negative', async () => {
    const { app, request, signIn } = await setup();
    const cookie = await signIn('a@example.com');
    const created = await request('POST', '/positions', cookie, {
      mint: MINT,
      quantity: '1000',
      entryPriceUsd: '1',
    });
    expect(created.json<Position>().pnl).toEqual({ usd: '-500.00', pct: -50 });
    await app.close();
  });

  it('refuses bad input', async () => {
    const { app, request, signIn, code } = await setup();
    const cookie = await signIn('a@example.com');
    const zero = await request('POST', '/positions', cookie, { mint: MINT, quantity: '0' });
    expect(zero.statusCode).toBe(422);
    const bad = await request('POST', '/positions', cookie, { mint: 'nope', quantity: '1' });
    expect(code(bad)).toBe('ERR_INVALID_MINT');
    await app.close();
  });

  it('says so when the token cannot be analyzed', async () => {
    const { app, request, signIn, code } = await setup();
    const cookie = await signIn('a@example.com');
    const response = await request('POST', '/positions', cookie, { mint: UNKNOWN, quantity: '1' });
    expect(code(response)).toBe('ERR_PROVIDER_UNAVAILABLE');
    await app.close();
  });

  it('limits how many positions a user can hold', async () => {
    const { app, request, signIn, code } = await setup();
    const cookie = await signIn('a@example.com');
    for (let i = 0; i < USER_LIMITS.positions; i += 1) {
      const ok = await request('POST', '/positions', cookie, { mint: MINT, quantity: '1' });
      expect(ok.statusCode).toBe(201);
    }
    const over = await request('POST', '/positions', cookie, { mint: MINT, quantity: '1' });
    expect(code(over)).toBe('ERR_LIMIT_REACHED');
    await app.close();
  });

  it('updates a position, clears the entry price, and re-requests the size', async () => {
    const { app, request, signIn, sizes } = await setup();
    const cookie = await signIn('a@example.com');
    const { id } = (
      await request('POST', '/positions', cookie, {
        mint: MINT,
        quantity: '1000',
        entryPriceUsd: '0.25',
      })
    ).json<Position>();
    const patched = await request('PATCH', `/positions/${id}`, cookie, {
      quantity: '2000',
      entryPriceUsd: null,
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json<Position>()).toMatchObject({
      valueUsd: '1000.00',
      pnl: null,
      entryPriceUsd: null,
    });
    expect(sizes.at(-1)).toEqual({ mint: MINT, sizeUsd: '1000.00' });
    expect((await request('PATCH', `/positions/${id}`, cookie, {})).statusCode).toBe(422);
    await app.close();
  });

  it('closes a position, and it then disappears', async () => {
    const { app, request, signIn } = await setup();
    const cookie = await signIn('a@example.com');
    const { id } = (
      await request('POST', '/positions', cookie, { mint: MINT, quantity: '1' })
    ).json<Position>();
    expect((await request('DELETE', `/positions/${id}`, cookie)).statusCode).toBe(204);
    expect((await request('DELETE', `/positions/${id}`, cookie)).statusCode).toBe(404);
    expect((await request('PATCH', `/positions/${id}`, cookie, { note: 'x' })).statusCode).toBe(
      404,
    );
    expect((await request('GET', '/positions', cookie)).json<{ data: unknown[] }>().data).toEqual(
      [],
    );
    await app.close();
  });

  it("treats another user's position as not found", async () => {
    const { app, request, signIn } = await setup();
    const alice = await signIn('a@example.com');
    const bob = await signIn('b@example.com');
    const { id } = (
      await request('POST', '/positions', alice, { mint: MINT, quantity: '1' })
    ).json<Position>();
    expect((await request('GET', `/positions/${id}`, bob)).statusCode).toBe(404);
    expect((await request('PATCH', `/positions/${id}`, bob, { note: 'x' })).statusCode).toBe(404);
    expect((await request('DELETE', `/positions/${id}`, bob)).statusCode).toBe(404);
    expect((await request('GET', '/positions', bob)).json<{ data: unknown[] }>().data).toEqual([]);
    await app.close();
  });
});

describe('target and stop alerts from a position', () => {
  it('links the alert to the position, and refuses other types and other positions', async () => {
    const { app, request, signIn, alerts, code } = await setup();
    const cookie = await signIn('a@example.com');
    const me = (await request('GET', '/me', cookie)).json<{ user: { id: string } }>().user.id;
    const positionId = alerts.seedPosition(me, alerts.knowToken(MINT).id);

    const made = await request('POST', '/alerts', cookie, {
      mint: MINT,
      type: 'TARGET_HIT',
      params: { priceUsd: '1' },
      positionId,
    });
    expect(made.statusCode).toBe(201);
    expect(made.json<{ alert: { positionId: string } }>().alert.positionId).toBe(positionId);

    const wrongType = await request('POST', '/alerts', cookie, {
      mint: MINT,
      type: 'PRICE_ABOVE',
      params: { priceUsd: '1' },
      positionId,
    });
    expect(code(wrongType)).toBe('ERR_VALIDATION');

    const foreign = await request('POST', '/alerts', cookie, {
      mint: MINT,
      type: 'STOP_HIT',
      params: { priceUsd: '0.1' },
      positionId: alerts.seedPosition('someone-else', alerts.knowToken(MINT).id),
    });
    expect(foreign.statusCode).toBe(404);
    await app.close();
  });
});
