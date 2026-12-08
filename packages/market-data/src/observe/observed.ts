import type { DataSource, Observed } from '@degenguard/shared';
import { Decimal } from 'decimal.js';

/** "Stale after" times of SCORING §2.2, in seconds. */
export const FRESHNESS_S = {
  market: 120,
  fdv: 600,
  poolMeta: 86_400,
  lockedLiquidity: 129_600,
  candles: 600,
  trades: 600,
  security: 21_600,
  holders: 21_600,
  holderSeries: 86_400,
  launchpad: 3_600,
  exitQuote: 60,
} as const;

export const NOT_REPORTED = 'Not reported by provider';
export const UNAVAILABLE = 'Provider unavailable';

export function createObserver(asOf: Date) {
  const ingestedAt = asOf.toISOString();

  const missing = <T>(source: DataSource, note = NOT_REPORTED): Observed<T> => ({
    value: null,
    status: 'missing',
    source,
    observedAt: null,
    ingestedAt,
    note,
  });

  /** Applies SCORING §6.3: stale after the threshold, unusable after four times that. */
  function observe<T>(
    value: T | null | undefined,
    from: {
      source: DataSource;
      /** null when the request itself failed. */
      at: Date | null;
      freshForS: number;
      estimated?: boolean;
      note?: string;
    },
  ): Observed<T> {
    if (from.at === null) return missing(from.source, UNAVAILABLE);
    if (value === null || value === undefined) return missing(from.source, from.note);

    const observedAt = from.at.toISOString();
    const ageS = (asOf.getTime() - from.at.getTime()) / 1000;
    if (ageS > 4 * from.freshForS) {
      const note = 'Too old to use';
      return { value: null, status: 'expired', source: from.source, observedAt, ingestedAt, note };
    }
    const status =
      ageS > from.freshForS ? 'stale' : from.estimated === true ? 'estimated' : 'observed';
    return {
      value,
      status,
      source: from.source,
      observedAt,
      ingestedAt,
      ...(from.note === undefined ? {} : { note: from.note }),
    };
  }

  return { observe, missing };
}

export function toDecimal(value: string | number | null | undefined): Decimal | null {
  if (value === null || value === undefined || value === '') return null;
  try {
    const parsed = new Decimal(value);
    return parsed.isFinite() ? parsed : null;
  } catch {
    return null;
  }
}

/** A decimal string without exponent notation. */
export const amount = (value: string | number | null | undefined) =>
  toDecimal(value)?.toFixed() ?? null;

export function toNumber(value: string | number | null | undefined): number | null {
  return toDecimal(value)?.toNumber() ?? null;
}

/** Sums what is known. `partial` marks a total that is missing some parts. */
export function sum(values: (string | null | undefined)[]) {
  const known = values.map(toDecimal).filter((value) => value !== null);
  return {
    total: known.length === 0 ? null : Decimal.sum(...known).toFixed(),
    partial: known.length < values.length,
  };
}
