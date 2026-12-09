import { USER_LIMITS } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { memoryAlertStore } from '../alerts/memory.js';
import { buildApp } from '../app.js';
import { memoryAuthStore, memoryKeyValue } from '../auth/memory.js';
import { fakeSystem } from '../test-support.js';

const ORIGIN = 'http://localhost:3000';
const MINT = 'So11111111111111111111111111111111111111112';
const NOW = new Date('2026-12-09T12:00:00Z');

async function setup() {
  const alerts = memoryAlertStore();
  alerts.knowToken(MINT);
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
      adminEmails: [],
      appUrl: ORIGIN,
    },
    alerts: { store: alerts.store, now: () => NOW },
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
    const me = await request('GET', '/me', `dg_session=${String(response.cookies[0]?.value)}`);
    return {
      cookie: `dg_session=${String(response.cookies[0]?.value)}`,
      userId: me.json<{ user: { id: string } }>().user.id,
    };
  };
  const code = (response: { json: () => unknown }) =>
    (response.json() as { error: { code: string } }).error.code;
  return { app, request, signIn, alerts, code };
}

const priceAlert = { mint: MINT, type: 'PRICE_ABOVE', params: { priceUsd: '2' } };

type Alert = { id: string; status: string; armed: boolean; epoch: number; params: unknown };
type Created = { alert: Alert };

describe('alerts', () => {
  it('need a session', async () => {
    const { app, request } = await setup();
    for (const [method, url] of [
      ['GET', '/alerts'],
      ['GET', '/alerts/events'],
      ['GET', '/notifications'],
    ] as const) {
      expect((await request(method, url)).statusCode).toBe(401);
    }
    await app.close();
  });

  it('creates an alert with defaults, armed and active', async () => {
    const { app, request, signIn } = await setup();
    const { cookie } = await signIn('a@example.com');
    const response = await request('POST', '/alerts', cookie, priceAlert);
    expect(response.statusCode).toBe(201);
    expect(response.json<Created>().alert).toMatchObject({
      status: 'ACTIVE',
      armed: true,
      epoch: 0,
      mode: 'repeat',
      cooldownMinutes: 30,
      channels: ['web', 'telegram'],
      mint: MINT,
    });
    await app.close();
  });

  it('rejects invalid parameters for the type with a 422 that names the problem', async () => {
    const { app, request, signIn, code } = await setup();
    const { cookie } = await signIn('a@example.com');
    const bad = await request('POST', '/alerts', cookie, {
      ...priceAlert,
      params: { priceUsd: '-1' },
    });
    expect(bad.statusCode).toBe(422);
    expect(code(bad)).toBe('ERR_VALIDATION');
    expect(JSON.stringify(bad.json())).toContain('priceUsd');
    const zone = await request('POST', '/alerts', cookie, {
      mint: MINT,
      type: 'ENTRY_ZONE',
      params: { low: '2', high: '1' },
    });
    expect(zone.statusCode).toBe(422);
    expect(
      (await request('POST', '/alerts', cookie, { ...priceAlert, type: 'NOPE' })).statusCode,
    ).toBe(422);
    await app.close();
  });

  it('rejects a bad mint and an unknown token', async () => {
    const { app, request, signIn, code } = await setup();
    const { cookie } = await signIn('a@example.com');
    const invalid = await request('POST', '/alerts', cookie, { ...priceAlert, mint: 'nope' });
    expect(code(invalid)).toBe('ERR_INVALID_MINT');
    const unknown = await request('POST', '/alerts', cookie, {
      ...priceAlert,
      mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    });
    expect(unknown.statusCode).toBe(404);
    await app.close();
  });

  it('stops at the alert limit', async () => {
    const { app, request, signIn, code } = await setup();
    const { cookie } = await signIn('a@example.com');
    for (let i = 0; i < USER_LIMITS.alerts; i += 1) {
      expect((await request('POST', '/alerts', cookie, priceAlert)).statusCode).toBe(201);
    }
    const over = await request('POST', '/alerts', cookie, priceAlert);
    expect(over.statusCode).toBe(409);
    expect(code(over)).toBe('ERR_LIMIT_REACHED');
    await app.close();
  });

  it("lists, filters and shows only the user's own alerts", async () => {
    const { app, request, signIn } = await setup();
    const alice = await signIn('a@example.com');
    const bob = await signIn('b@example.com');
    const mine = (await request('POST', '/alerts', alice.cookie, priceAlert)).json<Created>().alert;
    await request('POST', '/alerts', alice.cookie, { ...priceAlert, type: 'PRICE_BELOW' });
    await request('POST', '/alerts', bob.cookie, priceAlert);

    const list = (await request('GET', '/alerts', alice.cookie)).json<{ data: Alert[] }>().data;
    expect(list).toHaveLength(2);
    expect(
      (await request('GET', `/alerts?mint=${MINT}`, alice.cookie)).json<{ data: Alert[] }>().data,
    ).toHaveLength(2);
    expect(
      (await request('GET', '/alerts?mint=other', alice.cookie)).json<{ data: Alert[] }>().data,
    ).toHaveLength(0);
    expect((await request('GET', `/alerts/${mine.id}`, alice.cookie)).statusCode).toBe(200);
    // A foreign id is a 404, never a 403.
    expect((await request('GET', `/alerts/${mine.id}`, bob.cookie)).statusCode).toBe(404);
    expect(
      (await request('PATCH', `/alerts/${mine.id}`, bob.cookie, { status: 'PAUSED' })).statusCode,
    ).toBe(404);
    expect((await request('DELETE', `/alerts/${mine.id}`, bob.cookie)).statusCode).toBe(404);
    await app.close();
  });

  it('pauses and resumes, and changing the settings re-arms with a new epoch', async () => {
    const { app, request, signIn, alerts } = await setup();
    const { cookie } = await signIn('a@example.com');
    const id = (await request('POST', '/alerts', cookie, priceAlert)).json<Created>().alert.id;
    const stored = alerts.alerts[0];
    if (stored) stored.armed = false;

    const paused = await request('PATCH', `/alerts/${id}`, cookie, { status: 'PAUSED' });
    expect(paused.json<Created>().alert).toMatchObject({
      status: 'PAUSED',
      armed: false,
      epoch: 0,
    });

    const changed = await request('PATCH', `/alerts/${id}`, cookie, { params: { priceUsd: '3' } });
    expect(changed.json<Created>().alert).toMatchObject({
      armed: true,
      epoch: 1,
      params: { priceUsd: '3' },
    });

    const resumed = await request('PATCH', `/alerts/${id}`, cookie, { status: 'ACTIVE' });
    expect(resumed.json<Created>().alert).toMatchObject({ status: 'ACTIVE', epoch: 2 });
    await app.close();
  });

  it('validates changed settings against the alert type', async () => {
    const { app, request, signIn } = await setup();
    const { cookie } = await signIn('a@example.com');
    const id = (await request('POST', '/alerts', cookie, priceAlert)).json<Created>().alert.id;
    expect(
      (await request('PATCH', `/alerts/${id}`, cookie, { params: { liquidityUsd: '5' } }))
        .statusCode,
    ).toBe(422);
    expect((await request('PATCH', `/alerts/${id}`, cookie, {})).statusCode).toBe(422);
    await app.close();
  });

  it('deletes an alert, which then disappears', async () => {
    const { app, request, signIn } = await setup();
    const { cookie } = await signIn('a@example.com');
    const id = (await request('POST', '/alerts', cookie, priceAlert)).json<Created>().alert.id;
    expect((await request('DELETE', `/alerts/${id}`, cookie)).statusCode).toBe(204);
    expect((await request('GET', `/alerts/${id}`, cookie)).statusCode).toBe(404);
    expect((await request('GET', '/alerts', cookie)).json<{ data: Alert[] }>().data).toHaveLength(
      0,
    );
    expect((await request('DELETE', `/alerts/${id}`, cookie)).statusCode).toBe(404);
    await app.close();
  });
});

type EventList = {
  data: { id: string; state: string; severity: string }[];
  nextCursor: string | null;
};

describe('alert events', () => {
  it('lists newest first, filters and pages with a cursor', async () => {
    const { app, request, signIn, alerts } = await setup();
    const { cookie, userId } = await signIn('a@example.com');
    for (let i = 0; i < 5; i += 1) {
      alerts.seedEvent(userId, { severity: i % 2 === 0 ? 'high' : 'warning' });
    }
    const first = (await request('GET', '/alerts/events?limit=2', cookie)).json<EventList>();
    expect(first.data).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = (
      await request('GET', `/alerts/events?limit=2&cursor=${String(first.nextCursor)}`, cookie)
    ).json<EventList>();
    expect(second.data).toHaveLength(2);
    expect((second.data[0]?.id ?? '') < (first.data.at(-1)?.id ?? '')).toBe(true);
    const warnings = (
      await request('GET', '/alerts/events?severity=warning', cookie)
    ).json<EventList>();
    expect(warnings.data).toHaveLength(2);
    expect((await request('GET', '/alerts/events?limit=500', cookie)).statusCode).toBe(422);
    await app.close();
  });

  it("shows one event with its evidence, and hides other users' events", async () => {
    const { app, request, signIn, alerts } = await setup();
    const alice = await signIn('a@example.com');
    const bob = await signIn('b@example.com');
    const event = alerts.seedEvent(alice.userId);
    const shown = await request('GET', `/alerts/events/${event.id}`, alice.cookie);
    expect(shown.json<{ event: { evidence: unknown } }>().event.evidence).toEqual({
      before: 100,
      after: 54,
    });
    expect((await request('GET', `/alerts/events/${event.id}`, bob.cookie)).statusCode).toBe(404);
    expect((await request('POST', `/alerts/events/${event.id}/ack`, bob.cookie)).statusCode).toBe(
      404,
    );
    await app.close();
  });

  it('acknowledges an open event, and a second acknowledge changes nothing', async () => {
    const { app, request, signIn, alerts } = await setup();
    const { cookie, userId } = await signIn('a@example.com');
    const event = alerts.seedEvent(userId);
    const first = await request('POST', `/alerts/events/${event.id}/ack`, cookie);
    expect(first.json<{ event: { state: string } }>().event.state).toBe('ACKNOWLEDGED');
    const again = await request('POST', `/alerts/events/${event.id}/ack`, cookie);
    expect(again.statusCode).toBe(200);
    expect(again.json<{ event: { state: string } }>().event.state).toBe('ACKNOWLEDGED');
    await app.close();
  });

  it('leaves a resolved event resolved when acknowledged', async () => {
    const { app, request, signIn, alerts } = await setup();
    const { cookie, userId } = await signIn('a@example.com');
    const event = alerts.seedEvent(userId, { state: 'RESOLVED' });
    const response = await request('POST', `/alerts/events/${event.id}/ack`, cookie);
    expect(response.json<{ event: { state: string } }>().event.state).toBe('RESOLVED');
    await app.close();
  });
});

type Notifications = {
  data: { id: string; readAt: string | null }[];
  unread: number;
  serverTime: string;
};

describe('notifications', () => {
  it('lists with an unread count and the server time, and marks some or all read', async () => {
    const { app, request, signIn, alerts } = await setup();
    const { cookie, userId } = await signIn('a@example.com');
    alerts.seedEvent(userId);
    alerts.seedEvent(userId);
    alerts.seedEvent(userId);

    const all = (await request('GET', '/notifications', cookie)).json<Notifications>();
    expect(all.data).toHaveLength(3);
    expect(all.unread).toBe(3);
    expect(all.serverTime).toBe(NOW.toISOString());

    const some = await request('POST', '/notifications/read', cookie, {
      ids: [all.data[0]?.id ?? ''],
    });
    expect(some.json()).toEqual({ updated: 1 });
    expect((await request('GET', '/notifications', cookie)).json<Notifications>().unread).toBe(2);

    const rest = await request('POST', '/notifications/read', cookie, { all: true });
    expect(rest.json()).toEqual({ updated: 2 });
    expect((await request('GET', '/notifications', cookie)).json<Notifications>().unread).toBe(0);
    await app.close();
  });

  it("only shows and changes the user's own", async () => {
    const { app, request, signIn, alerts } = await setup();
    const alice = await signIn('a@example.com');
    const bob = await signIn('b@example.com');
    alerts.seedEvent(alice.userId);
    const seen = (await request('GET', '/notifications', bob.cookie)).json<Notifications>();
    expect(seen).toMatchObject({ data: [], unread: 0 });
    const aliceList = (await request('GET', '/notifications', alice.cookie)).json<Notifications>();
    const stolen = await request('POST', '/notifications/read', bob.cookie, {
      ids: [aliceList.data[0]?.id ?? ''],
    });
    expect(stolen.json()).toEqual({ updated: 0 });
    expect(
      (await request('GET', '/notifications', alice.cookie)).json<Notifications>().unread,
    ).toBe(1);
    await app.close();
  });

  it('rejects a read request that names nothing', async () => {
    const { app, request, signIn } = await setup();
    const { cookie } = await signIn('a@example.com');
    expect((await request('POST', '/notifications/read', cookie, {})).statusCode).toBe(422);
    expect((await request('POST', '/notifications/read', cookie, { ids: [] })).statusCode).toBe(
      422,
    );
    await app.close();
  });
});
