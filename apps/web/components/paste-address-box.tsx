'use client';

import { isSolanaAddress } from '@degenguard/shared';
import { useRouter } from 'next/navigation';
import { useState, type SyntheticEvent } from 'react';

import { ERROR_COPY } from '@/lib/errors';
import { Term } from './term';
import { Button } from './ui/button';
import { Input } from './ui/input';

export function PasteAddressBox() {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [leaving, setLeaving] = useState(false);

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

  return (
    <form onSubmit={submit} noValidate className="mt-6">
      <label htmlFor="mint" className="font-semibold">
        <Term id="mint-address" />
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <Input
          id="mint"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setInvalid(false);
          }}
          placeholder="Paste a Solana token address"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={invalid}
          aria-describedby={invalid ? 'mint-error' : undefined}
        />
        <Button type="submit" disabled={leaving} className="shrink-0">
          {leaving ? 'Checking…' : 'Check token'}
        </Button>
      </div>
      {invalid && (
        <p id="mint-error" role="alert" className="text-critical mt-2 font-semibold">
          {ERROR_COPY.ERR_INVALID_MINT}
        </p>
      )}
    </form>
  );
}
