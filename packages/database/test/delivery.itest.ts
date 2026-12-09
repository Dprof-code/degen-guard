// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/client.js';
import {
  readDeliveryContext,
  readDeliveryLogs,
  wasDelivered,
  writeDeliveryLog,
} from '../src/delivery.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_delivery_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const T0 = new Date('2026-12-09T12:00:00Z');

let admin: PrismaClient;
let prisma: PrismaClient;
let userId = '';
let tokenId = '';
let webOnly = '';
let withAlert = '';
let noAlert = '';

beforeAll(async () => {
  admin = createPrismaClient(adminUrl);
  await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`);
  execSync('pnpm exec prisma migrate deploy', {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'pipe',
  });
  prisma = createPrismaClient(testUrl);
  userId = (await prisma.user.create({ data: {} })).id;
  tokenId = (
    await prisma.token.create({
      data: { mint: 'mint-d', symbol: 'DDD', source: 'coingecko', observedAt: T0 },
    })
  ).id;
  await prisma.userSettings.create({ data: { userId, telegramMinSeverity: 'warning' } });
  await prisma.telegramConnection.create({ data: { userId, chatId: 9_000_000_001n } });

  const alertWith = (channels: string[], min: 'info' | 'warning' | 'high' | 'critical') =>
    prisma.alert.create({
      data: {
        userId,
        tokenId,
        type: 'PRICE_ABOVE',
        params: {},
        channels,
        minSeverityForTelegram: min,
      },
    });
  const event = (key: string, alertId: string | null) =>
    prisma.alertEvent.create({
      data: {
        userId,
        tokenId,
        alertId,
        severity: 'warning',
        title: key,
        plainSummary: 's',
        evidenceJson: {},
        suggestedAction: 'a',
        dedupKey: key,
        detectedAt: T0,
      },
    });
  const web = await alertWith(['web'], 'high');
  const both = await alertWith(['web', 'telegram'], 'critical');
  webOnly = (await event('web-only', web.id)).id;
  withAlert = (await event('with-alert', both.id)).id;
  noAlert = (await event('no-alert', null)).id;
}, 120_000);

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

describe('readDeliveryContext', () => {
  it('is null for an event that does not exist', async () => {
    expect(await readDeliveryContext(prisma, '00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it("follows the alert's own channels and severity", async () => {
    expect(await readDeliveryContext(prisma, webOnly)).toMatchObject({
      telegramEnabled: false,
      minSeverity: 'high',
    });
    expect(await readDeliveryContext(prisma, withAlert)).toMatchObject({
      telegramEnabled: true,
      minSeverity: 'critical',
      mint: 'mint-d',
      symbol: 'DDD',
      telegram: { chatId: 9_000_000_001n, status: 'ACTIVE' },
    });
  });

  it("falls back to the user's setting for an event with no alert", async () => {
    expect(await readDeliveryContext(prisma, noAlert)).toMatchObject({
      telegramEnabled: true,
      minSeverity: 'warning',
    });
  });
});

describe('delivery logs', () => {
  it('records each try, tells whether a kind was sent, and keeps order', async () => {
    expect(await wasDelivered(prisma, withAlert, 'ALERT')).toBe(false);
    await writeDeliveryLog(prisma, {
      userId,
      alertEventId: withAlert,
      kind: 'ALERT',
      attempt: 1,
      status: 'RETRY',
      httpStatus: 429,
      error: 'rate limited',
      latencyMs: 120,
    });
    expect(await wasDelivered(prisma, withAlert, 'ALERT')).toBe(false);
    await writeDeliveryLog(prisma, {
      userId,
      alertEventId: withAlert,
      kind: 'ALERT',
      attempt: 2,
      status: 'SENT',
      httpStatus: 200,
      latencyMs: 80,
    });
    expect(await wasDelivered(prisma, withAlert, 'ALERT')).toBe(true);
    expect(await wasDelivered(prisma, withAlert, 'RESOLVED')).toBe(false);
    const logs = await readDeliveryLogs(prisma, withAlert);
    expect(logs.map((l) => [l.attempt, l.status, l.httpStatus])).toEqual([
      [1, 'RETRY', 429],
      [2, 'SENT', 200],
    ]);
  });

  it('can log a digest that belongs to no event', async () => {
    await writeDeliveryLog(prisma, {
      userId,
      alertEventId: null,
      kind: 'DIGEST',
      attempt: 1,
      status: 'SENT',
    });
    expect(await prisma.notificationLog.count({ where: { userId, kind: 'DIGEST' } })).toBe(1);
  });
});
