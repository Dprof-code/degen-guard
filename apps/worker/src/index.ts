import {
  createPrismaClient,
  persistScores,
  readLatestThesis,
  readNumberSetting,
  saveThesis,
} from '@degenguard/database';
import {
  createRedisUsageStore,
  persistObservations,
  persistUsage,
  readLiquidityHistory,
  saveCoinGeckoUsage,
  utcDay,
} from '@degenguard/market-data';
import { inputsHash } from '@degenguard/risk-engine';
import { ANALYZE_JOB } from '@degenguard/shared';
import { loadEnv } from '@degenguard/shared/env';
import { analyzeJobSchema } from '@degenguard/validation';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { pino } from 'pino';

import { analyzeToken, publishOutcome, type AnalyzeDeps } from './analyze-token.js';
import { runEvery } from './every.js';
import { startHeartbeat } from './heartbeat.js';
import { createProviders } from './providers.js';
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

const analyzeDeps: AnalyzeDeps = {
  providers: await createProviders(env, { redis, prisma, log }),
  budgetExhausted: async () => {
    const { credits } = await usageStore.read(utcDay(Date.now()));
    return credits >= (await readNumberSetting(prisma, 'cg.daily_credit_budget'));
  },
  readHistory: (mint) => readLiquidityHistory(prisma, mint, new Date()),
  readThesis: (mint, isSimulated) => readLatestThesis(prisma, mint, isSimulated),
  persist: async (set, sources, { analysis, positionSizeUsd, thesis }) => {
    const { tokenId, refs } = await persistObservations(prisma, set, sources);
    const hash = inputsHash(set, positionSizeUsd);
    await persistScores(prisma, {
      tokenId,
      scores: Object.values(analysis.scores),
      inputsHash: hash,
      snapshotRefs: refs,
      isSimulated: set.isSimulated,
    });
    const { step, id } = thesis;
    if (step.store === 'none') return;
    await saveThesis(prisma, {
      tokenId,
      id,
      thesis: step.thesis,
      inputsHash: hash,
      isSimulated: set.isSimulated,
    });
    // `ThesisStateChanged` (SCORING §7); monitoring will act on it.
    if (step.change) log.info({ tokenId, ...step.change }, 'thesis state changed');
  },
  store: (key, value, ttlSeconds) => redis.set(key, value, 'EX', ttlSeconds),
  remove: (key) => redis.del(key),
};

// MONITORING §6: four analyses at a time.
const analysisWorker = new Worker(
  'token-analysis',
  async (job) => {
    if (job.name !== ANALYZE_JOB) throw new Error(`unknown job ${job.name}`);
    const { outcome } = await analyzeToken(analyzeDeps, job.data);
    log.info({ jobId: job.id, outcome }, 'analysis finished');
  },
  { connection: redis, concurrency: 4 },
);
analysisWorker.on('failed', (job, error) => {
  log.error({ jobId: job?.id, err: error }, 'analysis failed');
  if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
  // The waiting request gets an answer even when the job could not finish.
  const data = analyzeJobSchema.safeParse(job.data);
  if (!data.success) return;
  void publishOutcome(analyzeDeps, data.data, { outcome: 'unavailable' }).catch(onFlushError);
});
analysisWorker.on('error', (error) => {
  log.warn({ reason: error.message }, 'analysis worker error');
});

log.info({ queues: queues.map((queue) => queue.name), dataMode: env.DATA_MODE }, 'worker started');

async function shutdown(signal: string) {
  log.info({ signal }, 'shutting down');
  stopHeartbeat();
  stopUsageFlush();
  // Lets analyses already running finish.
  await analysisWorker.close();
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
