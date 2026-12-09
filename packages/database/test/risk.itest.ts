// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import {
  fanOutRiskEvent,
  readRuleStates,
  resolveAlertEvents,
  saveRuleStep,
  type RuleStep,
} from '../src/risk.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_risk_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();

let admin: PrismaClient;
let prisma: PrismaClient;
let tokenId = '';
const users: Record<string, string> = {};
const T0 = new Date('2026-12-09T12:00:00Z');
const message = { title: 'Liquidity fell', plainSummary: 'It fell.', suggestedAction: 'Review.' };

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
    await prisma.token.create({ data: { mint: 'mint-x', source: 'coingecko', observedAt: T0 } })
  ).id;
  // Alice and Bob watch the token. Carol has a SAFETY_RISK alert that only wants critical.
  // Dan watches nothing.
  for (const name of ['alice', 'bob', 'carol', 'dan']) {
    users[name] = (
      await prisma.user.create({ data: { displayName: name, watchlists: { create: { name } } } })
    ).id;
  }
  const lists = await prisma.watchlist.findMany();
  for (const name of ['alice', 'bob']) {
    const list = lists.find((l) => l.userId === users[name]);
    await prisma.watchlistToken.create({ data: { watchlistId: list?.id ?? '', tokenId } });
  }
  await prisma.alert.create({
    data: {
      userId: users['carol'] ?? '',
      tokenId,
      type: 'SAFETY_RISK',
      params: { minSeverity: 'critical' },
      channels: ['web'],
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

const step = (overrides: Partial<RuleStep>): RuleStep => ({
  tokenId,
  ruleCode: 'R_LIQ_DROP_FAST',
  next: { state: 'active', severity: 'high', clearStreak: 0, memo: null },
  change: 'open',
  severity: 'high',
  evidence: { metric: 'liquidityUsd', before: 100, after: 54 },
  snapshotRefs: { tokenSnapshotId: 'ts1', poolSnapshotId: 'ps1', observedAt: T0.toISOString() },
  isSimulated: false,
  now: T0,
  ...overrides,
});

describe('risk events', () => {
  it('stores a candidate without any risk event', async () => {
    const result = await saveRuleStep(
      prisma,
      step({
        next: { state: 'candidate', severity: 'high', clearStreak: 0, memo: { a: 1 } },
        change: null,
      }),
    );
    expect(result).toBeNull();
    expect(await prisma.riskEvent.count()).toBe(0);
    const state = (await readRuleStates(prisma, tokenId)).get('R_LIQ_DROP_FAST');
    expect(state).toMatchObject({ state: 'candidate', memo: { a: 1 }, riskEventId: null });
  });

  let riskEventId = '';
  it('opens one risk event with evidence and snapshot IDs', async () => {
    const result = await saveRuleStep(prisma, step({}));
    expect(result?.kind).toBe('opened');
    riskEventId = result?.riskEventId ?? '';
    const event = await prisma.riskEvent.findUniqueOrThrow({ where: { id: riskEventId } });
    expect(event).toMatchObject({ ruleCode: 'R_LIQ_DROP_FAST', severity: 'high', state: 'active' });
    expect(event.evidenceJson).toMatchObject({ before: 100, after: 54 });
    expect(event.snapshotRefsJson).toMatchObject({ tokenSnapshotId: 'ts1', poolSnapshotId: 'ps1' });
    expect((await readRuleStates(prisma, tokenId)).get('R_LIQ_DROP_FAST')?.riskEventId).toBe(
      riskEventId,
    );
  });

  it('two watchers get two alert events from one risk event, and a repeat adds none', async () => {
    const first = await fanOutRiskEvent(prisma, riskEventId, message, T0);
    expect(first).toMatchObject({ created: 2, superseded: 0 });
    expect(first.eventIds).toHaveLength(2);
    const again = await fanOutRiskEvent(prisma, riskEventId, message, T0);
    expect(again.created).toBe(0);
    // The same events come back, so a repeated job queues the same deliveries.
    expect([...again.eventIds].sort()).toEqual([...first.eventIds].sort());
    const events = await prisma.alertEvent.findMany({ where: { riskEventId } });
    expect(events.map((e) => e.userId).sort()).toEqual([users['alice'], users['bob']].sort());
    expect(events.every((e) => e.state === 'OPEN' && e.severity === 'high')).toBe(true);
    expect(await prisma.riskEvent.count()).toBe(1);
    expect(await prisma.notification.count()).toBe(2);
  });

  it('escalation supersedes the earlier events and adds new ones, now reaching Carol', async () => {
    const escalated = await saveRuleStep(
      prisma,
      step({
        next: { state: 'active', severity: 'critical', clearStreak: 0, memo: null },
        change: 'escalate',
        severity: 'critical',
      }),
    );
    expect(escalated?.kind).toBe('escalated');
    const result = await fanOutRiskEvent(prisma, riskEventId, message, T0);
    expect(result).toMatchObject({ created: 3, superseded: 2 });
    const open = await prisma.alertEvent.findMany({ where: { riskEventId, state: 'OPEN' } });
    expect(open.map((e) => e.severity)).toEqual(['critical', 'critical', 'critical']);
    expect(await prisma.alertEvent.count({ where: { riskEventId, state: 'SUPERSEDED' } })).toBe(2);
    const carol = open.find((e) => e.userId === users['carol']);
    expect(carol?.alertId).not.toBeNull();
  });

  it('an update changes the evidence but not the event count', async () => {
    const result = await saveRuleStep(
      prisma,
      step({
        next: { state: 'active', severity: 'critical', clearStreak: 0, memo: null },
        change: 'update',
        severity: 'critical',
        evidence: { after: 40 },
      }),
    );
    expect(result).toBeNull();
    expect(
      (await prisma.riskEvent.findUniqueOrThrow({ where: { id: riskEventId } })).evidenceJson,
    ).toEqual({ after: 40 });
    expect(await prisma.riskEvent.count()).toBe(1);
  });

  it('resolving closes the risk event and its open alert events', async () => {
    const result = await saveRuleStep(
      prisma,
      step({
        next: { state: 'clear', severity: null, clearStreak: 0, memo: null },
        change: 'resolve',
        now: new Date(T0.getTime() + 60_000),
      }),
    );
    expect(result).toEqual({ riskEventId, kind: 'resolved' });
    const closed = await resolveAlertEvents(prisma, riskEventId);
    expect(closed.count).toBe(3);
    expect(closed.ids).toHaveLength(3);
    const event = await prisma.riskEvent.findUniqueOrThrow({ where: { id: riskEventId } });
    expect(event.state).toBe('resolved');
    expect(event.resolvedAt).not.toBeNull();
    expect((await readRuleStates(prisma, tokenId)).get('R_LIQ_DROP_FAST')).toMatchObject({
      state: 'clear',
      riskEventId: null,
    });
    expect(await fanOutRiskEvent(prisma, riskEventId, message, T0)).toEqual({
      created: 0,
      superseded: 0,
      eventIds: [],
    });
  });
});
