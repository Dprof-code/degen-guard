// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createPrismaClient, type PrismaClient } from '@degenguard/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildObservationSet } from '../src/observe/build.js';
import { MINT, RECORDED_AT, recordedSources } from '../src/observe/recorded.test-support.js';
import { persistObservations, readLiquidityHistory } from '../src/observe/snapshots.js';

const databaseDir = fileURLToPath(new URL('../../database', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_snapshots_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();

let admin: PrismaClient;
let prisma: PrismaClient;

beforeAll(async () => {
  admin = createPrismaClient(adminUrl);
  await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`);
  execSync('pnpm exec prisma migrate deploy', {
    cwd: databaseDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'pipe',
  });
  prisma = createPrismaClient(testUrl);
});

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

const sources = recordedSources();
const set = buildObservationSet(MINT, sources, RECORDED_AT);
if (!set) throw new Error('the recording has no primary pool');

describe('persisting one refresh', () => {
  it('writes every snapshot with observed and ingested times, labelled live', async () => {
    await persistObservations(prisma, set, sources);

    const [token] = await prisma.token.findMany({
      include: {
        snapshots: true,
        securitySnapshots: true,
        holderSnapshots: true,
        exitQuotes: true,
        pools: { include: { snapshots: true, candles: true } },
      },
    });
    const pools = token?.pools ?? [];
    const rows = [
      ...(token?.snapshots ?? []),
      ...(token?.securitySnapshots ?? []),
      ...(token?.holderSnapshots ?? []),
      ...(token?.exitQuotes ?? []),
      ...pools.flatMap((pool) => [...pool.snapshots, ...pool.candles]),
    ];

    expect(token?.snapshots).toHaveLength(1);
    expect(token?.securitySnapshots).toHaveLength(2);
    expect(token?.holderSnapshots).toHaveLength(1);
    expect(token?.exitQuotes).toHaveLength(1);
    expect(pools.flatMap((pool) => pool.candles).length).toBe(set.candles5m.value?.length);
    for (const row of rows) {
      expect(row.observedAt).toBeInstanceOf(Date);
      expect(row.ingestedAt).toBeInstanceOf(Date);
      expect(row.isSimulated).toBe(false);
    }
  });

  it('adds snapshots on the next refresh without duplicating candles', async () => {
    await persistObservations(prisma, set, sources);

    expect(await prisma.token.count()).toBe(1);
    expect(await prisma.tokenSnapshot.count()).toBe(2);
    expect(await prisma.ohlcvCandle.count()).toBe(set.candles5m.value?.length);
    expect(await readLiquidityHistory(prisma, MINT, RECORDED_AT)).toHaveLength(2);
  });

  it('flags every row of a replayed token as simulated, with source replay', async () => {
    const mint = `SIM-${MINT}`;
    const replayed = { ...set, mint, isSimulated: true };
    await persistObservations(prisma, replayed, sources);

    const token = await prisma.token.findUniqueOrThrow({
      where: { mint },
      include: {
        snapshots: true,
        securitySnapshots: true,
        holderSnapshots: true,
        exitQuotes: true,
      },
    });
    const rows = [
      token,
      ...token.snapshots,
      ...token.securitySnapshots,
      ...token.holderSnapshots,
      ...token.exitQuotes,
    ];
    expect(rows.length).toBeGreaterThan(3);
    expect(rows.every((row) => row.isSimulated)).toBe(true);
    expect(rows.every((row) => row.source === 'replay')).toBe(true);
    // The live token's own rows stay live.
    const live = await prisma.token.findUniqueOrThrow({ where: { mint: MINT } });
    expect(live.isSimulated).toBe(false);
  });

  it('keeps liquidity history of replayed and live tokens apart', async () => {
    expect(await readLiquidityHistory(prisma, `SIM-${MINT}`, RECORDED_AT)).toHaveLength(1);
    expect(await readLiquidityHistory(prisma, MINT, RECORDED_AT)).toHaveLength(2);
  });

  it('writes nothing when any row fails', async () => {
    const before = await prisma.poolSnapshot.count();
    const broken = { ...set, exitQuote: { ...set.exitQuote, observedAt: 'not a date' } };

    await expect(persistObservations(prisma, broken, sources)).rejects.toThrow();
    expect(await prisma.poolSnapshot.count()).toBe(before);
  });
});
