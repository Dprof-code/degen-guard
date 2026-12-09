import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/cn';

/** The one surface used for every card: layered dark, thin border, no per-card styling. */
export function Panel({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      className={cn(
        'border-line bg-surface rounded-(--radius-panel) border shadow-(--shadow-panel)',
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
      <h2 id={id} className="font-display text-lg font-bold">
        {title}
      </h2>
      {aside}
    </div>
  );
}

/** Heading, one line of context and the page's main actions, aligned the same on every page. */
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
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-5">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-bold sm:text-3xl">{title}</h1>
        {description && <p className="text-muted mt-1 max-w-prose">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
