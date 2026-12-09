import {
  createPrismaClient,
  persistScores,
  readLatestThesis,
  readNumberSetting,
  readTierTokens,
  readTokenWatchers,
  saveThesis,
  writeTierAssignments,
} from '@degenguard/database';
import {
  createRedisUsageStore,
  parseSources,
  persistObservations,
  persistUsage,
  readLiquidityHistory,
  saveCoinGeckoUsage,
  serializeSources,
  SOURCES_TTL_S,
  sourcesKey,
  utcDay,
} from '@degenguard/market-data';
import { inputsHash } from '@degenguard/risk-engine';
import {
  ANALYZE_JOB,
  DEFAULT_POSITION_SIZE_USD,
  GOVERNOR_MODE_KEY,
  GovernorMode,
  MONITORING_JOBS,
  RefreshKind,
  TIER_SCHEDULE,
  type Tier,
} from '@degenguard/shared';
import { loadEnv } from '@degenguard/shared/env';
import { analyzeJobSchema, refreshJobSchema } from '@degenguard/validation';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { pino } from 'pino';

import { analyzeToken, publishOutcome, type AnalyzeDeps } from './analyze-token.js';
import { assignTiersJob } from './monitoring/assign.js';
import { refreshTier, type RefreshDeps } from './monitoring/refresh.js';
import { registerSchedulers } from './monitoring/schedule.js';
import { scoreToken } from './monitoring/score-token.js';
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
  persist: async (set, sources, { analysis, positionSizeUsd, thesis, only: scoredOnly }) => {
    const { tokenId, refs } = await persistObservations(prisma, set, sources, scoredOnly);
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
  cacheSources: (mint, sources) =>
    redis.set(sourcesKey(mint), serializeSources(sources), 'EX', SOURCES_TTL_S),
};

const sourcesCache = {
  readSources: async (mint: string) => parseSources(await redis.get(sourcesKey(mint))),
  writeSources: (mint: string, sources: Parameters<typeof serializeSources>[0]) =>
    redis.set(sourcesKey(mint), serializeSources(sources), 'EX', SOURCES_TTL_S),
};

const tokenQueue = createQueues(redis)['token-analysis'];
const enqueueAnalyze = (mint: string) =>
  tokenQueue.add(
    ANALYZE_JOB,
    { mint, positionSizeUsd: DEFAULT_POSITION_SIZE_USD },
    {
      jobId: `${ANALYZE_JOB}-${mint}-${DEFAULT_POSITION_SIZE_USD}`,
      priority: 3,
      attempts: 2,
      removeOnComplete: true,
      removeOnFail: true,
    },
  );

const POOL_INTERVAL_KEYS = {
  1: 'tiers.t1_pool_refresh_s',
  2: 'tiers.t2_pool_refresh_s',
  3: 'tiers.t3_pool_refresh_s',
} as const satisfies Record<Tier, string>;

const refreshDeps: RefreshDeps = {
  ...sourcesCache,
  providers: analyzeDeps.providers,
  tierTokens: (tier) => readTierTokens(prisma, tier),
  governorMode: async () => {
    const stored = await redis.get(GOVERNOR_MODE_KEY);
    return GovernorMode.find((mode) => mode === stored) ?? 'normal';
  },
  intervalS: async (tier, kind) =>
    kind === 'pools'
      ? readNumberSetting(prisma, POOL_INTERVAL_KEYS[tier])
      : TIER_SCHEDULE[tier][kind],
  // One score per refresh and kind, and a repeat in the same window joins it.
  enqueueScore: (mint, kind) =>
    tokenQueue.add(
      MONITORING_JOBS.scoreToken,
      { mint, fresh: [kind] },
      {
        jobId: `${MONITORING_JOBS.scoreToken}-${mint}-${kind}-${String(Math.floor(Date.now() / 10_000))}`,
        priority: 3,
        attempts: 2,
        removeOnComplete: true,
        removeOnFail: 100,
      },
    ),
  enqueueAnalyze,
  now: () => new Date(),
};

// MONITORING §6: four analyses at a time.
const analysisWorker = new Worker(
  'token-analysis',
  async (job) => {
    if (job.name === MONITORING_JOBS.scoreToken) {
      const outcome = await scoreToken(
        {
          ...analyzeDeps,
          ...sourcesCache,
          exitQuotes: analyzeDeps.providers?.exitQuotes ?? null,
          enqueueAnalyze,
          now: () => new Date(),
        },
        job.data,
      );
      log.info({ jobId: job.id, outcome }, 'score finished');
      return;
    }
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

// MONITORING §6: eight refreshes at a time, one maintenance job at a time.
const marketWorker = new Worker(
  'market-data',
  async (job) => {
    const kind = RefreshKind.find((k) => MONITORING_JOBS.refresh[k] === job.name);
    if (!kind) throw new Error(`unknown job ${job.name}`);
    const { tier } = refreshJobSchema.parse(job.data);
    const outcome = await refreshTier(refreshDeps, { tier, kind });
    log.info({ jobId: job.id, tier, kind, ...outcome }, 'refresh finished');
  },
  { connection: redis, concurrency: 8 },
);
const maintenanceWorker = new Worker(
  'maintenance',
  async (job) => {
    if (job.name !== MONITORING_JOBS.assignTiers) throw new Error(`unknown job ${job.name}`);
    const result = await assignTiersJob({
      readWatchers: () => readTokenWatchers(prisma),
      readCaps: async () => ({
        1: await readNumberSetting(prisma, 'tiers.t1_cap'),
        2: await readNumberSetting(prisma, 'tiers.t2_cap'),
        3: await readNumberSetting(prisma, 'tiers.t3_cap'),
      }),
      write: (rows, now) => writeTierAssignments(prisma, rows, now),
      now: () => new Date(),
    });
    log.info({ jobId: job.id, ...result }, 'tiers assigned');
  },
  { connection: redis, concurrency: 1 },
);
for (const worker of [marketWorker, maintenanceWorker]) {
  worker.on('failed', (job, error) => {
    log.error({ jobId: job?.id, name: job?.name, err: error }, 'job failed');
  });
  worker.on('error', (error) => {
    log.warn({ reason: error.message }, 'worker error');
  });
}

const scheduled = await registerSchedulers(createQueues(redis), {
  1: await readNumberSetting(prisma, POOL_INTERVAL_KEYS[1]),
  2: await readNumberSetting(prisma, POOL_INTERVAL_KEYS[2]),
  3: await readNumberSetting(prisma, POOL_INTERVAL_KEYS[3]),
});

log.info({ schedulers: scheduled.length }, 'schedules registered');
log.info({ queues: queues.map((queue) => queue.name), dataMode: env.DATA_MODE }, 'worker started');

async function shutdown(signal: string) {
  log.info({ signal }, 'shutting down');
  stopHeartbeat();
  stopUsageFlush();
  // Lets analyses already running finish.
  await Promise.all([analysisWorker.close(), marketWorker.close(), maintenanceWorker.close()]);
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
