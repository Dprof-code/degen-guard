import { describe, expect, it } from 'vitest';

import { buildApp } from '../app.js';
import { memoryAuthStore, memoryKeyValue } from '../auth/memory.js';
import { memoryReplayStore } from '../replay/memory.js';
import { fakeSystem } from '../test-support.js';

const ORIGIN = 'http://localhost:3000';
const NOW = new Date('2026-12-09T12:00:00Z');
const ADMIN_EMAIL = 'admin@example.com';

async function setup(dataMode?: 'live' | 'replay') {
  const replay = memoryReplayStore();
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
    replay: { store: replay.store, ...(dataMode ? { dataMode } : {}) },
  });
  const request = (
    method: 'GET' | 'POST' | 'DELETE',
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
    const cookie = `dg_session=${String(response.cookies[0]?.value)}`;
    const me = await request('GET', '/me', cookie);
    const userId = me.json<{ user: { id: string } }>().user.id;
    replay.knowUser(userId);
    return { cookie, userId };
  };
  const code = (response: { json: () => unknown }) =>
    (response.json() as { error: { code: string } }).error.code;
  return { request, signIn, replay, code };
}

describe('replay admin routes', () => {
  it('turns away people who are not signed in, and signed-in people who are not admins', async () => {
    const { request, signIn, code } = await setup();
    const user = await signIn('someone@example.com');
    for (const [method, url] of [
      ['GET', '/admin/replay/scenarios'],
      ['GET', '/admin/replay/runs'],
      ['POST', '/admin/replay/liquidity-drain-demo/start'],
      ['POST', '/admin/replay/01a25aed-f553-7261-8f26-000000000001/stop'],
      ['DELETE', '/admin/replay/01a25aed-f553-7261-8f26-000000000001/data'],
    ] as const) {
      const anonymous = await request(method, url, undefined, method === 'POST' ? {} : undefined);
      expect(anonymous.statusCode, url).toBe(401);
      const forbidden = await request(method, url, user.cookie, method === 'POST' ? {} : undefined);
      expect(forbidden.statusCode, url).toBe(403);
      expect(code(forbidden)).toBe('ERR_FORBIDDEN');
    }
  });

  it('lists the scenarios', async () => {
    const { request, signIn } = await setup();
    const admin = await signIn(ADMIN_EMAIL);
    const response = await request('GET', '/admin/replay/scenarios', admin.cookie);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      scenarios: [{ name: 'liquidity-drain-demo', speed: 10, steps: 1 }],
    });
  });

  it('starts a scenario for the admin by default, queues the job and audits it', async () => {
    const { request, signIn, replay } = await setup();
    const admin = await signIn(ADMIN_EMAIL);
    const response = await request(
      'POST',
      '/admin/replay/liquidity-drain-demo/start',
      admin.cookie,
      {},
    );
    expect(response.statusCode).toBe(201);
    const { runId } = response.json<{ runId: string }>();
    expect(replay.runs[0]).toMatchObject({
      id: runId,
      status: 'STARTING',
      speed: 10,
      simulated: true,
      targetUserId: admin.userId,
    });
    expect(replay.queued).toEqual([{ job: 'start', runId }]);
    expect(replay.audited).toEqual([{ actorId: admin.userId, action: 'replay.start', runId }]);
  });

  it('refuses to start a replay while the server runs in live mode, and queues nothing', async () => {
    const { request, signIn, replay, code } = await setup('live');
    const admin = await signIn(ADMIN_EMAIL);
    const response = await request(
      'POST',
      '/admin/replay/liquidity-drain-demo/start',
      admin.cookie,
      {},
    );
    expect(response.statusCode).toBe(409);
    expect(code(response)).toBe('ERR_CONFLICT');
    expect(replay.runs).toEqual([]);
    expect(replay.queued).toEqual([]);
  });

  it('takes a speed and a target user', async () => {
    const { request, signIn, replay } = await setup();
    const admin = await signIn(ADMIN_EMAIL);
    const other = await signIn('other@example.com');
    const response = await request(
      'POST',
      '/admin/replay/liquidity-drain-demo/start',
      admin.cookie,
      {
        speed: 5,
        targetUserId: other.userId,
      },
    );
    expect(response.statusCode).toBe(201);
    expect(replay.runs[0]).toMatchObject({ speed: 5, targetUserId: other.userId });
  });

  it('refuses a speed outside 1 to 20, an unknown scenario or user, and a second run', async () => {
    const { request, signIn, code } = await setup();
    const admin = await signIn(ADMIN_EMAIL);
    const start = (scenario: string, body: object) =>
      request('POST', `/admin/replay/${scenario}/start`, admin.cookie, body);

    expect((await start('liquidity-drain-demo', { speed: 21 })).statusCode).toBe(422);
    expect((await start('liquidity-drain-demo', { speed: 0 })).statusCode).toBe(422);
    expect((await start('no-such-scenario', {})).statusCode).toBe(404);
    expect(
      (
        await start('liquidity-drain-demo', {
          targetUserId: '01a25aed-f553-7261-8f26-00000000ffff',
        })
      ).statusCode,
    ).toBe(404);
    expect((await start('../etc', {})).statusCode).toBe(404);

    expect((await start('liquidity-drain-demo', {})).statusCode).toBe(201);
    const second = await start('liquidity-drain-demo', {});
    expect(second.statusCode).toBe(409);
    expect(code(second)).toBe('ERR_CONFLICT');
  });

  it('stops a run by queueing the stop, and 404s a run that does not exist', async () => {
    const { request, signIn, replay } = await setup();
    const admin = await signIn(ADMIN_EMAIL);
    const started = await request(
      'POST',
      '/admin/replay/liquidity-drain-demo/start',
      admin.cookie,
      {},
    );
    const { runId } = started.json<{ runId: string }>();

    expect((await request('POST', `/admin/replay/${runId}/stop`, admin.cookie)).statusCode).toBe(
      200,
    );
    expect(replay.queued.at(-1)).toEqual({ job: 'stop', runId });
    expect(replay.audited.at(-1)?.action).toBe('replay.stop');
    const missing = '01a25aed-f553-7261-8f26-00000000ffff';
    expect((await request('POST', `/admin/replay/${missing}/stop`, admin.cookie)).statusCode).toBe(
      404,
    );
  });

  it('purges simulated data, and says why when it cannot', async () => {
    const { request, signIn, replay, code } = await setup();
    const admin = await signIn(ADMIN_EMAIL);
    const id = '01a25aed-f553-7261-8f26-000000000001';
    const purge = () => request('DELETE', `/admin/replay/${id}/data`, admin.cookie);

    expect((await purge()).json()).toEqual({ purged: 1 });
    expect(replay.audited.at(-1)).toMatchObject({ action: 'replay.purge', runId: id });

    replay.setPurge({ ok: false, reason: 'still_running' });
    const running = await purge();
    expect(running.statusCode).toBe(409);
    expect(code(running)).toBe('ERR_CONFLICT');

    replay.setPurge({ ok: false, reason: 'nothing_to_purge' });
    expect((await purge()).json()).toEqual({ purged: 0 });

    replay.setPurge({ ok: false, reason: 'not_found' });
    expect((await purge()).statusCode).toBe(404);
  });

  it('shows runs newest first', async () => {
    const { request, signIn, replay } = await setup();
    const admin = await signIn(ADMIN_EMAIL);
    await request('POST', '/admin/replay/liquidity-drain-demo/start', admin.cookie, {});
    const first = replay.runs[0];
    if (first) first.status = 'STOPPED';
    await request('POST', '/admin/replay/liquidity-drain-demo/start', admin.cookie, {});
    const response = await request('GET', '/admin/replay/runs', admin.cookie);
    expect(response.json<{ runs: { id: string }[] }>().runs.map((r) => r.id)).toEqual([
      replay.runs[1]?.id,
      replay.runs[0]?.id,
    ]);
  });
});
