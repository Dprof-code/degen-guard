import { Decimal } from 'decimal.js';

/** Quantity times price, as a plain decimal string with cents; null without a price. */
export function valueOf(quantity: string, priceUsd: string | null): string | null {
  if (priceUsd === null) return null;
  return new Decimal(quantity).mul(priceUsd).toDecimalPlaces(2).toFixed(2);
}

/**
 * Profit or loss against the entry price. Null without an entry price or a current price:
 * a cost basis is never invented (FR-WATCH-05).
 */
export function pnlOf(
  quantity: string,
  entryPriceUsd: string | null,
  priceUsd: string | null,
): { usd: string; pct: number } | null {
  if (entryPriceUsd === null || priceUsd === null) return null;
  const cost = new Decimal(quantity).mul(entryPriceUsd);
  if (cost.lte(0)) return null;
  const change = new Decimal(quantity).mul(priceUsd).minus(cost);
  return {
    usd: change.toDecimalPlaces(2).toFixed(2),
    pct: change.div(cost).mul(100).toDecimalPlaces(2).toNumber(),
  };
}
