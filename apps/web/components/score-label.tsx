import type { ScoreResult } from '@degenguard/validation';

/** The number and the words for it, always together. */
export function ScoreLabel({ score }: { score: Pick<ScoreResult, 'value' | 'label'> }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-3">
      <span className="font-display text-5xl font-bold tabular-nums">{score.value ?? '–'}</span>
      <span className="text-lg font-semibold">{score.label}</span>
    </p>
  );
}
