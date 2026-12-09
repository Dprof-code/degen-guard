'use client';

import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type SyntheticEvent } from 'react';

import { useMe } from '@/components/auth/use-me';
import { Button } from '@/components/ui/button';
import { askToken, evidenceKeyWords } from '@/lib/ai-api';
import { InsightProblem } from './insight-card';

const MAX = 300;
const EXAMPLES = [
  'Can liquidity support a $2,000 position?',
  'Why is the Safety score where it is?',
  'How old is this data?',
];

/** The answer, with the facts it used listed in plain words so it can be checked. */
export function AnswerWithEvidence({
  answer,
  evidenceRefs,
  uncertainty,
  model,
}: {
  answer: string;
  evidenceRefs: string[];
  uncertainty: string;
  model: string;
}) {
  return (
    <div className="space-y-3">
      <p className="max-w-prose text-lg">{answer}</p>
      <p className="text-muted">{uncertainty}</p>
      <div>
        <h3 className="font-semibold">Facts this answer used</h3>
        <ul className="mt-1 flex flex-wrap gap-2">
          {evidenceRefs.map((key) => (
            <li key={key} className="border-line rounded-md border px-2 py-1 text-sm">
              {evidenceKeyWords(key)}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-muted text-sm">
        {model === 'template'
          ? 'A fixed reply, not written by the AI model.'
          : 'Written by an AI model from the data on the token page, and checked against it.'}{' '}
        It describes conditions and is not advice.
      </p>
    </div>
  );
}

export function AskBox({ mint }: { mint: string }) {
  const { data: me, isPending } = useMe();
  const router = useRouter();
  const [question, setQuestion] = useState('');
  useEffect(() => {
    if (!isPending && me === null) router.replace(`/login?next=/t/${mint}/ask`);
  }, [isPending, me, router, mint]);
  const ask = useMutation({ mutationFn: (text: string) => askToken(mint, text) });

  if (isPending || me === null) return <p className="text-muted mt-6">Loading…</p>;

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const text = question.trim();
    if (text !== '') ask.mutate(text);
  };

  return (
    <div className="mt-4 space-y-4">
      <form onSubmit={submit} className="space-y-2">
        <label className="block">
          <span className="font-medium">Your question about this token</span>
          <textarea
            value={question}
            maxLength={MAX}
            rows={3}
            onChange={(e) => {
              setQuestion(e.target.value);
            }}
            className="border-line bg-surface mt-1 w-full rounded-lg border p-3 text-base"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={ask.isPending || question.trim() === ''}>
            {ask.isPending ? 'Working on it…' : 'Ask'}
          </Button>
          <span className="text-muted text-sm" aria-live="polite">
            {String(question.length)} of {String(MAX)} characters
          </span>
        </div>
      </form>
      <div>
        <p className="text-muted text-sm">Try one of these:</p>
        <ul className="mt-1 flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <li key={example}>
              <Button
                variant="quiet"
                onClick={() => {
                  setQuestion(example);
                }}
              >
                {example}
              </Button>
            </li>
          ))}
        </ul>
      </div>
      {ask.isError && <InsightProblem error={ask.error} />}
      {ask.isSuccess && <AnswerWithEvidence {...ask.data} />}
      <p>
        <Link href={`/t/${mint}`} className="text-accent underline">
          Back to the token check
        </Link>
      </p>
    </div>
  );
}
