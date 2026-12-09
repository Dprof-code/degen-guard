// The arithmetic every score shares: factors, coverage and confidence (SCORING §4, §6).
import type { DataSource, DataStatus, Observed, ScoreKind } from '@degenguard/shared';
import type { ScoreFactor, ScoreInput, ScoreResult } from '@degenguard/validation';

import { v1 } from './config/2026.12-v1.js';

export type SubIndicator = ScoreInput & { weight: number };
export type Factor = { code: string; name: string; weight: number; inputs: SubIndicator[] };

/** The value of an input that may be used: stale counts, expired and missing do not. */
export const usable = <T>(observed: Observed<T>): T | null =>
  observed.status === 'missing' || observed.status === 'expired' ? null : observed.value;

const worstStatus = (inputs: Observed<unknown>[]): DataStatus => {
  if (inputs.some((i) => i.status === 'stale')) return 'stale';
  return inputs.some((i) => i.status === 'estimated') ? 'estimated' : 'observed';
};

/** One sub-indicator, carrying the provenance of the observations it was computed from. */
export function subIndicator(
  key: string,
  weight: number,
  from: Observed<unknown>[],
  result: { raw: number | string | null; sub: number | null },
): SubIndicator {
  const sources = new Set<DataSource>(from.map((i) => i.source));
  const times = from.flatMap((i) => (i.observedAt === null ? [] : [i.observedAt])).sort();
  return {
    key,
    weight,
    raw: result.raw,
    sub: result.sub,
    status: result.sub === null ? 'missing' : worstStatus(from),
    source: sources.size === 1 ? ([...sources][0] ?? 'derived') : 'derived',
    observedAt: times[0] ?? null,
  };
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const round = (value: number, places: number) => Number(value.toFixed(places));

function weighFactor({ code, name, weight, inputs }: Factor) {
  const present = inputs.flatMap((i) => (i.sub === null ? [] : [{ ...i, sub: i.sub }]));
  const presentWeight = sum(present.map((i) => i.weight));
  const totalWeight = sum(inputs.map((i) => i.weight));
  return {
    code,
    name,
    weight,
    value: present.length > 0 ? sum(present.map((i) => i.weight * i.sub)) / presentWeight : null,
    coverage: presentWeight / totalWeight,
    present,
    presentWeight,
    inputs,
  };
}

export const labelFor = (kind: ScoreKind, value: number | null): string => {
  if (value === null) return v1.noScoreLabels[kind];
  const band = v1.labels.find(([lowest]) => value >= lowest);
  return band ? band[1][kind] : v1.noScoreLabels[kind];
};

export const confidenceLabel = (value: number) => {
  if (value >= v1.confidence.high) return 'high';
  return value >= v1.confidence.medium ? 'medium' : 'low';
};

/** Limits confidence to `medium` (OV-4, and Entry without liquidity history). */
export function capConfidence(result: ScoreResult): ScoreResult {
  const value = Math.min(result.confidence.value, v1.confidence.mediumCeiling);
  return { ...result, confidence: { value, label: confidenceLabel(value) } };
}

/** Weighted score before any override. Missing inputs are left out, never counted as 0. */
export function composeScore(
  kind: ScoreKind,
  factors: Factor[],
  options: { asOf: string; methodMultiplier?: number },
): ScoreResult {
  const weighed = factors.map(weighFactor);
  const available = weighed.filter((f) => f.value !== null);
  const availableWeight = sum(available.map((f) => f.weight));
  const coverage = round(
    sum(weighed.map((f) => f.weight * f.coverage)) / sum(weighed.map((f) => f.weight)),
    4,
  );

  // How much of what was used is stale, each input counted by its weight in the score.
  const used = available.flatMap((f) =>
    f.present.map((i) => ({ status: i.status, share: (f.weight * i.weight) / f.presentWeight })),
  );
  const staleShare =
    availableWeight > 0
      ? sum(used.filter((i) => i.status === 'stale').map((i) => i.share)) / availableWeight
      : 0;
  const confidence = round(
    coverage * (1 - v1.confidence.stalePenalty * staleShare) * (options.methodMultiplier ?? 1),
    4,
  );

  const enough = coverage >= v1.minCoverage;
  const value = enough
    ? Math.round(sum(available.map((f) => f.weight * (f.value ?? 0))) / availableWeight)
    : null;

  return {
    kind,
    value,
    status: enough ? 'OK' : 'INSUFFICIENT_DATA',
    label: labelFor(kind, value),
    confidence: { value: confidence, label: confidenceLabel(confidence) },
    coverage,
    factors: weighed.map((f): ScoreFactor => ({
      code: f.code,
      name: f.name,
      weight: f.weight,
      value: f.value === null ? null : round(f.value, 2),
      contribution: f.value === null ? null : round((f.weight * f.value) / availableWeight, 2),
      coverage: round(f.coverage, 4),
      inputs: f.inputs.map(({ key, raw, sub, status, source, observedAt }) => ({
        key,
        raw,
        sub: sub === null ? null : round(sub, 2),
        status,
        source,
        observedAt,
      })),
    })),
    overrides: [],
    flags: [],
    scoringVersion: v1.version,
    asOf: options.asOf,
  };
}
