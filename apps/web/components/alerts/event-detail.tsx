'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';

import { InsightCard } from '@/components/ai/insight-card';
import { AsOf } from '@/components/as-of';
import { SeverityBadge } from '@/components/severity-badge';
import { Button } from '@/components/ui/button';
import { acknowledgeEvent, getAlertEvent } from '@/lib/alerts-api';
import { evidenceRows, evidenceShift } from '@/lib/evidence';
import { shortAddress } from '@/lib/format';
import { EVENTS_KEY, EVENT_STATE_WORDS } from './alerts-view';
import { NOTIFICATIONS_KEY } from './notification-bell';

export function EventDetail({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const key = ['alert-event', id] as const;
  const event = useQuery({ queryKey: key, queryFn: () => getAlertEvent(id) });
  const ack = useMutation({
    mutationFn: () => acknowledgeEvent(id),
    onSuccess: async (updated) => {
      queryClient.setQueryData(key, updated);
      await queryClient.invalidateQueries({ queryKey: EVENTS_KEY });
      await queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
    },
  });

  if (event.isPending) return <p className="text-muted mt-6">Loading…</p>;
  if (event.isError) {
    return (
      <p role="alert" className="text-critical-fg mt-6 font-semibold">
        We could not find that alert.{' '}
        <Link href="/alerts" className="text-accent underline">
          Back to your alerts
        </Link>
      </p>
    );
  }
  const e = event.data;
  const shift = evidenceShift(e.evidence);
  const rows = evidenceRows(e.evidence);
  return (
    <article className="mt-6 space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <SeverityBadge severity={e.severity} />
          <span className="text-muted">{EVENT_STATE_WORDS[e.state]}</span>
          {e.isSimulated && (
            <span className="border-line rounded-md border px-2 font-semibold">Simulation</span>
          )}
        </div>
        <h2 className="font-display text-2xl font-bold">{e.title}</h2>
        <p className="max-w-prose text-lg">{e.plainSummary}</p>
        <p>
          <Link href={`/t/${e.mint}`} className="text-accent underline">
            Open {e.symbol ? `$${e.symbol}` : shortAddress(e.mint)}
          </Link>
        </p>
        <AsOf at={e.sourceObservedAt ?? e.detectedAt} />
      </header>

      <InsightCard subject="alert_event" id={id} auto heading="What this means" />

      {shift && (
        <section aria-labelledby="shift">
          <h3 id="shift" className="font-semibold">
            Before and after
          </h3>
          <figure className="mt-2 space-y-2">
            {(
              [
                ['Before', shift.before, shift.beforeWidth],
                ['After', shift.after, shift.afterWidth],
              ] as const
            ).map(([label, value, width]) => (
              <div key={label} className="flex items-center gap-3">
                <span className="w-16">{label}</span>
                <span
                  className="bg-accent block h-4 rounded"
                  style={{ width: `${String(width)}%` }}
                  aria-hidden
                />
                <span className="font-semibold">{value}</span>
              </div>
            ))}
            <figcaption className="text-muted text-sm">
              Bars are drawn to the same scale. The numbers are the evidence below.
            </figcaption>
          </figure>
        </section>
      )}

      <section aria-labelledby="evidence">
        <h3 id="evidence" className="font-semibold">
          What we saw
        </h3>
        {rows.length === 0 ? (
          <p className="text-muted mt-2">No details were saved with this alert.</p>
        ) : (
          <table className="mt-2 w-full max-w-lg text-left">
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-line border-b">
                  <th scope="row" className="py-2 pr-4 font-normal">
                    {row.label}
                  </th>
                  <td className="py-2 font-semibold">{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="action">
        <h3 id="action" className="font-semibold">
          What you could do
        </h3>
        <p className="mt-1 max-w-prose">{e.suggestedAction}</p>
      </section>

      <section aria-labelledby="delivery">
        <h3 id="delivery" className="font-semibold">
          Where we told you
        </h3>
        <p className="text-muted mt-1">
          Shown on the web. A record of Telegram messages will appear here once Telegram alerts are
          switched on.
        </p>
      </section>

      {e.state === 'OPEN' && (
        <Button
          disabled={ack.isPending}
          onClick={() => {
            ack.mutate();
          }}
        >
          {ack.isPending ? 'Saving…' : 'Mark as seen'}
        </Button>
      )}
      {ack.error && (
        <p role="alert" className="text-critical-fg font-semibold">
          Could not update this alert. Try again.
        </p>
      )}
    </article>
  );
}
