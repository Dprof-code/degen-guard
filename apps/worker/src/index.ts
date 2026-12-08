import { createPrismaClient } from '@degenguard/database';
import { createRedisUsageStore, persistUsage, saveCoinGeckoUsage } from '@degenguard/market-data';
import { loadEnv } from '@degenguard/shared/env';
import { Redis } from 'ioredis';
import { pino } from 'pino';

import { runEvery } from './every.js';
import { startHeartbeat } from './heartbeat.js';
import { createQueues } from './queues.js';

const env = loadEnv();
const log = pino({ level: env.LOG_LEVEL });

// BullMQ requires unlimited retries on its connection.
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
redis.on('error', (error) => {
  log.warn({ reason: error.message }, 'redis connection error');
});

const queues = Object.values(createQueues(redis));
await Promise.all(queues.map((queue) => queue.waitUntilReady()));

const stopHeartbeat = startHeartbeat(redis, (error) => {
  log.warn({ err: error }, 'heartbeat write failed');
});
// CoinGecko counters live in Redis and are copied to api_usage_daily every hour.
const prisma = createPrismaClient(env.DATABASE_URL);
const usageStore = createRedisUsageStore(redis);
const saveUsage = saveCoinGeckoUsage(prisma);
const flushUsage = () => persistUsage(usageStore, saveUsage, Date.now());
const onFlushError = (error: unknown) => {
  log.warn({ err: error }, 'saving provider usage failed');
};
const stopUsageFlush = runEvery(3_600_000, flushUsage, onFlushError);

log.info({ queues: queues.map((queue) => queue.name), dataMode: env.DATA_MODE }, 'worker started');

async function shutdown(signal: string) {
  log.info({ signal }, 'shutting down');
  stopHeartbeat();
  stopUsageFlush();
  // A last copy, without letting a dead dependency block the shutdown.
  await Promise.race([
    flushUsage().catch(onFlushError),
    new Promise((resolve) => setTimeout(resolve, 5_000).unref()),
  ]);
  await prisma.$disconnect();
  await Promise.all(queues.map((queue) => queue.close()));
  redis.disconnect();
  log.info('worker stopped');
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void shutdown(signal));
}
