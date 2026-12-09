import type { ComponentProps } from 'react';

import { cn } from '@/lib/cn';

type Props = ComponentProps<'button'> & { variant?: 'primary' | 'quiet' };

export function Button({ className, variant = 'primary', type = 'button', ...props }: Props) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex min-h-11 items-center justify-center rounded-lg px-4 font-semibold disabled:opacity-60',
        variant === 'primary'
          ? 'bg-accent text-white hover:bg-[#233da8]'
          : 'border-line bg-surface text-ink hover:border-accent border',
        className,
      )}
      {...props}
    />
  );
}
