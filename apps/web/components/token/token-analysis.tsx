'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';

import { InsightCard } from '@/components/ai/insight-card';
import { CreateAlertDrawer } from '@/components/alerts/create-alert-drawer';
import { ScoreCard } from '@/components/score-card';
import { SimulationBanner } from '@/components/simulation-banner';
import { Button } from '@/components/ui/button';
import { WatchButton } from '@/components/watch/watch-button';
import { analyzeToken, getExitability, isPending } from '@/lib/api';
import { ERROR_COPY } from '@/lib/errors';
import { waitForAnalysis } from '@/lib/wait';
import { DataDetails } from './data-details';
import { ExitEstimate, ExitSizePicker } from './exit-panel';
import { CriticalBanner, RiskFlags } from './risk-flags';
import { SetupPanel } from './setup-panel';
import { TokenHeader } from './token-header';

const DEFAULT_SIZE = '500';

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

  if (analysis.isPending) {
    return (
      <p role="status" className="mt-10 text-lg">
        Collecting data from CoinGecko, the Solana network and Jupiter. This usually takes a few
        seconds.
      </p>
    );
  }
  if (analysis.isError) {
    return (
      <div role="alert" className="mt-10 space-y-3">
        <p className="max-w-prose text-lg font-semibold">{analysis.error.message}</p>
        <Button onClick={() => void analysis.refetch()}>Try again</Button>
      </div>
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
    <>
      {data.isSimulated && <SimulationBanner />}
      <TokenHeader analysis={data} />
      <WatchButton mint={mint} />
      <CreateAlertDrawer mint={mint} />
      <CriticalBanner flags={data.flags} />
      <div className="divide-line bg-surface mt-6 divide-y rounded-xl px-4 sm:px-6">
        <ScoreCard score={data.scores.entry} />
        <ScoreCard score={data.scores.safety} />
        <div>
          {chosen ? (
            <ScoreCard score={chosen.exitability}>
              <ExitEstimate exit={chosen.exit} />
              <ExitSizePicker size={size} onChange={setSize} />
            </ScoreCard>
          ) : (
            <div className="py-6">
              <h2 className="text-2xl font-bold">Exitability</h2>
              <p role={sized.isError ? 'alert' : 'status'} className="mt-2">
                {sized.isError ? ERROR_COPY.ERR_PROVIDER_UNAVAILABLE : 'Checking that amount…'}
              </p>
              <ExitSizePicker size={size} onChange={setSize} />
            </div>
          )}
        </div>
      </div>
      <RiskFlags flags={data.flags} />
      <InsightCard subject="token" id={mint} />
      <p className="mt-3">
        <Link href={`/t/${mint}/ask`} className="text-accent underline">
          Ask a question about this token
        </Link>
      </p>
      <SetupPanel thesis={data.thesis} />
      <DataDetails analysis={data} />
      <Button
        variant="quiet"
        className="mt-6"
        disabled={analysis.isFetching}
        onClick={() => void analysis.refetch()}
      >
        {analysis.isFetching ? 'Checking…' : 'Check again'}
      </Button>
    </>
  );
}
