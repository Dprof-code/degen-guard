'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type SyntheticEvent } from 'react';

import { TelegramAlertsPanel } from '@/components/auth/telegram-alerts-panel';
import { ME_KEY, useMe } from '@/components/auth/use-me';
import { PasteAddressBox } from '@/components/paste-address-box';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { saveSettings } from '@/lib/auth-api';

export const SIZE_CHOICES = [100, 500, 1000, 5000] as const;
export const SIZE_MIN = 10;
export const SIZE_MAX = 1_000_000;

export const validSize = (value: string) => {
  const n = Number(value);
  return value.trim() !== '' && Number.isFinite(n) && n >= SIZE_MIN && n <= SIZE_MAX;
};

function Step({
  title,
  done,
  children,
}: {
  title: string;
  done: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="border-line space-y-3 rounded-xl border p-4">
      <h2 className="font-display text-xl font-bold">
        {title}
        {done && <span className="text-safe ml-2 text-base font-semibold">Done</span>}
      </h2>
      {children}
    </li>
  );
}

export function DefaultSizeStep({ current }: { current: string }) {
  const queryClient = useQueryClient();
  const [size, setSize] = useState(String(Number(current)));
  const save = useMutation({
    mutationFn: () => saveSettings({ defaultExitSizeUsd: Number(size) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ME_KEY }),
  });
  const ok = validSize(size);
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (ok) save.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-muted max-w-prose">
        How much would you want to sell in one go? We use it to judge whether you could get out of a
        token without losing much on the way. You can change it any time in settings.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Common amounts">
        {SIZE_CHOICES.map((choice) => (
          <Button
            key={choice}
            variant="quiet"
            aria-pressed={size === String(choice)}
            onClick={() => {
              setSize(String(choice));
            }}
          >
            ${choice.toLocaleString('en-US')}
          </Button>
        ))}
      </div>
      <div>
        <label htmlFor="onboarding-size" className="font-semibold">
          Or enter an amount in US dollars
        </label>
        <Input
          id="onboarding-size"
          inputMode="decimal"
          value={size}
          onChange={(event) => {
            setSize(event.target.value);
          }}
          aria-invalid={!ok}
          className="mt-1 max-w-40"
        />
        {!ok && (
          <p role="alert" className="text-critical-fg text-sm font-semibold">
            Enter $10 to $1,000,000.
          </p>
        )}
      </div>
      <Button type="submit" disabled={!ok || save.isPending}>
        {save.isPending ? 'Saving…' : 'Save amount'}
      </Button>
      {save.isSuccess && (
        <p role="status">Saved. We will use ${Number(size).toLocaleString('en-US')}.</p>
      )}
      {save.isError && (
        <p role="alert" className="text-critical-fg font-semibold">
          {save.error instanceof ApiError ? save.error.message : 'Could not save. Try again.'}
        </p>
      )}
    </form>
  );
}

export function OnboardingView() {
  const { data: me, isPending } = useMe();
  const router = useRouter();
  useEffect(() => {
    if (!isPending && me === null) router.replace('/login?next=/onboarding');
  }, [isPending, me, router]);
  if (isPending || me === null || me === undefined) {
    return <p className="text-muted mt-6">Loading…</p>;
  }
  return (
    <div className="mt-4 space-y-4">
      <ol className="space-y-4">
        <Step title="Get warnings in Telegram" done={me.telegram.linked}>
          <TelegramAlertsPanel telegram={me.telegram} />
          <p className="text-muted text-sm">
            Optional. Without it, warnings still show on the web under Alerts.
          </p>
        </Step>
        <Step title="Choose how much you would sell" done={false}>
          <DefaultSizeStep current={me.settings.defaultExitSizeUsd} />
        </Step>
        <Step title="Check and watch your first token" done={false}>
          <p className="text-muted max-w-prose">
            Paste a token address. You will see three separate scores and can press Watch to be
            warned if it gets worse.
          </p>
          <PasteAddressBox />
        </Step>
      </ol>
      <p>
        <Link href="/discover" className="text-accent underline">
          Skip setup and browse tokens
        </Link>
      </p>
    </div>
  );
}
