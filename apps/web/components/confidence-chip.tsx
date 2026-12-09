import type { ScoreResult } from '@degenguard/validation';

import { Term } from './term';

const BARS = { low: 1, medium: 2, high: 3 };

export function ConfidenceChip({ confidence }: { confidence: ScoreResult['confidence'] }) {
  const filled = BARS[confidence.label];
  return (
    <span className="text-muted inline-flex items-center gap-2 text-sm">
      <span aria-hidden className="flex items-end gap-0.5">
        {[1, 2, 3].map((bar) => (
          <span
            key={bar}
            className={bar <= filled ? 'bg-muted w-1 rounded-sm' : 'bg-line w-1 rounded-sm'}
            style={{ height: `${String(4 + bar * 3)}px` }}
          />
        ))}
      </span>
      <span>
        <Term id="confidence" /> {confidence.label}
      </span>
    </span>
  );
}
