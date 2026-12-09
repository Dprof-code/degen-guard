// The five bands of SCORING §8 with the score marked on them. When a risk caps the
// score, the part of the scale it cannot reach is hatched out.
import type { ScoreResult } from '@degenguard/validation';

import { cn } from '@/lib/cn';

const BANDS = [
  { from: 0, to: 25 },
  { from: 25, to: 45 },
  { from: 45, to: 65 },
  { from: 65, to: 80 },
  { from: 80, to: 100 },
];

// Setup quality uses one hue: a strong setup is not a green light.
const ENTRY = ['bg-accent/35', 'bg-accent/50', 'bg-accent/65', 'bg-accent/80', 'bg-accent'];
const RISK = ['bg-critical', 'bg-high', 'bg-caution', 'bg-fair', 'bg-good'];

export const bandColors = (kind: 'entry' | 'safety' | 'exitability') =>
  kind === 'entry' ? ENTRY : RISK;

export const capOf = (overrides: ScoreResult['overrides']) =>
  overrides.length === 0 ? null : Math.min(...overrides.map((o) => o.to));

type Props = { score: Pick<ScoreResult, 'kind' | 'value' | 'label' | 'overrides'> };

export function ScoreGauge({ score }: Props) {
  const { value, kind, label } = score;
  const cap = capOf(score.overrides);
  const colors = kind === 'entry' ? ENTRY : RISK;
  const at = (percent: number) => `${String(percent)}%`;

  return (
    <div
      role="meter"
      aria-label={`${kind} score`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value ?? undefined}
      aria-valuetext={
        value === null
          ? label
          : `${String(value)} out of 100, ${label}${cap === null ? '' : `, capped at ${String(cap)}`}`
      }
      className="relative py-1.5"
    >
      <div className="flex h-3 gap-0.5">
        {BANDS.map((band, index) => {
          const current =
            value !== null && value >= band.from && (value < band.to || band.to === 100);
          return (
            <span
              key={band.from}
              data-current={current || undefined}
              style={{ width: at(band.to - band.from) }}
              className={cn(
                'rounded-sm',
                current ? colors[index] : 'bg-line',
                value === null && 'bg-line/60',
              )}
            />
          );
        })}
      </div>
      {cap !== null && (
        <span
          data-testid="cap"
          className="hatched border-ink absolute inset-y-1.5 right-0 border-l-4"
          style={{ left: at(cap) }}
        />
      )}
      {value !== null && (
        <span
          aria-hidden
          className="bg-ink border-surface absolute top-0 h-6 w-2 -translate-x-1/2 rounded-sm border"
          style={{ left: at(value) }}
        />
      )}
    </div>
  );
}
