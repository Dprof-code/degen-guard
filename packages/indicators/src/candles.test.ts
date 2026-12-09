import type { Candle } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import {
  closeVsVwapPct,
  drawdownFromHighPct,
  realizedVolatility,
  segmentLows,
  swingHigh,
  swingLow,
  vwap,
} from './candles.js';

const candle = (close: number, extra: Partial<Candle> = {}): Candle => ({
  ts: '2026-12-09T00:00:00.000Z',
  open: String(close),
  high: String(close),
  low: String(close),
  close: String(close),
  volumeUsd: '100',
  ...extra,
});

const flat = (count: number, close = 10) => Array.from({ length: count }, () => candle(close));

describe('swing levels', () => {
  const candles = [candle(10, { low: '8', high: '11' }), candle(12, { low: '9', high: '14' })];

  it('are the lowest low and highest high', () => {
    expect(swingLow(candles)?.toString()).toBe('8');
    expect(swingHigh(candles)?.toString()).toBe('14');
  });

  it('look at the last 36 candles only', () => {
    const old = candle(1, { low: '0.5', high: '99' });
    expect(swingLow([old, ...flat(36)])?.toString()).toBe('10');
    expect(swingHigh([old, ...flat(36)])?.toString()).toBe('10');
  });

  it('are null without candles', () => {
    expect(swingLow(null)).toBeNull();
    expect(swingHigh([])).toBeNull();
  });
});

describe('vwap', () => {
  it('weights each price by the tokens traded at it', () => {
    // $100 at 10 buys 10 tokens, $100 at 20 buys 5: $200 for 15 tokens.
    expect(vwap([candle(10), candle(20)])?.toFixed(4)).toBe('13.3333');
  });

  it('uses the typical price of a candle', () => {
    expect(vwap([candle(9, { high: '12', low: '9' })])?.toString()).toBe('10');
  });

  it('keeps tiny prices exact', () => {
    const tiny = candle(1, { high: '0.000000123', low: '0.000000123', close: '0.000000123' });
    expect(vwap([tiny])?.toNumber()).toBe(0.000000123);
  });

  it('is null when nothing traded or volume is unknown', () => {
    expect(vwap([candle(10, { volumeUsd: '0' })])).toBeNull();
    expect(vwap([candle(10, { volumeUsd: null })])).toBeNull();
    expect(vwap(null)).toBeNull();
  });
});

describe('distance from vwap and from the high', () => {
  const candles = [candle(10), candle(10), candle(8, { high: '16', low: '6', volumeUsd: '0' })];

  it('measures the last close', () => {
    expect(closeVsVwapPct(candles)).toBe(-20);
    expect(drawdownFromHighPct(candles)).toBe(50);
    expect(drawdownFromHighPct(flat(3))).toBe(0);
  });

  it('is null without candles', () => {
    expect(closeVsVwapPct(null)).toBeNull();
    expect(drawdownFromHighPct([])).toBeNull();
  });
});

describe('segmentLows', () => {
  it('gives one low per hour, oldest first', () => {
    const candles = [...flat(12, 5), ...flat(12, 6), ...flat(12, 7)];
    expect(segmentLows(candles)?.map(String)).toEqual(['5', '6', '7']);
  });

  it('needs all three hours', () => {
    expect(segmentLows(flat(35))).toBeNull();
    expect(segmentLows(null)).toBeNull();
  });
});

describe('realizedVolatility', () => {
  it('is 0 for a flat price', () => {
    expect(realizedVolatility(flat(36))).toBe(0);
  });

  it('is the spread of the log returns in percent', () => {
    // Alternating up and down by the same log step r: 35 returns, 18 up and 17 down.
    const candles = Array.from({ length: 36 }, (_, i) => candle(i % 2 === 0 ? 100 : 101));
    const r = Math.log(1.01);
    const mean = r / 35;
    const expected = Math.sqrt((18 * (r - mean) ** 2 + 17 * (-r - mean) ** 2) / 34) * 100;
    expect(realizedVolatility(candles)).toBeCloseTo(expected, 10);
  });

  it('is null for a short history or a price of zero', () => {
    expect(realizedVolatility(flat(35))).toBeNull();
    expect(realizedVolatility([...flat(35), candle(0)])).toBeNull();
    expect(realizedVolatility(null)).toBeNull();
  });
});
