import type { AnalysisResponse } from '@degenguard/validation';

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
  const missing = inputNames(analysis.missing.map((m) => m.key));
  const stale = inputNames(freshness.staleInputs);
  const providers = [...new Set(sources.map((s) => PROVIDERS[s.provider] ?? s.provider))];
  const oldest = freshness.oldestInputAgeSeconds;

  return (
    <section aria-labelledby="data" className="mt-8 space-y-3">
      <h2 id="data" className="text-2xl font-bold">
        About this data
      </h2>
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
      {missing.length > 0 && (
        <div>
          <h3 className="font-bold">What we could not get</h3>
          <p className="text-muted text-sm">
            Missing data is left out of the scores, not counted as zero.
          </p>
          <ul className="list-disc pl-5">
            {missing.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      )}
      {references.gtScore !== null && (
        <p>
          <Term id="gt-score" />: {Math.round(references.gtScore)} out of 100, for reference only.
        </p>
      )}
    </section>
  );
}
