import type { Redis } from 'ioredis';

import type { TokenBucket } from './token-bucket.js';

const IDLE_EXPIRY_MS = 120_000;

// Same rule as bucketStep(), run inside Redis so every process shares one bucket.
const TAKE = `
local rate, now = tonumber(ARGV[1]), tonumber(ARGV[2])
local burst = tonumber(ARGV[4])
if burst == 0 then burst = math.max(1, math.floor(rate / 10)) end
local per_ms = (rate - burst) / 60000
local stored = redis.call('HMGET', KEYS[1], 'tokens', 'at', 'paused')
local tokens = tonumber(stored[1]) or burst
local at = tonumber(stored[2]) or now
local paused = tonumber(stored[3]) or 0
if now < paused then return math.ceil(paused - now) end
tokens = math.min(burst, tokens + math.max(0, now - at) * per_ms)
local wait = 0
if tokens >= 1 - 1e-9 then tokens = tokens - 1 else wait = math.ceil((1 - tokens) / per_ms) end
redis.call('HSET', KEYS[1], 'tokens', tostring(tokens), 'at', math.max(at, now), 'paused', paused)
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[3]))
return wait
`;

const PAUSE = `
local until_ms, now = tonumber(ARGV[1]), tonumber(ARGV[2])
local paused = math.max(until_ms, tonumber(redis.call('HGET', KEYS[1], 'paused')) or 0)
redis.call('HSET', KEYS[1], 'tokens', 0, 'at', until_ms, 'paused', paused)
redis.call('PEXPIRE', KEYS[1], math.ceil(paused - now) + tonumber(ARGV[3]))
return 1
`;

export function createRedisTokenBucket(
  redis: Redis,
  key: string,
  options: { now?: () => number; burst?: number } = {},
): TokenBucket {
  const { now = Date.now, burst = 0 } = options;
  return {
    async take(ratePerMinute, at) {
      return Number(await redis.eval(TAKE, 1, key, ratePerMinute, at, IDLE_EXPIRY_MS, burst));
    },
    async pause(untilMs) {
      await redis.eval(PAUSE, 1, key, untilMs, now(), IDLE_EXPIRY_MS);
    },
  };
}
