// The methodology page is built from the scoring config the app actually runs, so a changed
// weight or threshold changes the page and the two cannot drift (Task 5.6).
import type { ScoringConfig } from '@degenguard/scoring';

type Factor = { name: string; weight: number; inputs: Record<string, { weight: number }> };
type ScoreKind = 'entry' | 'safety' | 'exitability';

export type MethodFactor = {
  code: string;
  name: string;
  /** Share of the score, as a whole percent. */
  weightPct: number;
  inputs: { name: string; weightPct: number }[];
};
export type MethodScore = { kind: ScoreKind; factors: MethodFactor[] };
export type MethodCap = { when: string; effect: string };
export type Methodology = {
  version: string;
  minCoveragePct: number;
  scores: MethodScore[];
  bands: { from: number; labels: Record<ScoreKind, string> }[];
  caps: MethodCap[];
  flags: { label: string; value: string }[];
};

/** "priceChange.h1" becomes "Price change h1"; the raw name stays readable, never hidden. */
export function inputName(key: string): string {
  const spaced = key
    .replace(/\./g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const pct = (n: number) => Math.round(n * 100);

function factorsOf(group: Record<string, Factor>): MethodFactor[] {
  return Object.entries(group).map(([code, factor]) => ({
    code,
    name: factor.name,
    weightPct: factor.weight,
    inputs: Object.entries(factor.inputs).map(([key, input]) => ({
      name: inputName(key),
      weightPct: pct(input.weight),
    })),
  }));
}

export function describeMethodology(config: ScoringConfig): Methodology {
  const { caps, flags } = config;
  return {
    version: config.version,
    minCoveragePct: pct(config.minCoverage),
    scores: [
      { kind: 'entry', factors: factorsOf(config.entry) },
      { kind: 'safety', factors: factorsOf(config.safety) },
      { kind: 'exitability', factors: factorsOf(config.exitability) },
    ],
    bands: config.labels.map(([from, labels]) => ({ from, labels })),
    caps: [
      {
        when: 'A critical risk is found',
        effect: `Safety is held to ${String(caps.critical.safety)} or less and Entry to ${String(caps.critical.entry)} or less.`,
      },
      {
        when: 'Selling looks blocked',
        effect: `Exitability is held to ${String(caps.cannotSell.exitability)}.`,
      },
      {
        when: 'The pool is very thin',
        effect: `Exitability is held to ${String(caps.thinLiquidity.exitability)} or less.`,
      },
      {
        when: 'Token controls could not be checked',
        effect: `Safety is held to ${String(caps.authorityUnverified.safety)} or less.`,
      },
      {
        when: 'A high risk is found',
        effect: `Safety is held to ${String(caps.high.safety)} or less.`,
      },
    ],
    flags: [
      {
        label: 'Pool counted as critically thin below',
        value: `$${flags.liquidityCriticalUsd.toLocaleString('en-US')}`,
      },
      {
        label: 'Pool drain flagged when it falls',
        value: `${String(flags.liquidityCollapse.dropPct)}% within ${String(flags.liquidityCollapse.windowMs / 3_600_000)} hour`,
      },
      {
        label: 'One holder counted as dominant above',
        value: `${String(flags.dominantHolderPct)}% of supply`,
      },
      {
        label: 'Top 10 holders counted as concentrated above',
        value: `${String(flags.concentratedTop10Pct)}% of supply`,
      },
      {
        label: 'Transfer fee counted as high above',
        value: `${String(flags.highTransferFeeBps / 100)}%`,
      },
      { label: 'Pool counted as new under', value: `${String(flags.newPoolHours)} hours old` },
    ],
  };
}
