'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { AsOf } from '@/components/as-of';
import { Button } from '@/components/ui/button';
import { explainSubject, type Insight } from '@/lib/ai-api';
import { ApiError } from '@/lib/api';

/** The explanation itself: facts first, then why it matters, then what to check. */
export function InsightBody({ insight }: { insight: Insight }) {
  return (
    <div className="space-y-3">
      <p className="max-w-prose text-lg">{insight.summary}</p>
      {insight.whatChanged.length > 0 && (
        <div>
          <h4 className="font-semibold">What changed</h4>
          <ul className="list-disc pl-5">
            {insight.whatChanged.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h4 className="font-semibold">Why it matters</h4>
        <p className="max-w-prose">{insight.whyItMatters}</p>
      </div>
      {insight.whatToCheck.length > 0 && (
        <div>
          <h4 className="font-semibold">What you could check</h4>
          <ul className="list-disc pl-5">
            {insight.whatToCheck.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-muted">{insight.uncertainty}</p>
      <p className="text-muted text-sm">
        {insight.model === 'template'
          ? 'A plain summary written from the data shown. The AI writer was not used for this one.'
          : 'Written by an AI model from the data shown, and checked against it.'}{' '}
        It describes conditions and is not advice. <AsOf at={insight.createdAt} />
      </p>
    </div>
  );
}

/** What to show when no explanation could be made. The scores and alerts are unaffected. */
export function InsightProblem({ error }: { error: unknown }) {
  const quota = error instanceof ApiError && error.code === 'ERR_AI_QUOTA';
  return (
    <div role="status">
      <p className="font-semibold">
        {quota ? 'No explanations left for now' : 'Explanation unavailable'}
      </p>
      <p className="text-muted">
        {quota
          ? 'You have used the explanations available for now. Try again later.'
          : 'The scores and alerts above are not affected.'}
      </p>
    </div>
  );
}

/**
 * "What should I know?" for a token, or the explanation of an alert event. A token explanation
 * waits for a click; an event explanation loads on its own.
 */
export function InsightCard({
  subject,
  id,
  scoreKind,
  auto = false,
  heading = 'What should I know?',
}: {
  subject: 'token' | 'alert_event' | 'score_change';
  id: string;
  scoreKind?: 'entry' | 'safety' | 'exitability';
  auto?: boolean;
  heading?: string;
}) {
  const [asked, setAsked] = useState(auto);
  const query = useQuery({
    queryKey: ['insight', subject, id, scoreKind ?? null],
    queryFn: () => explainSubject({ subject, id, ...(scoreKind ? { scoreKind } : {}) }),
    enabled: asked,
    retry: false,
    staleTime: 5 * 60_000,
  });

  return (
    <section
      aria-labelledby={`insight-${subject}`}
      className="cell border-line bg-surface/70 hover:border-line-strong rounded-xl border transition-colors duration-300 p-4"
    >
      <h3 id={`insight-${subject}`} className="font-display text-xl font-bold">
        {heading}
      </h3>
      {!asked && (
        <div className="mt-2 space-y-2">
          <p className="text-muted">
            A short explanation in plain words, written from the numbers on this page.
          </p>
          <Button
            onClick={() => {
              setAsked(true);
            }}
          >
            Explain this
          </Button>
        </div>
      )}
      {asked && query.isPending && (
        <p role="status" className="text-muted mt-2">
          Writing the explanation…
        </p>
      )}
      {asked && query.isError && (
        <div className="mt-2">
          <InsightProblem error={query.error} />
        </div>
      )}
      {query.isSuccess && (
        <div className="mt-2">
          <InsightBody insight={query.data.insight} />
        </div>
      )}
    </section>
  );
}
