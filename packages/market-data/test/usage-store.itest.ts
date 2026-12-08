import { Redis } from 'ioredis';
import { afterAll, describe, expect, it } from 'vitest';

import { createRedisUsageStore } from '../src/redis-usage-store.js';

const redis = new Redis(process.env['REDIS_URL'] ?? 'redis://localhost:6390');
const prefix = `degenguard:test:${String(process.pid)}:usage`;
const modeKey = `${prefix}:mode`;

afterAll(async () => {
  const keys = await redis.keys(`${prefix}*`);
  if (keys.length > 0) await redis.del(...keys);
  redis.disconnect();
});

describe('Redis usage store', () => {
  it('accumulates counters, including fractional credits', async () => {
    const store = createRedisUsageStore(redis, prefix, modeKey);

    await store.add('2026-12-08', { calls: 1, credits: 1, errors: 0, rateLimited: 0 });
    const total = await store.add('2026-12-08', {
      calls: 1,
      credits: 0.1,
      errors: 1,
      rateLimited: 0,
    });

    expect(total).toEqual({ calls: 2, credits: 1.1, errors: 1, rateLimited: 0 });
    expect(await redis.ttl(`${prefix}:2026-12-08`)).toBeGreaterThan(7 * 86_400);
  });

  it('publishes the mode with an expiry', async () => {
    const store = createRedisUsageStore(redis, prefix, modeKey);

    await store.publishMode('slow', Date.now() + 60_000);

    expect(await redis.get(modeKey)).toBe('slow');
    expect(await redis.pttl(modeKey)).toBeGreaterThan(50_000);
  });
});
