// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import {
  clearReplayTier,
  readTierTokens,
  readTokenWatchers,
  setReplayTier,
  writeTierAssignments,
} from '../src/monitoring.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_monitoring_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();

let admin: PrismaClient;
let prisma: PrismaClient;
const ids: Record<string, string> = {};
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

  for (const [name, isSimulated] of [
    ['a', false],
    ['b', false],
    ['c', false],
    ['sim', true],
  ] as const) {
    ids[name] = (
      await prisma.token.create({
        data: { mint: `mint-${name}`, source: 'coingecko', observedAt: T0, isSimulated },
      })
    ).id;
  }
  const alice = await prisma.user.create({
    data: { watchlists: { create: { name: 'A' } } },
    include: { watchlists: true },
  });
  const bob = await prisma.user.create({
    data: { watchlists: { create: { name: 'B' } } },
    include: { watchlists: true },
  });
  const list = (user: typeof alice) => user.watchlists[0]?.id ?? '';
  // Token a: both users watch it. Token b: only Bob has an alert. Simulated token: watched but ignored.
  await prisma.watchlistToken.createMany({
    data: [
      { watchlistId: list(alice), tokenId: ids['a'] ?? '' },
      { watchlistId: list(bob), tokenId: ids['a'] ?? '' },
      { watchlistId: list(alice), tokenId: ids['sim'] ?? '' },
    ],
  });
  await prisma.alert.create({
    data: {
      userId: bob.id,
      tokenId: ids['b'] ?? '',
      type: 'SAFETY_RISK',
      params: {},
      channels: ['web'],
    },
  });
  await prisma.alert.create({
    data: {
      userId: alice.id,
      tokenId: ids['c'] ?? '',
      type: 'SAFETY_RISK',
      params: {},
      channels: ['web'],
      status: 'DELETED',
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

describe('readTokenWatchers', () => {
  it('counts distinct users and reasons, ignoring deleted alerts and simulated tokens', async () => {
    const found = await readTokenWatchers(prisma);
    const byId = new Map(found.map((w) => [w.tokenId, w]));
    expect(byId.get(ids['a'] ?? '')).toMatchObject({ users: 2, reasons: ['watchlist'] });
    expect(byId.get(ids['b'] ?? '')).toMatchObject({ users: 1, reasons: ['alert'] });
    expect(byId.has(ids['c'] ?? '')).toBe(false);
    expect(byId.has(ids['sim'] ?? '')).toBe(false);
  });
});

describe('writeTierAssignments', () => {
  const row = (name: string, tier: number) => ({
    tokenId: ids[name] ?? '',
    tier,
    reasons: ['watchlist'],
    capacityLimited: false,
  });

  it('adds rows, moves changedAt only when the tier changes, and removes what is gone', async () => {
    expect(await writeTierAssignments(prisma, [row('a', 2), row('b', 3)], T0)).toEqual({
      added: 2,
      changed: 0,
      removed: 0,
    });
    const later = new Date(T0.getTime() + 60_000);
    expect(await writeTierAssignments(prisma, [row('a', 2), row('b', 2)], later)).toEqual({
      added: 0,
      changed: 1,
      removed: 0,
    });

    const rows = await prisma.tokenMonitoring.findMany();
    const a = rows.find((r) => r.tokenId === ids['a']);
    const b = rows.find((r) => r.tokenId === ids['b']);
    expect(a?.changedAt.toISOString()).toBe(T0.toISOString());
    expect(a?.assignedAt.toISOString()).toBe(later.toISOString());
    expect(b?.changedAt.toISOString()).toBe(later.toISOString());

    expect(await writeTierAssignments(prisma, [row('a', 2)], later)).toEqual({
      added: 0,
      changed: 0,
      removed: 1,
    });
    expect((await readTierTokens(prisma, 2)).map((t) => t.mint)).toEqual(['mint-a']);
    expect(await readTierTokens(prisma, 1)).toEqual([]);
  });
});

describe('replay tiers', () => {
  it('puts a replayed token in a tier, which the tier assignment leaves alone', async () => {
    expect(await setReplayTier(prisma, 'mint-sim', 1, T0)).toBe(true);
    expect((await readTierTokens(prisma, 1)).map((t) => t.mint)).toEqual(['mint-sim']);

    await writeTierAssignments(prisma, [], T0);
    expect((await readTierTokens(prisma, 1)).map((t) => t.mint)).toEqual(['mint-sim']);
  });

  it('moves it between tiers and clears it when the run stops', async () => {
    await setReplayTier(prisma, 'mint-sim', 2, T0);
    expect(await readTierTokens(prisma, 1)).toEqual([]);
    expect((await readTierTokens(prisma, 2)).map((t) => t.mint)).toEqual(['mint-sim']);
    expect(await clearReplayTier(prisma, 'mint-sim')).toBe(true);
    expect(await clearReplayTier(prisma, 'mint-sim')).toBe(false);
    expect(await readTierTokens(prisma, 2)).toEqual([]);
  });

  it('refuses to tier a real token or one that does not exist', async () => {
    expect(await setReplayTier(prisma, 'mint-a', 1, T0)).toBe(false);
    expect(await setReplayTier(prisma, 'mint-nobody', 1, T0)).toBe(false);
    expect(await clearReplayTier(prisma, 'mint-a')).toBe(false);
  });
});
