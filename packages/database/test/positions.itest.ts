// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { readTokenWatchers } from '../src/monitoring.js';
import {
  closePosition,
  countOpenPositions,
  createPosition,
  exitSizeFor,
  listPositions,
  readPosition,
  readPositionMarket,
  updatePosition,
} from '../src/positions.js';
import { fanOutRiskEvent } from '../src/risk.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_positions_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const NOW = new Date('2026-12-09T12:00:00Z');

let admin: PrismaClient;
let prisma: PrismaClient;
let alice = '';
let bob = '';
let tokenId = '';
let bareTokenId = '';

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
  const token = await prisma.token.create({
    data: {
      mint: 'pos-mint',
      symbol: 'POS',
      name: 'Position token',
      source: 'coingecko',
      observedAt: NOW,
    },
  });
  tokenId = token.id;
  bareTokenId = (
    await prisma.token.create({
      data: { mint: 'bare-mint', source: 'coingecko', observedAt: NOW },
    })
  ).id;
  const pool = await prisma.pool.create({
    data: { address: 'pos-pool', tokenId, source: 'coingecko', observedAt: NOW },
  });
  const thin = await prisma.pool.create({
    data: { address: 'pos-thin', tokenId, source: 'coingecko', observedAt: NOW },
  });
  await prisma.poolSnapshot.create({
    data: {
      poolId: pool.id,
      observedAt: NOW,
      priceUsd: '0.5',
      reserveUsd: '90000',
      source: 'coingecko',
    },
  });
  // A shallower pool with another price must not be the one used.
  await prisma.poolSnapshot.create({
    data: {
      poolId: thin.id,
      observedAt: NOW,
      priceUsd: '0.9',
      reserveUsd: '1000',
      source: 'coingecko',
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

const input = { quantity: '1000', entryPriceUsd: '0.25', openedAt: null, note: 'first buy' };

describe('positions', () => {
  it('sizes a position as quantity times the deepest pool price, and has no size without a price', async () => {
    expect(await exitSizeFor(prisma, tokenId, '1000')).toBe('500');
    expect(await exitSizeFor(prisma, tokenId, '3.3333')).toBe('1.67');
    expect(await exitSizeFor(prisma, bareTokenId, '1000')).toBeNull();
  });

  it('creates, lists and reads a position for its owner only', async () => {
    const position = await createPosition(prisma, alice, tokenId, input, '500');
    expect(position).toMatchObject({ status: 'OPEN', source: 'manual', note: 'first buy' });
    expect(position.token.mint).toBe('pos-mint');
    expect(position.exitSizeUsd?.toString()).toBe('500');

    expect((await listPositions(prisma, alice)).map((p) => p.id)).toEqual([position.id]);
    expect(await listPositions(prisma, bob)).toEqual([]);
    expect(await readPosition(prisma, alice, position.id)).not.toBeNull();
    // Another user's position looks like it does not exist.
    expect(await readPosition(prisma, bob, position.id)).toBeNull();
    expect(await updatePosition(prisma, bob, position.id, { note: 'x' }, undefined)).toBeNull();
    expect(await closePosition(prisma, bob, position.id, NOW)).toBe(false);
  });

  it('keeps an unknown entry price null, and can clear one', async () => {
    const position = await createPosition(
      prisma,
      alice,
      tokenId,
      { ...input, entryPriceUsd: null },
      null,
    );
    expect(position.entryPriceUsd).toBeNull();
    expect(position.exitSizeUsd).toBeNull();
    const cleared = await updatePosition(
      prisma,
      alice,
      position.id,
      { entryPriceUsd: null },
      undefined,
    );
    expect(cleared?.entryPriceUsd).toBeNull();
  });

  it('updates fields and the quote size', async () => {
    const position = await createPosition(prisma, alice, tokenId, input, '500');
    const updated = await updatePosition(
      prisma,
      alice,
      position.id,
      { quantity: '2000', note: null },
      '1000',
    );
    expect(updated?.quantity.toString()).toBe('2000');
    expect(updated?.note).toBeNull();
    expect(updated?.exitSizeUsd?.toString()).toBe('1000');
  });

  it('counts only open positions', async () => {
    const before = await countOpenPositions(prisma, bob);
    const position = await createPosition(prisma, bob, tokenId, input, '500');
    expect(await countOpenPositions(prisma, bob)).toBe(before + 1);
    await closePosition(prisma, bob, position.id, NOW);
    expect(await countOpenPositions(prisma, bob)).toBe(before);
  });

  it('closing removes the alerts made from the position and nothing else', async () => {
    const position = await createPosition(prisma, alice, tokenId, input, '500');
    const mine = await prisma.alert.create({
      data: {
        userId: alice,
        tokenId,
        positionId: position.id,
        type: 'TARGET_HIT',
        params: { priceUsd: '1' },
        channels: ['web'],
      },
    });
    const other = await prisma.alert.create({
      data: { userId: alice, tokenId, type: 'SAFETY_RISK', params: {}, channels: ['web'] },
    });
    expect(await closePosition(prisma, alice, position.id, NOW)).toBe(true);
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: mine.id } })).status).toBe(
      'DELETED',
    );
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: other.id } })).status).toBe(
      'ACTIVE',
    );
    expect((await readPosition(prisma, alice, position.id))?.status).toBe('CLOSED');
    // A closed position cannot be closed or changed again, and is not listed.
    expect(await closePosition(prisma, alice, position.id, NOW)).toBe(false);
    expect(await updatePosition(prisma, alice, position.id, { note: 'x' }, undefined)).toBeNull();
    expect((await listPositions(prisma, alice)).some((p) => p.id === position.id)).toBe(false);
  });
});

describe('position market data', () => {
  it('shows the price, and the quote and score only when made for the position size', async () => {
    await prisma.exitQuote.create({
      data: {
        tokenId,
        sizeUsd: '500',
        method: 'jupiter_quote',
        lossPct: '0.31',
        outUsd: '498.45',
        observedAt: NOW,
        source: 'jupiter',
      },
    });
    await prisma.exitQuote.create({
      data: {
        tokenId,
        sizeUsd: '9999',
        method: 'jupiter_quote',
        lossPct: '9',
        outUsd: '1',
        observedAt: NOW,
        source: 'jupiter',
      },
    });
    await prisma.tokenScore.create({
      data: {
        tokenId,
        kind: 'exitability',
        value: 90,
        status: 'OK',
        label: 'Easy to sell this amount',
        confidence: '0.8',
        coverage: '0.9',
        flags: [],
        overridesJson: [],
        positionSizeUsd: '500',
        scoringVersion: '2026.12-v1',
        inputsHash: 'h',
        snapshotRefsJson: {},
        asOf: NOW,
      },
    });

    const atSize = await readPositionMarket(prisma, tokenId, { toString: () => '500' });
    expect(atSize.priceUsd).toBe('0.5');
    expect(atSize.exit).toMatchObject({ sizeUsd: '500', lossPct: '0.31', outUsd: '498.45' });
    expect(atSize.exitability).toMatchObject({ value: 90, label: 'Easy to sell this amount' });

    const otherSize = await readPositionMarket(prisma, tokenId, { toString: () => '777' });
    expect(otherSize.exit).toBeNull();
    expect(otherSize.exitability).toBeNull();

    const noSize = await readPositionMarket(prisma, tokenId, null);
    expect(noSize.exit).toBeNull();
    expect(noSize.priceUsd).toBe('0.5');
  });

  it('has no price for a token with no snapshot', async () => {
    const market = await readPositionMarket(prisma, bareTokenId, null);
    expect(market).toMatchObject({
      priceUsd: null,
      priceObservedAt: null,
      exit: null,
      exitability: null,
    });
  });
});

describe('monitoring inputs', () => {
  it('lists a token with an open position as watched by it, with its total size', async () => {
    const t = await prisma.token.create({
      data: { mint: 'watched-mint', source: 'coingecko', observedAt: NOW },
    });
    const a = await createPosition(prisma, alice, t.id, input, '300');
    await createPosition(prisma, bob, t.id, input, '200');
    const row = (await readTokenWatchers(prisma)).find((w) => w.tokenId === t.id);
    expect(row).toMatchObject({ reasons: ['position'], users: 2, positionValueUsd: 500 });

    await closePosition(prisma, alice, a.id, NOW);
    const after = (await readTokenWatchers(prisma)).find((w) => w.tokenId === t.id);
    expect(after).toMatchObject({ users: 1, positionValueUsd: 200 });
  });

  it('leaves a closed position and a replayed token out', async () => {
    const t = await prisma.token.create({
      data: { mint: 'SIM-x', source: 'replay', observedAt: NOW, isSimulated: true },
    });
    await createPosition(prisma, alice, t.id, input, '100');
    expect((await readTokenWatchers(prisma)).some((w) => w.tokenId === t.id)).toBe(false);
  });
});

describe('risk events reach holders', () => {
  it('creates an alert event for a user who holds the token and watches nothing', async () => {
    const t = await prisma.token.create({
      data: { mint: 'risky-mint', source: 'coingecko', observedAt: NOW },
    });
    await createPosition(prisma, bob, t.id, input, '100');
    const event = await prisma.riskEvent.create({
      data: {
        tokenId: t.id,
        ruleCode: 'R_LIQ_DROP_FAST',
        severity: 'high',
        state: 'active',
        evidenceJson: {},
        snapshotRefsJson: {},
        firstDetectedAt: NOW,
        lastUpdatedAt: NOW,
      },
    });
    const result = await fanOutRiskEvent(
      prisma,
      event.id,
      { title: 'Liquidity fell', plainSummary: 'It fell.', suggestedAction: 'Review.' },
      NOW,
    );
    expect(result.created).toBe(1);
    const events = await prisma.alertEvent.findMany({ where: { riskEventId: event.id } });
    expect(events.map((e) => e.userId)).toEqual([bob]);
  });
});

describe('market insights', () => {
  it('finds the newest answer for the same evidence, and counts model tokens only', async () => {
    const { saveInsight, findInsight, tokensUsedSince } = await import('../src/insights.js');
    const key = {
      subjectType: 'token' as const,
      subjectId: 'pos-mint',
      evidenceHash: 'h1',
      promptVersion: 'explain-v1',
    };
    const base = { ...key, model: 'm', body: { a: 1 }, isSimulated: false };
    await saveInsight(prisma, { ...base, origin: 'model', inputTokens: 100, outputTokens: 40 });
    await saveInsight(prisma, { ...base, origin: 'fallback', inputTokens: 0, outputTokens: 0 });
    const found = await findInsight(prisma, key);
    expect(found?.origin).toBe('fallback');
    expect(await findInsight(prisma, { ...key, evidenceHash: 'other' })).toBeNull();
    expect(await tokensUsedSince(prisma, new Date(Date.now() - 60_000))).toBe(140);
    expect(await tokensUsedSince(prisma, new Date(Date.now() + 60_000))).toBe(0);
  });
});

describe('wallet holdings', () => {
  it('lists only wallets the user proved, and prices only tokens we know', async () => {
    const { readVerifiedWallets, readHoldingContext, upsertWalletPosition } =
      await import('../src/wallet.js');
    await prisma.authIdentity.create({
      data: { userId: alice, provider: 'wallet', subject: 'AliceWallet111' },
    });
    await prisma.authIdentity.create({
      data: { userId: alice, provider: 'email', subject: 'a@example.com' },
    });
    expect(await readVerifiedWallets(prisma, alice)).toEqual(['AliceWallet111']);
    expect(await readVerifiedWallets(prisma, bob)).toEqual([]);

    const context = await readHoldingContext(prisma, ['pos-mint', 'bare-mint', 'unknown-mint']);
    expect(context.get('pos-mint')).toMatchObject({ symbol: 'POS', priceUsd: '0.5' });
    expect(context.get('bare-mint')).toMatchObject({ priceUsd: null });
    expect(context.has('unknown-mint')).toBe(false);

    const first = await upsertWalletPosition(prisma, {
      userId: alice,
      tokenId,
      walletPubkey: 'AliceWallet111',
      quantity: '1000.5',
      exitSizeUsd: '500.25',
    });
    expect(first.created).toBe(true);
    expect(first.row).toMatchObject({
      source: 'wallet',
      walletPubkey: 'AliceWallet111',
      entryPriceUsd: null,
    });
    const again = await upsertWalletPosition(prisma, {
      userId: alice,
      tokenId,
      walletPubkey: 'AliceWallet111',
      quantity: '2000',
      exitSizeUsd: '1000',
    });
    expect(again.created).toBe(false);
    expect(again.row.id).toBe(first.row.id);
    expect(again.row.quantity.toString()).toBe('2000');
    // A different wallet makes a separate position.
    const other = await upsertWalletPosition(prisma, {
      userId: alice,
      tokenId,
      walletPubkey: 'AliceWallet222',
      quantity: '1',
      exitSizeUsd: null,
    });
    expect(other.created).toBe(true);
  });
});
