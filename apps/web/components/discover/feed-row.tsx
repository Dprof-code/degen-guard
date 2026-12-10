import type { FeedRow } from '@degenguard/validation';
import Link from 'next/link';

import { AsOf } from '@/components/as-of';
import { SeverityBadge } from '@/components/severity-badge';
import { ScoreMeter } from '@/components/score-meter';
import { formatAge, formatPercent, formatUsd, shortAddress } from '@/lib/format';
import type { ScoreKind } from '@/lib/score-explainer';

const show = (value: number | null) => (value === null ? '—' : String(value));

function ScoreChip({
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
    <div className="min-w-32">
      <dt className="text-muted text-sm">{name}</dt>
      <dd className="font-semibold">
        <span className="tabular-nums">{show(value)}</span>
        {label && value !== null && <span className="text-muted ml-1 font-normal">{label}</span>}
      </dd>
      <dd className="mt-1">
        <ScoreMeter kind={kind} value={value} index={index} />
      </dd>
    </div>
  );
}

/** One token in the feed or screener. A critical risk is shown in red and says so in words. */
export function FeedRowItem({ row }: { row: FeedRow }) {
  const name = row.symbol ? `$${row.symbol}` : shortAddress(row.mint);
  return (
    <li className="cell border-line bg-surface/70 hover:border-line-strong rounded-xl border p-4 transition-colors duration-300">
      {row.critical && (
        <div
          role="note"
          className="border-critical bg-critical mb-3 rounded-md border p-3 text-white"
        >
          <p className="font-semibold">Critical risk found</p>
          {row.topFlag && <p>{row.topFlag.message}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="font-display text-xl font-bold">
          <Link href={`/t/${row.mint}`} className="text-accent underline">
            {name}
          </Link>
          {row.name && row.name !== row.symbol && (
            <span className="text-muted ml-2 text-base font-normal">{row.name}</span>
          )}
        </h3>
        {row.tradeOff && (
          <p className="text-high-fg font-semibold">
            <span aria-hidden>◆ </span>
            {row.tradeOff}
          </p>
        )}
      </div>

      <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
        <ScoreChip
          name="Entry"
          kind="entry"
          index={0}
          value={row.scores.entry}
          label={row.labels.entry}
        />
        <ScoreChip
          name="Safety"
          kind="safety"
          index={1}
          value={row.scores.safety}
          label={row.labels.safety}
        />
        <ScoreChip
          name="Exitability"
          kind="exitability"
          index={2}
          value={row.scores.exitability}
          label={row.labels.exitability}
        />
      </dl>

      <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
        <div>
          <dt className="text-muted text-sm">Liquidity</dt>
          <dd className="tabular-nums">{formatUsd(row.liquidityUsd)}</dd>
        </div>
        <div>
          <dt className="text-muted text-sm">24 h volume</dt>
          <dd className="tabular-nums">{formatUsd(row.volume24hUsd)}</dd>
        </div>
        <div>
          <dt className="text-muted text-sm">Pool age</dt>
          <dd>{formatAge(row.poolAgeHours)}</dd>
        </div>
        {row.liquidityChange6hPct !== null && (
          <div>
            <dt className="text-muted text-sm">Liquidity, 6 h</dt>
            <dd className="tabular-nums">{formatPercent(row.liquidityChange6hPct)}</dd>
          </div>
        )}
      </dl>

      {row.topFlag && !row.critical && (
        <p className="mt-2 flex flex-wrap items-center gap-2">
          <SeverityBadge severity={row.topFlag.severity} />
          <span>{row.topFlag.message}</span>
        </p>
      )}
      <div className="mt-2">
        {row.asOf ? (
          <AsOf at={row.asOf} />
        ) : (
          <span className="text-muted text-sm">No data time</span>
        )}
      </div>
    </li>
  );
}
