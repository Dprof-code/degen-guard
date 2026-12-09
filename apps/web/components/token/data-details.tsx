import type { AnalysisResponse } from '@degenguard/validation';

import { Panel, PanelHeader } from '@/components/ui/panel';
import { Term } from '@/components/term';
import { inputNames } from '@/lib/describe';

const PROVIDERS: Record<string, string> = {
  coingecko: 'CoinGecko',
  solana_rpc: 'Solana network',
  jupiter: 'Jupiter',
};

/** Where the numbers came from, how old they are and what is missing. */
export function DataDetails({ analysis }: { analysis: AnalysisResponse }) {
  const { freshness, references, sources } = analysis;
  const stale = inputNames(freshness.staleInputs);
  const providers = [...new Set(sources.map((s) => PROVIDERS[s.provider] ?? s.provider))];
  const oldest = freshness.oldestInputAgeSeconds;

  return (
    <Panel aria-labelledby="data" className="space-y-3 pb-4">
      <PanelHeader id="data" title="About this data" />
      <div className="space-y-3 px-4 sm:px-5">
        <p>
          Collected from {providers.join(', ')} when you asked. It does not update by itself.
          {oldest !== null &&
            oldest > 120 &&
            ` The oldest figure is ${String(Math.round(oldest / 60))} min old.`}
        </p>
        {stale.length > 0 && (
          <p>
            <strong>Out of date:</strong> {stale.join(', ')}.
          </p>
        )}
        {references.gtScore !== null && (
          <p>
            <Term id="gt-score" />: {Math.round(references.gtScore)} out of 100, for reference only.
          </p>
        )}
      </div>
    </Panel>
  );
}
