// MONITORING §8: whether a user's alert condition holds right now. Pure.
import { toNumber } from '@degenguard/indicators';
import { usable } from '@degenguard/scoring';
import type {
  AlertType,
  ScoreKind,
  Severity,
  ThesisState,
  TokenObservationSet,
} from '@degenguard/shared';
import { parseAlertParams } from '@degenguard/validation';

export type AlertInputs = {
  set: TokenObservationSet;
  now: Date;
  scores: Partial<Record<ScoreKind, number | null>>;
  thesisState: ThesisState | null;
};

export type Evaluation = {
  /** `unknown`: a needed input is missing or stale, so nothing may change (MONITORING §8.1). */
  outcome: 'true' | 'false' | 'unknown';
  /** The condition is false and the value has moved back past the threshold by the margin. */
  rearm: boolean;
  /** The value the condition looked at, as text, for `lastConditionValue`. */
  value: string | null;
  severity: Severity;
  evidence: Record<string, unknown>;
};

// MONITORING §8.1 re-arm margins.
const PRICE_MARGIN = 0.01;
const LEVEL_MARGIN = 0.05;
const SCORE_MARGIN = 3;

const MIN = 60_000;
const num = (value: string | null | undefined) => toNumber(value ?? null);

const BASE_SEVERITY: Record<AlertType, Severity> = {
  PRICE_ABOVE: 'warning',
  PRICE_BELOW: 'warning',
  PRICE_CHANGE: 'warning',
  LIQUIDITY_BELOW: 'high',
  LIQUIDITY_CHANGE: 'high',
  VOLUME_ABOVE: 'warning',
  ENTRY_ZONE: 'warning',
  TARGET_HIT: 'warning',
  STOP_HIT: 'high',
  SCORE_THRESHOLD: 'warning',
  SAFETY_RISK: 'high',
  THESIS_STATE: 'warning',
};

const unknown = (severity: Severity): Evaluation => ({
  outcome: 'unknown',
  rearm: false,
  value: null,
  severity,
  evidence: {},
});

const result = (
  holds: boolean,
  rearm: boolean,
  severity: Severity,
  value: number | string,
  evidence: Record<string, unknown>,
): Evaluation => ({
  outcome: holds ? 'true' : 'false',
  rearm: !holds && rearm,
  value: String(value),
  severity,
  evidence: { value, ...evidence },
});

function priceOf(set: TokenObservationSet) {
  const price = num(usable(set.priceUsd));
  return { price, observedAt: set.priceUsd.observedAt };
}

/** The share of the last hour's volume that was buying, from the buy and sell volumes. */
function buyShareH1(set: TokenObservationSet) {
  const buy = num(usable(set.buyVolumeUsd.h1));
  const sell = num(usable(set.sellVolumeUsd.h1));
  if (buy === null || sell === null || buy + sell <= 0) return null;
  return buy / (buy + sell);
}

function volumeAccel(set: TokenObservationSet) {
  const h1 = num(usable(set.volumeUsd.h1));
  const h24 = num(usable(set.volumeUsd.h24));
  if (h1 === null || h24 === null || h24 <= 0) return null;
  return h1 / (h24 / 24);
}

export function evaluateAlert(
  type: AlertType,
  rawParams: unknown,
  inputs: AlertInputs,
): Evaluation {
  const base = BASE_SEVERITY[type];
  const parsed = parseAlertParams(type, rawParams);
  if (!parsed.success) return unknown(base);
  const params = parsed.data as Record<string, unknown>;
  // A user can raise a warning to high, never lower a high one.
  const requested = params['severity'] === 'high' ? 'high' : null;
  const severity: Severity = requested ?? base;
  const { set, now } = inputs;

  switch (type) {
    case 'PRICE_ABOVE':
    case 'TARGET_HIT': {
      const target = num(params['priceUsd'] as string | undefined);
      const { price, observedAt } = priceOf(set);
      if (target === null || price === null) return unknown(severity);
      return result(price >= target, price <= target * (1 - PRICE_MARGIN), severity, price, {
        metric: 'priceUsd',
        threshold: target,
        observedAt,
      });
    }
    case 'PRICE_BELOW':
    case 'STOP_HIT': {
      const target = num(params['priceUsd'] as string | undefined);
      const { price, observedAt } = priceOf(set);
      if (target === null || price === null) return unknown(severity);
      return result(price <= target, price >= target * (1 + PRICE_MARGIN), severity, price, {
        metric: 'priceUsd',
        threshold: target,
        observedAt,
      });
    }
    case 'PRICE_CHANGE': {
      const pct = params['pct'] as number;
      const window = params['window'] as 'm15' | 'h1' | 'h6' | 'h24';
      const change = usable(set.priceChange[window]);
      if (change === null) return unknown(severity);
      const holds = pct > 0 ? change >= pct : change <= pct;
      return result(holds, true, severity, change, {
        metric: 'priceChangePct',
        threshold: pct,
        window,
        observedAt: set.priceChange[window].observedAt,
      });
    }
    case 'LIQUIDITY_BELOW': {
      const limit = num(params['liquidityUsd'] as string | undefined);
      const liquidity = num(usable(set.liquidityUsd));
      if (limit === null || liquidity === null) return unknown(severity);
      return result(
        liquidity < limit,
        liquidity >= limit * (1 + LEVEL_MARGIN),
        severity,
        liquidity,
        {
          metric: 'liquidityUsd',
          threshold: limit,
          observedAt: set.liquidityUsd.observedAt,
        },
      );
    }
    case 'LIQUIDITY_CHANGE': {
      const pct = params['pct'] as number;
      const minutes = params['windowMinutes'] as number;
      const current = num(usable(set.liquidityUsd));
      const series = usable(set.liquiditySeries) ?? [];
      const cut = now.getTime() - minutes * MIN;
      const before = [...series].reverse().find((point) => Date.parse(point.at) <= cut);
      const beforeUsd = num(before?.liquidityUsd);
      // A reading much older than the window would make the change meaningless.
      if (!before || beforeUsd === null || beforeUsd <= 0 || current === null)
        return unknown(severity);
      if (cut - Date.parse(before.at) > minutes * MIN) return unknown(severity);
      const change = (current / beforeUsd - 1) * 100;
      return result(change <= pct, true, severity, change, {
        metric: 'liquidityChangePct',
        before: beforeUsd,
        after: current,
        threshold: pct,
        window: `${String(minutes)}m`,
        observedAt: set.liquidityUsd.observedAt,
      });
    }
    case 'VOLUME_ABOVE': {
      const limit = num(params['volumeUsd'] as string | undefined);
      const window = params['window'] as 'h1' | 'h24';
      const volume = num(usable(set.volumeUsd[window]));
      if (limit === null || volume === null) return unknown(severity);
      return result(volume > limit, volume <= limit * (1 - LEVEL_MARGIN), severity, volume, {
        metric: 'volumeUsd',
        threshold: limit,
        window,
        observedAt: set.volumeUsd[window].observedAt,
      });
    }
    case 'ENTRY_ZONE': {
      const low = num(params['low'] as string | undefined);
      const high = num(params['high'] as string | undefined);
      const { price, observedAt } = priceOf(set);
      if (low === null || high === null || price === null) return unknown(severity);
      const checks: [string, number | null, boolean][] = [];
      const want = (key: string) => params[key] as number | string | undefined;
      const accel = want('minVolumeAccel');
      if (accel !== undefined) {
        const value = volumeAccel(set);
        checks.push(['volumeAccel', value, value !== null && value >= Number(accel)]);
      }
      const minLiquidity = want('minLiquidityUsd');
      if (minLiquidity !== undefined) {
        const value = num(usable(set.liquidityUsd));
        checks.push(['liquidityUsd', value, value !== null && value >= Number(minLiquidity)]);
      }
      const buyShare = want('minBuyShare');
      if (buyShare !== undefined) {
        const value = buyShareH1(set);
        checks.push(['buyShare', value, value !== null && value >= Number(buyShare)]);
      }
      const safety = want('minSafety');
      if (safety !== undefined) {
        const value = inputs.scores.safety ?? null;
        checks.push(['safety', value, value !== null && value >= Number(safety)]);
      }
      // A confirmation that cannot be read makes the whole answer unknown, not false.
      if (checks.some(([, value]) => value === null)) return unknown(severity);
      const inZone = price >= low && price <= high;
      const holds = inZone && checks.every(([, , ok]) => ok);
      return result(holds, true, severity, price, {
        metric: 'priceUsd',
        zone: { low, high },
        confirmations: Object.fromEntries(checks.map(([name, value, ok]) => [name, { value, ok }])),
        observedAt,
      });
    }
    case 'SCORE_THRESHOLD': {
      const kind = params['score'] as ScoreKind;
      const threshold = params['value'] as number;
      const above = params['direction'] === 'above';
      const score = inputs.scores[kind] ?? null;
      if (score === null) return unknown(severity);
      const holds = above ? score >= threshold : score <= threshold;
      const back = above ? score <= threshold - SCORE_MARGIN : score >= threshold + SCORE_MARGIN;
      return result(holds, back, severity, score, {
        metric: `${kind}Score`,
        threshold,
        direction: params['direction'],
      });
    }
    case 'THESIS_STATE': {
      const states = params['states'] as ThesisState[];
      const state = inputs.thesisState;
      if (state === null) return unknown(severity);
      return result(states.includes(state), true, severity, state, {
        metric: 'thesisState',
        states,
      });
    }
    case 'SAFETY_RISK':
      // Risk events reach these alerts through the fan-out (Task 3.7).
      return unknown(severity);
  }
}
