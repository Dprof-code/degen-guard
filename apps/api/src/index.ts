import { fileURLToPath } from 'node:url';

import { createClaudeClient, redisBudget } from '@degenguard/ai';
import {
  createPrismaClient,
  readBoolSetting,
  readFeedSources,
  readNumberSetting,
  readTelegramLink,
  unlinkTelegram,
} from '@degenguard/database';
import { AI } from '@degenguard/shared';
import { loadEnv } from '@degenguard/shared/env';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

import { createAnalyzeQueue } from './analyze-queue.js';
import { buildApp, loggerOptions } from './app.js';
import { outboxTransport, resendTransport, type EmailTransport } from './auth/email.js';
import { redisKeyValue } from './auth/kv.js';
import { prismaAuthStore } from './auth/prisma-store.js';
import { createLiveSolanaRpc, createRedisUsageStore, utcDay } from '@degenguard/market-data';
import { prismaAdminStore } from './admin/prisma-store.js';
import { bullDeadLetters, openQueues } from './admin/queues.js';
import { prismaWalletStore } from './wallet/prisma-store.js';
import { prismaInsightStore } from './ai/prisma-store.js';
import { prismaPositionStore } from './positions/prisma-store.js';
import { prismaWatchStore } from './watch/prisma-store.js';
import { prismaAlertStore } from './alerts/prisma-store.js';
import { prismaReplayStore } from './replay/prisma-store.js';
import { createTelegramQueue } from './telegram-queue.js';
import { TIER_INTERVAL_KEYS, tierIntervals } from './tier-intervals.js';

// Caddy and the compose health check expect this port.
const PORT = 4000;

const env = loadEnv();
const isProduction = process.env['NODE_ENV'] === 'production';
const prisma = createPrismaClient(env.DATABASE_URL);
// Fail fast rather than queueing commands while Redis is away.
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, commandTimeout: 2_000 });

const analyze = createAnalyzeQueue(redis);
const telegramQueue = createTelegramQueue(redis);
const kv = redisKeyValue(redis);

// Without a Resend key, local runs write the code to a git-ignored file instead.
function chooseMail(): EmailTransport {
  if (env.RESEND_API_KEY !== undefined && env.EMAIL_FROM !== undefined) {
    return resendTransport({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM });
  }
  if (isProduction) throw new Error('RESEND_API_KEY and EMAIL_FROM are required in production');
  return outboxTransport('.local-outbox');
}

const app = await buildApp({
  logger: loggerOptions(env.LOG_LEVEL),
  isProduction,
  rateLimitRedis: redis,
  alerts: { store: prismaAlertStore(prisma) },
  ai: {
    store: prismaInsightStore(prisma),
    client:
      env.ANTHROPIC_API_KEY === undefined
        ? null
        : createClaudeClient({ apiKey: env.ANTHROPIC_API_KEY }),
    budget: redisBudget(redis),
    readLimits: async () => ({
      enabled: await readBoolSetting(prisma, 'ai.enabled'),
      userRequestsPerHour: await readNumberSetting(prisma, 'ai.user_requests_per_hour'),
      guestRequestsPerHour: AI.guestRequestsPerHour,
      dailyTokenBudget: await readNumberSetting(prisma, 'ai.daily_token_budget'),
    }),
  },
  admin: {
    store: prismaAdminStore(prisma),
    deadLetters: bullDeadLetters(openQueues(redis)),
    dataMode: env.DATA_MODE,
    readRedis: (key) => redis.get(key),
    creditsToday: async (now) =>
      (await createRedisUsageStore(redis).read(utcDay(now.getTime()))).credits,
    now: () => new Date(),
  },
  holdings: {
    store: prismaWalletStore(prisma),
    rpc:
      env.SOLANA_RPC_URL === undefined
        ? null
        : createLiveSolanaRpc({ url: env.SOLANA_RPC_URL, redis, prisma }),
    enqueueAnalysis: analyze.enqueue,
    readRedis: (key) => redis.get(key),
    analyzeAtSize: (mint, sizeUsd) => analyze.enqueue({ mint, positionSizeUsd: sizeUsd }),
  },
  positions: {
    store: prismaPositionStore(prisma),
    enqueueAnalysis: analyze.enqueue,
    readRedis: (key) => redis.get(key),
    analyzeAtSize: (mint, sizeUsd) => analyze.enqueue({ mint, positionSizeUsd: sizeUsd }),
  },
  discovery: { readSources: (now) => readFeedSources(prisma, now), now: () => new Date() },
  replay: {
    store: prismaReplayStore(prisma, {
      scenariosDir: fileURLToPath(new URL('../../../fixtures/scenarios/', import.meta.url)),
      queue: new Queue('maintenance', { connection: redis }),
    }),
    dataMode: env.DATA_MODE,
  },
  watch: {
    store: prismaWatchStore(prisma),
    enqueueAnalysis: analyze.enqueue,
    readRedis: (key) => redis.get(key),
  },
  auth: {
    store: prismaAuthStore(prisma),
    kv,
    mail: chooseMail(),
    now: () => new Date(),
    isProduction,
    adminEmails: env.ADMIN_EMAILS,
    appUrl: env.APP_URL,
    ...(env.TELEGRAM_BOT_TOKEN === undefined ? {} : { telegramBotToken: env.TELEGRAM_BOT_TOKEN }),
    telegramLink: async (userId) => {
      const link = await readTelegramLink(prisma, userId);
      return link ? { status: link.status, username: link.username } : null;
    },
  },
  telegram: {
    kv,
    store: {
      read: async (userId) => {
        const link = await readTelegramLink(prisma, userId);
        return link ? { status: link.status, username: link.username } : null;
      },
      unlink: (userId) => unlinkTelegram(prisma, userId),
    },
    now: () => new Date(),
    ...(env.TELEGRAM_BOT_USERNAME === undefined ? {} : { botUsername: env.TELEGRAM_BOT_USERNAME }),
  },
  ...(env.TELEGRAM_MODE === 'webhook' &&
  env.TELEGRAM_BOT_TOKEN !== undefined &&
  env.TELEGRAM_WEBHOOK_SECRET !== undefined &&
  env.TELEGRAM_WEBHOOK_PATH_SECRET !== undefined
    ? {
        telegramWebhook: {
          secret: env.TELEGRAM_WEBHOOK_SECRET,
          pathSecret: env.TELEGRAM_WEBHOOK_PATH_SECRET,
          enqueue: (update: unknown) => telegramQueue.enqueue(update as { update_id: number }),
        },
      }
    : {}),
  tokens: {
    readRedis: (key) => redis.get(key),
    markPending: (key) => redis.set(key, '1', 'EX', 60),
    enqueue: analyze.enqueue,
    guestLimit: () => readNumberSetting(prisma, 'guest.analyze_per_10min_per_ip'),
  },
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
  await analyze.queue.close();
  await prisma.$disconnect();
  redis.disconnect();
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void shutdown(signal));
}

// Outside a container only this machine can reach the API.
await app.listen({ port: PORT, host: isProduction ? '0.0.0.0' : '127.0.0.1' });
