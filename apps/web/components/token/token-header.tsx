'use client';

import type { AnalysisResponse } from '@degenguard/validation';
import { useState, type ReactNode } from 'react';

import { Term } from '@/components/term';
import { formatPercent, formatUsd, shortAddress } from '@/lib/format';

function Stat({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted text-sm">{label}</dt>
      <dd className="font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

const age = (hours: number | null) => {
  if (hours === null) return '—';
  return hours < 48 ? `${String(hours)} h` : `${String(Math.floor(hours / 24))} days`;
};

export function TokenHeader({ analysis }: { analysis: AnalysisResponse }) {
  const { token, market, primaryPool } = analysis;
  const [copied, setCopied] = useState(false);
  const change = market.priceChange.h24;

  return (
    <header className="mt-4">
      {/* Names come from whoever created the token, so they can be anything. */}
      <h1 className="text-3xl font-bold break-words">{token.symbol ?? 'Unnamed token'}</h1>
      <p className="text-muted break-words">{token.name}</p>
      <button
        type="button"
        className="text-accent mt-1 text-sm underline"
        onClick={() => {
          void navigator.clipboard.writeText(token.mint).then(() => {
            setCopied(true);
          });
        }}
      >
        {copied ? 'Address copied' : `Copy address ${shortAddress(token.mint)}`}
      </button>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
        <Stat label="Price">{formatUsd(market.priceUsd)}</Stat>
        <Stat label="24 h change">
          {change !== null && change > 0 ? '+' : ''}
          {formatPercent(change)}
        </Stat>
        <Stat label={<Term id="liquidity" />}>{formatUsd(market.liquidityUsd)}</Stat>
        <Stat label="24 h volume">{formatUsd(market.volume24hUsd)}</Stat>
        <Stat label={<Term id="pool">Pool age</Term>}>{age(market.poolAgeHours)}</Stat>
      </dl>
      <p className="text-muted mt-2 text-sm">
        Main pool on {primaryPool.dex ?? 'an unknown exchange'}, paired with {primaryPool.quote}.
      </p>
    </header>
  );
}
