import type { ScoreResult } from '@degenguard/validation';
import type { ReactNode } from 'react';

import { AsOf } from './as-of';
import { ConfidenceChip } from './confidence-chip';
import { ScoreGauge } from './score-gauge';
import { ScoreLabel } from './score-label';
import { Term } from './term';

const TITLES: Record<ScoreResult['kind'], { title: string; question: string }> = {
  entry: { title: 'Entry', question: 'Is there a setup right now?' },
  safety: { title: 'Safety', question: 'How many warning signs are there?' },
  exitability: { title: 'Exitability', question: 'Could you get out again?' },
};

function FactorBars({ factors }: { factors: ScoreResult['factors'] }) {
  return (
    <ul className="mt-3 space-y-2">
      {factors.map((factor) => (
        <li key={factor.code} className="grid grid-cols-[1fr_8rem_2.5rem] items-center gap-3">
          <span className="text-sm">{factor.name}</span>
          <span className="bg-line h-2 rounded-sm">
            {factor.value !== null && (
              <span
                className="bg-ink block h-2 rounded-sm"
                style={{ width: `${String(factor.value)}%` }}
              />
            )}
          </span>
          <span className="text-right text-sm tabular-nums">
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

type Props = { score: ScoreResult; children?: ReactNode };

export function ScoreCard({ score, children }: Props) {
  const { title, question } = TITLES[score.kind];
  return (
    <section aria-labelledby={`${score.kind}-title`} className="py-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id={`${score.kind}-title`} className="text-2xl font-bold">
          <Term id={score.kind}>{title}</Term>
        </h2>
        <p className="text-muted">{question}</p>
      </div>
      <div className="mt-2">
        <ScoreLabel score={score} />
        <ScoreGauge score={score} />
      </div>
      {score.summary !== undefined && <p className="mt-2 max-w-prose">{score.summary}</p>}
      {score.overrides.length > 0 && (
        <ul className="border-ink mt-3 border-l-4 pl-3 text-sm font-semibold">
          {/* The first reason is already the summary sentence. */}
          {score.overrides.slice(score.summary === score.overrides[0]?.reason ? 1 : 0).map((o) => (
            <li key={o.code}>{o.reason}</li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1">
        <ConfidenceChip confidence={score.confidence} />
        <AsOf at={score.asOf} />
      </div>
      {children}
      <details className="mt-3">
        <summary className="text-accent cursor-pointer text-sm font-semibold">
          What goes into this score
        </summary>
        <FactorBars factors={score.factors} />
        <p className="text-muted mt-3 text-sm">
          Method version {score.scoringVersion}. Data covers {Math.round(score.coverage * 100)}% of
          what this score looks at.
        </p>
      </details>
    </section>
  );
}
