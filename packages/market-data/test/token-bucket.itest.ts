import { Redis } from 'ioredis';
import { afterAll, describe, expect, it } from 'vitest';

import { createRedisTokenBucket } from '../src/redis-token-bucket.js';
import { createMemoryTokenBucket, type TokenBucket } from '../src/token-bucket.js';

const redis = new Redis(process.env['REDIS_URL'] ?? 'redis://localhost:6390');
const prefix = `degenguard:test:${String(process.pid)}`;

afterAll(async () => {
  const keys = await redis.keys(`${prefix}:*`);
  if (keys.length > 0) await redis.del(...keys);
  redis.disconnect();
});

/** Takes, advances time and pauses in a fixed pattern, recording every answer. */
async function exercise(bucket: TokenBucket, start: number) {
  const answers: number[] = [];
  let now = start;
  for (let step = 0; step < 600; step++) {
    if (step === 300) await bucket.pause(now + 30_000);
    const wait = await bucket.take(400, now);
    answers.push(wait);
    now += step % 7 === 0 ? wait : step % 11;
  }
  return answers;
}

describe('Redis token bucket', () => {
  it('answers exactly like the in-memory rule', async () => {
    const start = Date.now();
    const expected = await exercise(createMemoryTokenBucket(), start);
    const actual = await exercise(createRedisTokenBucket(redis, `${prefix}:parity`), start);

    expect(actual).toEqual(expected);
  });

  it('honours a custom burst the same way', async () => {
    const start = Date.now();
    const expected = await exercise(createMemoryTokenBucket(2), start);
    const bucket = createRedisTokenBucket(redis, `${prefix}:burst`, { burst: 2 });

    expect(await exercise(bucket, start)).toEqual(expected);
  });

  it('is shared by every client using the same key', async () => {
    const key = `${prefix}:shared`;
    const now = Date.now();
    const first = createRedisTokenBucket(redis, key);
    const second = createRedisTokenBucket(redis, key);

    await first.pause(now + 30_000);

    expect(await second.take(400, now)).toBeGreaterThan(29_000);
    expect(await redis.pttl(key)).toBeGreaterThan(30_000);
  });
});
