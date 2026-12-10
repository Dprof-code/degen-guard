'use client';

import type { AnalysisResponse } from '@degenguard/validation';
import { useState } from 'react';

import { AsOf } from '@/components/as-of';
import { Term } from '@/components/term';
import { Icon } from '@/components/ui/icon';
import { formatAge, formatPercent, formatUsd, shortAddress } from '@/lib/format';
import { FreshnessBadge } from './freshness';
import { MetricCard } from './metric-card';
import { TokenAvatar } from './token-avatar';

/** Identity row: who this token is, where it trades and how fresh the read is. */
export function TokenHeader({ analysis }: { analysis: AnalysisResponse }) {
  const { token, primaryPool } = analysis;
  const [copied, setCopied] = useState(false);

  return (
    <div className="flex items-start gap-4">
      <TokenAvatar
        mint={token.mint}
        symbol={token.symbol}
        imageUrl={token.imageUrl}
        className="size-14 text-lg"
      />
      <div className="min-w-0">
        {/* Names come from whoever created the token, so they can be anything. */}
        <h1 className="font-display text-2xl font-bold break-words sm:text-3xl">
          {token.symbol ?? 'Unnamed token'}
          {token.name && token.name !== token.symbol && (
            <span className="text-muted ml-2 text-lg font-normal">{token.name}</span>
          )}
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
          <button
            type="button"
            title={token.mint}
            className="border-line-strong bg-raised hover:border-accent inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono"
            onClick={() => {
              void navigator.clipboard.writeText(token.mint).then(() => {
                setCopied(true);
              });
            }}
          >
            {shortAddress(token.mint)}
            <Icon name={copied ? 'check' : 'copy'} />
            <span className="sr-only">{copied ? 'Address copied' : 'Copy full address'}</span>
          </button>
          <span className="border-line-strong text-muted inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5">
            <span aria-hidden className="size-1.5 rounded-full bg-[#9945ff]" />
            Solana
          </span>
          <a
            href={`https://solscan.io/token/${token.mint}`}
            target="_blank"
            rel="noreferrer"
            className="text-accent inline-flex items-center gap-1"
          >
            Solscan <Icon name="external" />
          </a>
        </div>
        <p className="text-muted mt-2 text-sm">
          Main pool on {primaryPool.dex ?? 'an unknown exchange'}, paired with {primaryPool.quote}.
        </p>
      </div>
    </div>
  );
}

/** The market figures and the freshness line, in one strip under the identity. */
export function MarketStrip({ analysis }: { analysis: AnalysisResponse }) {
  const { market } = analysis;
  const change = market.priceChange.h24;
  return (
    <div className="mt-5">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <MetricCard
          label="Price"
          value={market.priceUsd === null ? null : formatUsd(market.priceUsd)}
        />
        <MetricCard
          label="24 h change"
          value={change === null ? null : `${change > 0 ? '+' : ''}${formatPercent(change)}`}
          tone={change === null || change === 0 ? undefined : change > 0 ? 'good' : 'bad'}
          note={change === null ? undefined : change > 0 ? 'Up' : change < 0 ? 'Down' : undefined}
        />
        <MetricCard
          label={<Term id="liquidity" />}
          value={market.liquidityUsd === null ? null : formatUsd(market.liquidityUsd)}
        />
        <MetricCard
          label="24 h volume"
          value={market.volume24hUsd === null ? null : formatUsd(market.volume24hUsd)}
        />
        <MetricCard
          label="Fully diluted value"
          value={market.fdvUsd === null ? null : formatUsd(market.fdvUsd)}
        />
        <MetricCard
          label={<Term id="pool">Pool age</Term>}
          value={market.poolAgeHours === null ? null : formatAge(market.poolAgeHours)}
        />
      </dl>
      <div className="text-muted mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <FreshnessBadge analysis={analysis} />
        <AsOf at={analysis.asOf} />
      </div>
    </div>
  );
}
