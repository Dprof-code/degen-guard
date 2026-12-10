import type { FeedRow } from '@degenguard/validation';
import Link from 'next/link';

import { ScoreMeter } from '@/components/score-meter';
import { TokenAvatar } from '@/components/token/token-avatar';
import { formatUsd, shortAddress } from '@/lib/format';
import type { ScoreKind } from '@/lib/score-explainer';

const show = (value: number | null) => (value === null ? '—' : String(value));

function Mini({
  name,
  kind,
  index,
  value,
  label,
}: {
  name: string;
  kind: ScoreKind;
  index: number;
  value: number | null;
  label: string | null;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-muted text-xs">{name}</dt>
      <dd className="num font-semibold">
        {show(value)}
        {value === null && <span className="sr-only"> no data</span>}
      </dd>
      <dd className="mt-1">
        <ScoreMeter kind={kind} value={value} index={index} />
      </dd>
      <dd className="text-muted mt-1 hidden truncate text-xs lg:block">
        {value === null ? 'No data' : label}
      </dd>
    </div>
  );
}

/** A compact line for a token: identity, the three scores side by side, one money figure. */
export function TokenRow({ row }: { row: FeedRow }) {
  const name = row.symbol ?? shortAddress(row.mint);
  return (
    <li>
      <Link
        href={`/t/${row.mint}`}
        className="hover:bg-raised/60 grid items-center gap-x-4 gap-y-3 px-4 py-3 transition-colors sm:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_auto]"
      >
        <div className="flex min-w-0 items-center gap-3">
          <TokenAvatar mint={row.mint} symbol={row.symbol} imageUrl={row.imageUrl} />
          <div className="min-w-0">
            <p className="truncate font-semibold">
              {row.symbol ? `$${row.symbol}` : shortAddress(row.mint)}
              {row.critical && (
                <span className="text-critical-fg ml-2 text-sm font-semibold">▲ Critical risk</span>
              )}
            </p>
            <p className="text-muted truncate font-mono text-xs">
              {row.name && row.name !== name ? `${row.name} · ` : ''}
              {shortAddress(row.mint)}
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-3">
          <Mini
            name="Entry"
            kind="entry"
            index={0}
            value={row.scores.entry}
            label={row.labels.entry}
          />
          <Mini
            name="Safety"
            kind="safety"
            index={1}
            value={row.scores.safety}
            label={row.labels.safety}
          />
          <Mini
            name="Exitability"
            kind="exitability"
            index={2}
            value={row.scores.exitability}
            label={row.labels.exitability}
          />
        </dl>
        <div className="text-muted hidden text-right text-xs sm:block">
          <p>Liquidity</p>
          <p className="num text-ink text-sm font-semibold">{formatUsd(row.liquidityUsd)}</p>
        </div>
      </Link>
    </li>
  );
}
