import { readNumberSetting, type PrismaClient } from '@degenguard/database';
import type { Redis } from 'ioredis';

import { systemClock } from '../clock.js';
import { createCreditGovernor } from '../governor.js';
import { logProviderError } from '../persistence.js';
import { createRedisTokenBucket } from '../redis-token-bucket.js';
import { createRedisUsageStore } from '../redis-usage-store.js';
import { createRateLimiter } from '../token-bucket.js';
import { createCoinGeckoClient, type CoinGeckoClientOptions } from './client.js';

/** Used when `GET /key` cannot tell us the plan limit. */
export const FALLBACK_RATE_PER_MINUTE = 400;

export function planRatePerMinute(planLimit: number | null, fraction: number): number {
  if (planLimit === null || planLimit <= 0 || fraction <= 0 || fraction > 1) {
    return FALLBACK_RATE_PER_MINUTE;
  }
  return Math.max(2, Math.floor(planLimit * fraction));
}

/** Re-reads at most once per `ttlMs`. A failed read is retried on the next call. */
export function cached<T>(read: () => Promise<T>, ttlMs: number, now: () => number) {
  let entry: { value: T; readAt: number } | undefined;
  return async () => {
    if (!entry || now() - entry.readAt >= ttlMs) {
      entry = { value: await read(), readAt: now() };
    }
    return entry.value;
  };
}

/** Builds the CoinGecko client with its shared rate limit and credit budget. */
export async function createLiveCoinGecko(
  options: Pick<CoinGeckoClientOptions, 'baseUrl' | 'apiKey' | 'fetch' | 'onInternalError'> & {
    redis: Redis;
    prisma: PrismaClient;
    namespace?: string;
  },
) {
  const { redis, prisma, namespace = 'degenguard', ...clientOptions } = options;
  let ratePerMinute = FALLBACK_RATE_PER_MINUTE;

  const client = createCoinGeckoClient({
    ...clientOptions,
    limiter: createRateLimiter(
      createRedisTokenBucket(redis, `${namespace}:rate:coingecko`),
      () => ratePerMinute,
      systemClock,
    ),
    governor: createCreditGovernor({
      store: createRedisUsageStore(redis, `${namespace}:usage:coingecko`),
      dailyBudget: cached(
        () => readNumberSetting(prisma, 'cg.daily_credit_budget'),
        60_000,
        Date.now,
      ),
      now: Date.now,
    }),
    logError: logProviderError(prisma),
  });

  const plan = await client.apiUsage();
  ratePerMinute = planRatePerMinute(
    plan.ok ? plan.data.rate_limit_request_per_minute : null,
    await readNumberSetting(prisma, 'cg.rate_limit_fraction'),
  );
  return { client, ratePerMinute, plan };
}
