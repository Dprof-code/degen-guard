'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Dialog } from 'radix-ui';

import { useMe } from '@/components/auth/use-me';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { ALERT_KINDS, buildParams, kindOf, type Values } from '@/lib/alert-forms';
import { createAlert } from '@/lib/alerts-api';
import { ALERTS_KEY } from './alerts-view';

/** Make an alert for this token. Opens from the right as a drawer. */
export function CreateAlertDrawer({ mint }: { mint: string }) {
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState(ALERT_KINDS[0]?.type ?? 'PRICE_ABOVE');
  const [values, setValues] = useState<Values>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const queryClient = useQueryClient();
  const kind = kindOf(type);

  const create = useMutation({
    mutationFn: createAlert,
    onSuccess: async () => {
      setSaved(true);
      setValues({});
      await queryClient.invalidateQueries({ queryKey: ALERTS_KEY });
    },
  });

  if (!me) return null;

  const submit = () => {
    if (!kind) return;
    const built = buildParams(kind, values);
    if (!built.ok) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    create.mutate({ mint, type, params: built.params });
  };

  const fields = kind?.fields ?? [];
  const basic = fields.filter((f) => !f.advanced);
  const advanced = fields.filter((f) => f.advanced);

  const renderField = (field: (typeof fields)[number]) => {
    const id = `alert-${field.key}`;
    const error = errors[field.key];
    return (
      <div key={field.key} className="space-y-1">
        <label htmlFor={id} className="block font-semibold">
          {field.label}
          {field.optional && <span className="text-muted font-normal"> (optional)</span>}
        </label>
        {field.hint && <p className="text-muted text-sm">{field.hint}</p>}
        {field.kind === 'choice' ? (
          <select
            id={id}
            className="border-line bg-surface min-h-11 w-full rounded-lg border px-3 text-base"
            value={values[field.key] ?? field.choices?.[0]?.value ?? ''}
            onChange={(event) => {
              setValues({ ...values, [field.key]: event.target.value });
            }}
          >
            {field.choices?.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        ) : (
          <Input
            id={id}
            inputMode="decimal"
            value={values[field.key] ?? ''}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(event) => {
              setValues({ ...values, [field.key]: event.target.value });
            }}
          />
        )}
        {error && (
          <p id={`${id}-error`} role="alert" className="text-critical-fg text-sm font-semibold">
            {error}
          </p>
        )}
      </div>
    );
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setSaved(false);
          setErrors({});
          create.reset();
        }
      }}
    >
      <Dialog.Trigger asChild>
        <Button variant="quiet" className="mt-4">
          Create an alert
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40" />
        <Dialog.Content className="bg-surface fixed inset-y-0 right-0 flex w-full max-w-md flex-col overflow-y-auto p-5 shadow-xl">
          <Dialog.Title className="font-display text-2xl font-bold">Create an alert</Dialog.Title>
          <Dialog.Description className="text-muted mt-1">
            We check this token about every few minutes and tell you here when your condition is
            met. This is a heads-up, not advice.
          </Dialog.Description>

          <div className="mt-5 space-y-5">
            <fieldset className="space-y-2">
              <legend className="font-semibold">What should we watch for?</legend>
              {ALERT_KINDS.map((option) => (
                <label
                  key={option.type}
                  className={`flex min-h-11 cursor-pointer gap-3 rounded-lg border p-3 ${type === option.type ? 'border-accent' : 'border-line'}`}
                >
                  <input
                    type="radio"
                    name="alert-type"
                    className="mt-1"
                    checked={type === option.type}
                    onChange={() => {
                      setType(option.type);
                      setValues({});
                      setErrors({});
                      setSaved(false);
                    }}
                  />
                  <span>
                    <span className="block font-semibold">{option.label}</span>
                    <span className="text-muted block text-sm">{option.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            {basic.map(renderField)}
            {advanced.length > 0 && (
              <details className="border-line rounded-lg border p-3">
                <summary className="cursor-pointer font-semibold">Extra conditions</summary>
                <div className="mt-3 space-y-4">{advanced.map(renderField)}</div>
              </details>
            )}

            {create.error && (
              <p role="alert" className="text-critical-fg font-semibold">
                {create.error instanceof ApiError
                  ? create.error.message
                  : 'Could not save the alert.'}
              </p>
            )}
            {saved && (
              <p role="status" className="font-semibold">
                Alert saved.{' '}
                <Link href="/alerts" className="text-accent underline">
                  See your alerts
                </Link>
              </p>
            )}
          </div>

          <div className="mt-6 flex gap-3">
            <Button onClick={submit} disabled={create.isPending}>
              {create.isPending ? 'Saving…' : 'Save alert'}
            </Button>
            <Dialog.Close asChild>
              <Button variant="quiet">Close</Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
