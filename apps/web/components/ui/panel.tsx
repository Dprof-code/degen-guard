import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/cn';

/** The one surface used for every card: a flat bordered cell that glows under the pointer. */
export function Panel({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      className={cn(
        'cell border-line bg-surface/70 rounded-xl border transition-colors duration-300',
        'hover:border-line-strong',
        className,
      )}
      {...props}
    />
  );
}

/** Title row of a panel: heading on the left, an optional action or status on the right. */
export function PanelHeader({
  title,
  id,
  aside,
  className,
}: {
  title: ReactNode;
  id?: string;
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-center justify-between gap-3 px-4 pt-4 sm:px-5', className)}>
      <h2 id={id} className="display text-xl">
        {title}
      </h2>
      {aside}
    </div>
  );
}

/**
 * Heading, one line of context and the page's main actions. The heading sits in a band whose
 * rule runs edge to edge inside the page frame, so every page opens the same way.
 */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="rise border-line -mx-[var(--page-px)] -mt-6 mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b px-[var(--page-px)] pt-10 pb-8">
      <div className="min-w-0">
        <h1 className="display text-[clamp(2rem,4vw,3rem)]">{title}</h1>
        {description && <p className="text-muted mt-3 max-w-prose">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
