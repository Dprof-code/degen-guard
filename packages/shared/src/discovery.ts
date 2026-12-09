// Discovery (PRD §7.1, MONITORING §6 and §14). Thresholds are PROVISIONAL (TDD FR-DISC-02, D-164).

export const DISCOVERY_JOBS = {
  sweepMegafilter: 'sweep-megafilter',
  sweepNewPools: 'sweep-new-pools',
  sweepTrending: 'sweep-trending',
  screenCandidate: 'screen-candidate',
  expireCandidates: 'expire-candidates',
} as const;

export const CandidateSource = ['megafilter', 'new_pools', 'trending_pools'] as const;
export type CandidateSource = (typeof CandidateSource)[number];

/** Why a candidate was turned away. Stored in `reasons_json` (FR-DISC-02). */
export const ScreenReason = [
  'LIQUIDITY_BELOW_MIN',
  'LIQUIDITY_UNKNOWN',
  'VOLUME_BELOW_MIN',
  'VOLUME_UNKNOWN',
  'POOL_TOO_NEW',
  'POOL_AGE_UNKNOWN',
  'HONEYPOT',
  'NOT_SUPPORTED',
] as const;
export type ScreenReason = (typeof ScreenReason)[number];

export const DISCOVERY = {
  /** Eligibility screen (FR-DISC-02). */
  minLiquidityUsd: 20_000,
  minVolume24hUsd: 25_000,
  minPoolAgeHours: 1,
  /** A candidate that fails the filters this long is expired (FR-DISC-04). */
  expireAfterHours: 6,
  /** Megafilter sweep: pools no older than this (the filter name is `pool_created_hour_max`). */
  sweepMaxPoolAgeHours: 72,
  /** Sweep intervals in minutes (MONITORING §3.3). New pools use the Megafilter setting. */
  trendingIntervalMin: 15,
  /** Published when confidence is at least this (FR-DISC-03). */
  publishMinConfidence: 'medium',
} as const;

/** Feed tabs and the trade-off label (PRD §7.2). Provisional (D-176). */
export const FEED = {
  /** Momentum tab: Entry at or above this. Also what "strong momentum" means. */
  momentumMinEntry: 65,
  /** Entry this strong with Safety under this shows "Strong momentum · Caution". */
  cautionSafetyBelow: 65,
  /** Entry this strong with Safety under this shows "Strong momentum · High risk". */
  highRiskSafetyBelow: 45,
  emergingMaxPoolAgeHours: 72,
  liquidityGrowthMinPct: 20,
  establishedMinPoolAgeHours: 30 * 24,
  establishedMinLiquidityUsd: 1_000_000,
  /** The feed is as fresh as the tier 3 refresh and the sweeps. */
  updatedEvery: '10 min',
} as const;
