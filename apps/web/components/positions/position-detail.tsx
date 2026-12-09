'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type SyntheticEvent } from 'react';

import { AsOf } from '@/components/as-of';
import { useMe } from '@/components/auth/use-me';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { describeAlert } from '@/lib/alert-forms';
import { createAlert, getAlerts } from '@/lib/alerts-api';
import { ApiError } from '@/lib/api';
import { formatPercent, formatUsd } from '@/lib/format';
import {
  changePosition,
  cleanNumber,
  closePosition,
  getPosition,
  type PositionDetail,
} from '@/lib/positions-api';
import { nameOf, PnlText, POSITIONS_KEY } from './positions-view';

const problemText = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Something went wrong. Try again.';

function PositionHeader({ position }: { position: PositionDetail }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const close = useMutation({
    mutationFn: () => closePosition(position.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: POSITIONS_KEY });
      router.push('/positions');
    },
  });
  return (
    <header>
      <h1 className="font-display text-3xl font-bold break-words">{nameOf(position)}</h1>
      <p className="text-muted mt-1">
        You hold {position.quantity}
        {position.note ? ` · ${position.note}` : ''}
      </p>
      <p className="mt-1">
        <Link href={`/t/${position.mint}`} className="text-accent underline">
          Open the full analysis
        </Link>
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {confirming ? (
          <>
            <span>Stop tracking this position? Its target and stop alerts are removed.</span>
            <Button
              disabled={close.isPending}
              onClick={() => {
                close.mutate();
              }}
            >
              Yes, stop tracking
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                setConfirming(false);
              }}
            >
              Keep it
            </Button>
          </>
        ) : (
          <Button
            variant="quiet"
            onClick={() => {
              setConfirming(true);
            }}
          >
            Stop tracking
          </Button>
        )}
        {close.isError && (
          <span role="alert" className="text-critical-fg text-sm">
            {problemText(close.error)}
          </span>
        )}
      </div>
    </header>
  );
}

function PnLCard({ position }: { position: PositionDetail }) {
  const queryClient = useQueryClient();
  const [entry, setEntry] = useState('');
  const [bad, setBad] = useState(false);
  const save = useMutation({
    mutationFn: (price: string | null) => changePosition(position.id, { entryPriceUsd: price }),
    onSuccess: async () => {
      setEntry('');
      await queryClient.invalidateQueries({ queryKey: ['position', position.id] });
      await queryClient.invalidateQueries({ queryKey: POSITIONS_KEY });
    },
  });
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const price = cleanNumber(entry);
    setBad(price === null);
    if (price !== null) save.mutate(price);
  };

  return (
    <section aria-labelledby="value-title" className="border-line rounded-lg border p-4">
      <h2 id="value-title" className="font-display text-lg font-bold">
        Value and profit or loss
      </h2>
      <dl className="mt-2 grid grid-cols-2 gap-3">
        <div>
          <dt className="text-muted text-sm">Price now</dt>
          <dd className="tabular-nums">{formatUsd(position.priceUsd)}</dd>
        </div>
        <div>
          <dt className="text-muted text-sm">Value</dt>
          <dd className="tabular-nums">{formatUsd(position.valueUsd)}</dd>
        </div>
        <div>
          <dt className="text-muted text-sm">Price you paid</dt>
          <dd className="tabular-nums">{formatUsd(position.entryPriceUsd)}</dd>
        </div>
        <div>
          <dt className="text-muted text-sm">Profit or loss</dt>
          <dd className="tabular-nums">
            <PnlText position={position} />
          </dd>
        </div>
      </dl>
      {position.priceObservedAt && (
        <p className="mt-2">
          <AsOf at={position.priceObservedAt} />
        </p>
      )}
      {position.priceUsd === null && (
        <p className="text-muted mt-2 text-sm">
          We have no price for this token yet, so value and profit are not shown.
        </p>
      )}
      <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-2" noValidate>
        <label className="block">
          <span className="text-sm font-medium">
            {position.entryPriceUsd === null
              ? 'Add the price you paid (USD)'
              : 'Change the price you paid (USD)'}
          </span>
          <Input
            inputMode="decimal"
            value={entry}
            aria-invalid={bad}
            onChange={(e) => {
              setEntry(e.target.value);
            }}
          />
        </label>
        <Button type="submit" disabled={save.isPending}>
          Save price
        </Button>
        {position.entryPriceUsd !== null && (
          <Button
            variant="quiet"
            disabled={save.isPending}
            onClick={() => {
              save.mutate(null);
            }}
          >
            Remove it
          </Button>
        )}
      </form>
      {bad && (
        <p role="alert" className="text-critical-fg mt-1 text-sm">
          Enter a price above zero.
        </p>
      )}
      {save.isError && (
        <p role="alert" className="text-critical-fg mt-1 text-sm">
          {problemText(save.error)}
        </p>
      )}
    </section>
  );
}

function ExitAtSizeCard({ position }: { position: PositionDetail }) {
  const { exit, exitability } = position;
  return (
    <section aria-labelledby="exit-title" className="border-line rounded-lg border p-4">
      <h2 id="exit-title" className="font-display text-lg font-bold">
        Selling your whole position
      </h2>
      {position.exitSizeUsd === null || exit === null ? (
        <p className="text-muted mt-2">
          {position.exitSizeUsd === null
            ? 'We need a price for this token to size a sell estimate for your amount.'
            : 'We are still working out a sell estimate for your amount. Check back in a minute.'}
        </p>
      ) : (
        <>
          <p className="mt-2">
            Selling about {formatUsd(exit.sizeUsd)} would lose around{' '}
            {formatPercent(exit.estimatedLossPct, 2)} and return about{' '}
            {formatUsd(exit.estimatedReceiveUsd)}.
          </p>
          <p className="text-muted mt-1 text-sm">
            An estimate, not a promise: real trades can differ.
          </p>
          <p className="mt-1">
            <AsOf at={exit.observedAt} />
          </p>
        </>
      )}
      {exitability && (
        <p className="mt-2">
          Exitability for this amount:{' '}
          <strong>
            {exitability.value === null ? 'not enough data' : `${String(exitability.value)} / 100`}
          </strong>{' '}
          ({exitability.label})
        </p>
      )}
    </section>
  );
}

function AlertShortcut({
  position,
  type,
  title,
  hint,
}: {
  position: PositionDetail;
  type: 'TARGET_HIT' | 'STOP_HIT';
  title: string;
  hint: string;
}) {
  const queryClient = useQueryClient();
  const [price, setPrice] = useState('');
  const [bad, setBad] = useState(false);
  const make = useMutation({
    mutationFn: (priceUsd: string) =>
      createAlert({ mint: position.mint, type, params: { priceUsd }, positionId: position.id }),
    onSuccess: async () => {
      setPrice('');
      await queryClient.invalidateQueries({ queryKey: ['position-alerts', position.id] });
    },
  });
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const value = cleanNumber(price);
    setBad(value === null);
    if (value !== null) make.mutate(value);
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2" noValidate>
      <label className="block">
        <span className="text-sm font-medium">{title}</span>
        <Input
          inputMode="decimal"
          value={price}
          placeholder={hint}
          aria-invalid={bad}
          onChange={(e) => {
            setPrice(e.target.value);
          }}
        />
      </label>
      <Button type="submit" disabled={make.isPending}>
        Add alert
      </Button>
      {bad && (
        <span role="alert" className="text-critical-fg w-full text-sm">
          Enter a price above zero.
        </span>
      )}
      {make.isError && (
        <span role="alert" className="text-critical-fg w-full text-sm">
          {problemText(make.error)}
        </span>
      )}
    </form>
  );
}

function PositionAlerts({ position }: { position: PositionDetail }) {
  const alerts = useQuery({
    queryKey: ['position-alerts', position.id],
    queryFn: () => getAlerts(position.mint),
  });
  const linked = (alerts.data ?? []).filter((a) => a.positionId === position.id);
  return (
    <section aria-labelledby="alerts-title" className="border-line rounded-lg border p-4">
      <h2 id="alerts-title" className="font-display text-lg font-bold">
        Alerts for this position
      </h2>
      {linked.length === 0 ? (
        <p className="text-muted mt-2">No target or stop alerts yet.</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {linked.map((a) => (
            <li key={a.id}>{describeAlert(a.type, a.params)}</li>
          ))}
        </ul>
      )}
      <div className="mt-3 space-y-3">
        <AlertShortcut
          position={position}
          type="TARGET_HIT"
          title="Tell me when the price reaches (USD)"
          hint={position.entryPriceUsd ?? ''}
        />
        <AlertShortcut
          position={position}
          type="STOP_HIT"
          title="Tell me when the price falls to (USD)"
          hint={position.entryPriceUsd ?? ''}
        />
      </div>
      <p className="mt-3">
        <Link href="/alerts" className="text-accent underline">
          See all your alerts
        </Link>
      </p>
    </section>
  );
}

export function PositionDetailView({ id }: { id: string }) {
  const { data: me, isPending } = useMe();
  const router = useRouter();
  useEffect(() => {
    if (!isPending && me === null) router.replace(`/login?next=/positions/${id}`);
  }, [isPending, me, router, id]);
  const query = useQuery({
    queryKey: ['position', id],
    queryFn: () => getPosition(id),
    enabled: !!me,
    refetchInterval: 30_000,
  });

  if (isPending || me === null || query.isPending) {
    return <p className="text-muted">Loading your position…</p>;
  }
  if (query.isError) {
    return (
      <p role="alert">
        We could not find this position.{' '}
        <Link href="/positions" className="text-accent underline">
          Back to your positions
        </Link>
      </p>
    );
  }
  const position = query.data;
  return (
    <div className="space-y-4">
      <PositionHeader position={position} />
      <PnLCard position={position} />
      <ExitAtSizeCard position={position} />
      <PositionAlerts position={position} />
    </div>
  );
}
