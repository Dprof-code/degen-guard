import type { ComponentProps } from 'react';

import { cn } from '@/lib/cn';

type Props = ComponentProps<'button'> & { variant?: 'primary' | 'quiet' | 'ghost' };

const VARIANTS = {
  primary: 'bg-brand text-white hover:bg-brand-strong hover:shadow-lg hover:shadow-brand/25',
  quiet: 'border-line-strong bg-surface text-ink hover:border-accent hover:bg-raised border',
  ghost: 'text-muted hover:bg-raised hover:text-ink',
};

export function Button({ className, variant = 'primary', type = 'button', ...props }: Props) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 font-semibold',
        'press disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:transform-none',
        VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}
