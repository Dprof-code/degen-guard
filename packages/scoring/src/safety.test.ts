import type { Token2022Controls } from '@degenguard/shared';
import { scoreResultSchema } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { ago, missing, observations, observed } from './observations.test-support.js';
import { holderShares } from './holders.js';
import { scoreSafety } from './safety.js';

const score = (changes: Parameters<typeof observations>[0] = {}, allowlisted = false) =>
  scoreSafety(observations(changes), { allowlisted });

const input = (result: ReturnType<typeof score>, key: string) =>
  result.factors.flatMap((f) => f.inputs).find((i) => i.key === key);

const controls = (changes: Partial<Token2022Controls>) =>
  observed({
    permanentDelegate: false,
    transferHook: false,
    transferFeeBps: null,
    ...changes,
  });

const holder = (address: string, percentage: string, label: string | null = null) => ({
  address,
  percentage,
  label,
});

describe('scoreSafety', () => {
  it('scores a fully observed token with every factor', () => {
    const result = score();

    expect(result.factors.map((f) => f.code)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5']);
    expect(result).toMatchObject({ kind: 'safety', status: 'OK', coverage: 1 });
    expect(scoreResultSchema.parse(result)).toEqual(result);
  });

  it.each([
    ['revoked', false, 100],
    ['active', false, 0],
    ['active', true, 60],
  ] as const)('scores a %s authority, allowlisted %s, as %d', (status, allowlisted, expected) => {
    const result = score(
      { mintAuthority: observed(status), freezeAuthority: observed(status) },
      allowlisted,
    );
    expect(input(result, 'mintAuthority')?.sub).toBe(expected);
    expect(input(result, 'freezeAuthority')?.sub).toBe(expected);
  });

  it('leaves an unknown authority or honeypot result out', () => {
    const result = score({ mintAuthority: missing(), isHoneypot: missing() });

    expect(input(result, 'mintAuthority')).toMatchObject({ sub: null, status: 'missing' });
    expect(input(result, 'isHoneypot')?.sub).toBeNull();
  });

  it.each([
    [{}, false, 100],
    [{ transferFeeBps: 0 }, false, 70],
    [{ transferFeeBps: 100 }, false, 70],
    [{ transferFeeBps: 101 }, false, 30],
    [{ transferFeeBps: 500 }, false, 30],
    [{ transferFeeBps: 501 }, false, 0],
    [{ transferHook: true }, false, 40],
    [{ transferHook: true, transferFeeBps: 101 }, false, 30],
    [{ permanentDelegate: true }, false, 0],
    [{ permanentDelegate: true }, true, 60],
    [{ permanentDelegate: true, transferHook: true }, true, 40],
  ])('scores extensions %o (allowlisted %s) by the worst one: %d', (found, listed, expected) => {
    const result = score({ token2022Extensions: controls(found) }, listed);
    expect(input(result, 'token2022Extensions')?.sub).toBe(expected);
  });

  it('counts holders without pools and burn accounts', () => {
    const set = observations({
      topHolders: observed([
        holder('pool', '40', 'LP'),
        holder('1nc1nerator11111111111111111111111111111111', '20'),
        holder(observations().primaryPool.address, '10'),
        holder('whale', '8'),
        holder('exchange', '5', 'Wallet 3'),
      ]),
    });

    expect(holderShares(set)).toEqual({ top10: 13, largest: 8 });
    const result = scoreSafety(set, { allowlisted: false });
    expect(input(result, 'top10Share')).toMatchObject({ raw: 13, status: 'observed' });
    expect(input(result, 'largestHolderShare')?.sub).toBe(60);
  });

  it("falls back to CoinGecko's top-10 figure, marked as an estimate", () => {
    const result = score({ topHolders: missing() });

    expect(input(result, 'top10Share')).toMatchObject({ raw: 22, status: 'estimated' });
    expect(input(result, 'largestHolderShare')).toMatchObject({ sub: null, status: 'missing' });
  });

  it('needs an hour of history before liquidity can look stable', () => {
    const young = score({
      liquiditySeries: observed([{ at: ago(10), liquidityUsd: '1000000' }]),
    });
    expect(input(young, 'liquidityDrawdown6h')?.sub).toBeNull();

    const fallen = score({
      liquiditySeries: observed([{ at: ago(90), liquidityUsd: '2000000' }]),
    });
    expect(input(fallen, 'liquidityDrawdown6h')).toMatchObject({ raw: 50, sub: 0 });
  });

  it('compares selling in the last hour with the last day', () => {
    const result = score();
    // 27k of 60k sold in the hour, 390k of 800k in the day.
    expect(input(result, 'sellShareShift')?.raw).toBeCloseTo((0.45 - 0.4875) * 100, 8);
    expect(input(result, 'largestSellToLiquidity')?.raw).toBeCloseTo(0.2, 8);
    expect(input(result, 'sellerSurge')?.raw).toBe(1);

    const unknown = score({ buyVolumeUsd: { h1: observed('1'), h24: missing() } });
    expect(input(unknown, 'sellShareShift')?.sub).toBeNull();
  });

  it.each([
    [1, 60],
    [2, 85],
    [3, 85],
    [4, 100],
  ])('scores %d pools as %d', (count, expected) => {
    expect(input(score({ poolCount: observed(count) }), 'poolCount')?.sub).toBe(expected);
  });

  it.each([
    [{ isLaunchpad: false, completed: null }, 100],
    [{ isLaunchpad: true, completed: true }, 100],
    [{ isLaunchpad: true, completed: false }, 30],
    [{ isLaunchpad: true, completed: null }, null],
  ])('scores launchpad status %o as %s', (launch, expected) => {
    const result = score({ launchpad: observed({ ...launch, graduationPct: null }) });
    expect(input(result, 'launchpad')?.sub).toBe(expected);
  });

  it('ramps pool age from one hour to thirty days', () => {
    const young = score({ poolCreatedAt: observed(ago(60)) });
    expect(input(young, 'poolAgeHours')).toMatchObject({ raw: 1, sub: 0 });
    expect(input(score(), 'poolAgeHours')?.sub).toBe(100);
  });
});
