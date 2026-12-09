'use client';

import type { Setting } from '@degenguard/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { changeSetting, getSettings } from '@/lib/admin-api';

const KEY = ['admin', 'settings'] as const;
export const MIN_REASON = 5;

/** What to say about the allowed values of a setting, in plain words. */
export function rangeHint(
  setting: Pick<Setting, 'valueType' | 'allowedValues' | 'min' | 'max'>,
): string {
  if (setting.valueType === 'bool') return 'true or false';
  if (setting.valueType === 'enum') return setting.allowedValues.join(', ');
  if (setting.min !== null && setting.max !== null) {
    return `${String(setting.min)} to ${String(setting.max)}`;
  }
  return '';
}

function SettingRow({ setting }: { setting: Setting }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(setting.value);
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => changeSetting(setting.key, value, reason),
    onSuccess: async () => {
      setReason('');
      await queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
  const changed = value !== setting.value;
  const ready = changed && reason.trim().length >= MIN_REASON;
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (ready) save.mutate();
  };
  const rejected = save.error instanceof ApiError && save.error.code === 'ERR_VALIDATION';

  return (
    <li className="border-line rounded-xl border p-4">
      <form onSubmit={submit} className="space-y-2">
        <h2 className="font-semibold">{setting.key}</h2>
        <p className="text-muted text-sm">
          {setting.description}. Allowed: {rangeHint(setting)}.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor={`v-${setting.key}`} className="text-sm font-semibold">
              Value
            </label>
            <Input
              id={`v-${setting.key}`}
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
              }}
              className="mt-1 w-40"
              aria-invalid={rejected}
            />
          </div>
          <div className="min-w-48 flex-1">
            <label htmlFor={`r-${setting.key}`} className="text-sm font-semibold">
              Why are you changing it?
            </label>
            <Input
              id={`r-${setting.key}`}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
              }}
              className="mt-1"
            />
          </div>
          <Button type="submit" disabled={!ready || save.isPending}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
        {rejected && (
          <p role="alert" className="text-critical-fg text-sm font-semibold">
            That value is not allowed. Use {rangeHint(setting)}.
          </p>
        )}
        {save.isError && !rejected && (
          <p role="alert" className="text-critical-fg text-sm font-semibold">
            Could not save. Try again.
          </p>
        )}
        {save.isSuccess && !changed && (
          <p role="status" className="text-sm">
            Saved and recorded in the audit log.
          </p>
        )}
      </form>
    </li>
  );
}

export function SettingsView() {
  const settings = useQuery({ queryKey: KEY, queryFn: getSettings });
  if (settings.isPending) return <p className="text-muted mt-6">Loading settings…</p>;
  if (settings.isError)
    return (
      <p role="alert" className="text-critical-fg mt-6">
        Could not load settings.
      </p>
    );
  return (
    <ul className="mt-6 space-y-4">
      {settings.data.map((setting) => (
        <SettingRow key={`${setting.key}:${setting.updatedAt}`} setting={setting} />
      ))}
    </ul>
  );
}
