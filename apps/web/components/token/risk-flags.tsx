import type { AnalysisResponse } from '@degenguard/validation';

import { SeverityBadge } from '@/components/severity-badge';
import { Panel, PanelHeader } from '@/components/ui/panel';
import { bySeverity, inputNames } from '@/lib/describe';

type Flags = AnalysisResponse['flags'];

export function CriticalBanner({ flags }: { flags: Flags }) {
  const critical = flags.filter((f) => f.severity === 'critical');
  if (critical.length === 0) return null;
  return (
    <div role="alert" className="bg-critical rounded-(--radius-panel) p-4 text-white">
      <p className="font-display text-xl font-bold">⬣ Critical risk found</p>
      <ul className="mt-1 space-y-1">
        {critical.map((flag) => (
          <li key={flag.code}>{flag.message}</li>
        ))}
      </ul>
    </div>
  );
}

const GROUPS = [
  { severity: 'critical', title: 'Critical' },
  { severity: 'high', title: 'High risk' },
  { severity: 'warning', title: 'Warnings' },
  { severity: 'info', title: 'Notes' },
] as const;

/**
 * Findings grouped by how serious they are, then the checks that could not be made.
 * The last group matters: a check that did not run is not a check that passed.
 */
export function RiskFlags({
  flags,
  missing,
}: {
  flags: Flags;
  missing: AnalysisResponse['missing'];
}) {
  const sorted = bySeverity(flags);
  const unchecked = inputNames(missing.map((m) => m.key));
  return (
    <Panel aria-labelledby="warnings" className="pb-4">
      <PanelHeader id="warnings" title="Risk findings" />
      <div className="mt-3 space-y-4 px-4 sm:px-5">
        {flags.length === 0 && (
          <p className="max-w-prose">
            None of our checks raised a finding. That does not mean there is no risk.
          </p>
        )}
        {GROUPS.map((group) => {
          const items = sorted.filter((flag) => flag.severity === group.severity);
          if (items.length === 0) return null;
          return (
            <div key={group.severity}>
              <h3 className="text-muted mb-1.5 text-sm font-semibold">
                {group.title} ({items.length})
              </h3>
              <ul className="space-y-2">
                {items.map((flag) => (
                  <li
                    key={flag.code}
                    className="border-line bg-raised/40 flex flex-col items-start gap-1.5 rounded-lg border p-3 sm:flex-row sm:gap-3"
                  >
                    <SeverityBadge severity={flag.severity} />
                    <span className="max-w-prose">{flag.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {unchecked.length > 0 && (
          <div>
            <h3 className="text-muted mb-1.5 text-sm font-semibold">
              Could not be checked ({unchecked.length})
            </h3>
            <p className="text-muted text-sm">
              No data came back for these, so they are left out of the scores. They are not counted
              as zero or as passed.
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {unchecked.map((name) => (
                <li
                  key={name}
                  className="border-line-strong text-muted rounded-md border border-dashed px-2 py-0.5 text-sm"
                >
                  ? {name}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}
