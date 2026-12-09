import { Severity } from '@degenguard/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { ScoreCard } from '@/components/score-card';
import { SeverityBadge } from '@/components/severity-badge';
import { SimulationBanner } from '@/components/simulation-banner';
import { Term } from '@/components/term';
import { Button } from '@/components/ui/button';
import { ScoreScale } from '@/components/home/score-scale';
import { MetricCard } from '@/components/token/metric-card';
import { RiskFlags } from '@/components/token/risk-flags';
import { TokenAvatar } from '@/components/token/token-avatar';
import { Input } from '@/components/ui/input';
import { Panel, PanelHeader } from '@/components/ui/panel';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { ERROR_COPY } from '@/lib/errors';
import { sampleScore } from './sample';

export const metadata: Metadata = { title: 'Component kit', robots: { index: false } };

/** Every component in every state, for checking by eye. Not available in production. */
export default function KitPage() {
  if (process.env.NODE_ENV === 'production') notFound();

  const capped = 'Safety capped at 24 because a sample critical risk was found.';
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Component kit</h1>
      <p className="font-semibold">Sample values for checking the design. Not market data.</p>
      <SimulationBanner />
      <div className="grid gap-4 lg:grid-cols-3">
        <ScoreCard score={sampleScore({ kind: 'entry', value: 83, label: 'Strong setup' })} />
        <ScoreCard
          score={sampleScore({
            kind: 'safety',
            value: 24,
            label: 'Very high risk',
            summary: capped,
            overrides: [{ code: 'OV-1', from: 88, to: 24, reason: capped }],
            confidence: { value: 0.6, label: 'medium' },
          })}
        />
        <ScoreCard
          score={sampleScore({
            kind: 'exitability',
            value: null,
            status: 'INSUFFICIENT_DATA',
            label: 'No estimate',
            confidence: { value: 0, label: 'low' },
          })}
        />
      </div>
      <h2 className="text-xl font-bold">Workspace parts (sample values)</h2>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <MetricCard label="Price" value="$0.0421" />
        <MetricCard label="24 h change" value="-8.2%" tone="bad" note="Down" />
        <MetricCard label="Liquidity" value="$182K" />
        <MetricCard label="Fully diluted value" value={null} />
      </dl>
      <RiskFlags
        flags={[
          {
            code: 'MINT_AUTHORITY_ACTIVE',
            severity: 'critical',
            message: 'The creator can still make more of this token.',
          },
          {
            code: 'CONCENTRATED_HOLDERS',
            severity: 'warning',
            message: 'A few wallets hold most of the supply.',
          },
          { code: 'NEW_POOL', severity: 'info', message: 'The main pool is under a day old.' },
        ]}
        missing={[{ key: 'holders', reason: 'sample' }]}
      />
      <div className="grid gap-4 md:grid-cols-3">
        <Panel className="p-4">
          <PanelHeader title="Scale" className="px-0 pt-0" />
          <div className="mt-3">
            <ScoreScale kind="safety" />
          </div>
        </Panel>
        <EmptyState title="Nothing here yet">Say why it is empty and what to do next.</EmptyState>
        <ErrorState title="This could not be loaded">
          What failed.
        </ErrorState>
      </div>
      <div className="flex items-center gap-3">
        <TokenAvatar mint="sample-token" symbol="SOL" />
        <Skeleton className="h-10 w-40" />
      </div>
      <div className="flex flex-wrap gap-2">
        {Severity.map((severity) => (
          <SeverityBadge key={severity} severity={severity} />
        ))}
      </div>
      <p>
        Tap a word for its meaning: <Term id="liquidity" />, <Term id="mint-authority" />.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button>Check token</Button>
        <Button variant="quiet">$500</Button>
        <Button disabled>Checking…</Button>
      </div>
      <Input placeholder="Paste a token address" aria-label="Sample input" />
      <Input aria-invalid aria-label="Sample invalid input" defaultValue="not an address" />
      <h2 className="text-xl font-bold">Error messages</h2>
      <dl className="space-y-2 text-sm">
        {Object.entries(ERROR_COPY).map(([code, copy]) => (
          <div key={code}>
            <dt className="text-muted">{code}</dt>
            <dd>{copy}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
