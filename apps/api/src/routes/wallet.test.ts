import { generateKeyPairSync, sign } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { buildApp } from '../app.js';
import { memoryAuthStore, memoryKeyValue } from '../auth/memory.js';
import { fakeSystem } from '../test-support.js';

const ORIGIN = 'http://localhost:3000';
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58(bytes: Uint8Array): string {
  let number = BigInt(`0x${Buffer.from(bytes).toString('hex') || '0'}`);
  let out = '';
  for (; number > 0n; number /= 58n) out = `${ALPHABET.charAt(Number(number % 58n))}${out}`;
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = `1${out}`;
  }
  return out;
}

function wallet() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return {
    address: base58(raw),
    signText: (text: string) => base58(sign(null, Buffer.from(text), privateKey)),
  };
}

async function setup(clock = { now: new Date('2026-12-09T12:00:00Z') }) {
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
      now: () => clock.now,
      isProduction: false,
      adminEmails: [],
      appUrl: ORIGIN,
    },
  });
  const post = (url: string, payload: object, cookie?: string) =>
    app.inject({
      method: 'POST',
      url,
      payload,
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
    });
  const challenge = async (publicKey: string) =>
    (await post('/api/v1/auth/wallet/nonce', { publicKey })).json<{
      nonce: string;
      message: string;
    }>();
  const errorCode = (response: { json: () => unknown }) =>
    (response.json() as { error: { code: string } }).error.code;
  return { app, post, challenge, errorCode, sent, clock };
}

describe('wallet sign-in', () => {
  it('turns a valid signature into a session', async () => {
    const { app, post, challenge } = await setup();
    const owner = wallet();
    const { message } = await challenge(owner.address);
    expect(message).toContain('localhost:3000 wants you to sign in');
    const response = await post('/api/v1/auth/wallet/verify', {
      publicKey: owner.address,
      message,
      signature: owner.signText(message),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      isNewUser: true,
      user: { identities: [{ provider: 'wallet', subject: owner.address }] },
    });
    expect(response.cookies[0]?.name).toBe('dg_session');
    // The same wallet comes back to the same account.
    const second = await challenge(owner.address);
    const again = await post('/api/v1/auth/wallet/verify', {
      publicKey: owner.address,
      message: second.message,
      signature: owner.signText(second.message),
    });
    expect(again.json()).toMatchObject({ isNewUser: false });
    await app.close();
  });

  it('refuses a reused nonce', async () => {
    const { app, post, challenge, errorCode } = await setup();
    const owner = wallet();
    const { message } = await challenge(owner.address);
    const body = { publicKey: owner.address, message, signature: owner.signText(message) };
    expect((await post('/api/v1/auth/wallet/verify', body)).statusCode).toBe(200);
    const replay = await post('/api/v1/auth/wallet/verify', body);
    expect(replay.statusCode).toBe(401);
    expect(errorCode(replay)).toBe('ERR_NONCE_EXPIRED');
    await app.close();
  });

  it('refuses an expired message', async () => {
    const { app, post, challenge, errorCode, clock } = await setup();
    const owner = wallet();
    const { message } = await challenge(owner.address);
    clock.now = new Date('2026-12-09T12:10:01Z');
    const response = await post('/api/v1/auth/wallet/verify', {
      publicKey: owner.address,
      message,
      signature: owner.signText(message),
    });
    expect(errorCode(response)).toBe('ERR_NONCE_EXPIRED');
    await app.close();
  });

  it('refuses a message for another domain, even when correctly signed', async () => {
    const { app, post, challenge, errorCode } = await setup();
    const owner = wallet();
    const { message } = await challenge(owner.address);
    const phishing = message.replace('localhost:3000 wants', 'evil.example wants');
    const response = await post('/api/v1/auth/wallet/verify', {
      publicKey: owner.address,
      message: phishing,
      signature: owner.signText(phishing),
    });
    expect(errorCode(response)).toBe('ERR_SIGNATURE_INVALID');
    await app.close();
  });

  it('refuses a tampered message and a signature from another key', async () => {
    const { app, post, challenge, errorCode } = await setup();
    const owner = wallet();
    const { message } = await challenge(owner.address);
    const signature = owner.signText(message);
    const tampered = await post('/api/v1/auth/wallet/verify', {
      publicKey: owner.address,
      message: message.replace('Version: 1', 'Version: 2'),
      signature,
    });
    expect(errorCode(tampered)).toBe('ERR_SIGNATURE_INVALID');

    const stranger = wallet();
    const fresh = await challenge(owner.address);
    const forged = await post('/api/v1/auth/wallet/verify', {
      publicKey: owner.address,
      message: fresh.message,
      signature: stranger.signText(fresh.message),
    });
    expect(errorCode(forged)).toBe('ERR_SIGNATURE_INVALID');
    await app.close();
  });

  it('does not let one wallet use a nonce issued to another', async () => {
    const { app, post, challenge, errorCode } = await setup();
    const owner = wallet();
    const thief = wallet();
    const { message } = await challenge(owner.address);
    const stolen = message.replace(owner.address, thief.address);
    const response = await post('/api/v1/auth/wallet/verify', {
      publicKey: thief.address,
      message: stolen,
      signature: thief.signText(stolen),
    });
    expect(errorCode(response)).toBe('ERR_SIGNATURE_INVALID');
    await app.close();
  });

  it('rejects a public key that is not a Solana address', async () => {
    const { app, post } = await setup();
    expect((await post('/api/v1/auth/wallet/nonce', { publicKey: 'nope' })).statusCode).toBe(422);
    await app.close();
  });
});

describe('linking a wallet', () => {
  const emailSession = async (ctx: Awaited<ReturnType<typeof setup>>, email: string) => {
    await ctx.post('/api/v1/auth/email/start', { email });
    const code = /code is (\d{6})/.exec(ctx.sent.at(-1)?.text ?? '')?.[1] ?? '';
    const response = await ctx.post('/api/v1/auth/email/verify', { email, code });
    return `dg_session=${String(response.cookies[0]?.value)}`;
  };
  const linkWallet = async (
    ctx: Awaited<ReturnType<typeof setup>>,
    cookie: string,
    w: ReturnType<typeof wallet>,
  ) => {
    const { message } = await ctx.challenge(w.address);
    return ctx.post(
      '/api/v1/auth/wallet/verify',
      { publicKey: w.address, message, signature: w.signText(message), link: true },
      cookie,
    );
  };

  it('adds the wallet to the signed-in account', async () => {
    const ctx = await setup();
    const cookie = await emailSession(ctx, 'a@example.com');
    const owner = wallet();
    const response = await linkWallet(ctx, cookie, owner);
    expect(response.statusCode).toBe(200);
    expect(response.json<{ user: { identities: unknown[] } }>().user.identities).toHaveLength(2);
    await ctx.app.close();
  });

  it('answers ERR_IDENTITY_IN_USE when another account owns the wallet', async () => {
    const ctx = await setup();
    const owner = wallet();
    // First account signs up with the wallet.
    const { message } = await ctx.challenge(owner.address);
    await ctx.post('/api/v1/auth/wallet/verify', {
      publicKey: owner.address,
      message,
      signature: owner.signText(message),
    });
    const cookie = await emailSession(ctx, 'b@example.com');
    const response = await linkWallet(ctx, cookie, owner);
    expect(response.statusCode).toBe(409);
    expect(ctx.errorCode(response)).toBe('ERR_IDENTITY_IN_USE');
    await ctx.app.close();
  });

  it('needs a session in link mode', async () => {
    const ctx = await setup();
    const owner = wallet();
    const response = await linkWallet(ctx, '', owner);
    expect(response.statusCode).toBe(401);
    await ctx.app.close();
  });
});
