// Monitoring tiers (MONITORING §4) and the CoinGecko credit budget they imply (§3.3).

export const Tier = [1, 2, 3] as const;
export type Tier = (typeof Tier)[number];

/** What each refresh job fetches. */
export const RefreshKind = ['pools', 'candles', 'trades', 'info', 'holders'] as const;
export type RefreshKind = (typeof RefreshKind)[number];

/** Seconds between refreshes of each kind; null means this tier never schedules it. */
export type TierSchedule = Record<RefreshKind, number | null>;

// §4 table. The pool interval is an operator setting (`tiers.tN_pool_refresh_s`); these are the defaults.
export const TIER_SCHEDULE: Record<Tier, TierSchedule> = {
  1: { pools: 30, candles: 300, trades: 300, info: 1800, holders: 3600 },
  2: { pools: 120, candles: 1800, trades: null, info: 7200, holders: 21_600 },
  3: { pools: 600, candles: null, trades: null, info: 21_600, holders: null },
};

/** CoinGecko calls one refresh makes for one token (pools/multi is shared by a whole batch). */
export const CALLS_PER_REFRESH: Record<Exclude<RefreshKind, 'pools'>, number> = {
  candles: 1,
  trades: 1,
  info: 2, // token + token info
  holders: 2, // top holders + holder chart
};

export const POOLS_PER_CALL = 50;
const DAY_S = 86_400;

export type BudgetInput = {
  caps: Record<Tier, number>;
  /** Overrides for `TIER_SCHEDULE`, such as the pool intervals from settings. */
  schedule?: Partial<Record<Tier, Partial<TierSchedule>>>;
  /**
   * Pools refreshed for each token: its liquidity and volume sum the deepest pools
   * (SCORING §2.2), and pools/multi takes 50 addresses per call.
   */
  poolsPerToken: number;
  /** Discovery and screening calls per day (§3.3 rows one to three). */
  discoveryCallsPerDay: number;
};

export type BudgetLine = { tier: Tier; kind: RefreshKind; callsPerDay: number };

export function computeBudget(input: BudgetInput) {
  const lines: BudgetLine[] = [];
  for (const tier of Tier) {
    const cap = input.caps[tier];
    const schedule = { ...TIER_SCHEDULE[tier], ...input.schedule?.[tier] };
    for (const kind of RefreshKind) {
      const every = schedule[kind];
      if (every === null || cap <= 0) continue;
      const refreshes = DAY_S / every;
      const perRefresh =
        kind === 'pools'
          ? Math.ceil((cap * input.poolsPerToken) / POOLS_PER_CALL)
          : cap * CALLS_PER_REFRESH[kind];
      lines.push({ tier, kind, callsPerDay: Math.round(refreshes * perRefresh) });
    }
  }
  const monitoring = lines.reduce((sum, line) => sum + line.callsPerDay, 0);
  return {
    lines,
    monitoring,
    discovery: input.discoveryCallsPerDay,
    total: monitoring + input.discoveryCallsPerDay,
  };
}

// Job names (MONITORING §6). Schedulers use stable ids built from the tier and kind.
export const MONITORING_JOBS = {
  assignTiers: 'assign-tiers',
  scoreToken: 'score-token',
  refresh: {
    pools: 'refresh-pools',
    candles: 'refresh-candles',
    trades: 'refresh-trades',
    info: 'refresh-token-info',
    holders: 'refresh-holders',
  },
} as const satisfies {
  assignTiers: string;
  scoreToken: string;
  refresh: Record<RefreshKind, string>;
};

export const schedulerId = (kind: RefreshKind, tier: Tier) =>
  `${MONITORING_JOBS.refresh[kind]}:t${String(tier)}`;
