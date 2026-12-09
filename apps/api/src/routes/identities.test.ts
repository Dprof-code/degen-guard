import { createHash, createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { buildApp } from '../app.js';
import { memoryAuthStore, memoryKeyValue } from '../auth/memory.js';
import { fakeSystem } from '../test-support.js';

const ORIGIN = 'http://localhost:3000';
const TOKEN = 'test-bot-token';
const NOW = new Date('2026-12-09T12:00:00Z');

async function setup(configured = true) {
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
      ...(configured ? { telegramBotToken: TOKEN } : {}),
    },
  });
  const request = (
    method: 'POST' | 'DELETE' | 'GET',
    url: string,
    payload?: object,
    cookie?: string,
  ) =>
    app.inject({
      method,
      url,
      ...(payload ? { payload } : {}),
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
    });
  const emailSession = async (email: string) => {
    await request('POST', '/api/v1/auth/email/start', { email });
    const code = /code is (\d{6})/.exec(sent.at(-1)?.text ?? '')?.[1] ?? '';
    const response = await request('POST', '/api/v1/auth/email/verify', { email, code });
    return `dg_session=${String(response.cookies[0]?.value)}`;
  };
  return { app, request, emailSession };
}

function widget(id: number, token = TOKEN) {
  const fields = { id, first_name: 'Tobi', auth_date: Math.floor(NOW.getTime() / 1000) - 30 };
  const text = Object.entries(fields)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${String(value)}`)
    .join('\n');
  const hash = createHmac('sha256', createHash('sha256').update(token).digest())
    .update(text)
    .digest('hex');
  return { ...fields, hash };
}

const errorCode = (response: { json: () => unknown }) =>
  (response.json() as { error: { code: string } }).error.code;

describe('Telegram sign-in', () => {
  it('signs in with a correctly signed payload', async () => {
    const { app, request } = await setup();
    const response = await request('POST', '/api/v1/auth/telegram/verify', widget(555));
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      isNewUser: true,
      user: { identities: [{ provider: 'telegram', subject: '555' }] },
    });
    expect(response.cookies[0]?.name).toBe('dg_session');
    await app.close();
  });

  it('rejects a tampered hash and a payload signed with another token', async () => {
    const { app, request } = await setup();
    const tampered = await request('POST', '/api/v1/auth/telegram/verify', {
      ...widget(555),
      id: 556,
    });
    expect(tampered.statusCode).toBe(401);
    expect(errorCode(tampered)).toBe('ERR_TELEGRAM_HASH_INVALID');
    const other = await request('POST', '/api/v1/auth/telegram/verify', widget(555, 'wrong'));
    expect(errorCode(other)).toBe('ERR_TELEGRAM_HASH_INVALID');
    await app.close();
  });

  it('answers 503 when no bot token is configured', async () => {
    const { app, request } = await setup(false);
    const response = await request('POST', '/api/v1/auth/telegram/verify', widget(555));
    expect(response.statusCode).toBe(503);
    await app.close();
  });

  it('links to a signed-in account, and refuses one owned by someone else', async () => {
    const { app, request, emailSession } = await setup();
    const owner = await request('POST', '/api/v1/auth/telegram/verify', widget(777));
    expect(owner.statusCode).toBe(200);

    const cookie = await emailSession('a@example.com');
    const clash = await request(
      'POST',
      '/api/v1/auth/telegram/verify',
      { ...widget(777), link: true },
      cookie,
    );
    expect(clash.statusCode).toBe(409);
    expect(errorCode(clash)).toBe('ERR_IDENTITY_IN_USE');

    const linked = await request(
      'POST',
      '/api/v1/auth/telegram/verify',
      { ...widget(888), link: true },
      cookie,
    );
    expect(linked.statusCode).toBe(200);
    const me = await request('GET', '/api/v1/me', undefined, cookie);
    expect(me.json<{ identities: unknown[] }>().identities).toHaveLength(2);
    await app.close();
  });
});

describe('unlinking identities', () => {
  type Me = { identities: { id: string; provider: string }[] };

  it('removes one identity but never the last', async () => {
    const { app, request, emailSession } = await setup();
    const cookie = await emailSession('a@example.com');
    await request('POST', '/api/v1/auth/telegram/verify', { ...widget(888), link: true }, cookie);
    const before = (await request('GET', '/api/v1/me', undefined, cookie)).json<Me>();
    const telegram = before.identities.find((i) => i.provider === 'telegram');
    const email = before.identities.find((i) => i.provider === 'email');

    expect(
      (await request('DELETE', `/api/v1/me/identities/${telegram?.id ?? ''}`, undefined, cookie))
        .statusCode,
    ).toBe(204);
    const last = await request(
      'DELETE',
      `/api/v1/me/identities/${email?.id ?? ''}`,
      undefined,
      cookie,
    );
    expect(last.statusCode).toBe(409);
    expect(errorCode(last)).toBe('ERR_LAST_IDENTITY');
    await app.close();
  });

  it("answers 404 for another user's identity, and for one that does not exist", async () => {
    const { app, request, emailSession } = await setup();
    const alice = await emailSession('alice@example.com');
    const bobCookie = await emailSession('bob@example.com');
    await request(
      'POST',
      '/api/v1/auth/telegram/verify',
      { ...widget(999), link: true },
      bobCookie,
    );
    const bob = (await request('GET', '/api/v1/me', undefined, bobCookie)).json<Me>();
    const bobsId = bob.identities[0]?.id ?? '';

    expect(
      (await request('DELETE', `/api/v1/me/identities/${bobsId}`, undefined, alice)).statusCode,
    ).toBe(404);
    const missing = '0193aaaa-0000-7000-8000-000000000000';
    expect(
      (await request('DELETE', `/api/v1/me/identities/${missing}`, undefined, alice)).statusCode,
    ).toBe(404);
    // Bob is untouched.
    const after = (await request('GET', '/api/v1/me', undefined, bobCookie)).json<Me>();
    expect(after.identities).toHaveLength(2);
    await app.close();
  });

  it('needs a session', async () => {
    const { app, request } = await setup();
    const response = await request(
      'DELETE',
      '/api/v1/me/identities/0193aaaa-0000-7000-8000-000000000000',
    );
    expect(response.statusCode).toBe(401);
    await app.close();
  });
});
