/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access -- test helper reads loosely typed JSON */
import { describe, expect, it } from 'vitest';

import { buildApp } from '../app.js';
import { memoryAuthStore, memoryKeyValue } from '../auth/memory.js';
import { fakeSystem } from '../test-support.js';

const ORIGIN = 'http://localhost:3000';

const body = (response: { json: () => unknown }) => response.json() as Record<string, any>;

async function setup(adminEmails: string[] = []) {
  const memory = memoryAuthStore();
  const sent: { to: string; text: string }[] = [];
  const app = await buildApp({
    logger: false,
    isProduction: false,
    system: fakeSystem(),
    auth: {
      store: memory.store,
      kv: memoryKeyValue(),
      mail: (email) => {
        sent.push(email);
        return Promise.resolve();
      },
      now: () => new Date('2026-12-09T12:00:00Z'),
      isProduction: false,
      adminEmails,
      appUrl: ORIGIN,
    },
  });
  const post = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
    app.inject({
      method: 'POST',
      url,
      payload: payload as object,
      headers: { origin: ORIGIN, ...headers },
    });
  const lastCode = () => /code is (\d{6})/.exec(sent.at(-1)?.text ?? '')?.[1] ?? '';
  const signIn = async (email: string) => {
    await post('/api/v1/auth/email/start', { email });
    const response = await post('/api/v1/auth/email/verify', { email, code: lastCode() });
    const cookie = String(response.cookies[0]?.value);
    return { response, cookie: `dg_session=${cookie}` };
  };
  return { app, post, sent, lastCode, signIn, memory };
}

describe('email sign-in', () => {
  it('signs in with a mailed code and sets a hardened cookie', async () => {
    const { app, post, sent, lastCode } = await setup();
    const start = await post('/api/v1/auth/email/start', { email: 'Tobi@Example.com' });
    expect(start.json()).toEqual({ sent: true, expiresInSeconds: 600, resendAllowedInSeconds: 30 });
    expect(sent[0]?.to).toBe('tobi@example.com');

    const verify = await post('/api/v1/auth/email/verify', {
      email: 'tobi@example.com',
      code: lastCode(),
    });
    expect(verify.statusCode).toBe(200);
    expect(verify.json()).toMatchObject({ isNewUser: true, user: { role: 'user' } });
    const cookie = verify.cookies[0];
    expect(cookie).toMatchObject({
      name: 'dg_session',
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
    });
    await app.close();
  });

  it('stores only a hash of the session token', async () => {
    const { app, signIn, memory } = await setup();
    const { cookie } = await signIn('a@example.com');
    const token = cookie.replace('dg_session=', '');
    expect(memory.sessions.has(token)).toBe(false);
    expect(memory.sessions.has(memory.hashToken(token))).toBe(true);
    await app.close();
  });

  it('refuses a second code request within 30 seconds', async () => {
    const { app, post } = await setup();
    await post('/api/v1/auth/email/start', { email: 'a@example.com' });
    const again = await post('/api/v1/auth/email/start', { email: 'a@example.com' });
    expect(again.statusCode).toBe(429);
    await app.close();
  });

  it('locks after 5 wrong codes, even for the right one', async () => {
    const { app, post, lastCode } = await setup();
    await post('/api/v1/auth/email/start', { email: 'a@example.com' });
    const right = lastCode();
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      const attempt = await post('/api/v1/auth/email/verify', {
        email: 'a@example.com',
        code: wrong,
      });
      expect(attempt.statusCode).toBe(401);
      expect(body(attempt)['error'].code).toBe('ERR_CODE_INVALID');
    }
    const locked = await post('/api/v1/auth/email/verify', { email: 'a@example.com', code: right });
    expect(locked.statusCode).toBe(429);
    await app.close();
  });

  it('accepts a code only once', async () => {
    const { app, post, lastCode } = await setup();
    await post('/api/v1/auth/email/start', { email: 'a@example.com' });
    const code = lastCode();
    expect(
      (await post('/api/v1/auth/email/verify', { email: 'a@example.com', code })).statusCode,
    ).toBe(200);
    expect(
      (await post('/api/v1/auth/email/verify', { email: 'a@example.com', code })).statusCode,
    ).toBe(401);
    await app.close();
  });

  it('does not accept a code for another address', async () => {
    const { app, post, lastCode } = await setup();
    await post('/api/v1/auth/email/start', { email: 'a@example.com' });
    const response = await post('/api/v1/auth/email/verify', {
      email: 'b@example.com',
      code: lastCode(),
    });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('makes ADMIN_EMAILS addresses admins', async () => {
    const { app, signIn } = await setup(['boss@example.com']);
    const { response } = await signIn('boss@example.com');
    expect(body(response)['user'].role).toBe('admin');
    await app.close();
  });
});

describe('session and account routes', () => {
  it('rejects /me without a session and serves it with one', async () => {
    const { app, signIn } = await setup();
    expect((await app.inject({ method: 'GET', url: '/api/v1/me' })).statusCode).toBe(401);
    const { cookie } = await signIn('a@example.com');
    const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      identities: [{ provider: 'email', subject: 'a@example.com' }],
      settings: { defaultExitSizeUsd: '500', timezone: 'UTC' },
      telegram: { linked: false },
    });
    await app.close();
  });

  it('updates settings and rejects unknown ones', async () => {
    const { app, signIn } = await setup();
    const { cookie } = await signIn('a@example.com');
    const patch = (payload: object) =>
      app.inject({
        method: 'PATCH',
        url: '/api/v1/me/settings',
        payload,
        headers: { origin: ORIGIN, cookie },
      });
    const ok = await patch({ defaultExitSizeUsd: 2000, timezone: 'Africa/Lagos' });
    expect(ok.json()).toMatchObject({ defaultExitSizeUsd: '2000.00', timezone: 'Africa/Lagos' });
    expect((await patch({ timezone: 'Mars/Base' })).statusCode).toBe(422);
    expect((await patch({ role: 'admin' })).statusCode).toBe(422);
    await app.close();
  });

  it('logs out: the old cookie stops working', async () => {
    const { app, post, signIn } = await setup();
    const { cookie } = await signIn('a@example.com');
    expect((await post('/api/v1/auth/logout', {}, { cookie })).statusCode).toBe(204);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie } })).statusCode,
    ).toBe(401);
    await app.close();
  });

  it('refuses changes that do not come from our site', async () => {
    const { app, signIn } = await setup();
    const { cookie } = await signIn('a@example.com');
    for (const headers of [{ cookie }, { cookie, origin: 'https://evil.example' }]) {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/v1/me/settings',
        payload: { timezone: 'UTC' },
        headers,
      });
      expect(response.statusCode).toBe(403);
      expect(body(response)['error'].code).toBe('ERR_FORBIDDEN');
    }
    await app.close();
  });

  it('ignores an unknown or garbled cookie', async () => {
    const { app } = await setup();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { cookie: 'dg_session=not-a-real-token' },
    });
    expect(response.statusCode).toBe(401);
    await app.close();
  });
});
