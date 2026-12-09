import {
  createPrismaClient,
  expireAlertEvents,
  findUserByTelegramId,
  hashLinkToken,
  linkTelegram,
  readOpenEvents,
  readTelegramChat,
  readTokenSummary,
  setTelegramStatus,
  watchTokenForUser,
  fanOutRiskEvent,
  persistScores,
  readEvaluableAlerts,
  saveAlertEvaluation,
  readLatestSnapshotRefs,
  readLatestThesis,
  readRiskEvent,
  readRuleStates,
  readTokenForRisk,
  resolveAlertEvents,
  saveRuleStep,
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
  ALERT_JOBS,
  ANALYZE_JOB,
  CONFIRM_DELAY_MS,
  DEFAULT_POSITION_SIZE_USD,
  GOVERNOR_MODE_KEY,
  GovernorMode,
  MONITORING_JOBS,
  RefreshKind,
  ANALYZE_COMMANDS_PER_MINUTE,
  RISK_JOBS,
  TELEGRAM_LINK_REDIS_PREFIX,
  TELEGRAM_UPDATE_JOB,
  TIER_SCHEDULE,
  type Tier,
} from '@degenguard/shared';
import { loadEnv } from '@degenguard/shared/env';
import {
  analyzeJobSchema,
  refreshJobSchema,
  telegramUpdateJobSchema,
} from '@degenguard/validation';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { pino } from 'pino';

import { analyzeToken, publishOutcome, type AnalyzeDeps } from './analyze-token.js';
import { evaluateUserAlerts, type UserAlertDeps } from './alerts/evaluate-user-alerts.js';
import { assignTiersJob } from './monitoring/assign.js';
import { confirmRisk, refreshTier, type RefreshDeps } from './monitoring/refresh.js';
import { registerSchedulers } from './monitoring/schedule.js';
import { scoreToken } from './monitoring/score-token.js';
import { runEvery } from './every.js';
import { createTelegramClient } from './telegram/client.js';
import { handleUpdate, type BotDeps } from './telegram/commands.js';
import { runPolling } from './telegram/polling.js';
import { startHeartbeat } from './heartbeat.js';
import { createProviders } from './providers.js';
import { createQueues } from './queues.js';
import { evaluateRisk, type EvaluateDeps } from './risk/evaluate.js';
import { fanoutJobId, fanoutRiskEvent, type FanoutDeps } from './risk/fanout.js';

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

const riskQueues = createQueues(redis);
const enqueueEvaluate = (mint: string, confirming: boolean) =>
  riskQueues['risk-monitoring'].add(
    RISK_JOBS.evaluateRisk,
    { mint, confirming },
    {
      // A repeat inside the same few seconds joins the first.
      jobId: `${RISK_JOBS.evaluateRisk}-${mint}-${confirming ? 'confirm' : 'plain'}-${String(Math.floor(Date.now() / 5_000))}`,
      priority: 1,
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: true,
      removeOnFail: 100,
    },
  );

const enqueueUserAlerts = (mint: string) =>
  riskQueues['alert-processing'].add(
    ALERT_JOBS.evaluateUserAlerts,
    { mint },
    {
      jobId: `${ALERT_JOBS.evaluateUserAlerts}-${mint}-${String(Math.floor(Date.now() / 5_000))}`,
      priority: 2,
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: true,
      removeOnFail: 100,
    },
  );

const userAlertDeps: UserAlertDeps = {
  ...sourcesCache,
  readHistory: (mint) => readLiquidityHistory(prisma, mint, new Date()),
  readToken: (mint) => readTokenForRisk(prisma, mint),
  readAlerts: (tokenId) => readEvaluableAlerts(prisma, tokenId),
  readThesisState: async (mint, isSimulated) => {
    const stored = await readLatestThesis(prisma, mint, isSimulated);
    return stored?.thesis.state ?? null;
  },
  save: (save) => saveAlertEvaluation(prisma, save),
  now: () => new Date(),
};

const evaluateDeps: EvaluateDeps = {
  ...sourcesCache,
  readHistory: (mint) => readLiquidityHistory(prisma, mint, new Date()),
  readToken: (mint) => readTokenForRisk(prisma, mint),
  readRuleStates: (tokenId) => readRuleStates(prisma, tokenId),
  readSnapshotRefs: (tokenId) => readLatestSnapshotRefs(prisma, tokenId),
  saveStep: (step) => saveRuleStep(prisma, step),
  // MONITORING §7: the confirmation fetch runs about 20 s after the candidate appears.
  enqueueConfirm: (mint) =>
    riskQueues['market-data'].add(
      RISK_JOBS.confirmRisk,
      { mint },
      {
        jobId: `${RISK_JOBS.confirmRisk}-${mint}-${String(Math.floor(Date.now() / CONFIRM_DELAY_MS))}`,
        delay: CONFIRM_DELAY_MS,
        priority: 1,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000, jitter: 0.3 },
        removeOnComplete: true,
        removeOnFail: 100,
      },
    ),
  enqueueFanout: (change) =>
    riskQueues['alert-processing'].add(
      RISK_JOBS.fanoutRiskEvent,
      { riskEventId: change.riskEventId, kind: change.kind },
      {
        jobId: fanoutJobId(change),
        priority: 1,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
        removeOnFail: 100,
      },
    ),
  now: () => new Date(),
};

const fanoutDeps: FanoutDeps = {
  readEvent: (id) => readRiskEvent(prisma, id),
  fanOut: (id, message, now) => fanOutRiskEvent(prisma, id, message, now),
  resolve: (id) => resolveAlertEvents(prisma, id),
  now: () => new Date(),
};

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
  enqueueScore: (mint, fresh, confirm = false) =>
    tokenQueue.add(
      MONITORING_JOBS.scoreToken,
      { mint, fresh, confirm },
      {
        jobId: `${MONITORING_JOBS.scoreToken}-${mint}-${fresh.join('+')}-${confirm ? 'confirm' : 'plain'}-${String(Math.floor(Date.now() / 10_000))}`,
        // A confirmation fetch is the most urgent thing in the queue.
        priority: confirm ? 1 : 3,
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
          enqueueEvaluate,
          enqueueUserAlerts,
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
    if (job.name === RISK_JOBS.confirmRisk) {
      const outcome = await confirmRisk(refreshDeps, job.data);
      log.info({ jobId: job.id, ...outcome }, 'confirmation fetch finished');
      return;
    }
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
    if (job.name === ALERT_JOBS.expireAlertEvents) {
      const expired = await expireAlertEvents(prisma, new Date());
      log.info({ jobId: job.id, expired }, 'alert events expired');
      return;
    }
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
// MONITORING §6: four at a time each.
const riskWorker = new Worker(
  'risk-monitoring',
  async (job) => {
    if (job.name !== RISK_JOBS.evaluateRisk) throw new Error(`unknown job ${job.name}`);
    const outcome = await evaluateRisk(evaluateDeps, job.data);
    log.info({ jobId: job.id, ...outcome }, 'risk rules evaluated');
  },
  { connection: redis, concurrency: 4 },
);
const alertWorker = new Worker(
  'alert-processing',
  async (job) => {
    if (job.name === ALERT_JOBS.evaluateUserAlerts) {
      const outcome = await evaluateUserAlerts(userAlertDeps, job.data);
      log.info({ jobId: job.id, ...outcome }, 'user alerts evaluated');
      return;
    }
    if (job.name !== RISK_JOBS.fanoutRiskEvent) throw new Error(`unknown job ${job.name}`);
    const result = await fanoutRiskEvent(fanoutDeps, job.data);
    log.info({ jobId: job.id, ...result }, 'risk event fanned out');
  },
  { connection: redis, concurrency: 4 },
);
for (const worker of [marketWorker, maintenanceWorker, riskWorker, alertWorker]) {
  worker.on('failed', (job, error) => {
    log.error({ jobId: job?.id, name: job?.name, err: error }, 'job failed');
  });
  worker.on('error', (error) => {
    log.warn({ reason: error.message }, 'worker error');
  });
}

// Telegram bot (MONITORING §12). Without a bot token the web app works as before.
const OFFSET_KEY = 'degenguard:telegram:offset';
const telegramClient =
  env.TELEGRAM_BOT_TOKEN === undefined
    ? null
    : createTelegramClient({
        token: env.TELEGRAM_BOT_TOKEN,
        ...(env.TELEGRAM_API_BASE_URL === undefined ? {} : { baseUrl: env.TELEGRAM_API_BASE_URL }),
      });
const botDeps: BotDeps | null = telegramClient && {
  appUrl: env.APP_URL,
  now: () => new Date(),
  send: (chatId, text) => telegramClient.sendMessage(chatId, text),
  // GETDEL reads and removes in one step, so a token cannot be used twice.
  takeLinkToken: (token) => redis.getdel(TELEGRAM_LINK_REDIS_PREFIX + hashLinkToken(token)),
  link: (userId, chatId, username) =>
    linkTelegram(prisma, { userId, chatId: BigInt(chatId), username }),
  userForTelegramId: (telegramId) => findUserByTelegramId(prisma, telegramId),
  userForChat: (chatId) => readTelegramChat(prisma, BigInt(chatId)),
  setStatus: (chatId, status) => setTelegramStatus(prisma, BigInt(chatId), status),
  watch: (userId, mint) => watchTokenForUser(prisma, userId, mint),
  summary: (mint) => readTokenSummary(prisma, mint),
  startAnalysis: async (mint) => {
    await enqueueAnalyze(mint);
  },
  allowAnalyze: async (userId) => {
    const key = `degenguard:telegram:analyze:${userId}`;
    const used = await redis.incr(key);
    if (used === 1) await redis.expire(key, 60);
    return used <= ANALYZE_COMMANDS_PER_MINUTE;
  },
  openEvents: (userId, limit) => readOpenEvents(prisma, userId, limit),
  log: (message, fields) => {
    log.info(fields ?? {}, message);
  },
};
const pollingAbort = new AbortController();
let pollingDone: Promise<void> = Promise.resolve();
let notificationsWorker: Worker | null = null;
if (telegramClient && botDeps) {
  if (env.TELEGRAM_MODE === 'polling') {
    pollingDone = runPolling(
      {
        client: telegramClient,
        handle: (update) => handleUpdate(botDeps, update),
        loadOffset: async () => Number((await redis.get(OFFSET_KEY)) ?? 0),
        saveOffset: async (offset) => {
          await redis.set(OFFSET_KEY, String(offset));
        },
        log: (message, fields) => {
          log.warn(fields ?? {}, message);
        },
      },
      pollingAbort.signal,
    );
    log.info('telegram bot started (polling)');
  } else {
    // Webhook mode: the API queued the update and already answered Telegram.
    notificationsWorker = new Worker(
      'notifications',
      async (job) => {
        if (job.name !== TELEGRAM_UPDATE_JOB) throw new Error(`unknown job ${job.name}`);
        const { update } = telegramUpdateJobSchema.parse(job.data);
        await handleUpdate(botDeps, update);
      },
      { connection: redis, concurrency: 2 },
    );
    notificationsWorker.on('failed', (job, error) => {
      log.error({ jobId: job?.id, err: error }, 'telegram update failed');
    });
    log.info('telegram bot started (webhook)');
  }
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
  pollingAbort.abort();
  // Lets analyses already running finish.
  await Promise.all(
    [analysisWorker, marketWorker, maintenanceWorker, riskWorker, alertWorker, notificationsWorker]
      .filter((w): w is Worker => w !== null)
      .map((w) => w.close()),
  );
  await pollingDone;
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
