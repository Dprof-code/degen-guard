import type { PrismaClient } from '@degenguard/database';
import { Redis } from 'ioredis';
import { afterAll, describe, expect, it } from 'vitest';

import { createLiveCoinGecko } from '../src/coingecko/live.js';

const redis = new Redis(process.env['REDIS_URL'] ?? 'redis://localhost:6390');
const namespace = `degenguard:test:${String(process.pid)}:live`;

// Settings are never seeded here, so the documented defaults apply.
const prisma = {
  systemSetting: { findUnique: () => Promise.resolve(null) },
  providerError: { create: () => Promise.resolve() },
} as unknown as PrismaClient;

afterAll(async () => {
  const keys = await redis.keys(`${namespace}*`);
  // The governor mode key is not namespaced; this test is the only writer here.
  await redis.del(...keys, 'degenguard:governor:mode');
  redis.disconnect();
});

describe('createLiveCoinGecko', () => {
  it('sets the rate from the plan and counts the call', async () => {
    const { ratePerMinute } = await createLiveCoinGecko({
      baseUrl: 'https://pro-api.example.test/api/v3',
      apiKey: 'test-key',
      redis,
      prisma,
      namespace,
      fetch: () =>
        Promise.resolve(
          Response.json({
            plan: 'Analyst',
            rate_limit_request_per_minute: 250,
            monthly_call_credit: 1,
            current_remaining_monthly_calls: 1,
          }),
        ),
    });
    const day = new Date().toISOString().slice(0, 10);

    expect(ratePerMinute).toBe(200);
    expect(await redis.hget(`${namespace}:usage:coingecko:${day}`, 'credits')).toBe('1');
  });
});
