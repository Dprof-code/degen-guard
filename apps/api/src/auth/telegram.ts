import { createHash, createHmac } from 'node:crypto';

import { sameHash } from './crypto.js';

export const TELEGRAM_MAX_AGE_S = 86_400;

/**
 * Checks a Telegram Login Widget payload (FR-AUTH-03): an HMAC-SHA256 over the sorted
 * fields, keyed with SHA256 of the bot token, and an `auth_date` under 24 hours old.
 * `fields` must hold exactly what Telegram sent, with `hash` still in it.
 */
export function verifyTelegramLogin(
  fields: Record<string, string | number | boolean>,
  botToken: string,
  now: Date,
): boolean {
  const { hash, ...signed } = fields;
  if (typeof hash !== 'string') return false;

  const text = Object.keys(signed)
    .sort()
    .map((key) => `${key}=${String(signed[key])}`)
    .join('\n');
  const key = createHash('sha256').update(botToken).digest();
  const expected = createHmac('sha256', key).update(text).digest('hex');
  if (!sameHash(expected, hash.toLowerCase())) return false;

  const authDate = Number(signed['auth_date']);
  const ageSeconds = now.getTime() / 1000 - authDate;
  // A date in the future is as wrong as an old one.
  return Number.isFinite(authDate) && ageSeconds >= -60 && ageSeconds <= TELEGRAM_MAX_AGE_S;
}
