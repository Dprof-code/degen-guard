// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/client.js';
import { recordSweep, setCandidateState } from '../src/discovery.js';
import { readFeedSources } from '../src/feed.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_feed_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const NOW = new Date('2026-12-09T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

let admin: PrismaClient;
let prisma: PrismaClient;

beforeAll(async () => {
  admin = createPrismaClient(adminUrl);
  await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`);
  execSync('pnpm exec prisma migrate deploy', {
    cwd: packageDir,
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

async function publish(n: number, simulated = false) {
  const [candidate] = await recordSweep(
    prisma,
    [
      {
        poolAddress: `feed-pool-${String(n)}`,
        mint: `feed-mint-${String(n)}`,
        symbol: `F${String(n)}`,
        name: `Feed ${String(n)}`,
        dexId: 'raydium',
        liquidityUsd: '40000',
        volume24hUsd: '80000',
        poolCreatedAt: hoursAgo(48),
      },
    ],
    'megafilter',
    hoursAgo(1),
  );
  if (!candidate) throw new Error('no candidate');
  await setCandidateState(prisma, candidate.id, 'PUBLISHED', [], hoursAgo(1));
  const row = await prisma.discoveryCandidate.findUniqueOrThrow({ where: { id: candidate.id } });
  if (simulated) {
    await prisma.discoveryCandidate.update({
      where: { id: candidate.id },
      data: { isSimulated: true },
    });
  }
  return row;
}

const score = (
  tokenId: string,
  kind: 'entry' | 'safety' | 'exitability',
  value: number,
  asOf: Date,
  isSimulated = false,
  flags: string[] = [],
) =>
  prisma.tokenScore.create({
    data: {
      tokenId,
      kind,
      value,
      status: 'OK',
      label: `${kind} ${String(value)}`,
      confidence: '0.7',
      coverage: '0.9',
      flags,
      overridesJson: [],
      scoringVersion: '2026.12-v1',
      inputsHash: 'h',
      snapshotRefsJson: {},
      asOf,
      isSimulated,
    },
  });

const liquidity = (tokenId: string, at: Date, usd: string, launchpadJson?: object) =>
  prisma.tokenSnapshot.create({
    data: {
      tokenId,
      observedAt: at,
      liquidityUsdTotal: usd,
      source: 'coingecko',
      ...(launchpadJson ? { launchpadJson } : {}),
    },
  });

describe('readFeedSources', () => {
  it('returns published candidates with their latest score of each kind', async () => {
    const a = await publish(1);
    await score(a.tokenId, 'entry', 50, hoursAgo(3));
    await score(a.tokenId, 'entry', 72, hoursAgo(1), false, ['NEW_POOL']);
    await score(a.tokenId, 'safety', 61, hoursAgo(1));

    const rows = await readFeedSources(prisma, NOW);
    const row = rows.find((r) => r.mint === 'feed-mint-1');
    expect(row?.scores.entry).toMatchObject({ value: 72, flags: ['NEW_POOL'] });
    expect(row?.scores.safety?.value).toBe(61);
    // No exitability score yet: null, never zero.
    expect(row?.scores.exitability).toBeNull();
    expect(row?.liquidityUsd).toBe('40000');
    expect(row?.volume24hUsd).toBe('80000');
    expect(row?.symbol).toBe('F1');
  });

  it('leaves out candidates that are not published', async () => {
    const [candidate] = await recordSweep(
      prisma,
      [
        {
          poolAddress: 'feed-pool-2',
          mint: 'feed-mint-2',
          symbol: 'F2',
          name: 'Feed 2',
          dexId: null,
          liquidityUsd: '1',
          volume24hUsd: '1',
          poolCreatedAt: null,
        },
      ],
      'megafilter',
      NOW,
    );
    if (!candidate) throw new Error('no candidate');
    await setCandidateState(prisma, candidate.id, 'QUALIFIED', [], NOW);
    expect((await readFeedSources(prisma, NOW)).some((r) => r.mint === 'feed-mint-2')).toBe(false);
  });

  it('never returns simulated tokens, candidates or scores', async () => {
    const simCandidate = await publish(3, true);
    await score(simCandidate.tokenId, 'entry', 90, hoursAgo(1));

    const simToken = await publish(4);
    await prisma.token.update({ where: { id: simToken.tokenId }, data: { isSimulated: true } });

    const real = await publish(5);
    await score(real.tokenId, 'entry', 40, hoursAgo(2));
    await score(real.tokenId, 'entry', 99, hoursAgo(1), true);

    const rows = await readFeedSources(prisma, NOW);
    const mints = rows.map((r) => r.mint);
    expect(mints).not.toContain('feed-mint-3');
    expect(mints).not.toContain('feed-mint-4');
    // A simulated score is ignored; the real one is used.
    expect(rows.find((r) => r.mint === 'feed-mint-5')?.scores.entry?.value).toBe(40);
  });

  it('reports liquidity change and drawdown over six hours, once there is an hour of history', async () => {
    const t = await publish(6);
    await liquidity(t.tokenId, hoursAgo(5), '100000');
    await liquidity(t.tokenId, hoursAgo(3), '150000');
    await liquidity(t.tokenId, hoursAgo(0.5), '120000');
    const row = (await readFeedSources(prisma, NOW)).find((r) => r.mint === 'feed-mint-6');
    expect(row?.liquidityUsd).toBe('120000');
    expect(row?.liquidityChange6hPct).toBeCloseTo(20, 5);
    expect(row?.liquidityDrawdown6hPct).toBeCloseTo(20, 5);
  });

  it('says nothing about a trend from a single snapshot, and keeps launchpad status', async () => {
    const t = await publish(7);
    await liquidity(t.tokenId, hoursAgo(0.2), '90000', { completed: false });
    const row = (await readFeedSources(prisma, NOW)).find((r) => r.mint === 'feed-mint-7');
    expect(row?.liquidityChange6hPct).toBeNull();
    expect(row?.liquidityDrawdown6hPct).toBeNull();
    expect(row?.onLaunchpad).toBe(true);
  });

  it('uses the latest pool snapshot volume', async () => {
    const t = await publish(8);
    const pool = await prisma.pool.findUniqueOrThrow({ where: { address: 'feed-pool-8' } });
    await prisma.poolSnapshot.create({
      data: {
        poolId: pool.id,
        observedAt: hoursAgo(0.1),
        volumeJson: { h6: '30000', h24: '90000' },
        source: 'coingecko',
      },
    });
    const row = (await readFeedSources(prisma, NOW)).find((r) => r.mint === 'feed-mint-8');
    expect(row).toMatchObject({ volume24hUsd: '90000', volume6hUsd: '30000' });
    expect(t.tokenId).toBeTruthy();
  });
});
