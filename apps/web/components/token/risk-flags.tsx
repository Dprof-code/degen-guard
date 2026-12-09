import type { AnalysisResponse } from '@degenguard/validation';

import { SeverityBadge } from '@/components/severity-badge';
import { bySeverity } from '@/lib/describe';

type Flags = AnalysisResponse['flags'];

export function CriticalBanner({ flags }: { flags: Flags }) {
  const critical = flags.filter((f) => f.severity === 'critical');
  if (critical.length === 0) return null;
  return (
    <div role="alert" className="bg-critical mt-4 rounded-xl p-4 text-white">
      <p className="font-display text-xl font-bold">Critical risk found</p>
      <ul className="mt-1 space-y-1">
        {critical.map((flag) => (
          <li key={flag.code}>{flag.message}</li>
        ))}
      </ul>
    </div>
  );
}

export function RiskFlags({ flags }: { flags: Flags }) {
  return (
    <section aria-labelledby="warnings" className="mt-8">
      <h2 id="warnings" className="text-2xl font-bold">
        Warnings
      </h2>
      {flags.length === 0 ? (
        <p className="mt-2 max-w-prose">
          None of our checks raised a warning. That does not mean there is no risk.
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {bySeverity(flags).map((flag) => (
            <li key={flag.code} className="flex flex-col items-start gap-1 sm:flex-row sm:gap-3">
              <SeverityBadge severity={flag.severity} />
              <span className="max-w-prose">{flag.message}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
