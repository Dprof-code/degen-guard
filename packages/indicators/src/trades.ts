import type { Trade } from '@degenguard/shared';

import { toNumber } from './normalize.js';

/**
 * The biggest sell in USD. A list with no sells in it is a real 0; null means we have
 * no list, or none of its sells has a size.
 */
export function largestSellUsd(trades: readonly Trade[] | null): number | null {
  if (!trades) return null;
  const sells = trades.filter((trade) => trade.kind === 'sell');
  if (sells.length === 0) return 0;
  const sizes = sells.flatMap((trade) => toNumber(trade.volumeUsd) ?? []);
  return sizes.length > 0 ? Math.max(...sizes) : null;
}
