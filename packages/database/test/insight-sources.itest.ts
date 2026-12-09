// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { readAlertEventSource, readTokenSource } from '../src/insight-sources.js';
import { readBoolSetting, seedSettings } from '../src/settings.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_sources_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const NOW = new Date('2026-12-09T12:00:00Z');

let admin: PrismaClient;
let prisma: PrismaClient;
let alice = '';
let bob = '';
let tokenId = '';
let eventId = '';

const score = (
  kind: 'entry' | 'safety' | 'exitability',
  value: number | null,
  asOf: Date,
  flags: string[] = [],
) => ({
  tokenId,
  kind,
  value,
  status: 'OK' as const,
  label: `${kind} label`,
  confidence: '0.8',
  coverage: '0.9',
  flags,
  overridesJson: [],
  scoringVersion: '2026.12-v1',
  inputsHash: `h-${kind}-${String(asOf.getTime())}`,
  snapshotRefsJson: {},
  asOf,
});

beforeAll(async () => {
  admin = createPrismaClient(adminUrl);
  await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`);
  execSync('pnpm exec prisma migrate deploy', {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'pipe',
  });
  prisma = createPrismaClient(testUrl);
  alice = (await prisma.user.create({ data: {} })).id;
  bob = (await prisma.user.create({ data: {} })).id;
  tokenId = (
    await prisma.token.create({
      data: { mint: 'src-mint', symbol: 'SRC', source: 'coingecko', observedAt: NOW },
    })
  ).id;
  const pool = await prisma.pool.create({
    data: {
      address: 'src-pool',
      tokenId,
      source: 'coingecko',
      observedAt: NOW,
      createdAtOnchain: new Date('2026-12-08T12:00:00Z'),
    },
  });
  await prisma.poolSnapshot.create({
    data: {
      poolId: pool.id,
      observedAt: NOW,
      priceUsd: '0.5',
      reserveUsd: '98500',
      volumeJson: { h24: '15234000.00' },
      source: 'coingecko',
    },
  });
  await prisma.exitQuote.create({
    data: {
      tokenId,
      sizeUsd: '500',
      method: 'jupiter_quote',
      lossPct: '4.8',
      outUsd: '476',
      observedAt: NOW,
      source: 'jupiter',
    },
  });
  const earlier = new Date('2026-12-09T11:00:00Z');
  await prisma.tokenScore.create({ data: score('safety', 70, earlier) });
  await prisma.tokenScore.create({ data: score('safety', 52, NOW, ['LIQ_FALLING']) });
  await prisma.tokenScore.create({ data: score('entry', null, NOW) });
  const risk = await prisma.riskEvent.create({
    data: {
      tokenId,
      ruleCode: 'R_LIQ_DROP_FAST',
      severity: 'high',
      state: 'active',
      evidenceJson: {},
      snapshotRefsJson: {},
      firstDetectedAt: NOW,
      lastUpdatedAt: NOW,
    },
  });
  eventId = (
    await prisma.alertEvent.create({
      data: {
        userId: alice,
        riskEventId: risk.id,
        tokenId,
        severity: 'high',
        title: 'Liquidity is falling',
        plainSummary: 'It fell.',
        evidenceJson: { liquidity: { before: 182400, after: 98500 } },
        suggestedAction: 'Review.',
        dedupKey: 'k1',
        detectedAt: NOW,
      },
    })
  ).id;
});

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

describe('alert event source', () => {
  it('gives the event, its rule, current scores and flags to its owner only', async () => {
    const source = await readAlertEventSource(prisma, eventId, alice);
    expect(source?.input).toMatchObject({
      title: 'Liquidity is falling',
      severity: 'high',
      ruleCode: 'R_LIQ_DROP_FAST',
      symbol: 'SRC',
      scores: { entry: null, safety: 52, exitability: null },
      flags: [{ code: 'LIQ_FALLING', severity: 'active' }],
    });
    expect(source?.input.evidence).toEqual({ liquidity: { before: 182400, after: 98500 } });
    expect(await readAlertEventSource(prisma, eventId, bob)).toBeNull();
    expect(await readAlertEventSource(prisma, eventId)).not.toBeNull();
  });
});

describe('token source', () => {
  it('collects scores, market numbers and the sell estimate, leaving unknowns null', async () => {
    const source = await readTokenSource(prisma, 'src-mint');
    expect(source?.input).toMatchObject({
      symbol: 'SRC',
      liquidityUsd: 98500,
      volume24hUsd: 15234000,
      priceUsd: 0.5,
      exitSizeUsd: 500,
      exitLossPct: 4.8,
      poolAgeHours: 24,
      scores: { entry: null, safety: 52, exitability: null },
    });
    expect(source?.input.labels.exitability).toBeNull();
  });

  it('describes how a score moved between its last two readings', async () => {
    const source = await readTokenSource(prisma, 'src-mint', 'safety');
    expect(source?.input.change).toEqual({ kind: 'safety', before: 70, after: 52 });
    // Only one reading of Entry exists, so there is no change to explain.
    expect(await readTokenSource(prisma, 'src-mint', 'entry')).toBeNull();
  });

  it('is null for a token we never analyzed', async () => {
    expect(await readTokenSource(prisma, 'nope')).toBeNull();
  });
});

describe('settings', () => {
  it('reads ai.enabled from the default, then from the stored value', async () => {
    expect(await readBoolSetting(prisma, 'ai.enabled')).toBe(true);
    await seedSettings(prisma);
    await prisma.systemSetting.update({ where: { key: 'ai.enabled' }, data: { value: 'false' } });
    expect(await readBoolSetting(prisma, 'ai.enabled')).toBe(false);
  });
});
