// What each score means, drawn from the scoring config the app actually runs, so the
// explainer shows the real factors, weights and band names (same source as /methodology).
import { v1 } from '@degenguard/scoring';

import { describeMethodology } from './methodology';

export type ScoreKind = 'entry' | 'safety' | 'exitability';

export const SCORE_COPY: Record<
  ScoreKind,
  { title: string; question: string; meaning: string; caveat: string }
> = {
  entry: {
    title: 'Entry',
    question: 'How does the setup look right now?',
    meaning: 'Momentum, trading volume, liquidity and market structure, read from current data.',
    caveat: 'A strong setup says nothing about risk. A critical risk caps it.',
  },
  safety: {
    title: 'Safety',
    question: 'How many warning signs are there?',
    meaning:
      'Who controls the token, how concentrated the holders are, how sound the pool is and how it trades.',
    caveat: 'High means fewer warning signs found, not that the token is safe.',
  },
  exitability: {
    title: 'Exitability',
    question: 'Could you sell the amount you have in mind?',
    meaning: 'Pool depth, price impact and slippage for a position size you choose.',
    caveat: 'It changes with the size. A small amount can exit easily when a large one cannot.',
  },
};

const method = describeMethodology(v1);

export type Band = { from: number; to: number; label: string };

export function bandsFor(kind: ScoreKind): Band[] {
  // The config lists the highest band first; show the scale from 0 upwards.
  const sorted = [...method.bands].sort((a, b) => a.from - b.from);
  return sorted.map((band, index) => ({
    from: band.from,
    to: sorted[index + 1]?.from ?? 100,
    label: band.labels[kind],
  }));
}

export function factorsFor(kind: ScoreKind): { name: string; weightPct: number }[] {
  const score = method.scores.find((s) => s.kind === kind);
  return (score?.factors ?? []).map((f) => ({ name: f.name, weightPct: f.weightPct }));
}

export const SCORING_VERSION = method.version;
