import type { SettingRow } from '@degenguard/database';
import { describe, expect, it } from 'vitest';

import type { AdminStore, DeadLetters } from '../admin/store.js';
import { buildApp } from '../app.js';
import { memoryAuthStore, memoryKeyValue } from '../auth/memory.js';
import { fakeSystem } from '../test-support.js';

const ORIGIN = 'http://localhost:3000';
const NOW = new Date('2026-12-09T12:00:00Z');
const ADMIN_EMAIL = 'admin@example.com';
const none = { p50: null, p95: null, samples: 0 };

const row = (key: string, value: string, valueType = 'int'): SettingRow => ({
  key,
  valueType,
  value,
  allowedValues: [],
  min: 10,
  max: 3600,
  description: key,
  updatedAt: NOW,
});

async function setup() {
  const settings = [row('tiers.t2_pool_refresh_s', '120'), row('cg.daily_credit_budget', '15000')];
  const audits: { action: string; targetId: string; payload: object }[] = [];
  const failed = new Map([['market-data:7', { retried: false }]]);
  const store: AdminStore = {
    settings: () => Promise.resolve(settings),
    updateSetting: ({ key, value, reason, actorId }) => {
      const found = settings.find((s) => s.key === key);
      if (!found) return Promise.resolve({ ok: false, reason: 'unknown_key' });
      if (Number(value) < 10)
        return Promise.resolve({
          ok: false,
          reason: 'invalid',
          message: 'Must be between 10 and 3600.',
        });
      audits.push({
        action: 'setting.update',
        targetId: key,
        payload: { old: found.value, new: value, reason, actorId },
      });
      found.value = value;
      return Promise.resolve({ ok: true, row: found });
    },
    usageToday: () =>
      Promise.resolve([
        { provider: 'coingecko', calls: 40, credits: 40, errors: 2, rateLimited: 0 },
      ]),
    latency: () =>
      Promise.resolve({
        source: none,
        processing: { p50: 1.5, p95: 4, samples: 3 },
        delivery: none,
      }),
    lastRefresh: () => Promise.resolve({ 1: NOW, 2: null, 3: null }),
    audit: (event) => {
      audits.push(event);
      return Promise.resolve();
    },
  };
  const deadLetters: DeadLetters = {
    depths: () =>
      Promise.resolve([
        { name: 'market-data', waiting: 2, active: 1, delayed: 0, failed: failed.size },
      ]),
    list: () =>
      Promise.resolve(
        [...failed.keys()].map((id) => ({
          id,
          queue: 'market-data' as const,
          name: 'refresh-pools',
          failedReason: 'boom',
          attemptsMade: 3,
          failedAt: NOW.toISOString(),
        })),
      ),
    retry: (id) => Promise.resolve(failed.has(id)),
    discard: (id) => Promise.resolve(failed.delete(id)),
  };
  const sent: { text: string }[] = [];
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
      now: () => NOW,
      isProduction: false,
      adminEmails: [ADMIN_EMAIL],
      appUrl: ORIGIN,
    },
    admin: {
      store,
      deadLetters,
      dataMode: 'live',
      now: () => NOW,
      readRedis: (key) => Promise.resolve(key.includes('governor') ? 'restricted' : null),
      creditsToday: () => Promise.resolve(1234.5),
    },
  });
  const request = (
    method: 'GET' | 'POST' | 'PATCH',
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
  return { app, request, signIn, settings, audits, failed };
}

describe('admin routes need an admin', () => {
  it.each([
    ['GET', '/admin/status'],
    ['GET', '/admin/settings'],
    ['GET', '/admin/dead-letters'],
  ] as const)('%s %s is 401 for guests and 403 for a normal user', async (method, url) => {
    const { app, request, signIn } = await setup();
    expect((await request(method, url)).statusCode).toBe(401);
    expect((await request(method, url, await signIn('user@example.com'))).statusCode).toBe(403);
    await app.close();
  });

  it('refuses a normal user a setting change and writes no audit row', async () => {
    const { app, request, signIn, audits } = await setup();
    const response = await request(
      'PATCH',
      '/admin/settings/tiers.t2_pool_refresh_s',
      await signIn('user@example.com'),
      { value: '60', reason: 'because' },
    );
    expect(response.statusCode).toBe(403);
    expect(audits).toHaveLength(0);
    await app.close();
  });
});

describe('GET /admin/status', () => {
  it('reports credits against the budget, the governor, queues, refresh times and latency', async () => {
    const { app, request, signIn } = await setup();
    const body = (await request('GET', '/admin/status', await signIn(ADMIN_EMAIL))).json<
      Record<string, unknown>
    >();
    expect(body).toMatchObject({
      generatedAt: NOW.toISOString(),
      dataMode: 'live',
      governorMode: 'restricted',
      credits: { usedToday: 1234.5, dailyBudget: 15000 },
      providers: [{ provider: 'coingecko', calls: 40, errors: 2, rateLimited: 0 }],
      lastRefresh: { t1: NOW.toISOString(), t2: null, t3: null },
      latency: { h1: { processing: { p50: 1.5, samples: 3 }, delivery: { p50: null } } },
      deadLetterCount: 1,
    });
    await app.close();
  });
});

describe('PATCH /admin/settings/:key', () => {
  it('changes the value and records who, old, new and why', async () => {
    const { app, request, signIn, audits } = await setup();
    const response = await request(
      'PATCH',
      '/admin/settings/tiers.t2_pool_refresh_s',
      await signIn(ADMIN_EMAIL),
      { value: '90', reason: 'Demo needs faster tier 2' },
    );
    expect(response.statusCode).toBe(200);
    expect(response.json<{ value: string }>().value).toBe('90');
    expect(audits).toEqual([
      expect.objectContaining({
        action: 'setting.update',
        targetId: 'tiers.t2_pool_refresh_s',
        payload: expect.objectContaining({
          old: '120',
          new: '90',
          reason: 'Demo needs faster tier 2',
        }) as object,
      }),
    ]);
    await app.close();
  });

  it('needs a reason', async () => {
    const { app, request, signIn, settings } = await setup();
    const cookie = await signIn(ADMIN_EMAIL);
    expect(
      (await request('PATCH', '/admin/settings/tiers.t2_pool_refresh_s', cookie, { value: '90' }))
        .statusCode,
    ).toBe(422);
    expect(
      (
        await request('PATCH', '/admin/settings/tiers.t2_pool_refresh_s', cookie, {
          value: '90',
          reason: '  ',
        })
      ).statusCode,
    ).toBe(422);
    expect(settings[0]?.value).toBe('120');
    await app.close();
  });

  it('answers a bad value with a 422 naming the field, and an unknown key with 404', async () => {
    const { app, request, signIn } = await setup();
    const cookie = await signIn(ADMIN_EMAIL);
    const bad = await request('PATCH', '/admin/settings/tiers.t2_pool_refresh_s', cookie, {
      value: '1',
      reason: 'too fast',
    });
    expect(bad.statusCode).toBe(422);
    expect(
      bad.json<{ error: { details: { fields: { field: string }[] } } }>().error.details.fields[0]
        ?.field,
    ).toBe('value');
    expect(
      (
        await request('PATCH', '/admin/settings/scoring.weight', cookie, {
          value: '5',
          reason: 'sneaky',
        })
      ).statusCode,
    ).toBe(404);
    await app.close();
  });
});

describe('dead letters', () => {
  it('lists, retries and discards, auditing each action, and 404s a job that is gone', async () => {
    const { app, request, signIn, audits, failed } = await setup();
    const cookie = await signIn(ADMIN_EMAIL);
    const list = await request('GET', '/admin/dead-letters', cookie);
    expect(list.json<{ deadLetters: { id: string }[] }>().deadLetters.map((d) => d.id)).toEqual([
      'market-data:7',
    ]);

    expect(
      (await request('POST', '/admin/dead-letters/market-data:7/retry', cookie)).statusCode,
    ).toBe(200);
    expect(
      (await request('POST', '/admin/dead-letters/market-data:7/discard', cookie)).statusCode,
    ).toBe(200);
    expect(failed.size).toBe(0);
    expect(audits.map((a) => a.action)).toEqual(['dead_letter.retry', 'dead_letter.discard']);
    expect(
      (await request('POST', '/admin/dead-letters/market-data:7/discard', cookie)).statusCode,
    ).toBe(404);
    await app.close();
  });
});
