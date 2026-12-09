'use client';

import type { MeResponse } from '@degenguard/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';

import { ApiError } from '@/lib/api';
import { saveSettings } from '@/lib/auth-api';
import { ME_KEY } from './use-me';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type Settings = MeResponse['settings'];

const SEVERITY_CHOICES: { value: Settings['telegramMinSeverity']; label: string }[] = [
  { value: 'info', label: 'Everything, including notes' },
  { value: 'warning', label: 'Warnings and worse' },
  { value: 'high', label: 'High risk and critical only' },
  { value: 'critical', label: 'Critical only' },
];

const SELECT = 'border-line bg-surface min-h-11 w-full rounded-lg border px-3 text-base';

export function PreferencesForm({ settings }: { settings: Settings }) {
  const queryClient = useQueryClient();
  const [size, setSize] = useState(String(Number(settings.defaultExitSizeUsd)));
  const [zone, setZone] = useState(settings.timezone);
  const [severity, setSeverity] = useState(settings.telegramMinSeverity);
  const [hide, setHide] = useState(settings.hideCriticalDefault);

  const save = useMutation({
    mutationFn: () =>
      saveSettings({
        defaultExitSizeUsd: Number(size),
        timezone: zone,
        telegramMinSeverity: severity,
        hideCriticalDefault: hide,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ME_KEY }),
  });
  const zones = Intl.supportedValuesOf('timeZone');
  const sizeValid = Number(size) >= 10 && Number(size) <= 1_000_000;

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <form onSubmit={submit} className="space-y-4" aria-labelledby="prefs-title">
      <h2 id="prefs-title" className="font-display text-xl font-bold">
        Your defaults
      </h2>
      <div>
        <label htmlFor="size" className="font-semibold">
          Amount you would sell, in US dollars
        </label>
        <p className="text-muted text-sm">Used to judge whether you could get out of a token.</p>
        <Input
          id="size"
          inputMode="decimal"
          value={size}
          onChange={(event) => {
            setSize(event.target.value);
          }}
          aria-invalid={!sizeValid}
          className="mt-1 max-w-40"
        />
        {!sizeValid && (
          <p className="text-critical-fg text-sm font-semibold">Enter $10 to $1,000,000.</p>
        )}
      </div>
      <div>
        <label htmlFor="zone" className="font-semibold">
          Time zone
        </label>
        <select
          id="zone"
          className={`${SELECT} mt-1`}
          value={zone}
          onChange={(event) => {
            setZone(event.target.value);
          }}
        >
          {(zones.includes(zone) ? zones : [zone, ...zones]).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="severity" className="font-semibold">
          Send me Telegram alerts for
        </label>
        <select
          id="severity"
          className={`${SELECT} mt-1`}
          value={severity}
          onChange={(event) => {
            setSeverity(event.target.value as Settings['telegramMinSeverity']);
          }}
        >
          {SEVERITY_CHOICES.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={hide}
          onChange={(event) => {
            setHide(event.target.checked);
          }}
          className="mt-1 size-5"
        />
        <span>
          <span className="font-semibold">Hide tokens with a critical risk in lists</span>
          <span className="text-muted block text-sm">You can still open them from a link.</span>
        </span>
      </label>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={save.isPending || !sizeValid}>
          Save
        </Button>
        {save.isSuccess && (
          <span role="status" className="text-good-fg font-semibold">
            Saved
          </span>
        )}
        {save.error && (
          <span role="alert" className="text-critical-fg font-semibold">
            {save.error instanceof ApiError ? save.error.message : 'Could not save. Try again.'}
          </span>
        )}
      </div>
    </form>
  );
}
