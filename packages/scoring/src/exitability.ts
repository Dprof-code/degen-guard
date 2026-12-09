// Exitability score: how easily a given USD size could be sold now (SCORING §4.3).
import { toNumber } from '@degenguard/indicators';
import type { ExitMethod, TokenObservationSet } from '@degenguard/shared';
import type { ScoreResult } from '@degenguard/validation';
import { Decimal } from 'decimal.js';

import { composeScore, labelFor, subIndicator, usable, type SubIndicator } from './compose.js';
import { v1 } from './config/2026.12-v1.js';
import { liquidityChange1h } from './entry.js';
import { factor, mapped } from './inputs.js';

const { X1, X2, X3 } = v1.exitability;
const config = v1.exit;

export type ExitDetails = {
  positionSizeUsd: string;
  /** null for a token still on its launch curve. */
  estimatedLossPct: number | null;
  estimatedReceiveUsd: string | null;
  /** "0" when even a small sale loses more than 3 %. */
  maxSizeForLossPct3: string | null;
  method: ExitMethod;
  observedAt: string;
  /** Says when the figures are an estimate, or why there are none. */
  note?: string;
};

const onLaunchCurve = (set: TokenObservationSet) => {
  const launch = usable(set.launchpad);
  return launch?.isLaunchpad === true && launch.completed === false;
};

/** Constant product on the primary pool: used when no live quote can be had. */
function ammEstimate(set: TokenObservationSet, sizeUsd: string): ExitDetails | null {
  const reserve = usable(set.primaryPoolQuoteLiquidityUsd);
  const reported = usable(set.primaryPoolFeePct);
  const observedAt = set.primaryPoolQuoteLiquidityUsd.observedAt;
  if (reserve === null || observedAt === null) return null;
  const quoteSide = new Decimal(reserve);
  if (!quoteSide.greaterThan(0)) return null;

  const size = new Decimal(sizeUsd);
  const fee = new Decimal(reported ?? config.assumedFeePct);
  const loss = Decimal.min(100, size.dividedBy(quoteSide.plus(size)).times(100).plus(fee));
  const impact = Decimal.max(0, new Decimal(config.maxLossPct).minus(fee)).dividedBy(100);
  return {
    positionSizeUsd: sizeUsd,
    estimatedLossPct: loss.toDecimalPlaces(4).toNumber(),
    estimatedReceiveUsd: size.times(new Decimal(100).minus(loss)).dividedBy(100).toFixed(2),
    maxSizeForLossPct3: quoteSide
      .times(impact)
      .dividedBy(new Decimal(1).minus(impact))
      .toFixed(0, Decimal.ROUND_DOWN),
    method: 'amm_estimate',
    observedAt,
    note:
      reported === null
        ? `Estimated — no live quote. Assumes a ${String(config.assumedFeePct)} % pool fee.`
        : 'Estimated — no live quote.',
  };
}

/** The best method available for this size, or null when nothing can be said. */
export function exitDetails(set: TokenObservationSet, sizeUsd: string): ExitDetails | null {
  if (onLaunchCurve(set)) {
    return {
      positionSizeUsd: sizeUsd,
      estimatedLossPct: null,
      estimatedReceiveUsd: null,
      maxSizeForLossPct3: null,
      method: 'bonding_curve',
      observedAt: set.launchpad.observedAt ?? set.asOf,
      note: 'Sold on a launchpad curve; exit estimate unavailable.',
    };
  }
  const quote = usable(set.exitQuote);
  const quotedAt = set.exitQuote.observedAt;
  if (quote && quotedAt !== null && new Decimal(quote.sizeUsd).equals(sizeUsd)) {
    return {
      positionSizeUsd: sizeUsd,
      // A quote above the (slightly older) pool price is no loss, not a gain to expect.
      estimatedLossPct: Math.max(0, quote.lossPct),
      estimatedReceiveUsd: quote.lossPct < 0 ? new Decimal(sizeUsd).toFixed(2) : quote.outUsd,
      maxSizeForLossPct3: quote.maxSizeForLossPct3,
      method: quote.method,
      observedAt: quotedAt,
    };
  }
  return ammEstimate(set, sizeUsd);
}

function multiplier(set: TokenObservationSet, method: ExitMethod | undefined): number {
  if (method === 'jupiter_quote_via_sol') return config.multipliers.viaSol;
  if (method !== 'amm_estimate') return config.multipliers.quote;
  return usable(set.primaryPoolDexType) === 'cpmm'
    ? config.multipliers.ammCpmm
    : config.multipliers.ammOther;
}

function executionCost(set: TokenObservationSet, exit: ExitDetails | null): SubIndicator {
  const from =
    exit?.method === 'amm_estimate'
      ? { ...set.primaryPoolQuoteLiquidityUsd, status: 'estimated' as const }
      : set.exitQuote;
  return mapped('lossPct', X1.inputs.lossPct, [from], exit?.estimatedLossPct ?? null);
}

/** The size against one average hour of selling. No selling at all is the worst case. */
function volumeSupport(set: TokenObservationSet, sizeUsd: string): SubIndicator {
  const table = X2.inputs.sizeToHourlySells;
  const day = toNumber(usable(set.sellVolumeUsd.h24));
  if (day === 0) {
    return subIndicator('sizeToHourlySells', table.weight, [set.sellVolumeUsd.h24], {
      raw: 'no sells in 24 h',
      sub: 0,
    });
  }
  const raw = day === null ? null : Number(sizeUsd) / (day / 24);
  return mapped('sizeToHourlySells', table, [set.sellVolumeUsd.h24], raw);
}

export function scoreExitability(
  set: TokenObservationSet,
  sizeUsd: string,
): { score: ScoreResult; exit: ExitDetails | null } {
  const exit = exitDetails(set, sizeUsd);
  const composed = composeScore(
    'exitability',
    [
      factor('X1', X1, [executionCost(set, exit)]),
      factor('X2', X2, [volumeSupport(set, sizeUsd)]),
      factor('X3', X3, [
        mapped(
          'liquidityChange1h',
          X3.inputs.liquidityChange1h,
          [set.liquidityUsd, set.liquiditySeries],
          liquidityChange1h(set),
        ),
      ]),
    ],
    { asOf: set.asOf, methodMultiplier: multiplier(set, exit?.method) },
  );
  const score: ScoreResult = {
    ...composed,
    ...(exit ? { method: exit.method } : {}),
    positionSizeUsd: Number(sizeUsd),
  };
  // Without a loss figure the other two factors would pose as an exit estimate.
  if (exit?.estimatedLossPct != null) return { score, exit };
  return {
    score: {
      ...score,
      value: null,
      status: 'INSUFFICIENT_DATA',
      label: labelFor('exitability', null),
      confidence: { value: 0, label: 'low' },
    },
    exit,
  };
}
