import Link from 'next/link';

import { PasteAddressBox } from '@/components/paste-address-box';
import { Icon, type IconName } from '@/components/ui/icon';
import { Panel } from '@/components/ui/panel';
import { SCORE_COPY, SCORING_VERSION, factorsFor, type ScoreKind } from '@/lib/score-explainer';
import { DiscoveryPreview } from './discovery-preview';
import { ScoreScale } from './score-scale';

const KINDS: ScoreKind[] = ['entry', 'safety', 'exitability'];

function Hero() {
  return (
    <section aria-labelledby="hero" className="relative pt-10 pb-12 sm:pt-16">
      <div aria-hidden className="grid-backdrop absolute inset-x-0 -top-14 -z-10 h-[28rem]" />
      <p className="text-accent flex items-center gap-2 text-sm font-semibold">
        <Icon name="shield" /> Solana token intelligence
      </p>
      <h1 id="hero" className="mt-3 max-w-3xl text-4xl font-bold tracking-tight sm:text-6xl">
        Understand the risk before you enter.
      </h1>
      <p className="text-muted mt-4 max-w-2xl text-lg">
        Paste a token address. DegenGuard reads market, on-chain and price-quote data and gives you
        three separate scores, the evidence behind each, and how old that data is.
      </p>
      <div className="max-w-2xl">
        <PasteAddressBox />
        <p className="text-muted mt-3 flex items-center gap-2 text-sm">
          <Icon name="check" className="text-good-fg" />
          No account or wallet needed to check a token.
        </p>
      </div>
    </section>
  );
}

function ScoreExplainer() {
  return (
    <section aria-labelledby="scores" className="py-10">
      <h2 id="scores" className="text-2xl font-bold sm:text-3xl">
        Three scores. Never blended into one.
      </h2>
      <p className="text-muted mt-2 max-w-2xl">
        A token can look good to enter and still be dangerous to hold. Keeping the scores apart
        shows that. The scales below show how to read them; they are not results.
      </p>
      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        {KINDS.map((kind) => {
          const copy = SCORE_COPY[kind];
          return (
            <Panel key={kind} aria-labelledby={`score-${kind}`} className="flex flex-col p-5">
              <h3 id={`score-${kind}`} className="text-xl font-bold">
                {copy.title}
              </h3>
              <p className="text-accent mt-0.5 text-sm font-semibold">{copy.question}</p>
              <p className="mt-3 text-sm">{copy.meaning}</p>
              <div className="mt-4">
                <ScoreScale kind={kind} />
              </div>
              <p className="text-muted border-line mt-4 border-t pt-3 text-sm">{copy.caveat}</p>
              <details className="mt-3 text-sm">
                <summary className="text-accent cursor-pointer font-semibold">
                  What goes into it
                </summary>
                <ul className="mt-2 space-y-1">
                  {factorsFor(kind).map((factor) => (
                    <li key={factor.name} className="flex justify-between gap-3">
                      <span>{factor.name}</span>
                      <span className="text-muted num">{factor.weightPct}%</span>
                    </li>
                  ))}
                </ul>
              </details>
            </Panel>
          );
        })}
      </div>
    </section>
  );
}

const STEPS: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'compass',
    title: 'Find a token',
    text: 'Paste an address, or browse tokens DegenGuard has already found and checked.',
  },
  {
    icon: 'activity',
    title: 'Check it',
    text: 'Entry, Safety and Exitability, each with its factors, confidence and data age.',
  },
  {
    icon: 'bell',
    title: 'Keep watch',
    text: 'Watched tokens are re-checked on a schedule. If something gets worse you get an alert with the evidence.',
  },
];

function HowItWorks() {
  return (
    <section aria-labelledby="how" className="py-10">
      <h2 id="how" className="text-2xl font-bold sm:text-3xl">
        How it works
      </h2>
      <ol className="mt-6 grid gap-4 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <li
            key={step.title}
            className="border-line bg-surface rounded-(--radius-panel) border p-5"
          >
            <div className="flex items-center gap-3">
              <span className="bg-raised text-accent grid size-9 place-items-center rounded-lg">
                <Icon name={step.icon} />
              </span>
              <span className="text-muted num text-sm">Step {index + 1}</span>
            </div>
            <h3 className="mt-3 text-lg font-bold">{step.title}</h3>
            <p className="text-muted mt-1 text-sm">{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const TRUST = [
  'Scores describe the data we could read. They are not predictions.',
  'DegenGuard never trades, swaps or holds your money.',
  'It never asks for a seed phrase or private key. A wallet is optional and only signs a message.',
  'Data is refreshed on a schedule, not live. Every score shows when it was read.',
];

function Trust() {
  return (
    <section aria-labelledby="trust" className="py-10">
      <Panel className="grid gap-6 p-5 sm:p-8 lg:grid-cols-[1fr_1.4fr]">
        <div>
          <h2 id="trust" className="text-2xl font-bold">
            What you can rely on
          </h2>
          <p className="text-muted mt-2 text-sm">
            Scoring is fixed rules, with no AI involved. Method version {SCORING_VERSION}.{' '}
            <Link href="/methodology" className="text-accent underline">
              See every weight
            </Link>
          </p>
        </div>
        <ul className="space-y-3">
          {TRUST.map((line) => (
            <li key={line} className="flex gap-3">
              <Icon name="shield" className="text-accent mt-0.5 shrink-0" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </section>
  );
}

export function GuestHome() {
  return (
    <>
      <Hero />
      <DiscoveryPreview />
      <ScoreExplainer />
      <HowItWorks />
      <Trust />
    </>
  );
}
