import type { Severity } from '@degenguard/shared';

import { cn } from '@/lib/cn';

// A shape and a word, so the meaning never depends on colour.
const STYLES: Record<Severity, { word: string; mark: string; className: string }> = {
  info: { word: 'Note', mark: 'ℹ', className: 'border-line-strong text-muted' },
  warning: {
    word: 'Warning',
    mark: '▲',
    className: 'border-caution-fg/50 bg-caution/15 text-caution-fg',
  },
  high: { word: 'High risk', mark: '◆', className: 'border-high-fg/50 bg-high/15 text-high-fg' },
  critical: { word: 'Critical', mark: '⬣', className: 'border-critical bg-critical text-white' },
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  const { word, mark, className } = STYLES[severity];
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-sm font-semibold',
        className,
      )}
    >
      <span aria-hidden>{mark}</span>
      {word}
    </span>
  );
}
