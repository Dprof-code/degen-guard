'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { useMe } from '@/components/auth/use-me';
import { formatPercent, formatUsd, shortAddress } from '@/lib/format';
import { getPositions, type PositionView } from '@/lib/positions-api';
import { AddPositionDrawer } from './add-position-drawer';

export const POSITIONS_KEY = ['positions'] as const;

export const nameOf = (p: { symbol: string | null; mint: string }) =>
  p.symbol ? `$${p.symbol}` : shortAddress(p.mint);

/** Profit or loss in words, or the reason there is none. */
export function PnlText({ position }: { position: PositionView }) {
  if (position.entryPriceUsd === null)
    return <span className="text-muted">Entry price unknown</span>;
  if (position.pnl === null) return <span className="text-muted">Price not available yet</span>;
  const loss = position.pnl.pct < 0;
  return (
    <span className={loss ? 'text-critical-fg' : undefined}>
      {formatUsd(position.pnl.usd)} ({formatPercent(position.pnl.pct)})
    </span>
  );
}

export function PositionsView() {
  const { data: me, isPending } = useMe();
  const router = useRouter();
  useEffect(() => {
    if (!isPending && me === null) router.replace('/login?next=/positions');
  }, [isPending, me, router]);
  const positions = useQuery({ queryKey: POSITIONS_KEY, queryFn: getPositions, enabled: !!me });

  if (isPending || me === null) return <p className="text-muted mt-6">Loading your positions…</p>;
  if (positions.isPending) return <p className="text-muted mt-6">Loading your positions…</p>;
  if (positions.isError) {
    return (
      <p role="alert" className="text-critical-fg mt-6">
        We could not load your positions. Try again.
      </p>
    );
  }
  const rows = positions.data;

  return (
    <div className="mt-4 space-y-4">
      <AddPositionDrawer />
      {rows.length === 0 ? (
        <p className="text-muted">
          You have no positions yet. Add what you hold to see its value and how easily it could be
          sold.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Your positions</caption>
            <thead className="text-muted">
              <tr>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Token
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Amount
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Value
                </th>
                <th scope="col" className="py-2 font-medium">
                  Profit or loss
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="border-line border-t">
                  <td className="py-3 pr-3">
                    <Link href={`/positions/${p.id}`} className="text-accent underline">
                      {nameOf(p)}
                    </Link>
                  </td>
                  <td className="py-3 pr-3 tabular-nums">{p.quantity}</td>
                  <td className="py-3 pr-3 tabular-nums">{formatUsd(p.valueUsd)}</td>
                  <td className="py-3 tabular-nums">
                    <PnlText position={p} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
