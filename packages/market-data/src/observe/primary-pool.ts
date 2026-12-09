import type { DexType } from '@degenguard/shared';
import type { CgPool } from '@degenguard/validation';

import { toDecimal } from './observed.js';

export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const SOL_MINT = 'So11111111111111111111111111111111111111112';
const QUOTE_SYMBOLS: Record<string, string> = {
  [SOL_MINT]: 'SOL',
  [USDC_MINT]: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
};
export const TOP_POOL_COUNT = 5;

export const idAddress = (reference: { data: { id: string } } | null | undefined) =>
  reference?.data.id.replace(/^solana_/, '') ?? null;

const reserve = (pool: CgPool) => toDecimal(pool.attributes.reserve_in_usd)?.toNumber() ?? 0;
const createdAt = (pool: CgPool) => Date.parse(pool.attributes.pool_created_at ?? '') || Infinity;
const deepestFirst = (a: CgPool, b: CgPool) =>
  reserve(b) - reserve(a) || createdAt(a) - createdAt(b);

/** The pools whose liquidity and volume are summed (SCORING §2.2). */
export const topPools = (pools: CgPool[]) => [...pools].sort(deepestFirst).slice(0, TOP_POOL_COUNT);

/**
 * Highest reserve among pools priced in SOL, USDC or USDT; ties go to the oldest.
 * The token must be the base side, or price changes and buy/sell counts would be inverted.
 */
export function selectPrimaryPool(mint: string, pools: CgPool[]) {
  const [pool] = pools
    .filter(
      (p) =>
        idAddress(p.relationships.base_token) === mint &&
        (idAddress(p.relationships.quote_token) ?? '') in QUOTE_SYMBOLS,
    )
    .sort(deepestFirst);
  if (!pool) return null;
  const quoteMint = idAddress(pool.relationships.quote_token) ?? '';
  return { pool, quoteMint, quoteSymbol: QUOTE_SYMBOLS[quoteMint] ?? '' };
}

// Only DEXes whose pool design is clear. Anything else stays "unknown",
// which lowers the confidence of an estimate rather than overstating it.
const DEX_TYPES: Record<string, DexType> = {
  raydium: 'cpmm',
  pumpswap: 'cpmm',
  'raydium-clmm': 'clmm',
  orca: 'clmm',
  meteora: 'dlmm',
  'pump-fun': 'bonding_curve',
  'meteora-dbc': 'bonding_curve',
};

export const dexType = (dexId: string | null): DexType =>
  (dexId === null ? undefined : DEX_TYPES[dexId]) ?? 'unknown';
