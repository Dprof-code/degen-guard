import type { ComponentProps } from 'react';

import { cn } from '@/lib/cn';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'border-line-strong bg-raised text-ink min-h-11 w-full rounded-lg border px-3 text-base',
        'placeholder:text-muted aria-invalid:border-critical-fg',
        className,
      )}
      {...props}
    />
  );
}
