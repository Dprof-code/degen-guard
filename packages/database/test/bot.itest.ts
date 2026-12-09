// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readOpenEvents, readTokenSummary, watchTokenForUser } from '../src/bot.js';
import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_bot_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const T0 = new Date('2026-12-09T12:00:00Z');

let admin: PrismaClient;
let prisma: PrismaClient;
let userId = '';
let otherId = '';
let tokenId = '';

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
  otherId = (await prisma.user.create({ data: {} })).id;
  tokenId = (
    await prisma.token.create({
      data: { mint: 'mint-a', symbol: 'AAA', name: 'Aaa', source: 'coingecko', observedAt: T0 },
    })
  ).id;
}, 120_000);

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

describe('watchTokenForUser', () => {
  it('reports a token we have never analyzed and creates nothing', async () => {
    expect(await watchTokenForUser(prisma, userId, 'unknown-mint')).toEqual({
      status: 'unknown_token',
    });
    expect(await prisma.watchlist.count({ where: { userId } })).toBe(0);
  });

  it('creates the first list, watches the token and adds one risk alert', async () => {
    expect(await watchTokenForUser(prisma, userId, 'mint-a')).toEqual({
      status: 'added',
      symbol: 'AAA',
      alertCreated: true,
    });
    expect(await prisma.watchlist.count({ where: { userId } })).toBe(1);
    const alerts = await prisma.alert.findMany({ where: { userId } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ type: 'SAFETY_RISK', params: { minSeverity: 'high' } });
  });

  it('is a no-op the second time', async () => {
    expect(await watchTokenForUser(prisma, userId, 'mint-a')).toEqual({
      status: 'already',
      symbol: 'AAA',
      alertCreated: false,
    });
    expect(await prisma.alert.count({ where: { userId } })).toBe(1);
    expect(await prisma.watchlistToken.count({ where: { watchlist: { userId } } })).toBe(1);
  });

  it('keeps each user separate', async () => {
    expect(await watchTokenForUser(prisma, otherId, 'mint-a')).toMatchObject({ status: 'added' });
    expect(await prisma.watchlist.count({ where: { userId: otherId } })).toBe(1);
  });

  it('stops at the watchlist limit', async () => {
    const list = await prisma.watchlist.findFirstOrThrow({ where: { userId } });
    const tokens = await Promise.all(
      Array.from({ length: 49 }, (_, i) =>
        prisma.token.create({
          data: { mint: `filler-${String(i)}`, source: 'coingecko', observedAt: T0 },
        }),
      ),
    );
    await prisma.watchlistToken.createMany({
      data: tokens.map((t) => ({ watchlistId: list.id, tokenId: t.id })),
    });
    await prisma.token.create({ data: { mint: 'mint-b', source: 'coingecko', observedAt: T0 } });
    expect(await watchTokenForUser(prisma, userId, 'mint-b')).toEqual({ status: 'list_full' });
  });
});

describe('readTokenSummary', () => {
  const score = (kind: 'entry' | 'safety' | 'exitability', value: number | null, asOf: Date) =>
    prisma.tokenScore.create({
      data: {
        tokenId,
        kind,
        value,
        status: value === null ? 'INSUFFICIENT_DATA' : 'OK',
        label: `label-${String(value)}`,
        confidence: '0.8',
        coverage: '0.9',
        flags: [],
        overridesJson: [],
        scoringVersion: 'test',
        inputsHash: `h-${kind}-${asOf.toISOString()}`,
        snapshotRefsJson: {},
        asOf,
      },
    });

  it('is null for a token we do not know', async () => {
    expect(await readTokenSummary(prisma, 'nope')).toBeNull();
  });

  it('has empty scores before any are stored', async () => {
    expect(await readTokenSummary(prisma, 'mint-a')).toMatchObject({
      symbol: 'AAA',
      scores: { entry: null, safety: null, exitability: null },
    });
  });

  it('takes the newest score of each kind, and keeps a missing value as null', async () => {
    await score('entry', 40, new Date('2026-12-09T11:00:00Z'));
    await score('entry', 44, new Date('2026-12-09T12:00:00Z'));
    await score('safety', null, new Date('2026-12-09T12:00:00Z'));
    const summary = await readTokenSummary(prisma, 'mint-a');
    expect(summary?.scores.entry).toMatchObject({ value: 44, confidence: 0.8 });
    expect(summary?.scores.safety).toMatchObject({ value: null });
    expect(summary?.scores.exitability).toBeNull();
  });
});

describe('readOpenEvents', () => {
  const event = (key: string, state: 'OPEN' | 'RESOLVED', createdAt: Date, user = userId) =>
    prisma.alertEvent.create({
      data: {
        userId: user,
        tokenId,
        severity: 'high',
        state,
        title: key,
        plainSummary: 's',
        evidenceJson: {},
        suggestedAction: 'a',
        dedupKey: key,
        detectedAt: createdAt,
        createdAt,
      },
    });

  it('gives the newest open events for the user only, up to the limit', async () => {
    await event('old', 'OPEN', new Date('2026-12-09T10:00:00Z'));
    await event('mid', 'OPEN', new Date('2026-12-09T11:00:00Z'));
    await event('new', 'OPEN', new Date('2026-12-09T12:00:00Z'));
    await event('done', 'RESOLVED', new Date('2026-12-09T13:00:00Z'));
    await event('theirs', 'OPEN', new Date('2026-12-09T14:00:00Z'), otherId);
    const rows = await readOpenEvents(prisma, userId, 2);
    expect(rows.map((r) => r.title)).toEqual(['new', 'mid']);
    expect(rows[0]).toMatchObject({ severity: 'high', isSimulated: false });
  });
});
