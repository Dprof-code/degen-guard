import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** A session or link token: 256 random bits, only ever shown once. */
export const newToken = () => randomBytes(32).toString('base64url');

/** Tokens are random, so a plain hash is enough to keep them safe at rest. */
export const hashToken = sha256;

export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/** Bound to the address, so a code cannot be moved to another email. */
export const hashCode = (email: string, code: string) => sha256(`${email}:${code}`);

export function sameHash(a: string, b: string): boolean {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}
