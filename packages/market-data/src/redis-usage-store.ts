import { GOVERNOR_MODE_KEY } from '@degenguard/shared';
import type { Redis } from 'ioredis';

import type { Usage, UsageStore } from './governor.js';

const KEEP_SECONDS = 8 * 86_400;

const toUsage = (hash: Record<string, string>): Usage => ({
  calls: Number(hash['calls'] ?? 0),
  credits: Number(hash['credits'] ?? 0),
  errors: Number(hash['errors'] ?? 0),
  rateLimited: Number(hash['rateLimited'] ?? 0),
});

export function createRedisUsageStore(
  redis: Redis,
  prefix = 'degenguard:usage:coingecko',
  modeKey: string = GOVERNOR_MODE_KEY,
): UsageStore {
  const read = async (day: string) => toUsage(await redis.hgetall(`${prefix}:${day}`));

  return {
    async add(day, delta) {
      const key = `${prefix}:${day}`;
      await redis
        .multi()
        .hincrby(key, 'calls', delta.calls)
        // Fractional: a WebSocket message costs 0.1 credit.
        .hincrbyfloat(key, 'credits', delta.credits)
        .hincrby(key, 'errors', delta.errors)
        .hincrby(key, 'rateLimited', delta.rateLimited)
        .expire(key, KEEP_SECONDS)
        .exec();
      return read(day);
    },
    read,
    async publishMode(mode, expiresAtMs) {
      await redis.set(modeKey, mode, 'PXAT', expiresAtMs);
    },
  };
}
