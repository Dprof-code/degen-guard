import type { PrismaClient } from '@degenguard/database';
import { createSolanaRpc } from '@degenguard/solana';
import type { Redis } from 'ioredis';

import { systemClock } from './clock.js';
import { createJupiterClient, type JupiterClientOptions } from './jupiter/client.js';
import { createExitQuotes } from './jupiter/exit-quotes.js';
import { logProviderError } from './persistence.js';
import { createRedisTokenBucket } from './redis-token-bucket.js';
import { createRateLimiter } from './token-bucket.js';

// 80 % of what the free tiers allow. Short bursts stay small because Jupiter counts
// a 10 s window (10 requests) and Helius a 1 s window (10 requests).
export const JUPITER_RATE = { perMinute: 48, burst: 2 };
export const SOLANA_RATE = { perMinute: 480, burst: 2 };

type Shared = { redis: Redis; prisma: PrismaClient; fetch?: typeof fetch; namespace?: string };

const limiter = (shared: Shared, provider: string, rate: { perMinute: number; burst: number }) =>
  createRateLimiter(
    createRedisTokenBucket(shared.redis, `${shared.namespace ?? 'degenguard'}:rate:${provider}`, {
      burst: rate.burst,
    }),
    () => rate.perMinute,
    systemClock,
  );

export function createLiveJupiter(
  options: Shared & Pick<JupiterClientOptions, 'baseUrl' | 'apiKey' | 'timeoutMs'>,
) {
  return createJupiterClient({
    baseUrl: options.baseUrl,
    apiKey: options.apiKey,
    fetch: options.fetch,
    timeoutMs: options.timeoutMs,
    limiter: limiter(options, 'jupiter', JUPITER_RATE),
    logError: logProviderError(options.prisma),
  });
}

/** Jupiter quotes cached in Redis, so every process shares them for a minute. */
export function createLiveExitQuotes(
  options: Parameters<typeof createLiveJupiter>[0] & Pick<Shared, 'redis' | 'namespace'>,
) {
  const prefix = `${options.namespace ?? 'degenguard'}:quote:`;
  return createExitQuotes({
    jupiter: createLiveJupiter(options),
    store: {
      read: (key) => options.redis.get(prefix + key),
      write: (key, value, ttlMs) => options.redis.set(prefix + key, value, 'PX', ttlMs),
    },
  });
}

export function createLiveSolanaRpc(options: Shared & { url: string; timeoutMs?: number }) {
  const log = logProviderError(options.prisma);
  return createSolanaRpc({
    url: options.url,
    fetch: options.fetch,
    timeoutMs: options.timeoutMs,
    limiter: limiter(options, 'solana', SOLANA_RATE),
    onFailure: ({ method, ...failure }) =>
      log({ provider: 'solana_rpc', endpoint: method ?? 'getAccountInfo', ...failure }),
  });
}
