// Indicators over the last 3 hours of 5-minute candles, oldest first (SCORING §2.2).
// Price levels stay decimal; percentages are numbers.
import type { Candle } from '@degenguard/shared';
import { Decimal } from 'decimal.js';

export const CANDLE_WINDOW = 36;
const SEGMENT = CANDLE_WINDOW / 3;

type Candles = readonly Candle[] | null;

const recent = (candles: Candles) => candles?.slice(-CANDLE_WINDOW) ?? [];

/** Only when all three hours are there; some indicators are defined over them. */
const fullWindow = (candles: Candles) => {
  const window = recent(candles);
  return window.length === CANDLE_WINDOW ? window : null;
};

const lowest = (candles: readonly Candle[]) =>
  candles.length === 0 ? null : Decimal.min(...candles.map((c) => c.low));

export const swingLow = (candles: Candles): Decimal | null => lowest(recent(candles));

export function swingHigh(candles: Candles): Decimal | null {
  const window = recent(candles);
  return window.length === 0 ? null : Decimal.max(...window.map((c) => c.high));
}

/**
 * Volume-weighted average of each candle's typical price `(high + low + close) / 3`.
 * Volumes are in USD, so tokens traded are `volume / price`.
 */
export function vwap(candles: Candles): Decimal | null {
  let usd = new Decimal(0);
  let tokens = new Decimal(0);
  for (const candle of recent(candles)) {
    if (candle.volumeUsd === null) continue;
    const price = new Decimal(candle.high).plus(candle.low).plus(candle.close).dividedBy(3);
    if (!price.greaterThan(0)) continue;
    usd = usd.plus(candle.volumeUsd);
    tokens = tokens.plus(new Decimal(candle.volumeUsd).dividedBy(price));
  }
  return tokens.greaterThan(0) ? usd.dividedBy(tokens) : null;
}

const percentFrom = (value: Decimal, base: Decimal | null) =>
  base?.greaterThan(0) ? value.minus(base).dividedBy(base).times(100).toNumber() : null;

const lastClose = (candles: Candles) => {
  const last = candles?.at(-1);
  return last ? new Decimal(last.close) : null;
};

/** `(close / vwap − 1) · 100` */
export function closeVsVwapPct(candles: Candles): number | null {
  const close = lastClose(candles);
  return close && percentFrom(close, vwap(candles));
}

/** `(high − close) / high · 100` */
export function drawdownFromHighPct(candles: Candles): number | null {
  const close = lastClose(candles);
  const high = swingHigh(candles);
  const change = close && percentFrom(close, high);
  return change === null ? null : 0 - change;
}

/** The lows of the three hours, oldest first. */
export function segmentLows(candles: Candles): [Decimal, Decimal, Decimal] | null {
  const window = fullWindow(candles);
  if (!window) return null;
  const [first, second, third] = [0, 1, 2].map((i) =>
    lowest(window.slice(i * SEGMENT, (i + 1) * SEGMENT)),
  );
  return first && second && third ? [first, second, third] : null;
}

/** Sample standard deviation of the 5-minute log returns, × 100. */
export function realizedVolatility(candles: Candles): number | null {
  const closes = fullWindow(candles)?.map((c) => Number(c.close));
  if (!closes?.every((close) => close > 0)) return null;
  const returns = closes.slice(1).map((close, i) => Math.log(close / (closes[i] ?? close)));
  const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance) * 100;
}
