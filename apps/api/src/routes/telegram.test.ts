import { hashLinkToken } from '@degenguard/database';
import { describe, expect, it, vi } from 'vitest';

import { buildApp } from '../app.js';
import type { KeyValue } from '../auth/kv.js';
import { memoryAuthStore } from '../auth/memory.js';
import { fakeSystem } from '../test-support.js';
import type { TelegramLinkView } from './telegram.js';

const ORIGIN = 'http://localhost:3000';
const NOW = new Date('2026-12-09T12:00:00Z');
const SECRET = 'header-secret';
const PATH_SECRET = 'path-secret';
const FIXED_TOKEN = 'fixed-link-token';

const update = {
  update_id: 41,
  message: { message_id: 1, text: '/start abc', chat: { id: 7, type: 'private' }, from: { id: 7 } },
};

async function setup(options: { botUsername?: string | null } = {}) {
  const data = new Map<string, { value: string; ttl: number }>();
  const kv: KeyValue = {
    get: (key) => Promise.resolve(data.get(key)?.value ?? null),
    set: (key, value, ttl) => Promise.resolve(data.set(key, { value, ttl })),
    del: (key) => Promise.resolve(data.delete(key)),
    count: () => Promise.resolve(1),
  };
  const linked = new Map<string, TelegramLinkView>();
  const enqueue = vi.fn(() => Promise.resolve());
  const sent: { text: string }[] = [];
  const botUsername =
    options.botUsername === null ? undefined : (options.botUsername ?? 'DegenGuardBot');
  const app = await buildApp({
    logger: false,
    isProduction: false,
    system: fakeSystem(),
    auth: {
      store: memoryAuthStore().store,
      kv,
      mail: (email) => {
        sent.push(email);
        return Promise.resolve();
      },
      now: () => NOW,
      isProduction: false,
      adminEmails: [],
      appUrl: ORIGIN,
      telegramLink: (userId) => Promise.resolve(linked.get(userId) ?? null),
    },
    telegram: {
      kv,
      store: {
        read: (userId) => Promise.resolve(linked.get(userId) ?? null),
        unlink: (userId) => Promise.resolve(linked.delete(userId)),
      },
      now: () => NOW,
      newToken: () => FIXED_TOKEN,
      ...(botUsername === undefined ? {} : { botUsername }),
    },
    telegramWebhook: { secret: SECRET, pathSecret: PATH_SECRET, enqueue },
  });
  const request = (
    method: 'GET' | 'POST' | 'DELETE',
    url: string,
    headers: Record<string, string> = {},
    payload?: object,
  ) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      ...(payload ? { payload } : {}),
      headers,
    });
  const signIn = async (email: string) => {
    await request('POST', '/auth/email/start', { origin: ORIGIN }, { email });
    const code = /code is (\d{6})/.exec(sent.at(-1)?.text ?? '')?.[1] ?? '';
    const response = await request(
      'POST',
      '/auth/email/verify',
      { origin: ORIGIN },
      { email, code },
    );
    const cookie = `dg_session=${String(response.cookies[0]?.value)}`;
    const me = await request('GET', '/me', { cookie, origin: ORIGIN });
    return { cookie, userId: me.json<{ user: { id: string } }>().user.id };
  };
  return { app, request, signIn, data, linked, enqueue };
}

describe('POST /telegram/link', () => {
  it('needs a session', async () => {
    const { app, request } = await setup();
    expect((await request('POST', '/telegram/link', { origin: ORIGIN })).statusCode).toBe(401);
    await app.close();
  });

  it('gives a deep link and an expiry ten minutes away', async () => {
    const { app, request, signIn } = await setup();
    const { cookie } = await signIn('a@example.com');
    const response = await request('POST', '/telegram/link', { cookie, origin: ORIGIN });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      deepLink: `https://t.me/DegenGuardBot?start=${FIXED_TOKEN}`,
      expiresAt: '2026-12-09T12:10:00.000Z',
    });
    await app.close();
  });

  it('keeps only the hash of the token, for the user, with a ten minute life', async () => {
    const { app, request, signIn, data } = await setup();
    const { cookie, userId } = await signIn('a@example.com');
    await request('POST', '/telegram/link', { cookie, origin: ORIGIN });
    const keys = [...data.keys()].filter((key) => key.startsWith('tg-link:'));
    expect(keys).toEqual([`tg-link:${hashLinkToken(FIXED_TOKEN)}`]);
    expect(JSON.stringify([...data.entries()])).not.toContain(FIXED_TOKEN);
    expect(data.get(keys[0] ?? '')).toEqual({ value: userId, ttl: 600 });
    await app.close();
  });

  it('answers 503 when there is no bot to open', async () => {
    const { app, request, signIn } = await setup({ botUsername: null });
    const { cookie } = await signIn('a@example.com');
    const response = await request('POST', '/telegram/link', { cookie, origin: ORIGIN });
    expect(response.statusCode).toBe(503);
    await app.close();
  });

  it('refuses a request from another origin', async () => {
    const { app, request, signIn } = await setup();
    const { cookie } = await signIn('a@example.com');
    const response = await request('POST', '/telegram/link', {
      cookie,
      origin: 'https://evil.example',
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });
});

describe('DELETE /telegram/link and /me', () => {
  it('shows the connection and removes it', async () => {
    const { app, request, signIn, linked } = await setup();
    const { cookie, userId } = await signIn('a@example.com');
    const headers = { cookie, origin: ORIGIN };
    expect((await request('GET', '/me', headers)).json<{ telegram: unknown }>().telegram).toEqual({
      linked: false,
      status: null,
      username: null,
    });
    linked.set(userId, { status: 'ACTIVE', username: 'alice' });
    expect((await request('GET', '/me', headers)).json<{ telegram: unknown }>().telegram).toEqual({
      linked: true,
      status: 'ACTIVE',
      username: 'alice',
    });
    expect((await request('DELETE', '/telegram/link', headers)).statusCode).toBe(204);
    expect(linked.has(userId)).toBe(false);
    await app.close();
  });
});

describe('POST /telegram/webhook/{pathSecret}', () => {
  const url = `/telegram/webhook/${PATH_SECRET}`;
  const good = { 'x-telegram-bot-api-secret-token': SECRET };

  it('hands a valid update to the worker and answers 200', async () => {
    const { app, request, enqueue } = await setup();
    const response = await request('POST', url, good, update);
    expect(response.statusCode).toBe(200);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ update_id: 41 }));
    await app.close();
  });

  it('answers 401 and does nothing for a wrong header secret', async () => {
    const { app, request, enqueue } = await setup();
    const response = await request(
      'POST',
      url,
      { 'x-telegram-bot-api-secret-token': 'nope' },
      update,
    );
    expect(response.statusCode).toBe(401);
    expect(enqueue).not.toHaveBeenCalled();
    await app.close();
  });

  it('answers 401 and does nothing for a missing header', async () => {
    const { app, request, enqueue } = await setup();
    expect((await request('POST', url, {}, update)).statusCode).toBe(401);
    expect(enqueue).not.toHaveBeenCalled();
    await app.close();
  });

  it('answers 401 and does nothing for a wrong path secret', async () => {
    const { app, request, enqueue } = await setup();
    const response = await request('POST', '/telegram/webhook/guess', good, update);
    expect(response.statusCode).toBe(401);
    expect(enqueue).not.toHaveBeenCalled();
    await app.close();
  });

  it('does not need a session or the site origin', async () => {
    const { app, request } = await setup();
    const response = await request(
      'POST',
      url,
      { ...good, origin: 'https://api.telegram.org' },
      update,
    );
    expect(response.statusCode).toBe(200);
    await app.close();
  });

  it('answers 200 to a sender with the secrets but a body we do not use', async () => {
    const { app, request, enqueue } = await setup();
    const response = await request('POST', url, good, { hello: 'world' });
    expect(response.statusCode).toBe(200);
    expect(enqueue).not.toHaveBeenCalled();
    await app.close();
  });
});

describe('without webhook mode', () => {
  it('has no webhook route', async () => {
    const app = await buildApp({ logger: false, isProduction: false, system: fakeSystem() });
    const response = await app.inject({ method: 'POST', url: '/api/v1/telegram/webhook/x' });
    expect(response.statusCode).toBe(404);
    await app.close();
  });
});
