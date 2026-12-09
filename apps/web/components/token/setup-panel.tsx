import type { Thesis } from '@degenguard/validation';

import { Panel, PanelHeader } from '@/components/ui/panel';
import { SETUP_TITLES } from '@/lib/describe';
import { formatUsd } from '@/lib/format';

const MARKS = {
  yes: { mark: '✓', word: 'Met' },
  no: { mark: '✗', word: 'Not met' },
  unknown: { mark: '?', word: 'No data yet' },
};

const markFor = (met: boolean | null) =>
  met === null ? MARKS.unknown : met ? MARKS.yes : MARKS.no;

export function SetupPanel({ thesis }: { thesis: Thesis }) {
  const { entryZone } = thesis;
  return (
    <Panel aria-labelledby="setup" className="pb-4">
      <PanelHeader id="setup" title="Setup" />
      <div className="px-4 sm:px-5">
        <p className="mt-2 font-semibold">{SETUP_TITLES[thesis.state]}</p>
        {thesis.reasons.length > 0 && (
          <ul className="mt-1 list-disc pl-5">
            {thesis.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
        {entryZone && (
          <div className="mt-3 space-y-3">
            <p>
              Zone the setup describes: {formatUsd(entryZone.low)} to {formatUsd(entryZone.high)}.
              {entryZone.note !== undefined && <strong> {entryZone.note}.</strong>}
            </p>
            <div>
              <h3 className="font-bold">What would confirm it</h3>
              <ul>
                {thesis.confirmations.map((item) => (
                  <li key={item.key} className="flex gap-2">
                    <span aria-hidden className="w-4 font-bold">
                      {markFor(item.met).mark}
                    </span>
                    <span>
                      <span className="sr-only">{markFor(item.met).word}: </span>
                      {item.label}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="font-bold">What would cancel it</h3>
              <ul className="list-disc pl-5">
                {thesis.invalidations.map((item) => (
                  <li key={item.key}>{item.label}</li>
                ))}
              </ul>
            </div>
            {thesis.referenceLevels.map((level) => (
              <p key={level.label} className="text-muted">
                {level.label}: {formatUsd(level.priceUsd)}
              </p>
            ))}
          </div>
        )}
        <p className="text-muted mt-3 text-sm">
          This describes what current data shows. It is information, not a prediction or advice.
        </p>
      </div>
    </Panel>
  );
}
