'use client';

import { motion } from 'motion/react';
import Link from 'next/link';

import { Icon, type IconName } from '@/components/ui/icon';
import { SCORING_VERSION } from '@/lib/score-explainer';
import { CountUp, GlowCell, Reveal } from './motion';
import { SectionHead } from './section-head';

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

export function Steps() {
  return (
    <section aria-labelledby="how" className="rule-b">
      <SectionHead
        id="how"
        first="From address"
        second="to alert in three steps."
        aside="No account is needed to check a token. Sign in only when you want to keep watch."
      />
      <ol className="divide-line grid lg:grid-cols-3 lg:divide-x">
        {STEPS.map((step, index) => (
          <GlowCell key={step.title} className="border-line border-b p-6 sm:p-8 lg:border-b-0">
            <Reveal as="li" delay={index * 0.1}>
              <motion.span
                whileHover={{ rotate: -8, scale: 1.08 }}
                transition={{ type: 'spring', stiffness: 300, damping: 14 }}
                className="bg-raised text-accent grid size-11 place-items-center rounded-xl"
              >
                <Icon name={step.icon} />
              </motion.span>
              <h3 className="display mt-6 text-3xl">{step.title}</h3>
              <p className="text-muted mt-3 max-w-xs text-sm">{step.text}</p>
            </Reveal>
          </GlowCell>
        ))}
      </ol>
    </section>
  );
}

const FACTS: { value: ReactCount; label: string }[] = [
  { value: { to: 3 }, label: 'separate scores, never one number' },
  { value: { to: 0 }, label: 'keys or seed phrases ever requested' },
  { value: { to: 0 }, label: 'trades made on your behalf' },
  { value: { text: SCORING_VERSION }, label: 'method version, every weight published' },
];

type ReactCount = { to: number } | { text: string };

export function Trust() {
  return (
    <section aria-labelledby="trust" className="rule-b">
      <h2 id="trust" className="sr-only">
        What you can rely on
      </h2>
      <dl className="divide-line grid grid-cols-2 lg:grid-cols-4 lg:divide-x">
        {FACTS.map((fact, index) => (
          <Reveal
            key={fact.label}
            delay={index * 0.07}
            className="border-line border-b p-6 sm:p-8 lg:border-b-0"
          >
            <dt className="display text-5xl">
              {'to' in fact.value ? <CountUp to={fact.value.to} /> : fact.value.text}
            </dt>
            <dd className="text-muted mt-3 text-sm">{fact.label}</dd>
          </Reveal>
        ))}
      </dl>
    </section>
  );
}

export function Closing() {
  return (
    <section aria-labelledby="closing" className="relative overflow-hidden">
      <div aria-hidden className="dot-field-base absolute inset-0" />
      <div className="relative px-6 py-20 text-center sm:py-28">
        <Reveal>
          <h2 id="closing" className="display mx-auto max-w-3xl text-[clamp(2rem,5vw,3.75rem)]">
            Check the token
            <br />
            <span className="soft">before you commit to it.</span>
          </h2>
          <p className="text-muted mx-auto mt-5 max-w-md">
            Scores describe the data we could read. They are not predictions, and they are not
            advice.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="#hero"
              className="bg-brand hover:bg-brand-strong inline-flex min-h-11 items-center gap-2 rounded-lg px-5 font-semibold text-white transition-colors"
            >
              Check a token <Icon name="chevron" />
            </Link>
            <Link
              href="/methodology"
              className="border-line-strong hover:border-accent inline-flex min-h-11 items-center rounded-lg border px-5 font-semibold transition-colors"
            >
              Read the method
            </Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
