import { USER_LIMITS } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { buildApp } from '../app.js';
import { memoryAuthStore, memoryKeyValue } from '../auth/memory.js';
import { fakeSystem } from '../test-support.js';
import { memoryWatchStore } from '../watch/memory.js';

const ORIGIN = 'http://localhost:3000';
const MINT = 'So11111111111111111111111111111111111111112';
const OTHER = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

async function setup(options: { analyzes?: string[] } = {}) {
  const watch = memoryWatchStore();
  const sent: { text: string }[] = [];
  const queued: string[] = [];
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
    watch: {
      store: watch.store,
      enqueueAnalysis: ({ mint }) => {
        queued.push(mint);
        // The worker "finishes" the analysis for the mints this test allows.
        if (options.analyzes?.includes(mint)) watch.knowToken(mint);
        return Promise.resolve();
      },
      readRedis: () => Promise.resolve(null),
      waitMs: 60,
      pollMs: 10,
    },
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
  return { app, request, signIn, watch, queued, code };
}

type Lists = { data: { id: string; name: string; tokens: { mint: string }[] }[] };

describe('watchlists', () => {
  it('needs a session', async () => {
    const { app, request } = await setup();
    expect((await request('GET', '/watchlists')).statusCode).toBe(401);
    await app.close();
  });

  it('gives a new user a default list, and creates it once', async () => {
    const { app, request, signIn } = await setup();
    const cookie = await signIn('a@example.com');
    const first = (await request('GET', '/watchlists', cookie)).json<Lists>();
    const second = (await request('GET', '/watchlists', cookie)).json<Lists>();
    expect(first.data).toHaveLength(1);
    expect(second.data[0]?.id).toBe(first.data[0]?.id);
    await app.close();
  });

  it('creates, renames and deletes lists, up to 5', async () => {
    const { app, request, signIn, code } = await setup();
    const cookie = await signIn('a@example.com');
    await request('GET', '/watchlists', cookie);
    for (let i = 1; i < USER_LIMITS.watchlists; i += 1) {
      expect(
        (await request('POST', '/watchlists', cookie, { name: `List ${String(i)}` })).statusCode,
      ).toBe(201);
    }
    const sixth = await request('POST', '/watchlists', cookie, { name: 'One too many' });
    expect(sixth.statusCode).toBe(409);
    expect(code(sixth)).toBe('ERR_LIMIT_REACHED');

    const lists = (await request('GET', '/watchlists', cookie)).json<Lists>().data;
    const id = lists[1]?.id ?? '';
    const renamed = await request('PATCH', `/watchlists/${id}`, cookie, { name: '  Memes  ' });
    expect(renamed.json()).toMatchObject({ name: 'Memes' });
    expect((await request('DELETE', `/watchlists/${id}`, cookie)).statusCode).toBe(204);
    expect((await request('POST', '/watchlists', cookie, { name: 'Room again' })).statusCode).toBe(
      201,
    );
    expect((await request('POST', '/watchlists', cookie, { name: '' })).statusCode).toBe(422);
    await app.close();
  });

  it("answers 404 for another user's list", async () => {
    const { app, request, signIn } = await setup();
    const alice = await signIn('alice@example.com');
    const bob = await signIn('bob@example.com');
    const bobsList = (await request('GET', '/watchlists', bob)).json<Lists>().data[0]?.id ?? '';
    expect(
      (await request('PATCH', `/watchlists/${bobsList}`, alice, { name: 'Mine now' })).statusCode,
    ).toBe(404);
    expect((await request('DELETE', `/watchlists/${bobsList}`, alice)).statusCode).toBe(404);
    expect(
      (await request('POST', `/watchlists/${bobsList}/tokens`, alice, { mint: MINT })).statusCode,
    ).toBe(404);
    expect(
      (await request('DELETE', `/watchlists/${bobsList}/tokens/${MINT}`, alice)).statusCode,
    ).toBe(404);
    // Bob's list is untouched.
    expect((await request('GET', '/watchlists', bob)).json<Lists>().data[0]?.name).not.toBe(
      'Mine now',
    );
    await app.close();
  });
});

describe('watching a token', () => {
  async function withList(analyzes: string[] = []) {
    const ctx = await setup({ analyzes });
    const cookie = await ctx.signIn('a@example.com');
    const listId =
      (await ctx.request('GET', '/watchlists', cookie)).json<Lists>().data[0]?.id ?? '';
    return { ...ctx, cookie, listId };
  }

  it('adds a known token with a default safety alert', async () => {
    const { app, request, watch, cookie, listId } = await withList();
    watch.knowToken(MINT);
    const response = await request('POST', `/watchlists/${listId}/tokens`, cookie, { mint: MINT });
    expect(response.statusCode).toBe(201);
    expect(response.json<{ defaultAlertId: string }>().defaultAlertId).toEqual(expect.any(String));
    expect(watch.alerts).toHaveLength(1);
    const lists = (await request('GET', '/watchlists', cookie)).json<Lists>();
    expect(lists.data[0]?.tokens.map((t) => t.mint)).toEqual([MINT]);
    await app.close();
  });

  it('skips the default alert when asked, and does not duplicate it', async () => {
    const { app, request, watch, cookie, listId } = await withList();
    watch.knowToken(MINT);
    const quiet = await request('POST', `/watchlists/${listId}/tokens`, cookie, {
      mint: MINT,
      createDefaultAlert: false,
    });
    expect(quiet.json()).toMatchObject({ defaultAlertId: null });
    expect(watch.alerts).toHaveLength(0);

    const second = (await request('POST', '/watchlists', cookie, { name: 'Two' })).json<{
      id: string;
    }>();
    await request('POST', `/watchlists/${listId}/tokens`, cookie, { mint: MINT });
    await request('POST', `/watchlists/${second.id}/tokens`, cookie, { mint: MINT });
    expect(watch.alerts).toHaveLength(1);
    await app.close();
  });

  it('adding the same token again is not an error and changes nothing', async () => {
    const { app, request, watch, cookie, listId } = await withList();
    watch.knowToken(MINT);
    await request('POST', `/watchlists/${listId}/tokens`, cookie, { mint: MINT });
    const again = await request('POST', `/watchlists/${listId}/tokens`, cookie, { mint: MINT });
    expect(again.statusCode).toBe(200);
    expect(watch.alerts).toHaveLength(1);
    await app.close();
  });

  it('analyzes a token nobody has looked at yet, then adds it', async () => {
    const { app, request, queued, cookie, listId } = await withList([OTHER]);
    const response = await request('POST', `/watchlists/${listId}/tokens`, cookie, { mint: OTHER });
    expect(response.statusCode).toBe(201);
    expect(queued).toEqual([OTHER]);
    await app.close();
  });

  it('says so when the analysis does not finish in time', async () => {
    const { app, request, cookie, listId, code } = await withList();
    const response = await request('POST', `/watchlists/${listId}/tokens`, cookie, { mint: OTHER });
    expect(response.statusCode).toBe(503);
    expect(code(response)).toBe('ERR_PROVIDER_UNAVAILABLE');
    await app.close();
  });

  it('refuses a bad address and a full list', async () => {
    const { app, request, watch, cookie, listId, code } = await withList();
    const bad = await request('POST', `/watchlists/${listId}/tokens`, cookie, { mint: 'nope' });
    expect(code(bad)).toBe('ERR_INVALID_MINT');

    for (let i = 0; i < USER_LIMITS.tokensPerWatchlist; i += 1) {
      const mint = `Fill${String(i).padStart(40, '0')}`;
      const token = watch.knowToken(mint);
      await watch.store.addToken(listId, token.id);
    }
    watch.knowToken(MINT);
    const full = await request('POST', `/watchlists/${listId}/tokens`, cookie, { mint: MINT });
    expect(full.statusCode).toBe(409);
    expect(code(full)).toBe('ERR_LIMIT_REACHED');
    await app.close();
  });

  it('removing a token retires its default alert only when no list holds it', async () => {
    const { app, request, watch, cookie, listId } = await withList();
    watch.knowToken(MINT);
    const second = (await request('POST', '/watchlists', cookie, { name: 'Two' })).json<{
      id: string;
    }>();
    await request('POST', `/watchlists/${listId}/tokens`, cookie, { mint: MINT });
    await request('POST', `/watchlists/${second.id}/tokens`, cookie, { mint: MINT });

    expect(
      (await request('DELETE', `/watchlists/${listId}/tokens/${MINT}`, cookie)).statusCode,
    ).toBe(204);
    expect(watch.alerts[0]?.deleted).toBe(false);
    expect(
      (await request('DELETE', `/watchlists/${second.id}/tokens/${MINT}`, cookie)).statusCode,
    ).toBe(204);
    expect(watch.alerts[0]?.deleted).toBe(true);
    expect(
      (await request('DELETE', `/watchlists/${second.id}/tokens/${MINT}`, cookie)).statusCode,
    ).toBe(404);
    await app.close();
  });
});
