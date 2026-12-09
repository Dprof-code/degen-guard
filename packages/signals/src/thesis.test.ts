import { scoreEntry, scoreSafety } from '@degenguard/scoring';
import { ago, missing, observations, observed } from '@degenguard/scoring/testing';
import type { TokenObservationSet } from '@degenguard/shared';
import { thesisSchema, type ScoreResult } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { createThesis, stepThesis, type ThesisFlag, type ThesisInput } from './thesis.js';

type Options = {
  entry?: number | null;
  safety?: number | null;
  flags?: ThesisFlag[];
  confidence?: ScoreResult['confidence'];
  set?: Partial<TokenObservationSet>;
};

function input(options: Options = {}): ThesisInput {
  // Inside the zone, with ordinary volume for the last hour.
  const set = observations({
    priceUsd: observed('1.04'),
    volumeUsd: { h1: observed('40000'), h6: observed('250000'), h24: observed('800000') },
    ...options.set,
  });
  const entry = scoreEntry(set);
  const safety = scoreSafety(set, { allowlisted: false });
  return {
    set,
    entry: {
      ...entry,
      value: options.entry === undefined ? 75 : options.entry,
      confidence: options.confidence ?? { value: 0.9, label: 'high' },
    },
    safety: { ...safety, value: options.safety === undefined ? 80 : options.safety },
    flags: options.flags ?? [],
  };
}

const critical: ThesisFlag = { code: 'HONEYPOT', severity: 'critical', message: 'Honeypot.' };
const warning: ThesisFlag = { code: 'NEW_POOL', severity: 'warning', message: 'New pool.' };

/** A setup made while the price was inside the zone but volume was ordinary. */
const active = () => createThesis(input());

const surging = {
  volumeUsd: { h1: observed('80000'), h6: observed('250000'), h24: observed('800000') },
  buyVolumeUsd: { h1: observed('50000'), h24: observed('410000') },
};

describe('createThesis', () => {
  it('describes the zone, what would confirm it and what would cancel it', () => {
    const thesis = active();

    expect(thesisSchema.parse(thesis)).toEqual(thesis);
    expect(thesis).toMatchObject({
      state: 'ACTIVE',
      reasons: [],
      createdAt: '2026-12-09T12:00:00.000Z',
      expiresAt: '2026-12-10T12:00:00.000Z',
      scoringVersion: '2026.12-v1',
      referenceLevels: [{ label: 'Recent high (3 h), not a target' }],
      baseline: { entry: 75, liquidityUsd: '1000000', swingLowUsd: '1' },
    });
    expect(Number(thesis.entryZone?.low)).toBeLessThan(Number(thesis.entryZone?.high));
    expect(thesis.rationale.filter((r) => r.kind === 'factor')).toHaveLength(3);
    expect(thesis.invalidations).toHaveLength(5);
  });

  it('says to wait when the price is above the zone', () => {
    const thesis = createThesis(input({ set: { priceUsd: observed('1.2') } }));
    expect(thesis.entryZone?.note).toBe('Above zone — wait for a pullback');
  });

  it.each([
    [{ entry: 64 }, 'Entry below 65'],
    [{ safety: 44 }, 'Safety below 45'],
    [{ entry: null }, 'Entry score is not available'],
    [
      { confidence: { value: 0.5, label: 'low' as const } },
      'Not enough data to trust the Entry score',
    ],
    [{ set: { candles5m: missing<never>() } }, 'Not enough price history'],
  ])('gives no setup for %o', (options, reason) => {
    expect(createThesis(input(options))).toMatchObject({
      state: 'NO_SETUP',
      reasons: [reason],
      entryZone: null,
      baseline: null,
    });
  });

  it('is blocked by a critical flag', () => {
    expect(createThesis(input({ flags: [critical] }))).toMatchObject({
      state: 'BLOCKED',
      reasons: ['Honeypot.'],
    });
  });

  it('never tells anyone to act', () => {
    expect(JSON.stringify(active())).not.toMatch(
      /\b(buy|sell now|safe|guaranteed|target price)\b/i,
    );
  });
});

describe('stepThesis', () => {
  it('stores a new setup and nothing when there is none', () => {
    expect(stepThesis(null, input())).toMatchObject({ store: 'create', change: null });
    expect(stepThesis(null, input({ entry: 10 }))).toMatchObject({ store: 'none' });
  });

  it('confirms when every confirmation holds inside the zone', () => {
    const step = stepThesis(active(), input({ set: surging }));

    expect(step.thesis.confirmations.map((c) => c.met)).toEqual([true, true, true, true]);
    expect(step.change).toEqual({ from: 'ACTIVE', to: 'CONFIRMED' });
  });

  it.each([
    ['the price is above the zone', { ...surging, priceUsd: observed('1.2') }],
    ['liquidity history is missing', { ...surging, liquiditySeries: missing<never>() }],
  ])('does not confirm when %s', (_name, set) => {
    expect(stepThesis(active(), input({ set })).thesis.state).toBe('ACTIVE');
  });

  it.each([
    ['Entry has fallen by 15', { entry: 60 }],
    ['a warning appears', { flags: [warning] }],
  ])('weakens when %s, and stays weakened', (_name, options) => {
    const first = stepThesis(active(), input(options));
    expect(first.change).toEqual({ from: 'ACTIVE', to: 'WEAKENING' });

    const second = stepThesis(first.thesis, input());
    expect(second.thesis.state).toBe('WEAKENING');
    expect(second.change).toBeNull();
  });

  const brokenCandle = {
    ts: ago(5),
    open: '1',
    high: '1',
    low: '0.9',
    close: '0.96',
    volumeUsd: '1000',
  };

  it.each([
    ['a close under the 3 h low', { set: { candles5m: observed([brokenCandle]) } }],
    ['liquidity down 25 %', { set: { liquidityUsd: observed('750000') } }],
    ['Safety under 45', { safety: 44 }],
  ])('is invalidated exactly once by %s', (_name, options) => {
    const first = stepThesis(active(), input(options));
    expect(first.change).toEqual({ from: 'ACTIVE', to: 'INVALIDATED' });
    expect(first.thesis.reasons).toHaveLength(1);

    // Ended for good: the next check looks for a new setup instead.
    const second = stepThesis(first.thesis, input(options));
    expect(second.change).toBeNull();
    expect(second.store).not.toBe('update');
  });

  it('needs two low Entry scores in a row, ignoring a gap', () => {
    const first = stepThesis(active(), input({ entry: 40 }));
    expect(first.thesis).toMatchObject({ state: 'WEAKENING', lowEntryStreak: 1 });

    const gap = stepThesis(first.thesis, input({ entry: null }));
    expect(gap.thesis.lowEntryStreak).toBe(1);

    const second = stepThesis(gap.thesis, input({ entry: 40 }));
    expect(second.change).toEqual({ from: 'WEAKENING', to: 'INVALIDATED' });
  });

  it('ignores a candle that is still forming and missing inputs', () => {
    const forming = { ...brokenCandle, ts: ago(1) };
    const set = { candles5m: observed([forming]), liquidityUsd: missing<never>() };

    expect(stepThesis(active(), input({ set, safety: null })).thesis.state).toBe('ACTIVE');
  });

  it('is blocked when a critical flag appears', () => {
    const step = stepThesis(active(), input({ flags: [critical] }));
    expect(step.change).toEqual({ from: 'ACTIVE', to: 'BLOCKED' });
  });

  it('expires after 24 hours', () => {
    const later = input();
    const step = stepThesis(active(), {
      ...later,
      set: { ...later.set, asOf: '2026-12-10T12:00:00.000Z' },
    });
    expect(step.change).toEqual({ from: 'ACTIVE', to: 'EXPIRED' });
  });
});
