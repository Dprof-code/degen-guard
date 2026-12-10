'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { InsightCard } from '@/components/ai/insight-card';
import { CreateAlertDrawer } from '@/components/alerts/create-alert-drawer';
import { DataCredit } from '@/components/data-credit';
import { ScoreCard } from '@/components/score-card';
import { SimulationBanner } from '@/components/simulation-banner';
import { Icon } from '@/components/ui/icon';
import { Panel, PanelHeader } from '@/components/ui/panel';
import { ErrorState, Skeleton } from '@/components/ui/states';
import { WatchButton } from '@/components/watch/watch-button';
import { analyzeToken, getExitability, isPending } from '@/lib/api';
import { ERROR_COPY } from '@/lib/errors';
import { rememberToken } from '@/lib/recent';
import { waitForAnalysis } from '@/lib/wait';
import { DataDetails } from './data-details';
import { ExitEstimate, ExitSizePicker } from './exit-panel';
import { CriticalBanner, RiskFlags } from './risk-flags';
import { SetupPanel } from './setup-panel';
import { MarketStrip, TokenHeader } from './token-header';

const DEFAULT_SIZE = '500';

function Loading() {
  return (
    <div role="status" className="space-y-4 pt-4">
      <p className="text-lg">
        Collecting data from CoinGecko, the Solana network and Jupiter. This usually takes a few
        seconds.
      </p>
      <div aria-hidden className="space-y-4">
        <Skeleton className="h-16 max-w-md" />
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-72" />
          ))}
        </div>
      </div>
    </div>
  );
}

function MonitoringPanel({ mint }: { mint: string }) {
  return (
    <Panel aria-labelledby="monitor" className="pb-4">
      <PanelHeader id="monitor" title="Keep an eye on it" />
      <div className="mt-3 flex flex-col items-stretch gap-2 px-4 sm:px-5">
        <WatchButton mint={mint} />
        <CreateAlertDrawer mint={mint} />
        <Link
          href="/positions"
          className="text-accent inline-flex items-center gap-1 pt-1 text-sm font-semibold"
        >
          <Icon name="layers" /> Add it as a position
        </Link>
        <Link
          href="/settings"
          className="text-accent inline-flex items-center gap-1 text-sm font-semibold"
        >
          <Icon name="bell" /> Get alerts in Telegram
        </Link>
        <Link
          href={`/t/${mint}/ask`}
          className="text-accent inline-flex items-center gap-1 text-sm font-semibold"
        >
          <Icon name="info" /> Ask a question about this token
        </Link>
      </div>
    </Panel>
  );
}

export function TokenAnalysis({ mint }: { mint: string }) {
  const [size, setSize] = useState(DEFAULT_SIZE);

  const analysis = useQuery({
    queryKey: ['analysis', mint],
    queryFn: () => waitForAnalysis(mint, analyzeToken),
    staleTime: Infinity,
  });

  const sized = useQuery({
    queryKey: ['exitability', mint, size],
    queryFn: () => getExitability(mint, size),
    enabled: size !== DEFAULT_SIZE && analysis.isSuccess,
    staleTime: 60_000,
    refetchInterval: (query) => (query.state.data && isPending(query.state.data) ? 3000 : false),
  });

  const symbol = analysis.data?.token.symbol ?? null;
  const loaded = analysis.isSuccess;
  useEffect(() => {
    if (loaded) rememberToken({ mint, symbol }, new Date());
  }, [loaded, mint, symbol]);

  if (analysis.isPending) return <Loading />;
  if (analysis.isError) {
    return (
      <ErrorState
        title="This token could not be checked"
        onRetry={() => void analysis.refetch()}
        className="mt-6"
      >
        {analysis.error.message}
      </ErrorState>
    );
  }

  const data = analysis.data;
  const chosen =
    size === DEFAULT_SIZE
      ? { exitability: data.scores.exitability, exit: data.exit }
      : sized.data && !isPending(sized.data)
        ? sized.data
        : null;

  return (
    <div className="space-y-5">
      {data.isSimulated && (
        <div className="-mx-[var(--page-px)]">
          <SimulationBanner />
        </div>
      )}
      <TokenHeader analysis={data} />
      <MarketStrip analysis={data} />
      <DataCredit />
      <CriticalBanner flags={data.flags} />

      <div className="grid gap-4 lg:grid-cols-3">
        <ScoreCard score={data.scores.entry} />
        <ScoreCard score={data.scores.safety} />
        {chosen ? (
          <ScoreCard score={chosen.exitability}>
            <ExitEstimate exit={chosen.exit} />
            <ExitSizePicker size={size} onChange={setSize} />
          </ScoreCard>
        ) : (
          <Panel aria-labelledby="exit-pending" className="p-4 sm:p-5">
            <h2 id="exit-pending" className="text-xl font-bold">
              Exitability
            </h2>
            <p role={sized.isError ? 'alert' : 'status'} className="mt-2">
              {sized.isError ? ERROR_COPY.ERR_PROVIDER_UNAVAILABLE : 'Checking that amount…'}
            </p>
            <ExitSizePicker size={size} onChange={setSize} />
          </Panel>
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <RiskFlags flags={data.flags} missing={data.missing} />
          <SetupPanel thesis={data.thesis} />
        </div>
        <div className="space-y-4">
          <MonitoringPanel mint={mint} />
          <InsightCard subject="token" id={mint} />
          <DataDetails analysis={data} />
        </div>
      </div>

      <div>
        <button
          type="button"
          disabled={analysis.isFetching}
          onClick={() => void analysis.refetch()}
          className="border-line-strong bg-surface hover:border-accent inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 font-semibold disabled:opacity-60"
        >
          {analysis.isFetching ? 'Checking…' : 'Check again'}
        </button>
      </div>
    </div>
  );
}
