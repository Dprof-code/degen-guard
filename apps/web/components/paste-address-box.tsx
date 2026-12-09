'use client';

import { isSolanaAddress } from '@degenguard/shared';
import { useRouter } from 'next/navigation';
import { useId, useState, type SyntheticEvent } from 'react';

import { ERROR_COPY } from '@/lib/errors';
import { Term } from './term';
import { Button } from './ui/button';
import { Icon } from './ui/icon';
import { Input } from './ui/input';

/**
 * Token address entry. `hero` is the large field with its label (home page, onboarding);
 * `compact` is the single-line search in the top bar.
 */
export function PasteAddressBox({ variant = 'hero' }: { variant?: 'hero' | 'compact' }) {
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const compact = variant === 'compact';

  function submit(event: SyntheticEvent) {
    event.preventDefault();
    const mint = value.trim();
    if (!isSolanaAddress(mint)) {
      setInvalid(true);
      return;
    }
    setLeaving(true);
    router.push(`/t/${mint}`);
  }

  const field = (
    <Input
      id={`${id}-mint`}
      value={value}
      onChange={(event) => {
        setValue(event.target.value);
        setInvalid(false);
      }}
      placeholder={compact ? 'Paste a token address' : 'Paste a Solana token address'}
      aria-label={compact ? 'Token address' : undefined}
      autoComplete="off"
      autoCapitalize="off"
      spellCheck={false}
      aria-invalid={invalid}
      aria-describedby={invalid ? `${id}-error` : undefined}
      className={
        compact ? 'min-h-10 pl-9 font-mono text-sm' : 'min-h-12 font-mono text-sm sm:text-base'
      }
    />
  );

  return (
    <form onSubmit={submit} noValidate className={compact ? 'relative w-full max-w-md' : 'mt-6'}>
      {!compact && (
        <label htmlFor={`${id}-mint`} className="font-semibold">
          <Term id="mint-address" />
        </label>
      )}
      {compact ? (
        <div className="relative">
          <Icon
            name="search"
            className="text-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
          />
          {field}
        </div>
      ) : (
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          {field}
          <Button type="submit" disabled={leaving} className="min-h-12 shrink-0 sm:px-6">
            {leaving ? 'Checking…' : 'Check token'}
          </Button>
        </div>
      )}
      {invalid && (
        <p
          id={`${id}-error`}
          role="alert"
          className={
            compact
              ? 'border-critical-fg/40 bg-raised text-critical-fg absolute top-full z-20 mt-1 rounded-md border px-3 py-2 text-sm font-semibold'
              : 'text-critical-fg mt-2 font-semibold'
          }
        >
          {ERROR_COPY.ERR_INVALID_MINT}
        </p>
      )}
    </form>
  );
}
