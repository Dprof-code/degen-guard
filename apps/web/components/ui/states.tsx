import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { Button } from './button';
import { Icon, type IconName } from './icon';

/** A blank area that says why it is blank and what to do next. Never a fake value. */
export function EmptyState({
  icon = 'info',
  title,
  children,
  action,
  className,
}: {
  icon?: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'border-line-strong flex flex-col items-start gap-2 rounded-lg border border-dashed p-5',
        className,
      )}
    >
      <Icon name={icon} className="text-muted text-xl" />
      <p className="font-semibold">{title}</p>
      {children && <p className="text-muted max-w-prose text-sm">{children}</p>}
      {action}
    </div>
  );
}

/** A request failed: say what, and offer the retry. */
export function ErrorState({
  title = 'This could not be loaded',
  children,
  onRetry,
  className,
}: {
  title?: string;
  children?: ReactNode;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        'border-critical-fg/40 bg-critical/10 flex flex-col items-start gap-2 rounded-lg border p-4',
        className,
      )}
    >
      <p className="text-critical-fg flex items-center gap-2 font-semibold">
        <Icon name="alert" />
        {title}
      </p>
      {children && <p className="max-w-prose text-sm">{children}</p>}
      {onRetry && (
        <Button variant="quiet" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** Loading placeholder. It is an outline-less block with a status role on the wrapper, not a score. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('bg-raised animate-pulse rounded-md', className)} />;
}
