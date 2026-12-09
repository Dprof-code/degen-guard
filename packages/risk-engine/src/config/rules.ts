// MONITORING §7 thresholds. [PROVISIONAL] until tuned on real recordings.
export const RULES_VERSION = '2026.12-v1';

export const RULE_THRESHOLDS = {
  liqDropFast: { ratio: 0.75, criticalRatio: 0.6, windowMin: 15, maxAgeMin: 30 },
  liqDropSlow: { ratio: 0.6, windowHours: 6 },
  liqFloorUsd: 5000,
  sellPressure: { sellShare: 0.7, sellerSurge: 3, priceH1Pct: -15 },
  priceCrash: { m15Pct: -30, volumeWindowMin: 15 },
  largeHolderExit: { minSharePct: 5, minReduction: 0.5 },
  largeSell: { shareOfLiquidity: 0.05 },
  safetyDrop: { points: 20, windowMin: 60 },
  dataStale: { maxAgeMin: 5 },
} as const;
