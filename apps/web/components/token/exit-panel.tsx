'use client';

import type { AnalysisResponse } from '@degenguard/validation';
import { useState, type SyntheticEvent } from 'react';

import { Term } from '@/components/term';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { maxSizeSentence } from '@/lib/describe';
import { formatPercent, formatUsd } from '@/lib/format';

const PRESETS = ['100', '500', '2000'];

type PickerProps = { size: string; onChange: (size: string) => void };

export function ExitSizePicker({ size, onChange }: PickerProps) {
  const [custom, setCustom] = useState('');
  const [invalid, setInvalid] = useState(false);

  function submit(event: SyntheticEvent) {
    event.preventDefault();
    const amount = Math.round(Number(custom));
    if (!(amount >= 10 && amount <= 1_000_000)) {
      setInvalid(true);
      return;
    }
    onChange(String(amount));
  }

  return (
    <fieldset className="mt-4">
      <legend className="font-semibold">How much would you be selling?</legend>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {PRESETS.map((preset) => (
          <Button
            key={preset}
            variant={preset === size ? 'primary' : 'quiet'}
            aria-pressed={preset === size}
            onClick={() => {
              onChange(preset);
            }}
          >
            {formatUsd(preset)}
          </Button>
        ))}
        <form onSubmit={submit} noValidate className="flex gap-2">
          <Input
            inputMode="numeric"
            value={custom}
            onChange={(event) => {
              setCustom(event.target.value);
              setInvalid(false);
            }}
            placeholder="Other $"
            aria-label="Other amount in US dollars"
            aria-invalid={invalid}
            className="w-28"
          />
          <Button type="submit" variant="quiet">
            Use
          </Button>
        </form>
      </div>
      {invalid && (
        <p role="alert" className="text-critical-fg mt-1 text-sm font-semibold">
          Enter an amount between $10 and $1,000,000.
        </p>
      )}
    </fieldset>
  );
}

export function ExitEstimate({ exit }: { exit: AnalysisResponse['exit'] }) {
  if (!exit) return null;
  const maxSize = maxSizeSentence(exit);
  return (
    <div className="bg-paper mt-3 rounded-lg p-3">
      {exit.estimatedLossPct !== null && (
        <p>
          Selling {formatUsd(exit.positionSizeUsd)} would return about{' '}
          <strong>{formatUsd(exit.estimatedReceiveUsd)}</strong>, a{' '}
          <Term id="slippage">selling loss</Term> of{' '}
          <strong>{formatPercent(exit.estimatedLossPct)}</strong>.
        </p>
      )}
      {exit.note !== undefined && <p className="font-semibold">{exit.note}</p>}
      {maxSize !== null && <p className="mt-1">{maxSize}</p>}
    </div>
  );
}
