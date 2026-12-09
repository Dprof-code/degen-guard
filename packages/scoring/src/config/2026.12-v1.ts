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
};

export type ScoringConfig = typeof v1;
