// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { watchTokenForUser } from '../src/bot.js';
import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import {
  createReplayRunRow,
  failInterruptedReplays,
  listReplayRuns,
  markReplayFailed,
  markReplayRunning,
  markReplayStopped,
  purgeReplayData,
  readActiveReplayRun,
} from '../src/replay.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_replay_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const T0 = new Date('2026-12-09T12:00:00Z');
const SIM = 'SIM-mint-a';

let admin: PrismaClient;
let prisma: PrismaClient;
let userId = '';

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
});

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

const start = () =>
  createReplayRunRow(prisma, {
    scenario: 'liquidity-drain-demo',
    speed: 10,
    simulated: true,
    targetUserId: userId,
    startedById: userId,
  });

describe('replay runs', () => {
  it('follows a run from starting to running to stopped', async () => {
    const run = await start();
    expect(run).toMatchObject({ status: 'STARTING', mint: null, simMint: null });
    expect((await readActiveReplayRun(prisma))?.id).toBe(run.id);

    await markReplayRunning(prisma, run.id, { mint: 'mint-a', simMint: SIM, simulated: true });
    expect(await prisma.replayRun.findUnique({ where: { id: run.id } })).toMatchObject({
      status: 'RUNNING',
      simMint: SIM,
    });

    expect(await markReplayStopped(prisma, run.id, T0)).toBe(true);
    expect(await markReplayStopped(prisma, run.id, T0)).toBe(false);
    expect(await readActiveReplayRun(prisma)).toBeNull();
  });

  it('closes runs a restarted worker lost, and leaves finished ones alone', async () => {
    const running = await start();
    await markReplayRunning(prisma, running.id, { mint: 'm', simMint: SIM, simulated: true });
    const starting = await prisma.replayRun.findUniqueOrThrow({ where: { id: running.id } });
    expect(starting.status).toBe('RUNNING');

    expect(await failInterruptedReplays(prisma, T0)).toBe(1);
    const closed = await prisma.replayRun.findUniqueOrThrow({ where: { id: running.id } });
    expect(closed.status).toBe('FAILED');
    expect(closed.error).toContain('worker restarted');
    expect(await readActiveReplayRun(prisma)).toBeNull();
    expect(await failInterruptedReplays(prisma, T0)).toBe(0);
  });

  it('records why a run failed, in a short message', async () => {
    const run = await start();
    await markReplayFailed(prisma, run.id, 'x'.repeat(900), T0);
    const stored = await prisma.replayRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(stored.status).toBe('FAILED');
    expect(stored.error).toHaveLength(500);
    expect(stored.stoppedAt?.toISOString()).toBe(T0.toISOString());
  });

  it('lists the newest runs first', async () => {
    const runs = await listReplayRuns(prisma);
    expect(runs.length).toBeGreaterThanOrEqual(2);
    expect(runs[0]?.startedAt.getTime()).toBeGreaterThanOrEqual(runs[1]?.startedAt.getTime() ?? 0);
  });
});

describe('purgeReplayData', () => {
  let runId = '';

  const seed = async () => {
    const token = await prisma.token.create({
      data: { mint: SIM, source: 'replay', observedAt: T0, isSimulated: true, symbol: 'DEMO' },
    });
    await prisma.tokenSnapshot.create({
      data: { tokenId: token.id, observedAt: T0, source: 'replay', isSimulated: true },
    });
    await watchTokenForUser(prisma, userId, SIM);
    // A real token that must survive.
    await prisma.token.create({
      data: { mint: 'mint-real', source: 'coingecko', observedAt: T0 },
    });
    const run = await start();
    await markReplayRunning(prisma, run.id, { mint: 'mint-a', simMint: SIM, simulated: true });
    runId = run.id;
  };

  it('refuses while the run is playing, and for a run that never started a token', async () => {
    await seed();
    expect(await purgeReplayData(prisma, runId, T0)).toEqual({
      ok: false,
      reason: 'still_running',
    });
    const unstarted = await start();
    await markReplayFailed(prisma, unstarted.id, 'no recording', T0);
    expect(await purgeReplayData(prisma, unstarted.id, T0)).toEqual({
      ok: false,
      reason: 'nothing_to_purge',
    });
    expect(await purgeReplayData(prisma, '00000000-0000-7000-8000-000000000000', T0)).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  it('deletes the simulated token with everything under it, and leaves real data', async () => {
    await markReplayStopped(prisma, runId, T0);
    expect(await prisma.alert.count({ where: { token: { mint: SIM } } })).toBe(1);

    expect(await purgeReplayData(prisma, runId, T0)).toEqual({ ok: true, tokens: 1 });

    expect(await prisma.token.count({ where: { mint: SIM } })).toBe(0);
    expect(await prisma.tokenSnapshot.count()).toBe(0);
    expect(await prisma.alert.count()).toBe(0);
    expect(await prisma.watchlistToken.count()).toBe(0);
    expect(await prisma.token.count({ where: { mint: 'mint-real' } })).toBe(1);
    expect(
      (await prisma.replayRun.findUniqueOrThrow({ where: { id: runId } })).purgedAt,
    ).not.toBeNull();
    // Nothing left to purge the second time.
    expect(await purgeReplayData(prisma, runId, T0)).toEqual({
      ok: false,
      reason: 'nothing_to_purge',
    });
  });

  it('never deletes a token that is not flagged simulated, even if a run names it', async () => {
    const run = await createReplayRunRow(prisma, {
      scenario: 'x',
      speed: 1,
      simulated: true,
      targetUserId: userId,
      startedById: userId,
    });
    await markReplayRunning(prisma, run.id, { mint: 'm', simMint: 'mint-real', simulated: true });
    await markReplayStopped(prisma, run.id, T0);
    expect(await purgeReplayData(prisma, run.id, T0)).toEqual({
      ok: false,
      reason: 'nothing_to_purge',
    });
    expect(await prisma.token.count({ where: { mint: 'mint-real' } })).toBe(1);
  });
});
