// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/client.js';
import {
  claimAnalysisSlot,
  countAnalysesToday,
  readCandidate,
  readLifecycleRows,
  readPublishedTokenIds,
  recordSweep,
  releaseAnalysisSlot,
  setCandidateState,
  type SweepPool,
} from '../src/discovery.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_discovery_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const T0 = new Date('2026-12-09T12:00:00Z');
const LATER = new Date('2026-12-09T12:10:00Z');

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

const pool = (n: number, over: Partial<SweepPool> = {}): SweepPool => ({
  poolAddress: `pool-${String(n)}`,
  mint: `mint-${String(n)}`,
  symbol: `T${String(n)}`,
  name: `Token ${String(n)}`,
  dexId: 'raydium',
  liquidityUsd: '50000',
  volume24hUsd: '90000',
  poolCreatedAt: new Date('2026-12-08T00:00:00Z'),
  ...over,
});

describe('discovery candidates', () => {
  it('makes one DISCOVERED candidate per token, however often a sweep repeats', async () => {
    const first = await recordSweep(prisma, [pool(1), pool(2)], 'megafilter', T0);
    const again = await recordSweep(prisma, [pool(1), pool(2)], 'megafilter', LATER);
    expect(first.map((c) => c.state)).toEqual(['DISCOVERED', 'DISCOVERED']);
    expect(again.map((c) => c.id)).toEqual(first.map((c) => c.id));
    expect(await prisma.discoveryCandidate.count()).toBe(2);
    expect(await prisma.token.count()).toBe(2);
    expect(await prisma.pool.count()).toBe(2);
  });

  it('refreshes the figures and the sources, and keeps the state', async () => {
    const [candidate] = await recordSweep(prisma, [pool(1)], 'megafilter', T0);
    if (!candidate) throw new Error('no candidate');
    await setCandidateState(prisma, candidate.id, 'QUALIFIED', [], T0);
    const [seen] = await recordSweep(
      prisma,
      [pool(1, { liquidityUsd: '61000.5', volume24hUsd: null })],
      'trending_pools',
      LATER,
    );
    expect(seen?.state).toBe('QUALIFIED');
    const row = await readCandidate(prisma, candidate.id);
    expect(row?.liquidityUsd?.toString()).toBe('61000.5');
    // Not reported stays null; it is never turned into zero.
    expect(row?.volume24hUsd).toBeNull();
    expect(row?.source).toBe('trending_pools');
    expect(row?.lastSeenAt.toISOString()).toBe(LATER.toISOString());
    expect(row?.token.mint).toBe('mint-1');
  });

  it('moves stateChangedAt only when the state changes', async () => {
    const [candidate] = await recordSweep(prisma, [pool(3)], 'megafilter', T0);
    if (!candidate) throw new Error('no candidate');
    await setCandidateState(prisma, candidate.id, 'REJECTED', ['VOLUME_BELOW_MIN'], T0);
    await setCandidateState(prisma, candidate.id, 'REJECTED', ['VOLUME_BELOW_MIN'], LATER);
    const row = await readCandidate(prisma, candidate.id);
    expect(row?.stateChangedAt.toISOString()).toBe(T0.toISOString());
    expect(row?.reasonsJson).toEqual(['VOLUME_BELOW_MIN']);
  });

  it('never goes over the daily analysis cap, and gives a slot back on request', async () => {
    const refs = await recordSweep(prisma, [pool(10), pool(11), pool(12)], 'megafilter', T0);
    const [a, b, c] = refs;
    if (!a || !b || !c) throw new Error('missing candidates');
    const before = await countAnalysesToday(prisma, T0);
    const cap = before + 2;
    const claims = await Promise.all(
      [a, b, c].map((x) => claimAnalysisSlot(prisma, x.id, cap, T0)),
    );
    expect(claims.filter(Boolean)).toHaveLength(2);
    expect(await countAnalysesToday(prisma, T0)).toBe(cap);

    const loser = [a, b, c][claims.indexOf(false)];
    if (!loser) throw new Error('no loser');
    const winner = [a, b, c][claims.indexOf(true)];
    if (!winner) throw new Error('no winner');
    await releaseAnalysisSlot(prisma, winner.id);
    expect(await claimAnalysisSlot(prisma, loser.id, cap, T0)).toBe(true);
  });

  it('does not count yesterday against today', async () => {
    const [x] = await recordSweep(prisma, [pool(20)], 'megafilter', T0);
    if (!x) throw new Error('no candidate');
    const used = await countAnalysesToday(prisma, T0);
    await prisma.discoveryCandidate.update({
      where: { id: x.id },
      data: { analysisStartedAt: new Date('2026-12-08T23:59:00Z') },
    });
    expect(await countAnalysesToday(prisma, T0)).toBe(used);
  });

  it('lists published tokens for tier 3 and uses the freshest snapshot figures', async () => {
    const [p] = await recordSweep(prisma, [pool(30)], 'megafilter', T0);
    if (!p) throw new Error('no candidate');
    await setCandidateState(prisma, p.id, 'PUBLISHED', [], T0);
    const tokenId = (await readCandidate(prisma, p.id))?.tokenId ?? '';
    expect(await readPublishedTokenIds(prisma)).toContain(tokenId);

    const poolRow = await prisma.pool.findUniqueOrThrow({ where: { address: 'pool-30' } });
    await prisma.poolSnapshot.create({
      data: {
        poolId: poolRow.id,
        observedAt: LATER,
        reserveUsd: '12345.67',
        volumeJson: { h24: '2222.5' },
        source: 'coingecko',
      },
    });
    const row = (await readLifecycleRows(prisma)).find((r) => r.id === p.id);
    expect(row).toMatchObject({
      liquidityUsd: '12345.67',
      volume24hUsd: '2222.5',
      fromSnapshot: true,
    });
  });

  it('keeps simulated candidates out of lifecycle and tier reads', async () => {
    const [s] = await recordSweep(prisma, [pool(40)], 'megafilter', T0);
    if (!s) throw new Error('no candidate');
    await setCandidateState(prisma, s.id, 'PUBLISHED', [], T0);
    await prisma.discoveryCandidate.update({ where: { id: s.id }, data: { isSimulated: true } });
    const tokenId = (await readCandidate(prisma, s.id))?.tokenId ?? '';
    expect(await readPublishedTokenIds(prisma)).not.toContain(tokenId);
    expect((await readLifecycleRows(prisma)).some((r) => r.id === s.id)).toBe(false);
  });
});
