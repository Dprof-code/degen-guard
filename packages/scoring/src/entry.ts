// Entry score: quality of the observable setup (SCORING §4.1).
import {
  acceleration,
  changePct,
  closeVsVwapPct,
  drawdownFromHighPct,
  logRamp,
  pw,
  ratio,
  realizedVolatility,
  segmentLows,
  share,
  toNumber,
  type Point,
} from '@degenguard/indicators';
import type { Observed, TokenObservationSet } from '@degenguard/shared';
import type { ScoreResult } from '@degenguard/validation';

import { capConfidence, composeScore, subIndicator, usable, type SubIndicator } from './compose.js';
import { v1 } from './config/2026.12-v1.js';

const HOUR_MS = 3_600_000;
const { E1, E2, E3, E4, E5, E6 } = v1.entry;

type Raw = number | null;
const amount = (observed: Observed<string>) => toNumber(usable(observed));

const mapped = (
  key: string,
  table: { weight: number; pw: readonly Point[] },
  from: Observed<unknown>[],
  raw: Raw,
): SubIndicator => subIndicator(key, table.weight, from, { raw, sub: pw(raw, table.pw) });

const ramped = (
  key: string,
  table: { weight: number; logRamp: readonly [number, number] },
  from: Observed<unknown>[],
  raw: Raw,
): SubIndicator =>
  subIndicator(key, table.weight, from, { raw, sub: logRamp(raw, ...table.logRamp) });

/** Percent change of the primary-pool liquidity total over the last hour. */
export function liquidityChange1h(set: TokenObservationSet): Raw {
  const history = usable(set.liquiditySeries)?.map((s) => ({
    at: s.at,
    value: toNumber(s.liquidityUsd),
  }));
  return changePct(history ?? null, amount(set.liquidityUsd), set.asOf, HOUR_MS);
}

/** Holder counts come from one series, so two ways of counting are never compared. */
function holderGrowth24h(set: TokenObservationSet): Raw {
  const series = usable(set.holderCountSeries)?.map((s) => ({ at: s.at, value: s.count }));
  const latest = series?.at(-1);
  if (!series || !latest) return null;
  return changePct(series, latest.value, latest.at, 24 * HOUR_MS);
}

function higherLows(set: TokenObservationSet): SubIndicator {
  const table = E4.inputs.higherLows;
  const lows = segmentLows(usable(set.candles5m));
  const score = () => {
    if (!lows) return null;
    const [first, second, third] = lows;
    if (first.lessThan(second) && second.lessThan(third)) return table.rising;
    return second.lessThan(third) || first.lessThan(third) ? table.partial : table.otherwise;
  };
  return subIndicator('higherLows', table.weight, [set.candles5m], {
    raw: lows?.map((low) => low.toString()).join(' → ') ?? null,
    sub: score(),
  });
}

export function scoreEntry(set: TokenObservationSet): ScoreResult {
  const { priceChange, volumeUsd, liquidityUsd, candles5m, txns } = set;
  const candles = usable(candles5m);
  const buy = amount(set.buyVolumeUsd.h1);
  const sell = amount(set.sellVolumeUsd.h1);
  const dayVolume = amount(volumeUsd.h24);
  const liquidity = amount(liquidityUsd);
  const traders = usable(txns.h6);
  const liquidityChange = liquidityChange1h(set);

  const factor = (
    code: string,
    spec: { name: string; weight: number },
    inputs: SubIndicator[],
  ) => ({
    code,
    name: spec.name,
    weight: spec.weight,
    inputs,
  });

  const result = composeScore(
    'entry',
    [
      factor(
        'E1',
        E1,
        (['h1', 'h6', 'm15'] as const).map((window) => {
          const key = `priceChange.${window}` as const;
          return mapped(key, E1.inputs[key], [priceChange[window]], usable(priceChange[window]));
        }),
      ),
      factor('E2', E2, [
        mapped(
          'volumeAcceleration',
          E2.inputs.volumeAcceleration,
          [volumeUsd.h1, volumeUsd.h24],
          acceleration(amount(volumeUsd.h1), dayVolume),
        ),
        mapped(
          'buyShare.h1',
          E2.inputs['buyShare.h1'],
          [set.buyVolumeUsd.h1, set.sellVolumeUsd.h1],
          share(buy, sell),
        ),
        ramped('volumeUsd.h24', E2.inputs['volumeUsd.h24'], [volumeUsd.h24], dayVolume),
      ]),
      factor('E3', E3, [
        ramped('liquidityUsd', E3.inputs.liquidityUsd, [liquidityUsd], liquidity),
        mapped(
          'liquidityChange1h',
          E3.inputs.liquidityChange1h,
          [liquidityUsd, set.liquiditySeries],
          liquidityChange,
        ),
        mapped(
          'turnover',
          E3.inputs.turnover,
          [volumeUsd.h24, liquidityUsd],
          ratio(dayVolume, liquidity),
        ),
      ]),
      factor('E4', E4, [
        mapped('closeVsVwap3h', E4.inputs.closeVsVwap3h, [candles5m], closeVsVwapPct(candles)),
        higherLows(set),
        mapped(
          'drawdownFromHigh3h',
          E4.inputs.drawdownFromHigh3h,
          [candles5m],
          drawdownFromHighPct(candles),
        ),
      ]),
      factor('E5', E5, [
        mapped(
          'holderGrowth24h',
          E5.inputs.holderGrowth24h,
          [set.holderCountSeries],
          holderGrowth24h(set),
        ),
        mapped(
          'buyerBalance.h6',
          E5.inputs['buyerBalance.h6'],
          [txns.h6],
          share(traders?.buyers ?? null, traders?.sellers ?? null),
        ),
      ]),
      factor('E6', E6, [
        mapped(
          'realizedVolatility',
          E6.inputs.realizedVolatility,
          [candles5m],
          realizedVolatility(candles),
        ),
      ]),
    ],
    { asOf: set.asOf },
  );
  // A first analysis has no trend to confirm the picture, so it is never `high` (O-5).
  return liquidityChange === null ? capConfidence(result) : result;
}
