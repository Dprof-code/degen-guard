import type { AnalysisResponse } from '@degenguard/validation';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/cn';

type State = 'current' | 'stale' | 'partial';

/** Stale and missing are different problems, so they are told apart. Stale wins when both apply. */
export function freshnessState(analysis: AnalysisResponse): State {
  if (analysis.freshness.staleInputs.length > 0) return 'stale';
  if (analysis.missing.length > 0) return 'partial';
  return 'current';
}

const COPY: Record<State, { word: string; className: string }> = {
  current: { word: 'Data read, none out of date', className: 'text-good-fg border-good-fg/40' },
  stale: { word: 'Some data out of date', className: 'text-caution-fg border-caution-fg/50' },
  partial: { word: 'Partial data', className: 'text-caution-fg border-caution-fg/50' },
};

export function FreshnessBadge({ analysis }: { analysis: AnalysisResponse }) {
  const state = freshnessState(analysis);
  const { word, className } = COPY[state];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-sm font-semibold',
        className,
      )}
    >
      <Icon name={state === 'current' ? 'check' : 'alert'} />
      {word}
    </span>
  );
}
