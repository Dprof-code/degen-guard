import { bandColors } from '@/components/score-gauge';
import { cn } from '@/lib/cn';
import { bandsFor, type ScoreKind } from '@/lib/score-explainer';

/**
 * The 0 to 100 scale with its five named bands. It marks no value: it only explains
 * the scale, so it cannot be mistaken for a result.
 */
export function ScoreScale({ kind }: { kind: ScoreKind }) {
  const bands = bandsFor(kind);
  const colors = bandColors(kind);
  return (
    <div>
      <div aria-hidden className="flex h-2.5 gap-0.5">
        {bands.map((band, index) => (
          <span
            key={band.from}
            style={{ width: `${String(band.to - band.from)}%` }}
            className={cn('rounded-sm', colors[index])}
          />
        ))}
      </div>
      <ol className="mt-2 space-y-1 text-sm">
        {bands
          .slice()
          .reverse()
          .map((band) => (
            <li key={band.from} className="flex items-baseline justify-between gap-3">
              <span>{band.label}</span>
              <span className="text-muted num shrink-0">
                {band.from}–{band.to}
              </span>
            </li>
          ))}
      </ol>
    </div>
  );
}
