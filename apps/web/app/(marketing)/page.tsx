import { PasteAddressBox } from '@/components/paste-address-box';
import { ScoreGauge } from '@/components/score-gauge';

const SCORES = [
  {
    kind: 'entry',
    title: 'Entry',
    text: 'How the setup looks: momentum, buying activity, liquidity and price pattern.',
  },
  {
    kind: 'safety',
    title: 'Safety',
    text: 'How many warning signs there are: who controls the token, who holds it, how deep the pool is.',
  },
  {
    kind: 'exitability',
    title: 'Exitability',
    text: 'Whether you could sell the amount you have in mind, and what it would cost you.',
  },
] as const;

export default function HomePage() {
  return (
    <>
      <h1 className="mt-8 text-4xl font-bold sm:text-5xl">
        Check a Solana token before you touch it.
      </h1>
      <p className="mt-3 max-w-prose text-lg">
        Paste its address to see three separate scores, the risks behind them and how old the data
        is.
      </p>
      <PasteAddressBox />
      <section aria-labelledby="what" className="mt-12">
        <h2 id="what" className="text-2xl font-bold">
          Three scores, never mixed into one
        </h2>
        <dl className="mt-4 space-y-6">
          {SCORES.map((score) => (
            <div key={score.kind}>
              <dt className="font-display text-xl font-bold">{score.title}</dt>
              <dd className="max-w-prose">{score.text}</dd>
              <dd aria-hidden className="mt-1">
                {/* The empty scale: no example numbers that could be taken for real ones. */}
                <ScoreGauge score={{ kind: score.kind, value: null, label: '', overrides: [] }} />
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
