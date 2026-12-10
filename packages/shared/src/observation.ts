import type {
  AuthorityStatus,
  DataSource,
  DataStatus,
  DexType,
  ExitMethod,
  TokenProgram,
} from './enums.js';

/** SCORING §2.1. `value: null` means the input must not be used. */
export type Observed<T> = {
  value: T | null;
  status: DataStatus;
  source: DataSource;
  /** Provider timestamp if given, else fetch time. */
  observedAt: string | null;
  ingestedAt: string;
  note?: string;
};

export type KnownAuthority = Exclude<AuthorityStatus, 'unknown'>;
export type TxnCounts = {
  buys: number | null;
  sells: number | null;
  buyers: number | null;
  sellers: number | null;
};
/** Prices and USD amounts are decimal strings. */
export type Candle = {
  ts: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volumeUsd: string | null;
};
export type Trade = {
  at: string;
  kind: 'buy' | 'sell';
  volumeUsd: string | null;
  wallet: string | null;
};
export type TopHolder = { address: string; percentage: string | null; label: string | null };
export type Token2022Controls = {
  permanentDelegate: boolean;
  transferHook: boolean;
  transferFeeBps: number | null;
};
export type Launchpad = {
  isLaunchpad: boolean;
  completed: boolean | null;
  graduationPct: number | null;
};
export type ExitQuoteObservation = {
  sizeUsd: string;
  outUsd: string;
  lossPct: number;
  method: ExitMethod;
  /** USD; "0" when even $100 loses more than 3 %, null when unknown. */
  maxSizeForLossPct3: string | null;
};

/** A replayed token is a real recorded mint renamed with this prefix (MONITORING §14). */
export const SIM_PREFIX = 'SIM-';
/** True for a replayed token. Everything stored for one is flagged `is_simulated`. */
export const isSimulatedMint = (mint: string) => mint.startsWith(SIM_PREFIX);

/** The inputs of SCORING §2.2, plus what identifies the token and its primary pool. */
export type TokenObservationSet = {
  mint: string;
  asOf: string;
  isSimulated: boolean;
  token: {
    symbol: string | null;
    name: string | null;
    decimals: number | null;
    program: TokenProgram | null;
    /** Picture address from CoinGecko token info; null when there is none we trust. */
    imageUrl: string | null;
  };
  primaryPool: {
    address: string;
    dexId: string | null;
    quoteMint: string;
    quoteSymbol: string;
    createdAt: string | null;
  };
  priceUsd: Observed<string>;
  priceChange: Record<'m15' | 'h1' | 'h6' | 'h24', Observed<number>>;
  volumeUsd: Record<'h1' | 'h6' | 'h24', Observed<string>>;
  buyVolumeUsd: Record<'h1' | 'h24', Observed<string>>;
  sellVolumeUsd: Record<'h1' | 'h24', Observed<string>>;
  txns: Record<'h1' | 'h6' | 'h24', Observed<TxnCounts>>;
  liquidityUsd: Observed<string>;
  primaryPoolQuoteLiquidityUsd: Observed<string>;
  liquiditySeries: Observed<{ at: string; liquidityUsd: string }[]>;
  lockedLiquidityPct: Observed<string>;
  fdvUsd: Observed<string>;
  poolCreatedAt: Observed<string>;
  poolCount: Observed<number>;
  candles5m: Observed<Candle[]>;
  trades: Observed<Trade[]>;
  mintAuthority: Observed<KnownAuthority>;
  freezeAuthority: Observed<KnownAuthority>;
  isHoneypot: Observed<boolean>;
  token2022Extensions: Observed<Token2022Controls>;
  holderCount: Observed<number>;
  holderDistribution: Observed<Record<string, string>>;
  topHolders: Observed<TopHolder[]>;
  holderCountSeries: Observed<{ at: string; count: number }[]>;
  launchpad: Observed<Launchpad>;
  gtScore: Observed<number>;
  gtScoreDetails: Observed<Record<string, number | null>>;
  exitQuote: Observed<ExitQuoteObservation>;
  primaryPoolDexType: Observed<DexType>;
  primaryPoolFeePct: Observed<string>;
  /** Authorities where the RPC and CoinGecko differ (DATA_DISAGREEMENT). */
  disagreements: ('mintAuthority' | 'freezeAuthority')[];
};

/** Jobs that start and stop a replay run, on the maintenance queue. */
export const REPLAY_JOBS = { start: 'start-replay', stop: 'stop-replay' } as const;
