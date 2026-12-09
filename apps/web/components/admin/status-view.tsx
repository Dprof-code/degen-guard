'use client';

import type { AdminStatusResponse, DeadLetter } from '@degenguard/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { Button } from '@/components/ui/button';
import {
  discardDeadLetter,
  getAdminStatus,
  getDeadLetters,
  retryDeadLetter,
} from '@/lib/admin-api';
import { relativeTime } from '@/lib/format';

/** The page asks again this often, so what it shows is never more than this old. */
const POLL_MS = 15_000;
const STATUS_KEY = ['admin', 'status'] as const;
const LETTERS_KEY = ['admin', 'dead-letters'] as const;

/** Seconds as "1.5 s", or "No data" when nothing was measured. A missing figure is not zero. */
export const seconds = (value: number | null) =>
  value === null ? 'No data' : `${value.toFixed(1)} s`;

const TIERS = [
  ['t1', 'Tier 1'],
  ['t2', 'Tier 2'],
  ['t3', 'Tier 3'],
] as const;
const STAGES = [
  ['source', 'Source to detection'],
  ['processing', 'Detection to alert'],
  ['delivery', 'Alert to Telegram'],
] as const;

export function CreditsMeter({ used, budget }: { used: number; budget: number }) {
  const share = budget === 0 ? 0 : Math.min(100, Math.round((used / budget) * 100));
  return (
    <div>
      <p>
        <span className="text-2xl font-bold tabular-nums">
          {Math.round(used).toLocaleString('en-US')}
        </span>{' '}
        of {budget.toLocaleString('en-US')} credits used today ({String(share)}%)
      </p>
      <div className="bg-line mt-2 h-2 max-w-md rounded-sm" role="presentation">
        <div className="bg-ink h-2 rounded-sm" style={{ width: `${String(share)}%` }} />
      </div>
    </div>
  );
}

export function LatencyTable({ latency }: { latency: AdminStatusResponse['latency'] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Alert latency</caption>
        <thead className="text-muted">
          <tr>
            <th scope="col" className="py-2 pr-3 font-medium">
              Stage
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              Last hour p50 / p95
            </th>
            <th scope="col" className="py-2 font-medium">
              Last 24 hours p50 / p95
            </th>
          </tr>
        </thead>
        <tbody>
          {STAGES.map(([key, label]) => (
            <tr key={key} className="border-line border-t">
              <th scope="row" className="py-2 pr-3 text-left font-normal">
                {label}
              </th>
              {(['h1', 'h24'] as const).map((window) => {
                const p = latency[window][key];
                return (
                  <td key={window} className="py-2 pr-3 tabular-nums">
                    {seconds(p.p50)} / {seconds(p.p95)}{' '}
                    <span className="text-muted">({String(p.samples)} alerts)</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeadLetters() {
  const queryClient = useQueryClient();
  const letters = useQuery({
    queryKey: LETTERS_KEY,
    queryFn: getDeadLetters,
    refetchInterval: POLL_MS,
  });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: LETTERS_KEY });
    await queryClient.invalidateQueries({ queryKey: STATUS_KEY });
  };
  const retry = useMutation({ mutationFn: retryDeadLetter, onSuccess: refresh });
  const discard = useMutation({ mutationFn: discardDeadLetter, onSuccess: refresh });

  if (letters.isPending) return <p className="text-muted">Loading failed jobs…</p>;
  if (letters.isError)
    return (
      <p role="alert" className="text-critical-fg">
        Could not load failed jobs.
      </p>
    );
  if (letters.data.length === 0) return <p className="text-muted">No failed jobs.</p>;
  return (
    <ul className="space-y-3">
      {letters.data.map((letter: DeadLetter) => (
        <li key={letter.id} className="border-line rounded-lg border p-3">
          <p className="font-semibold">
            {letter.queue}: {letter.name}
          </p>
          <p className="text-muted text-sm">
            {letter.failedReason} After {String(letter.attemptsMade)} attempts.
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              variant="quiet"
              disabled={retry.isPending}
              onClick={() => {
                retry.mutate(letter.id);
              }}
            >
              Retry
            </Button>
            <Button
              variant="quiet"
              disabled={discard.isPending}
              onClick={() => {
                discard.mutate(letter.id);
              }}
            >
              Discard
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function StatusView() {
  const status = useQuery({
    queryKey: STATUS_KEY,
    queryFn: getAdminStatus,
    refetchInterval: POLL_MS,
  });
  if (status.isPending) return <p className="text-muted mt-6">Loading status…</p>;
  if (status.isError) {
    return (
      <p role="alert" className="text-critical-fg mt-6">
        Could not load the status. Try again shortly.
      </p>
    );
  }
  const s = status.data;
  const now = Date.parse(s.generatedAt);
  return (
    <div className="mt-6 space-y-8">
      <p className="text-muted text-sm">
        Updated {relativeTime(s.generatedAt, Date.now())}. Refreshes every {String(POLL_MS / 1000)}{' '}
        seconds.
      </p>

      <section aria-labelledby="credits-h" className="space-y-2">
        <h2 id="credits-h" className="font-display text-xl font-bold">
          CoinGecko credits
        </h2>
        <CreditsMeter used={s.credits.usedToday} budget={s.credits.dailyBudget} />
        <p>
          Spending mode: <strong>{s.governorMode}</strong>. Data mode: <strong>{s.dataMode}</strong>
          .
        </p>
      </section>

      <section aria-labelledby="providers-h" className="space-y-2">
        <h2 id="providers-h" className="font-display text-xl font-bold">
          Providers today
        </h2>
        {s.providers.length === 0 ? (
          <p className="text-muted">No calls recorded yet today.</p>
        ) : (
          <ul className="space-y-1">
            {s.providers.map((p) => (
              <li key={p.provider}>
                <strong>{p.provider}</strong>: {String(p.calls)} calls, {String(p.errors)} errors,{' '}
                {String(p.rateLimited)} rate limited
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="refresh-h" className="space-y-2">
        <h2 id="refresh-h" className="font-display text-xl font-bold">
          Last refresh by tier
        </h2>
        <ul className="space-y-1">
          {TIERS.map(([key, label]) => (
            <li key={key}>
              {label}:{' '}
              {s.lastRefresh[key] === null ? 'No data yet' : relativeTime(s.lastRefresh[key], now)}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="queues-h" className="space-y-2">
        <h2 id="queues-h" className="font-display text-xl font-bold">
          Queues
        </h2>
        <ul className="space-y-1">
          {s.queues.map((q) => (
            <li key={q.name}>
              <strong>{q.name}</strong>: {String(q.waiting)} waiting, {String(q.active)} running,{' '}
              {String(q.delayed)} delayed, {String(q.failed)} failed
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="latency-h" className="space-y-2">
        <h2 id="latency-h" className="font-display text-xl font-bold">
          Alert speed
        </h2>
        <LatencyTable latency={s.latency} />
      </section>

      <section aria-labelledby="dead-h" className="space-y-2">
        <h2 id="dead-h" className="font-display text-xl font-bold">
          Failed jobs ({String(s.deadLetterCount)})
        </h2>
        <DeadLetters />
      </section>
    </div>
  );
}
