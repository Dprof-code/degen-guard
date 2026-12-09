import type { Redis } from 'ioredis';

/** Short-lived keys: sign-in codes and attempt counters. */
export type KeyValue = {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string, ttlSeconds: number) => Promise<unknown>;
  del: (key: string) => Promise<unknown>;
  /** Adds one and returns the new count; the window starts with the first. */
  count: (key: string, windowSeconds: number) => Promise<number>;
};

export const redisKeyValue = (redis: Redis, prefix = 'degenguard:auth:'): KeyValue => ({
  get: (key) => redis.get(prefix + key),
  set: (key, value, ttl) => redis.set(prefix + key, value, 'EX', ttl),
  del: (key) => redis.del(prefix + key),
  async count(key, windowSeconds) {
    const total = await redis.incr(prefix + key);
    if (total === 1) await redis.expire(prefix + key, windowSeconds);
    return total;
  },
});
