import { bandColors } from '@/components/score-gauge';
import { cn } from '@/lib/cn';
import { bandsFor, type ScoreKind } from '@/lib/score-explainer';

/**
 * A thin bar under a score: how far along the 0 to 100 scale it is, in the colour of its band.
 * It repeats the number and the label next to it, so it never carries meaning alone. No value
 * draws an empty track: missing data is not a short bar.
 */
export function ScoreMeter({
  kind,
  value,
  index = 0,
  className,
}: {
  kind: ScoreKind;
  value: number | null;
  /** Position in a group, for a staggered fill. */
  index?: number;
  className?: string;
}) {
  const bands = bandsFor(kind);
  const at = value === null ? -1 : bands.findIndex((b) => value >= b.from && value < b.to);
  const band = at >= 0 ? at : value !== null ? bands.length - 1 : -1;
  return (
    <span
      aria-hidden
      className={cn('bg-line block h-1 w-full overflow-hidden rounded-full', className)}
    >
      {value !== null && (
        <span
          className={cn('grow block h-full rounded-full', bandColors(kind)[band] ?? 'bg-brand')}
          style={{ width: `${String(Math.min(100, Math.max(0, value)))}%`, '--i': index } as never}
        />
      )}
    </span>
  );
}
