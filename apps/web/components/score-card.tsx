import type { ScoreResult } from '@degenguard/validation';
import type { ReactNode } from 'react';

import { AsOf } from './as-of';
import { ConfidenceChip } from './confidence-chip';
import { ScoreGauge } from './score-gauge';
import { ScoreLabel } from './score-label';
import { Term } from './term';
import { Panel } from './ui/panel';

const TITLES: Record<ScoreResult['kind'], { title: string; question: string }> = {
  entry: { title: 'Entry', question: 'Is there a setup right now?' },
  safety: { title: 'Safety', question: 'How many warning signs are there?' },
  exitability: { title: 'Exitability', question: 'Could you get out again?' },
};

function FactorBars({ factors }: { factors: ScoreResult['factors'] }) {
  return (
    <ul className="mt-3 space-y-2">
      {factors.map((factor) => (
        <li key={factor.code} className="grid grid-cols-[1fr_6rem_2.5rem] items-center gap-3">
          <span className="text-sm">{factor.name}</span>
          <span className="bg-line h-2 rounded-sm">
            {factor.value !== null && (
              <span
                className="bg-accent block h-2 rounded-sm"
                style={{ width: `${String(factor.value)}%` }}
              />
            )}
          </span>
          <span className="num text-right text-sm">
            {factor.value === null ? (
              <span title="No data for this part">–</span>
            ) : (
              Math.round(factor.value)
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The parts that matter most to read first: the best and the worst scored factors. */
function Highlights({ factors }: { factors: ScoreResult['factors'] }) {
  const scored = factors.filter((f) => f.value !== null);
  if (scored.length < 2) return null;
  const sorted = [...scored].sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  if (!best || !worst) return null;
  const line = (label: string, f: typeof best) => (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">
        {f.name} <span className="num font-semibold">{Math.round(f.value ?? 0)}</span>
      </dd>
    </div>
  );
  return (
    <dl className="border-line mt-3 space-y-1 border-t pt-3">
      {line('Strongest part', best)}
      {line('Weakest part', worst)}
    </dl>
  );
}

type Props = { score: ScoreResult; children?: ReactNode };

export function ScoreCard({ score, children }: Props) {
  const { title, question } = TITLES[score.kind];
  const reduced = score.confidence.label !== 'high';
  return (
    <Panel aria-labelledby={`${score.kind}-title`} className="flex flex-col p-4 sm:p-5">
      <div>
        <h2 id={`${score.kind}-title`} className="text-xl font-bold">
          <Term id={score.kind}>{title}</Term>
        </h2>
        <p className="text-muted text-sm">{question}</p>
      </div>
      <div className="mt-3">
        <ScoreLabel score={score} />
        <ScoreGauge score={score} />
      </div>
      {score.summary !== undefined && <p className="mt-2 text-sm">{score.summary}</p>}
      {score.overrides.length > 0 && (
        <ul className="border-caution-fg mt-3 space-y-1 border-l-4 pl-3 text-sm font-semibold">
          {/* The first reason is already the summary sentence. */}
          {score.overrides.slice(score.summary === score.overrides[0]?.reason ? 1 : 0).map((o) => (
            <li key={o.code}>{o.reason}</li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
        <ConfidenceChip confidence={score.confidence} />
        <AsOf at={score.asOf} />
      </div>
      {reduced && score.value !== null && (
        <p className="text-caution-fg mt-2 text-sm">
          Reduced confidence: this score uses {Math.round(score.coverage * 100)}% of the data it
          looks at.
        </p>
      )}
      <Highlights factors={score.factors} />
      {children}
      <details className="mt-auto pt-3">
        <summary className="text-accent cursor-pointer text-sm font-semibold">
          Full breakdown
        </summary>
        <FactorBars factors={score.factors} />
        <p className="text-muted mt-3 text-sm">
          Method version {score.scoringVersion}. Data covers {Math.round(score.coverage * 100)}% of
          what this score looks at.
        </p>
      </details>
    </Panel>
  );
}
