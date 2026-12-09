import { AS_OF, ago, missing, observations, observed } from '@degenguard/scoring/testing';
import type { AlertType, TokenObservationSet } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { evaluateAlert, type AlertInputs } from './evaluate.js';

const NOW = new Date(AS_OF);

function run(
  type: AlertType,
  params: unknown,
  changes: Partial<TokenObservationSet> = {},
  extra: Partial<AlertInputs> = {},
) {
  return evaluateAlert(type, params, {
    set: observations(changes),
    now: NOW,
    scores: { entry: 60, safety: 70, exitability: 80 },
    thesisState: 'ACTIVE',
    ...extra,
  });
}
const price = (value: string) => ({ priceUsd: observed(value) });

describe('price alerts', () => {
  it('PRICE_ABOVE holds at the threshold and re-arms 1 % below it', () => {
    expect(run('PRICE_ABOVE', { priceUsd: '2' }, price('2'))).toMatchObject({
      outcome: 'true',
      rearm: false,
    });
    expect(run('PRICE_ABOVE', { priceUsd: '2' }, price('1.99'))).toMatchObject({
      outcome: 'false',
      rearm: false,
    });
    expect(run('PRICE_ABOVE', { priceUsd: '2' }, price('1.97'))).toMatchObject({
      outcome: 'false',
      rearm: true,
    });
  });

  it('PRICE_BELOW mirrors it', () => {
    expect(run('PRICE_BELOW', { priceUsd: '2' }, price('2')).outcome).toBe('true');
    expect(run('PRICE_BELOW', { priceUsd: '2' }, price('2.01')).rearm).toBe(false);
    expect(run('PRICE_BELOW', { priceUsd: '2' }, price('2.03')).rearm).toBe(true);
  });

  it('PRICE_CHANGE follows the sign of pct', () => {
    const change = (h1: number) => ({
      priceChange: { m15: observed(0), h1: observed(h1), h6: observed(0), h24: observed(0) },
    });
    expect(run('PRICE_CHANGE', { pct: 10, window: 'h1' }, change(10)).outcome).toBe('true');
    expect(run('PRICE_CHANGE', { pct: 10, window: 'h1' }, change(9.9)).outcome).toBe('false');
    expect(run('PRICE_CHANGE', { pct: -10, window: 'h1' }, change(-10)).outcome).toBe('true');
    expect(run('PRICE_CHANGE', { pct: -10, window: 'h1' }, change(5)).outcome).toBe('false');
  });

  it('TARGET_HIT and STOP_HIT with a price; STOP_HIT is high', () => {
    expect(run('TARGET_HIT', { priceUsd: '3' }, price('3')).outcome).toBe('true');
    const stop = run('STOP_HIT', { priceUsd: '1' }, price('0.9'));
    expect(stop).toMatchObject({ outcome: 'true', severity: 'high' });
  });

  it('a pnl-based target cannot be evaluated until positions exist', () => {
    expect(run('TARGET_HIT', { pnlPct: 50 }, price('3')).outcome).toBe('unknown');
  });
});

describe('liquidity and volume alerts', () => {
  it('LIQUIDITY_BELOW is high, strict, and re-arms 5 % above', () => {
    const liquidity = (usd: string) => ({ liquidityUsd: observed(usd) });
    expect(run('LIQUIDITY_BELOW', { liquidityUsd: '10000' }, liquidity('9999'))).toMatchObject({
      outcome: 'true',
      severity: 'high',
    });
    expect(run('LIQUIDITY_BELOW', { liquidityUsd: '10000' }, liquidity('10000')).outcome).toBe(
      'false',
    );
    expect(run('LIQUIDITY_BELOW', { liquidityUsd: '10000' }, liquidity('10499')).rearm).toBe(false);
    expect(run('LIQUIDITY_BELOW', { liquidityUsd: '10000' }, liquidity('10500')).rearm).toBe(true);
  });

  it('LIQUIDITY_CHANGE uses our own series', () => {
    const series = (current: string, before: string) => ({
      liquidityUsd: observed(current),
      liquiditySeries: observed([{ at: ago(62), liquidityUsd: before }]),
    });
    const hit = run('LIQUIDITY_CHANGE', { pct: -30, windowMinutes: 60 }, series('69000', '100000'));
    expect(hit).toMatchObject({ outcome: 'true', severity: 'high' });
    expect(hit.evidence).toMatchObject({ before: 100000, after: 69000, threshold: -30 });
    expect(
      run('LIQUIDITY_CHANGE', { pct: -30, windowMinutes: 60 }, series('71000', '100000')).outcome,
    ).toBe('false');
  });

  it('LIQUIDITY_CHANGE is unknown with no reading near the window', () => {
    const none = { liquiditySeries: observed([{ at: ago(10), liquidityUsd: '100' }]) };
    expect(run('LIQUIDITY_CHANGE', { pct: -30, windowMinutes: 60 }, none).outcome).toBe('unknown');
    const old = { liquiditySeries: observed([{ at: ago(300), liquidityUsd: '100' }]) };
    expect(run('LIQUIDITY_CHANGE', { pct: -30, windowMinutes: 60 }, old).outcome).toBe('unknown');
  });

  it('VOLUME_ABOVE', () => {
    const volume = (h1: string) => ({
      volumeUsd: { h1: observed(h1), h6: observed('1'), h24: observed('1') },
    });
    expect(run('VOLUME_ABOVE', { volumeUsd: '5000', window: 'h1' }, volume('5001')).outcome).toBe(
      'true',
    );
    expect(run('VOLUME_ABOVE', { volumeUsd: '5000', window: 'h1' }, volume('5000')).outcome).toBe(
      'false',
    );
  });
});

describe('ENTRY_ZONE', () => {
  const zone = { low: '1', high: '2' };
  it('holds inside the zone and not outside', () => {
    expect(run('ENTRY_ZONE', zone, price('1.5')).outcome).toBe('true');
    expect(run('ENTRY_ZONE', zone, price('1')).outcome).toBe('true');
    expect(run('ENTRY_ZONE', zone, price('2.01')).outcome).toBe('false');
  });

  it('needs every chosen confirmation', () => {
    expect(run('ENTRY_ZONE', { ...zone, minSafety: 60 }, price('1.5')).outcome).toBe('true');
    expect(run('ENTRY_ZONE', { ...zone, minSafety: 80 }, price('1.5')).outcome).toBe('false');
    const liquid = { ...price('1.5'), liquidityUsd: observed('40000') };
    expect(run('ENTRY_ZONE', { ...zone, minLiquidityUsd: '50000' }, liquid).outcome).toBe('false');
    expect(run('ENTRY_ZONE', { ...zone, minLiquidityUsd: '30000' }, liquid).outcome).toBe('true');
  });

  it('is unknown when a chosen confirmation cannot be read', () => {
    expect(
      run('ENTRY_ZONE', { ...zone, minSafety: 60 }, price('1.5'), { scores: {} }).outcome,
    ).toBe('unknown');
    expect(
      run(
        'ENTRY_ZONE',
        { ...zone, minLiquidityUsd: '1' },
        { ...price('1.5'), liquidityUsd: missing() },
      ).outcome,
    ).toBe('unknown');
  });
});

describe('SCORE_THRESHOLD and THESIS_STATE', () => {
  it('compares a score and re-arms three points back', () => {
    const p = { score: 'safety', direction: 'below', value: 50 };
    expect(run('SCORE_THRESHOLD', p, {}, { scores: { safety: 50 } }).outcome).toBe('true');
    expect(run('SCORE_THRESHOLD', p, {}, { scores: { safety: 52 } }).rearm).toBe(false);
    expect(run('SCORE_THRESHOLD', p, {}, { scores: { safety: 53 } }).rearm).toBe(true);
    const up = { score: 'entry', direction: 'above', value: 70 };
    expect(run('SCORE_THRESHOLD', up, {}, { scores: { entry: 70 } }).outcome).toBe('true');
    expect(run('SCORE_THRESHOLD', up, {}, { scores: { entry: 67 } }).rearm).toBe(true);
  });

  it('is unknown when the score is null', () => {
    const p = { score: 'safety', direction: 'below', value: 50 };
    expect(run('SCORE_THRESHOLD', p, {}, { scores: { safety: null } }).outcome).toBe('unknown');
  });

  it('THESIS_STATE defaults to WEAKENING and INVALIDATED', () => {
    expect(run('THESIS_STATE', {}, {}, { thesisState: 'WEAKENING' }).outcome).toBe('true');
    expect(run('THESIS_STATE', {}, {}, { thesisState: 'ACTIVE' }).outcome).toBe('false');
    expect(run('THESIS_STATE', {}, {}, { thesisState: null }).outcome).toBe('unknown');
  });
});

describe('unknown and severity', () => {
  it('missing price data is unknown, never false', () => {
    expect(run('PRICE_ABOVE', { priceUsd: '1' }, { priceUsd: missing() }).outcome).toBe('unknown');
    expect(
      run('PRICE_ABOVE', { priceUsd: '1' }, { priceUsd: { ...observed('5'), status: 'expired' } })
        .outcome,
    ).toBe('unknown');
  });

  it('invalid params are unknown', () => {
    expect(run('PRICE_ABOVE', { priceUsd: 'abc' }).outcome).toBe('unknown');
    expect(run('PRICE_ABOVE', undefined).outcome).toBe('unknown');
  });

  it('a user can raise a warning to high', () => {
    expect(run('PRICE_ABOVE', { priceUsd: '1', severity: 'high' }, price('2')).severity).toBe(
      'high',
    );
    expect(run('PRICE_ABOVE', { priceUsd: '1' }, price('2')).severity).toBe('warning');
  });

  it('SAFETY_RISK is left to the risk fan-out', () => {
    expect(run('SAFETY_RISK', {}).outcome).toBe('unknown');
  });
});
