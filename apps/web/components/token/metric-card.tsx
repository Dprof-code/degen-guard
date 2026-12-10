import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

/** One market figure. A missing value is shown as "No data", never as zero. */
export function MetricCard({
  label,
  value,
  note,
  tone,
}: {
  label: ReactNode;
  value: string | null;
  note?: string;
  tone?: 'good' | 'bad';
}) {
  return (
    <div className="cell border-line bg-surface/70 hover:border-line-strong rounded-xl border transition-colors duration-300 px-3 py-2.5">
      <dt className="text-muted text-xs">{label}</dt>
      <dd
        className={cn(
          'num mt-0.5 text-lg font-semibold',
          value === null && 'text-muted text-base font-normal',
          tone === 'good' && 'text-good-fg',
          tone === 'bad' && 'text-critical-fg',
        )}
      >
        {value ?? 'No data'}
      </dd>
      {note && <dd className="text-muted text-xs">{note}</dd>}
    </div>
  );
}
