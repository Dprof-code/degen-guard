import { createPrismaClient } from '@degenguard/database';
import { loadEnv } from '@degenguard/shared/env';
import { Redis } from 'ioredis';

import { buildApp, loggerOptions } from './app.js';
import { TIER_INTERVAL_KEYS, tierIntervals } from './tier-intervals.js';

// Caddy and the compose health check expect this port.
const PORT = 4000;

const env = loadEnv();
const isProduction = process.env['NODE_ENV'] === 'production';
const prisma = createPrismaClient(env.DATABASE_URL);
// Fail fast rather than queueing commands while Redis is away.
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, commandTimeout: 2_000 });

const app = await buildApp({
  logger: loggerOptions(env.LOG_LEVEL),
  isProduction,
  rateLimitRedis: redis,
  system: {
    dataMode: env.DATA_MODE,
    pingDb: () => prisma.$queryRaw`SELECT 1`,
    pingRedis: () => redis.ping(),
    readRedis: (key) => redis.get(key),
    readTierIntervals: async () =>
      tierIntervals(
        await prisma.systemSetting.findMany({
          where: { key: { in: Object.values(TIER_INTERVAL_KEYS) } },
        }),
      ),
    now: () => new Date(),
  },
});

redis.on('error', (error) => {
  app.log.warn({ reason: error.message }, 'redis connection error');
});

async function shutdown(signal: string) {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await prisma.$disconnect();
  redis.disconnect();
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void shutdown(signal));
}

// Outside a container only this machine can reach the API.
await app.listen({ port: PORT, host: isProduction ? '0.0.0.0' : '127.0.0.1' });
