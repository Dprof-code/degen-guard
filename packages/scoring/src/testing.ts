// A healthy, fully observed token for tests, also used by the risk engine.
import type { Candle, Observed, TokenObservationSet } from '@degenguard/shared';

export const AS_OF = '2026-12-09T12:00:00.000Z';

export const ago = (minutes: number) =>
  new Date(Date.parse(AS_OF) - minutes * 60_000).toISOString();

export const observed = <T>(value: T): Observed<T> => ({
  value,
  status: 'observed',
  source: 'coingecko',
  observedAt: AS_OF,
  ingestedAt: AS_OF,
});

export const missing = <T>(): Observed<T> => ({
  value: null,
  status: 'missing',
  source: 'coingecko',
  observedAt: null,
  ingestedAt: AS_OF,
});

const candles: Candle[] = Array.from({ length: 36 }, (_, i) => {
  // A gentle climb with a repeating wobble.
  const close = (1 + i * 0.002 + (i % 3) * 0.004).toFixed(4);
  return {
    ts: ago((36 - i) * 5),
    open: close,
    high: close,
    low: close,
    close,
    volumeUsd: '1000',
  };
});

export function observations(changes: Partial<TokenObservationSet> = {}): TokenObservationSet {
  const txns = observed({ buys: 600, sells: 400, buyers: 300, sellers: 200 });
  return {
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    asOf: AS_OF,
    isSimulated: false,
    token: { symbol: 'TKN', name: 'Token', decimals: 6, program: 'spl', imageUrl: null },
    primaryPool: {
      address: 'C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg',
      dexId: 'orca',
      quoteMint: 'So11111111111111111111111111111111111111112',
      quoteSymbol: 'SOL',
      createdAt: ago(60 * 24 * 90),
    },
    priceUsd: observed('1.08'),
    priceChange: { m15: observed(1), h1: observed(4), h6: observed(8), h24: observed(12) },
    volumeUsd: { h1: observed('60000'), h6: observed('250000'), h24: observed('800000') },
    buyVolumeUsd: { h1: observed('33000'), h24: observed('410000') },
    sellVolumeUsd: { h1: observed('27000'), h24: observed('390000') },
    txns: {
      h1: txns,
      h6: txns,
      h24: observed({ buys: 12_000, sells: 9_000, buyers: 6_000, sellers: 4_800 }),
    },
    liquidityUsd: observed('1000000'),
    primaryPoolQuoteLiquidityUsd: observed('400000'),
    liquiditySeries: observed([
      { at: ago(90), liquidityUsd: '990000' },
      { at: ago(30), liquidityUsd: '995000' },
    ]),
    lockedLiquidityPct: observed('60'),
    fdvUsd: observed('20000000'),
    poolCreatedAt: observed(ago(60 * 24 * 90)),
    poolCount: observed(5),
    candles5m: observed(candles),
    trades: observed([{ at: ago(3), kind: 'sell', volumeUsd: '2000', wallet: null }]),
    mintAuthority: observed('revoked'),
    freezeAuthority: observed('revoked'),
    isHoneypot: observed(false),
    token2022Extensions: observed({
      permanentDelegate: false,
      transferHook: false,
      transferFeeBps: null,
    }),
    holderCount: observed(8_000),
    holderDistribution: observed({ top_10: '22' }),
    topHolders: observed([{ address: 'holder', percentage: '4', label: null }]),
    holderCountSeries: observed([
      { at: ago(60 * 25), count: 7_800 },
      { at: ago(1), count: 8_000 },
    ]),
    launchpad: observed({ isLaunchpad: false, completed: null, graduationPct: null }),
    gtScore: observed(80),
    gtScoreDetails: observed({ pool: 80 }),
    exitQuote: observed({
      sizeUsd: '500',
      outUsd: '498',
      lossPct: 0.4,
      method: 'jupiter_quote',
      maxSizeForLossPct3: '10000',
    }),
    primaryPoolDexType: observed('clmm'),
    primaryPoolFeePct: observed('0.3'),
    disagreements: [],
    ...changes,
  };
}
