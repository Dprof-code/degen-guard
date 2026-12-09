'use client';

import { useSyncExternalStore } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/cn';
import { readTheme, setTheme, subscribeTheme, type Theme } from '@/lib/theme';

export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, (): Theme => 'dark');
  return [
    theme,
    () => {
      setTheme(theme === 'dark' ? 'light' : 'dark');
    },
  ];
}

/** Icon button that shows the mode you would switch to. */
export function ThemeToggle({ className }: { className?: string }) {
  const [theme, toggle] = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className={cn(
        'text-muted hover:bg-raised hover:text-ink grid size-10 shrink-0 place-items-center rounded-lg transition-colors',
        className,
      )}
    >
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} className="text-xl" />
    </button>
  );
}
