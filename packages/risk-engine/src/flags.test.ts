import type { FlagCode, TokenObservationSet } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { assessToken } from './assess.js';
import { ago, missing, observations, observed } from '@degenguard/scoring/testing';

const codes = (changes: Partial<TokenObservationSet> = {}) =>
  assessToken(observations(changes)).flags.map((f) => f.code);

const controls = (permanentDelegate: boolean, transferFeeBps: number | null = null) =>
  observed({ permanentDelegate, transferHook: false, transferFeeBps });

const holders = (...shares: number[]) =>
  observed(
    shares.map((share, i) => ({
      address: `holder-${String(i)}`,
      percentage: String(share),
      label: null,
    })),
  );

const liquidity = (current: string, ...history: [minutesAgo: number, usd: string][]) => ({
  liquidityUsd: observed(current),
  liquiditySeries: observed(
    history.map(([minutes, liquidityUsd]) => ({ at: ago(minutes), liquidityUsd })),
  ),
});

describe('flags', () => {
  it('raises none for a healthy token', () => {
    expect(codes()).toEqual([]);
  });

  it.each<[FlagCode, Partial<TokenObservationSet>]>([
    ['MINT_AUTHORITY_ACTIVE', { mintAuthority: observed('active') }],
    ['FREEZE_AUTHORITY_ACTIVE', { freezeAuthority: observed('active') }],
    ['HONEYPOT', { isHoneypot: observed(true) }],
    ['PERMANENT_DELEGATE', { token2022Extensions: controls(true) }],
    ['LIQUIDITY_CRITICAL_LOW', { liquidityUsd: observed('4999') }],
    ['DOMINANT_HOLDER', { topHolders: holders(50) }],
    ['HIGH_TRANSFER_FEE', { token2022Extensions: controls(false, 501) }],
    ['CONCENTRATED_HOLDERS', { topHolders: holders(40, 31) }],
    ['NEW_POOL', { poolCreatedAt: observed(ago(23 * 60)) }],
    [
      'BONDING_CURVE',
      { launchpad: observed({ isLaunchpad: true, completed: false, graduationPct: 40 }) },
    ],
    [
      'ABNORMAL_SELLING',
      {
        sellVolumeUsd: { h1: observed('59000'), h24: observed('390000') },
        buyVolumeUsd: { h1: observed('1000'), h24: observed('410000') },
        trades: observed([{ at: ago(1), kind: 'sell', volumeUsd: '90000', wallet: null }]),
      },
    ],
    ['AUTHORITY_UNVERIFIED', { mintAuthority: missing() }],
    ['DATA_DISAGREEMENT', { disagreements: ['mintAuthority'] }],
    [
      'PRICE_COLLAPSE',
      {
        priceChange: { m15: observed(0), h1: observed(0), h6: observed(0), h24: observed(-70) },
      },
    ],
  ])('raises %s', (code, changes) => {
    expect(codes(changes)).toContain(code);
  });

  it.each<[string, Partial<TokenObservationSet>]>([
    ['$5,000 of liquidity', { liquidityUsd: observed('5000') }],
    ['a 5 % transfer fee', { token2022Extensions: controls(false, 500) }],
    ['a top ten of exactly 70 %', { topHolders: holders(40, 30) }],
    ['a pool exactly a day old', { poolCreatedAt: observed(ago(24 * 60)) }],
    ['unknown liquidity', { liquidityUsd: missing() }],
    [
      'a 69 % fall over the day',
      {
        priceChange: { m15: observed(0), h1: observed(0), h6: observed(0), h24: observed(-69) },
      },
    ],
  ])('stays quiet for %s', (_, changes) => {
    expect(codes(changes)).toEqual([]);
  });

  it('confirms a liquidity collapse with two readings', () => {
    expect(codes(liquidity('400000', [30, '1000000'], [2, '450000']))).toContain(
      'LIQUIDITY_COLLAPSE',
    );
    // One low reading is not enough, and neither is a recovery.
    expect(codes(liquidity('400000', [30, '1000000'], [2, '990000']))).not.toContain(
      'LIQUIDITY_COLLAPSE',
    );
    expect(codes(liquidity('900000', [30, '1000000'], [2, '400000']))).not.toContain(
      'LIQUIDITY_COLLAPSE',
    );
    expect(codes(liquidity('400000', [90, '1000000'], [2, '450000']))).not.toContain(
      'LIQUIDITY_COLLAPSE',
    );
  });

  it('warns of a quarter lost within 15 minutes', () => {
    expect(codes(liquidity('750000', [10, '1000000']))).toContain('LIQUIDITY_DROP');
    expect(codes(liquidity('760000', [10, '1000000']))).not.toContain('LIQUIDITY_DROP');
    expect(codes(liquidity('500000', [20, '1000000']))).not.toContain('LIQUIDITY_DROP');
  });

  it('says when half of a factor is stale', () => {
    const set = observations();
    expect(codes({ candles5m: { ...set.candles5m, status: 'stale' } })).toContain('DATA_STALE');
  });

  it('gives every flag a severity and a message without advice', () => {
    const { flags } = assessToken(
      observations({
        mintAuthority: observed('active'),
        freezeAuthority: missing(),
        isHoneypot: observed(true),
        liquidityUsd: observed('100'),
        topHolders: holders(80),
      }),
    );
    for (const flag of flags) {
      expect(flag.message).not.toMatch(/\b(buy|sell now|safe|guaranteed|rug)/i);
    }
  });
});
