import { createHash, createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { verifyTelegramLogin } from './telegram.js';

const TOKEN = 'test-bot-token';
const NOW = new Date('2026-12-09T12:00:00Z');
const authDate = Math.floor(NOW.getTime() / 1000) - 60;

function signed(fields: Record<string, string | number>, token = TOKEN) {
  const text = Object.keys(fields)
    .sort()
    .map((key) => `${key}=${String(fields[key])}`)
    .join('\n');
  const hash = createHmac('sha256', createHash('sha256').update(token).digest())
    .update(text)
    .digest('hex');
  return { ...fields, hash };
}

const base = { id: 123, first_name: 'Tobi', username: 'tobi', auth_date: authDate };

describe('verifyTelegramLogin', () => {
  it('accepts a correctly signed payload', () => {
    expect(verifyTelegramLogin(signed(base), TOKEN, NOW)).toBe(true);
  });

  it('rejects a changed field, a wrong token and a missing hash', () => {
    expect(verifyTelegramLogin({ ...signed(base), id: 124 }, TOKEN, NOW)).toBe(false);
    expect(verifyTelegramLogin(signed(base, 'other-token'), TOKEN, NOW)).toBe(false);
    expect(verifyTelegramLogin(base, TOKEN, NOW)).toBe(false);
    expect(verifyTelegramLogin({ ...base, hash: 'abc' }, TOKEN, NOW)).toBe(false);
  });

  it('rejects an old or future auth_date even when signed', () => {
    const old = Math.floor(NOW.getTime() / 1000) - 86_401;
    expect(verifyTelegramLogin(signed({ ...base, auth_date: old }), TOKEN, NOW)).toBe(false);
    const future = Math.floor(NOW.getTime() / 1000) + 3600;
    expect(verifyTelegramLogin(signed({ ...base, auth_date: future }), TOKEN, NOW)).toBe(false);
  });
});
