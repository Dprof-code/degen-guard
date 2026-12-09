// Holder concentration without pool and burn accounts (SCORING §4.2).
import { toNumber } from '@degenguard/indicators';
import type { TokenObservationSet } from '@degenguard/shared';

import { usable } from './compose.js';

/** How CoinGecko's top-holder list marks a liquidity pool. */
const POOL_LABEL = 'LP';
const BURN_ADDRESSES = new Set(['1nc1nerator11111111111111111111111111111111']);

export type HolderShares = { top10: number; largest: number };

/** Percent of supply held by the ten largest holders and by the largest one, or null. */
export function holderShares(set: TokenObservationSet): HolderShares | null {
  const holders = usable(set.topHolders)?.filter(
    (holder) =>
      holder.label !== POOL_LABEL &&
      holder.address !== set.primaryPool.address &&
      !BURN_ADDRESSES.has(holder.address),
  );
  const shares = holders
    ?.flatMap((holder) => toNumber(holder.percentage) ?? [])
    .sort((a, b) => b - a);
  const largest = shares?.[0];
  if (!shares || largest === undefined) return null;
  return { top10: shares.slice(0, 10).reduce((sum, share) => sum + share, 0), largest };
}
