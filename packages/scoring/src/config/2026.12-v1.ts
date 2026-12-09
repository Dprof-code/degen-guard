// Methodology version 2026.12-v1 (SCORING §4–§8). Changing any number needs a new
// version file and new golden outputs; old versions stay so snapshots can be recomputed.
import type { Point } from '@degenguard/indicators';
import type { ScoreKind } from '@degenguard/shared';

type PwInput = { weight: number; pw: readonly Point[] };
type RampInput = { weight: number; logRamp: readonly [a: number, b: number] };

const entry = {
  E1: {
    name: 'Price momentum',
    weight: 25,
    inputs: {
      'priceChange.h1': {
        weight: 0.5,
        pw: [
          [-30, 0],
          [-10, 20],
          [0, 45],
          [5, 75],
          [15, 100],
          [60, 100],
          [150, 50],
          [400, 15],
        ],
      } satisfies PwInput,
      'priceChange.h6': {
        weight: 0.3,
        pw: [
          [-50, 0],
          [-15, 25],
          [0, 50],
          [10, 80],
          [30, 100],
          [150, 100],
          [400, 40],
          [1000, 10],
        ],
      } satisfies PwInput,
      'priceChange.m15': {
        weight: 0.2,
        pw: [
          [-15, 0],
          [-3, 35],
          [0, 55],
          [2, 80],
          [8, 100],
          [30, 70],
          [80, 20],
        ],
      } satisfies PwInput,
    },
  },
  E2: {
    name: 'Volume confirmation',
    weight: 20,
    inputs: {
      volumeAcceleration: {
        weight: 0.4,
        pw: [
          [0.25, 0],
          [0.75, 40],
          [1.5, 80],
          [3, 100],
          [10, 100],
          [30, 60],
        ],
      } satisfies PwInput,
      'buyShare.h1': {
        weight: 0.35,
        pw: [
          [0.3, 0],
          [0.45, 40],
          [0.55, 80],
          [0.65, 100],
          [0.85, 100],
          [0.95, 60],
        ],
      } satisfies PwInput,
      'volumeUsd.h24': { weight: 0.25, logRamp: [10_000, 1_000_000] } satisfies RampInput,
    },
  },
  E3: {
    name: 'Liquidity health',
    weight: 20,
    inputs: {
      liquidityUsd: { weight: 0.45, logRamp: [10_000, 2_000_000] } satisfies RampInput,
      liquidityChange1h: {
        weight: 0.35,
        pw: [
          [-30, 0],
          [-10, 40],
          [-2, 80],
          [0, 90],
          [5, 100],
        ],
      } satisfies PwInput,
      turnover: {
        weight: 0.2,
        pw: [
          [0.05, 30],
          [0.3, 80],
          [1, 100],
          [5, 100],
          [20, 40],
          [60, 0],
        ],
      } satisfies PwInput,
    },
  },
  E4: {
    name: 'Market structure',
    weight: 15,
    inputs: {
      closeVsVwap3h: {
        weight: 0.4,
        pw: [
          [-15, 0],
          [-5, 30],
          [0, 60],
          [3, 90],
          [10, 100],
          [30, 60],
          [60, 20],
        ],
      } satisfies PwInput,
      higherLows: { weight: 0.3, rising: 100, partial: 60, otherwise: 20 },
      drawdownFromHigh3h: {
        weight: 0.3,
        pw: [
          [0, 100],
          [10, 80],
          [25, 40],
          [50, 0],
        ],
      } satisfies PwInput,
    },
  },
  E5: {
    name: 'Holder behavior',
    weight: 10,
    inputs: {
      holderGrowth24h: {
        weight: 0.5,
        pw: [
          [-5, 0],
          [0, 40],
          [2, 70],
          [10, 100],
        ],
      } satisfies PwInput,
      'buyerBalance.h6': {
        weight: 0.5,
        pw: [
          [0.35, 0],
          [0.45, 40],
          [0.55, 80],
          [0.65, 100],
        ],
      } satisfies PwInput,
    },
  },
  E6: {
    name: 'Volatility suitability',
    weight: 10,
    inputs: {
      realizedVolatility: {
        weight: 1,
        pw: [
          [0, 30],
          [0.5, 70],
          [1.5, 100],
          [4, 100],
          [8, 50],
          [15, 10],
          [25, 0],
        ],
      } satisfies PwInput,
    },
  },
};

const safety = {
  S1: {
    name: 'Authority & token security',
    weight: 25,
    inputs: {
      mintAuthority: { weight: 0.35, revoked: 100, active: 0, allowlisted: 60 },
      freezeAuthority: { weight: 0.35, revoked: 100, active: 0, allowlisted: 60 },
      isHoneypot: { weight: 0.1, clean: 100, honeypot: 0 },
      token2022Extensions: {
        weight: 0.2,
        none: 100,
        // Above each threshold in basis points, highest first; any other fee scores `fee`.
        feeAbove: [
          [500, 0],
          [100, 30],
        ] satisfies [number, number][],
        fee: 70,
        transferHook: 40,
        permanentDelegate: 0,
        allowlistedDelegate: 60,
      },
    },
  },
  S2: {
    name: 'Holder concentration',
    weight: 20,
    inputs: {
      top10Share: {
        weight: 0.5,
        pw: [
          [15, 100],
          [30, 85],
          [50, 50],
          [70, 20],
          [90, 0],
        ],
      } satisfies PwInput,
      largestHolderShare: {
        weight: 0.3,
        pw: [
          [3, 100],
          [8, 60],
          [15, 30],
          [30, 0],
        ],
      } satisfies PwInput,
      holderCount: { weight: 0.2, logRamp: [50, 10_000] } satisfies RampInput,
    },
  },
  S3: {
    name: 'Liquidity integrity',
    weight: 25,
    inputs: {
      liquidityUsd: { weight: 0.3, logRamp: [5_000, 1_000_000] } satisfies RampInput,
      liquidityDrawdown6h: {
        weight: 0.35,
        pw: [
          [0, 100],
          [10, 80],
          [25, 40],
          [50, 0],
        ],
      } satisfies PwInput,
      liquidityToFdv: {
        weight: 0.2,
        pw: [
          [0.5, 0],
          [2, 40],
          [5, 80],
          [10, 100],
        ],
      } satisfies PwInput,
      lockedLiquidityPct: {
        weight: 0.15,
        pw: [
          [0, 30],
          [50, 70],
          [90, 100],
        ],
      } satisfies PwInput,
    },
  },
  S4: {
    name: 'Trading behavior',
    weight: 15,
    inputs: {
      sellShareShift: {
        weight: 0.4,
        pw: [
          [-10, 100],
          [0, 90],
          [10, 60],
          [20, 30],
          [35, 0],
        ],
      } satisfies PwInput,
      largestSellToLiquidity: {
        weight: 0.35,
        pw: [
          [0.5, 100],
          [2, 70],
          [5, 30],
          [10, 0],
        ],
      } satisfies PwInput,
      sellerSurge: {
        weight: 0.25,
        pw: [
          [1, 100],
          [2, 70],
          [4, 30],
          [8, 0],
        ],
      } satisfies PwInput,
    },
  },
  S5: {
    name: 'Pool characteristics',
    weight: 15,
    inputs: {
      poolAgeHours: { weight: 0.5, logRamp: [1, 720] } satisfies RampInput,
      launchpad: { weight: 0.2, done: 100, onCurve: 30 },
      poolCount: { weight: 0.3, one: 60, few: 85, many: 100, manyFrom: 4 },
    },
  },
};

/** §4.3 */
const exitability = {
  X1: {
    name: 'Execution cost',
    weight: 60,
    inputs: {
      lossPct: {
        weight: 1,
        pw: [
          [0.5, 100],
          [1, 92],
          [3, 75],
          [5, 60],
          [10, 35],
          [20, 12],
          [35, 0],
        ],
      } satisfies PwInput,
    },
  },
  X2: {
    name: 'Volume support',
    weight: 20,
    inputs: {
      sizeToHourlySells: {
        weight: 1,
        pw: [
          [0.02, 100],
          [0.1, 85],
          [0.5, 50],
          [1, 25],
          [3, 0],
        ],
      } satisfies PwInput,
    },
  },
  X3: {
    name: 'Liquidity trend',
    weight: 20,
    inputs: { liquidityChange1h: { ...entry.E3.inputs.liquidityChange1h, weight: 1 } },
  },
};

/** §4.3 quote methods. */
const exit = {
  multipliers: { quote: 1, viaSol: 0.95, ammCpmm: 0.6, ammOther: 0.4 },
  assumedFeePct: 1,
  maxLossPct: 3,
};

/** §5.1 */
const flags = {
  liquidityCriticalUsd: 5_000,
  liquidityCollapse: { dropPct: 50, windowMs: 3_600_000 },
  liquidityDrop: { dropPct: 25, windowMs: 900_000 },
  dominantHolderPct: 50,
  concentratedTop10Pct: 70,
  highTransferFeeBps: 500,
  priceCollapsePct: 70,
  newPoolHours: 24,
  abnormalSellingBelow: 30,
  staleShare: 0.5,
};

/** §5.2: the highest value each score may keep. */
const caps = {
  critical: { safety: 24, entry: 44 },
  cannotSell: { exitability: 0 },
  thinLiquidity: { exitability: 24 },
  authorityUnverified: { safety: 64 },
  high: { safety: 54 },
};

/** §7 */
const thesis = {
  eligible: { entry: 65, safety: 45 },
  zone: { belowVwap: 0.98, aboveVwap: 1.02 },
  confirm: { volumeAcceleration: 1.5, buyShare: 0.55, liquidityChangePct: -5, safety: 45 },
  invalidate: { belowSwingLow: 0.97, liquidityDropPct: 25, safety: 45, entry: 45, entryStreak: 2 },
  weakeningFall: 15,
  expiryHours: 24,
};

type Labels = Record<ScoreKind, string>;

export const v1 = {
  version: '2026.12-v1',
  /** Below this a score is null with INSUFFICIENT_DATA (§6.1). */
  minCoverage: 0.5,
  confidence: { stalePenalty: 0.5, high: 0.8, medium: 0.55, mediumCeiling: 0.79 },
  /** §8, highest band first: [lowest score, labels]. */
  labels: [
    [
      80,
      {
        entry: 'Strong setup',
        safety: 'Few warning signs found',
        exitability: 'Easy to sell this amount',
      },
    ],
    [
      65,
      { entry: 'Decent setup', safety: 'Some caution', exitability: 'Sellable with small loss' },
    ],
    [
      45,
      {
        entry: 'Mixed — be careful',
        safety: 'Caution',
        exitability: 'Noticeable loss when selling',
      },
    ],
    [25, { entry: 'Weak setup', safety: 'High risk', exitability: 'Hard to sell this amount' }],
    [0, { entry: 'Very weak', safety: 'Very high risk', exitability: 'May not be sellable' }],
  ] satisfies [number, Labels][],
  noScoreLabels: {
    entry: 'Not enough data',
    safety: 'Not enough data',
    exitability: 'No estimate',
  } satisfies Labels,
  entry,
  safety,
  exitability,
  exit,
  flags,
  caps,
  thesis,
};

export type ScoringConfig = typeof v1;
