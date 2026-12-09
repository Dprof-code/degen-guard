import type { Providers, Sources } from '@degenguard/market-data';

export const SOL = 'So11111111111111111111111111111111111111112';
export const NOW = new Date('2026-12-09T12:00:00Z');

/** A mint made from a letter, so tests can name tokens. */
export const mintOf = (letter: string) => letter.repeat(44);

export const listed = (mint: string, address: string, reserve = '1000') => ({
  attributes: {
    address,
    reserve_in_usd: reserve,
    base_token_price_usd: '0.2',
    pool_created_at: '2025-01-01T00:00:00Z',
    price_change_percentage: null,
    volume_usd: null,
    transactions: null,
    fdv_usd: null,
  },
  relationships: {
    base_token: { data: { id: `solana_${mint}` } },
    quote_token: { data: { id: `solana_${SOL}` } },
  },
});

/** Sources with only the pool list, taken a while before `NOW`. */
export function sourcesFor(
  mint: string,
  addresses: string[],
  at = new Date(NOW.getTime() - 600_000),
) {
  return {
    token: null,
    info: null,
    pools: { data: addresses.map((address, i) => listed(mint, address, String(1000 - i))), at },
    pool: null,
    candles: null,
    trades: null,
    topHolders: null,
    holdersChart: null,
    mintSecurity: null,
    exit: { sizeUsd: '500', estimate: null, maxSizeUsd: null },
    liquidityHistory: [],
  } as unknown as Sources;
}

export const answer = <T>(data: T, at = NOW) =>
  Promise.resolve({ ok: true as const, data, observedAt: at });
export const down = () => Promise.resolve({ ok: false as const, reason: 'timeout' as const });

export const detailOf = (mint: string, address: string, reserve: string) => ({
  ...listed(mint, address, reserve),
  attributes: { ...listed(mint, address, reserve).attributes, quote_token_liquidity_usd: '500' },
});

export const providersWith = (coinGecko: Record<string, unknown>) =>
  ({ coinGecko, solana: null, exitQuotes: null }) as unknown as Providers;
