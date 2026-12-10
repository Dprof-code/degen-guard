import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPrismaClient,
  claimAnalysisSlot,
  expireAlertEvents,
  expireCandidate,
  markCandidateFailing,
  readCandidate,
  readLifecycleRows,
  readPublishedTokenIds,
  recordSweep,
  releaseAnalysisSlot,
  setCandidateState,
  findUserByTelegramId,
  hashLinkToken,
  linkTelegram,
  readDeliveryContext,
  clearReplayTier,
  failInterruptedReplays,
  markReplayFailed,
  markReplayRunning,
  markReplayStopped,
  purgeSimulatedToken,
  readReplayRun,
  readOpenEvents,
  readTelegramLink,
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
  findInsight,
  readAlertEventSource,
  readBoolSetting,
  readNumberSetting,
  saveInsight,
  readTierTokens,
  readTokenWatchers,
  saveThesis,
  setReplayTier,
  wasDelivered as wasEventDelivered,
  writeDeliveryLog,
  writeTierAssignments,
} from '@degenguard/database';
import {
  createRedisUsageStore,
  createReplayProviders,
  latestRecording,
  loadRecording,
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
  DISCOVERY,
  DISCOVERY_JOBS,
  ANALYZE_JOB,
  CONFIRM_DELAY_MS,
  DEFAULT_POSITION_SIZE_USD,
  GOVERNOR_MODE_KEY,
  GovernorMode,
  MONITORING_JOBS,
  RefreshKind,
  ANALYZE_COMMANDS_PER_MINUTE,
  REPLAY_JOBS,
  DELIVER_TELEGRAM_JOB,
  deliveryPriority,
  MAX_DELIVERY_ATTEMPTS,
  TELEGRAM_CHAT_PER_SECOND,
  TELEGRAM_DIGEST_JOB,
  TELEGRAM_GLOBAL_PER_SECOND,
  THROTTLE_MAX_MESSAGES,
  THROTTLE_WINDOW_S,
  type DeliveryKind,
  type Severity,
  RISK_JOBS,
  TELEGRAM_LINK_REDIS_PREFIX,
  TELEGRAM_UPDATE_JOB,
  TIER_SCHEDULE,
  type Tier,
  AI,
  EXPLAIN_ALERT_JOB,
} from '@degenguard/shared';
import { loadEnv } from '@degenguard/shared/env';
import {
  analyzeJobSchema,
  deliverJobSchema,
  digestJobSchema,
  refreshJobSchema,
  screenCandidateJobSchema,
  telegramUpdateJobSchema,
} from '@degenguard/validation';
import {
  AiUnavailableError,
  createClaudeClient,
  explain,
  redisBudget,
  type Limits as AiLimits,
} from '@degenguard/ai';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { pino } from 'pino';

import { analyzeToken, publishOutcome, type AnalyzeDeps } from './analyze-token.js';
import { evaluateUserAlerts, type UserAlertDeps } from './alerts/evaluate-user-alerts.js';
import { assignTiersJob } from './monitoring/assign.js';
import { confirmRisk, refreshTier, type RefreshDeps } from './monitoring/refresh.js';
import { createScheduleWatch } from './monitoring/schedule-watch.js';
import { registerSchedulers } from './monitoring/schedule.js';
import { scoreToken } from './monitoring/score-token.js';
import { runEvery } from './every.js';
import { createTelegramClient, TelegramApiError } from './telegram/client.js';
import { handleUpdate, type BotDeps } from './telegram/commands.js';
import { deliverTelegram, sendDigest, type DeliverDeps } from './telegram/deliver.js';
import { createRateGate } from './telegram/limiter.js';
import { createThrottle, type CounterStore } from './telegram/throttle.js';
import { runPolling } from './telegram/polling.js';
import { startHeartbeat } from './heartbeat.js';
import { createProviders } from './providers.js';
import { startReplayRun, stopReplayRun, type RunDeps } from './replay/start.js';
import {
  expireCandidatesJob,
  screenCandidateJob,
  type ScreenDeps,
} from './discovery/screen-job.js';
import { MEGAFILTER_QUERY, runSweep, sweepSource, type SweepDeps } from './discovery/sweep.js';
import { createQueues } from './queues.js';
import { evaluateRisk, type EvaluateDeps } from './risk/evaluate.js';
import { explainAlertJob, type ExplainAlertDeps } from './ai/explain-alert.js';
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

// DATA_MODE=replay plays recordings back on a clock of its own. Everything that decides what
// time it is for a token (refresh, scoring, risk, alerts) follows that clock.
const replay = env.DATA_MODE === 'replay' ? createReplayProviders(() => Date.now()) : null;
const clockNow = () => new Date(replay?.now() ?? Date.now());

const analyzeDeps: AnalyzeDeps = {
  providers: replay?.providers ?? (await createProviders(env, { redis, prisma, log })),
  budgetExhausted: async () => {
    const { credits } = await usageStore.read(utcDay(Date.now()));
    return credits >= (await readNumberSetting(prisma, 'cg.daily_credit_budget'));
  },
  readHistory: (mint) => readLiquidityHistory(prisma, mint, clockNow()),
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

// Alert messages to Telegram. Without a bot token nothing is queued and alerts stay on the web.
const notificationsQueue = createQueues(redis)['notifications'];
const telegramEnabled = env.TELEGRAM_BOT_TOKEN !== undefined;
const enqueueDelivery = async (eventId: string, kind: DeliveryKind, severity: Severity) => {
  if (!telegramEnabled) return;
  await notificationsQueue.add(
    DELIVER_TELEGRAM_JOB,
    { alertEventId: eventId, kind },
    {
      // One job for each event and kind, so a repeated evaluation does not send twice.
      jobId: `${DELIVER_TELEGRAM_JOB}-${eventId}-${kind}`,
      priority: deliveryPriority(severity),
      attempts: MAX_DELIVERY_ATTEMPTS,
      backoff: { type: 'custom' },
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
};

// The explanation runs beside delivery and never gates it (FR-AI-05).
const aiQueue = createQueues(redis)['ai-insights'];
const enqueueExplain = (eventId: string) =>
  aiQueue.add(
    EXPLAIN_ALERT_JOB,
    { alertEventId: eventId },
    {
      jobId: `${EXPLAIN_ALERT_JOB}-${eventId}`,
      priority: 6,
      attempts: 2,
      removeOnComplete: true,
      removeOnFail: 200,
    },
  );
const enqueueDeliveryAndExplain = async (
  eventId: string,
  kind: DeliveryKind,
  severity: Severity,
) => {
  await enqueueDelivery(eventId, kind, severity);
  if (kind !== 'ALERT') return;
  try {
    await enqueueExplain(eventId);
  } catch (error) {
    log.warn(
      { eventId, err: error instanceof Error ? error.message : 'unknown' },
      'explain not queued',
    );
  }
};

const userAlertDeps: UserAlertDeps = {
  enqueueDelivery: enqueueDeliveryAndExplain,
  ...sourcesCache,
  readHistory: (mint) => readLiquidityHistory(prisma, mint, clockNow()),
  readToken: (mint) => readTokenForRisk(prisma, mint),
  readAlerts: (tokenId) => readEvaluableAlerts(prisma, tokenId),
  readThesisState: async (mint, isSimulated) => {
    const stored = await readLatestThesis(prisma, mint, isSimulated);
    return stored?.thesis.state ?? null;
  },
  save: (save) => saveAlertEvaluation(prisma, save),
  now: clockNow,
};

const evaluateDeps: EvaluateDeps = {
  ...sourcesCache,
  readHistory: (mint) => readLiquidityHistory(prisma, mint, clockNow()),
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
  now: clockNow,
};

const fanoutDeps: FanoutDeps = {
  readEvent: (id) => readRiskEvent(prisma, id),
  fanOut: (id, message, now) => fanOutRiskEvent(prisma, id, message, now),
  resolve: (id) => resolveAlertEvents(prisma, id),
  enqueueDelivery: enqueueDeliveryAndExplain,
  now: clockNow,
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
  now: clockNow,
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
          now: clockNow,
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
// Where recordings and scenarios live. A deployment that runs replay needs them beside the code.
const fixturesDir = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
const replayDeps: RunDeps | null = replay && {
  replay,
  readScenario: (name) => readFile(join(fixturesDir, 'scenarios', `${name}.yaml`), 'utf8'),
  resolveBase: (base) => join(fixturesDir, '..', base),
  latestRecording: (mint) => latestRecording(join(fixturesDir, 'recordings'), mint),
  loadRecording,
  analyze: (simMint) =>
    analyzeToken(analyzeDeps, { mint: simMint, positionSizeUsd: DEFAULT_POSITION_SIZE_USD }),
  setTier: (simMint) => setReplayTier(prisma, simMint, 1, clockNow()),
  clearTier: (simMint) => clearReplayTier(prisma, simMint),
  purge: (simMint) => purgeSimulatedToken(prisma, simMint),
  readRun: async (runId) => {
    const run = await readReplayRun(prisma, runId);
    return (
      run && {
        status: run.status,
        scenario: run.scenario,
        speed: run.speed,
        targetUserId: run.targetUserId,
        simMint: run.simMint,
      }
    );
  },
  markRunning: (runId, update) => markReplayRunning(prisma, runId, update),
  markFailed: (runId, error) => markReplayFailed(prisma, runId, error, new Date()),
  markStopped: (runId) => markReplayStopped(prisma, runId, new Date()),
  watch: (userId, simMint) => watchTokenForUser(prisma, userId, simMint),
  now: () => Date.now(),
};

const discoveryQueue = createQueues(redis)['discovery'];
const governorMode = async () => {
  const stored = await redis.get(GOVERNOR_MODE_KEY);
  return GovernorMode.find((mode) => mode === stored) ?? 'normal';
};

const sweepDeps: SweepDeps = {
  fetch: async (source) => {
    const coinGecko = analyzeDeps.providers?.coinGecko;
    if (!coinGecko) return null;
    const result =
      source === 'megafilter'
        ? await coinGecko.megafilter(MEGAFILTER_QUERY)
        : source === 'new_pools'
          ? await coinGecko.newPools()
          : await coinGecko.trendingPools();
    return result.ok ? result.data.data : null;
  },
  governorMode,
  record: (pools, source, now) => recordSweep(prisma, pools, source, now),
  // One screening per candidate and sweep window, so two sweeps seeing it share a job.
  enqueueScreen: (candidateId, now) =>
    discoveryQueue.add(
      DISCOVERY_JOBS.screenCandidate,
      { candidateId },
      {
        jobId: `${DISCOVERY_JOBS.screenCandidate}-${candidateId}-${String(Math.floor(now.getTime() / 600_000))}`,
        priority: 5,
        attempts: 2,
        removeOnComplete: true,
        removeOnFail: 100,
      },
    ),
  now: () => new Date(),
};

const screenDeps: ScreenDeps = {
  readCandidate: (id) => readCandidate(prisma, id),
  setState: (id, state, reasons, now) => setCandidateState(prisma, id, state, reasons, now),
  governorMode,
  dailyCap: () => readNumberSetting(prisma, 'discovery.max_candidates_per_day'),
  claimSlot: (id, cap, now) => claimAnalysisSlot(prisma, id, cap, now),
  releaseSlot: (id) => releaseAnalysisSlot(prisma, id),
  analyze: (mint) =>
    analyzeToken(analyzeDeps, { mint, positionSizeUsd: DEFAULT_POSITION_SIZE_USD }),
  now: () => new Date(),
};

// MONITORING §6: priority 5, two at a time.
const discoveryWorker = new Worker(
  'discovery',
  async (job) => {
    if (job.name === DISCOVERY_JOBS.screenCandidate) {
      const result = await screenCandidateJob(screenDeps, screenCandidateJobSchema.parse(job.data));
      log.info({ jobId: job.id, ...result }, 'candidate screened');
      return;
    }
    const source = sweepSource(job.name);
    if (!source) throw new Error(`unknown job ${job.name}`);
    const intervalMin =
      source === 'trending_pools'
        ? DISCOVERY.trendingIntervalMin
        : await readNumberSetting(prisma, 'discovery.megafilter_interval_min');
    const result = await runSweep(sweepDeps, source, intervalMin);
    log.info({ jobId: job.id, source, ...result }, 'sweep finished');
  },
  { connection: redis, concurrency: 2 },
);

const maintenanceWorker = new Worker(
  'maintenance',
  async (job) => {
    if (job.name === ALERT_JOBS.expireAlertEvents) {
      const expired = await expireAlertEvents(prisma, new Date());
      log.info({ jobId: job.id, expired }, 'alert events expired');
      return;
    }
    if (job.name === DISCOVERY_JOBS.expireCandidates) {
      const result = await expireCandidatesJob({
        readRows: () => readLifecycleRows(prisma),
        setFailing: (id, since) => markCandidateFailing(prisma, id, since),
        expire: (id, now) => expireCandidate(prisma, id, now),
        now: () => new Date(),
      });
      log.info({ jobId: job.id, ...result }, 'candidates expired');
      return;
    }
    if (job.name === REPLAY_JOBS.start || job.name === REPLAY_JOBS.stop) {
      if (!replayDeps) throw new Error('replay is only available with DATA_MODE=replay');
      const result =
        job.name === REPLAY_JOBS.start
          ? await startReplayRun(replayDeps, job.data)
          : await stopReplayRun(replayDeps, job.data);
      log.info({ jobId: job.id, name: job.name, ...result }, 'replay run changed');
      return;
    }
    if (job.name !== MONITORING_JOBS.assignTiers) throw new Error(`unknown job ${job.name}`);
    const result = await assignTiersJob({
      readWatchers: () => readTokenWatchers(prisma),
      readPublished: () => readPublishedTokenIds(prisma),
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
// MONITORING §6: two at a time, one retry, 20 s timeout. Without a key nothing is explained.
const claude =
  env.ANTHROPIC_API_KEY === undefined
    ? null
    : createClaudeClient({ apiKey: env.ANTHROPIC_API_KEY });
const budget = redisBudget(redis);
const readAiLimits = async (): Promise<AiLimits> => ({
  enabled: claude !== null && (await readBoolSetting(prisma, 'ai.enabled')),
  userRequestsPerHour: await readNumberSetting(prisma, 'ai.user_requests_per_hour'),
  guestRequestsPerHour: AI.guestRequestsPerHour,
  dailyTokenBudget: await readNumberSetting(prisma, 'ai.daily_token_budget'),
});
const explainDeps: ExplainAlertDeps = {
  enabled: async () => (await readAiLimits()).enabled,
  readSource: (eventId) => readAlertEventSource(prisma, eventId),
  hasInsight: async (eventId, evidenceHash, promptVersion) =>
    (await findInsight(prisma, {
      subjectType: 'alert_event',
      subjectId: eventId,
      evidenceHash,
      promptVersion,
    })) !== null,
  explain: async (pack) => {
    if (claude === null) throw new AiUnavailableError('AI is not configured.');
    return explain(
      { client: claude, budget, limits: await readAiLimits(), now: () => new Date() },
      pack,
      { kind: 'system', id: 'worker' },
    );
  },
  save: (source, result) =>
    saveInsight(prisma, {
      subjectType: 'alert_event',
      subjectId: source.eventId,
      model: result.model,
      promptVersion: result.promptVersion,
      evidenceHash: result.evidenceHash,
      origin: result.origin,
      body: result.body,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      isSimulated: source.isSimulated,
    }),
};
const aiWorker = new Worker(
  'ai-insights',
  async (job) => {
    if (job.name !== EXPLAIN_ALERT_JOB) throw new Error(`unknown job ${job.name}`);
    const outcome = await explainAlertJob(explainDeps, job.data);
    log.info({ jobId: job.id, ...outcome }, 'alert explained');
  },
  { connection: redis, concurrency: 2 },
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

/** Thrown to hand a delivery back to the queue with the wait the delivery asked for. */
class RetryLater extends Error {
  constructor(readonly delayMs: number) {
    super(`retry in ${String(delayMs)} ms`);
  }
}

if (telegramClient && botDeps) {
  const COUNTER_PREFIX = 'degenguard:telegram:count:';
  const counters: CounterStore = {
    incr: async (key, ttlSeconds) => {
      const redisKey = COUNTER_PREFIX + key;
      const count = await redis.incr(redisKey);
      let ttlMs = await redis.pttl(redisKey);
      // The first count starts the window; a counter that lost its expiry gets one again.
      if (count === 1 || ttlMs < 0) {
        await redis.expire(redisKey, ttlSeconds);
        ttlMs = ttlSeconds * 1000;
      }
      return { count, ttlMs };
    },
    claim: async (key, ttlMs) =>
      (await redis.set(COUNTER_PREFIX + key, '1', 'PX', Math.max(ttlMs, 1), 'NX')) === 'OK',
    get: async (key) => Number((await redis.get(COUNTER_PREFIX + key)) ?? 0),
    clear: async (key) => {
      await redis.del(COUNTER_PREFIX + key);
    },
  };
  const throttle = createThrottle(counters, {
    max: THROTTLE_MAX_MESSAGES,
    windowSeconds: THROTTLE_WINDOW_S,
  });
  const gate = createRateGate({
    perSecondGlobal: TELEGRAM_GLOBAL_PER_SECOND,
    perSecondPerKey: TELEGRAM_CHAT_PER_SECOND,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  const deliverDeps: DeliverDeps = {
    load: (id) => readDeliveryContext(prisma, id),
    wasDelivered: (id, kind) => wasEventDelivered(prisma, id, kind),
    log: (row) => writeDeliveryLog(prisma, row),
    send: (chatId, html) => {
      // A scenario can take the bot API down for a while; sends then fail like a real 500.
      if (replay?.telegramDown()) {
        return Promise.reject(new TelegramApiError('sendMessage', 500, 'simulated outage'));
      }
      return telegramClient.sendMessage(chatId, html, { html: true });
    },
    gate: (chatId) => gate(String(chatId)),
    admit: (userId, critical) => throttle.admit(userId, critical),
    scheduleDigest: async (userId, delayMs) => {
      await notificationsQueue.add(
        TELEGRAM_DIGEST_JOB,
        { userId },
        {
          delay: delayMs,
          jobId: `${TELEGRAM_DIGEST_JOB}-${userId}-${String(Date.now())}`,
          priority: 3,
          attempts: MAX_DELIVERY_ATTEMPTS,
          backoff: { type: 'custom' },
          removeOnComplete: true,
          removeOnFail: 200,
        },
      );
    },
    markBlocked: (chatId) => setTelegramStatus(prisma, chatId, 'BLOCKED'),
    connectionFor: async (userId) => {
      const link = await readTelegramLink(prisma, userId);
      return link ? { chatId: link.chatId, status: link.status } : null;
    },
    digestCount: (userId) => throttle.digestCount(userId),
    clearDigest: (userId) => throttle.clearDigest(userId),
    appUrl: env.APP_URL,
    now: () => new Date(),
  };

  notificationsWorker = new Worker(
    'notifications',
    async (job) => {
      // BullMQ counts the tries already made, so the first run is attempt 1.
      const attempt = job.attemptsMade + 1;
      if (job.name === TELEGRAM_UPDATE_JOB) {
        // Webhook mode: the API queued the update and already answered Telegram.
        await handleUpdate(botDeps, telegramUpdateJobSchema.parse(job.data).update);
        return;
      }
      const outcome =
        job.name === DELIVER_TELEGRAM_JOB
          ? await deliverTelegram(deliverDeps, deliverJobSchema.parse(job.data), attempt)
          : job.name === TELEGRAM_DIGEST_JOB
            ? await sendDigest(deliverDeps, digestJobSchema.parse(job.data), attempt)
            : null;
      if (outcome === null) throw new Error(`unknown job ${job.name}`);
      log.info(
        { jobId: job.id, name: job.name, attempt, outcome: outcome.status },
        'telegram delivery',
      );
      if (outcome.status === 'retry') throw new RetryLater(outcome.delayMs);
    },
    {
      connection: redis,
      concurrency: 5,
      // MONITORING §11.2: the wait comes from the delivery (a 429 names its own).
      settings: {
        backoffStrategy: (_attemptsMade, _type, error) =>
          error instanceof RetryLater ? error.delayMs : 5_000,
      },
    },
  );
  notificationsWorker.on('failed', (job, error) => {
    // A retry is expected; only a job that ran out of tries or crashed is worth an error line.
    if (error instanceof RetryLater) return;
    log.error({ jobId: job?.id, name: job?.name, err: error }, 'notification job failed');
  });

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
    log.info('telegram bot started (webhook)');
  }
}

const scheduleQueues = createQueues(redis);
const readScheduleSettings = async () => ({
  pools: {
    1: await readNumberSetting(prisma, POOL_INTERVAL_KEYS[1]),
    2: await readNumberSetting(prisma, POOL_INTERVAL_KEYS[2]),
    3: await readNumberSetting(prisma, POOL_INTERVAL_KEYS[3]),
  },
  discoveryMin: await readNumberSetting(prisma, 'discovery.megafilter_interval_min'),
});
const initialSchedule = await readScheduleSettings();
const scheduled = await registerSchedulers(
  scheduleQueues,
  initialSchedule.pools,
  initialSchedule.discoveryMin,
);

// An operator changing a refresh interval takes effect within 30 seconds, no restart (FR-CFG-02).
const scheduleWatch = createScheduleWatch(
  {
    readIntervals: readScheduleSettings,
    register: (pools, discoveryMin) => registerSchedulers(scheduleQueues, pools, discoveryMin),
    onError: (error) => {
      log.warn({ err: error }, 'checking schedule settings failed');
    },
  },
  initialSchedule,
);
const stopScheduleWatch = setInterval(() => {
  void scheduleWatch.check().then((changed) => {
    if (changed) log.info('schedules updated from settings');
  });
}, 30_000);

// Replay runs live in this process: after a restart any still marked running are gone.
const interrupted = await failInterruptedReplays(prisma, new Date());
if (interrupted > 0) log.warn({ interrupted }, 'replay runs closed after a worker restart');

log.info({ schedulers: scheduled.length }, 'schedules registered');
log.info({ queues: queues.map((queue) => queue.name), dataMode: env.DATA_MODE }, 'worker started');

async function shutdown(signal: string) {
  log.info({ signal }, 'shutting down');
  stopHeartbeat();
  stopUsageFlush();
  clearInterval(stopScheduleWatch);
  pollingAbort.abort();
  // Lets analyses already running finish.
  await Promise.all(
    [
      analysisWorker,
      marketWorker,
      maintenanceWorker,
      discoveryWorker,
      riskWorker,
      alertWorker,
      aiWorker,
      notificationsWorker,
    ]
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
