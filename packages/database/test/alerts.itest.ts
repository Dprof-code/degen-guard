// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  expireAlertEvents,
  readEvaluableAlerts,
  saveAlertEvaluation,
  type AlertEvaluationSave,
} from '../src/alerts.js';
import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_alerts_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();

let admin: PrismaClient;
let prisma: PrismaClient;
let tokenId = '';
let userId = '';
let alertId = '';
let onceId = '';
const T0 = new Date('2026-12-09T12:00:00Z');

beforeAll(async () => {
  admin = createPrismaClient(adminUrl);
  await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`);
  execSync('pnpm exec prisma migrate deploy', {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'pipe',
  });
  prisma = createPrismaClient(testUrl);
  tokenId = (
    await prisma.token.create({ data: { mint: 'mint-y', source: 'coingecko', observedAt: T0 } })
  ).id;
  userId = (await prisma.user.create({ data: {} })).id;
  const make = (type: 'PRICE_ABOVE' | 'SAFETY_RISK', mode: 'repeat' | 'once') =>
    prisma.alert.create({
      data: { userId, tokenId, type, params: { priceUsd: '2' }, mode, channels: ['web'] },
    });
  alertId = (await make('PRICE_ABOVE', 'repeat')).id;
  onceId = (await make('PRICE_ABOVE', 'once')).id;
  await make('SAFETY_RISK', 'repeat');
});

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

const save = (overrides: Partial<AlertEvaluationSave> = {}): AlertEvaluationSave => ({
  alertId,
  tokenId,
  userId,
  mode: 'repeat',
  next: { armed: false, epoch: 0, clearStreak: 0 },
  conditionValue: '2.1',
  skipped: false,
  fire: {
    severity: 'warning',
    title: 'Price reached $2',
    plainSummary: 'The price is $2.10.',
    suggestedAction: 'Check the token page.',
    evidence: { metric: 'priceUsd', value: 2.1, threshold: 2 },
    sourceObservedAt: T0,
    isSimulated: false,
  },
  resolve: false,
  now: T0,
  ...overrides,
});

describe('user alerts', () => {
  it('reads active alerts but not the risk event subscription', async () => {
    const alerts = await readEvaluableAlerts(prisma, tokenId);
    expect(alerts.map((a) => a.type)).toEqual(['PRICE_ABOVE', 'PRICE_ABOVE']);
    expect(alerts[0]).toMatchObject({ armed: true, epoch: 0, clearStreak: 0, lastFiredAt: null });
  });

  it('fires one event with a notification and stores the new arming state', async () => {
    const result = await saveAlertEvaluation(prisma, save());
    expect(result.eventId).not.toBeNull();
    const alert = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    expect(alert).toMatchObject({
      armed: false,
      epoch: 0,
      lastConditionValue: '2.1',
      status: 'ACTIVE',
    });
    expect(alert.lastFiredAt?.toISOString()).toBe(T0.toISOString());
    expect(await prisma.alertEvent.count({ where: { alertId } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId } })).toBe(1);
  });

  it('a duplicate job makes no second event or notification', async () => {
    const again = await saveAlertEvaluation(prisma, save());
    expect(again.eventId).toBeNull();
    expect(await prisma.alertEvent.count({ where: { alertId } })).toBe(1);
    expect(await prisma.notification.count()).toBe(1);
  });

  it('a new epoch after re-arming makes a new event', async () => {
    await saveAlertEvaluation(
      prisma,
      save({ fire: null, next: { armed: true, epoch: 1, clearStreak: 2 } }),
    );
    const result = await saveAlertEvaluation(
      prisma,
      save({
        next: { armed: false, epoch: 1, clearStreak: 0 },
        now: new Date(T0.getTime() + 3_600_000),
      }),
    );
    expect(result.eventId).not.toBeNull();
    expect(await prisma.alertEvent.count({ where: { alertId } })).toBe(2);
    expect(await prisma.notification.count()).toBe(2);
  });

  it('an unreadable evaluation only records the time', async () => {
    const before = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    const later = new Date(T0.getTime() + 7_200_000);
    await saveAlertEvaluation(
      prisma,
      save({
        skipped: true,
        fire: null,
        next: { armed: true, epoch: 99, clearStreak: 9 },
        conditionValue: null,
        now: later,
      }),
    );
    const after = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    expect(after).toMatchObject({
      armed: before.armed,
      epoch: before.epoch,
      clearStreak: before.clearStreak,
      lastConditionValue: before.lastConditionValue,
    });
    expect(after.lastEvaluatedAt?.toISOString()).toBe(later.toISOString());
  });

  it("resolving closes the alert's open events", async () => {
    const result = await saveAlertEvaluation(
      prisma,
      save({ fire: null, resolve: true, next: { armed: true, epoch: 2, clearStreak: 2 } }),
    );
    expect(result.resolved).toBe(2);
    expect(result.resolvedIds).toHaveLength(2);
    expect(await prisma.alertEvent.count({ where: { alertId, state: 'RESOLVED' } })).toBe(2);
  });

  it('once mode marks the alert FIRED', async () => {
    await saveAlertEvaluation(prisma, save({ alertId: onceId, mode: 'once' }));
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: onceId } })).status).toBe('FIRED');
    expect((await readEvaluableAlerts(prisma, tokenId)).map((a) => a.id)).toEqual([alertId]);
  });

  it('events nobody touched for 24 hours expire, and fresh ones stay open', async () => {
    const open = await prisma.alertEvent.findFirstOrThrow({ where: { alertId: onceId } });
    expect(await expireAlertEvents(prisma, new Date(T0.getTime() + 23 * 3_600_000))).toBe(0);
    await prisma.alertEvent.update({ where: { id: open.id }, data: { updatedAt: T0 } });
    expect(await expireAlertEvents(prisma, new Date(T0.getTime() + 25 * 3_600_000))).toBe(1);
    expect((await prisma.alertEvent.findUniqueOrThrow({ where: { id: open.id } })).state).toBe(
      'EXPIRED',
    );
  });
});
