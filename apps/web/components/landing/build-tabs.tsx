'use client';

import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useId, useState } from 'react';

import { cn } from '@/lib/cn';
import { factorsFor, SCORE_COPY, type ScoreKind } from '@/lib/score-explainer';
import { Reveal } from './motion';
import { SectionHead } from './section-head';

const KINDS: ScoreKind[] = ['entry', 'safety', 'exitability'];
const EASE = [0.22, 1, 0.36, 1] as const;

/** The real factors and weights the scoring engine runs, one tab per score. */
export function BuildTabs() {
  const [active, setActive] = useState<ScoreKind>('entry');
  const id = useId();
  const factors = factorsFor(active);
  const max = Math.max(...factors.map((f) => f.weightPct), 1);

  return (
    <section aria-labelledby="built" className="rule-b">
      <SectionHead
        id="built"
        first="See what goes"
        second="into each score."
        aside="These are the actual factors and weights DegenGuard runs, not a sketch of them. No AI is involved in scoring."
      />
      <Reveal>
        <div role="tablist" aria-label="Scores" className="border-line grid grid-cols-3 border-b">
          {KINDS.map((kind) => (
            <button
              key={kind}
              role="tab"
              id={`${id}-tab-${kind}`}
              aria-selected={active === kind}
              aria-controls={`${id}-panel`}
              tabIndex={active === kind ? 0 : -1}
              onClick={() => {
                setActive(kind);
              }}
              onKeyDown={(event) => {
                const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
                if (step === 0) return;
                const next = KINDS[(KINDS.indexOf(active) + step + KINDS.length) % KINDS.length];
                if (next) setActive(next);
              }}
              className={cn(
                'border-line relative px-4 py-5 text-sm font-semibold transition-colors not-last:border-r sm:text-base',
                active === kind ? 'bg-raised text-ink' : 'text-muted hover:text-ink',
              )}
            >
              {SCORE_COPY[kind].title}
              {active === kind && (
                <motion.span
                  layoutId="tab-underline"
                  transition={{ type: 'spring', stiffness: 380, damping: 34 }}
                  className="bg-accent absolute inset-x-0 bottom-0 h-0.5"
                />
              )}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id={`${id}-panel`}
          aria-labelledby={`${id}-tab-${active}`}
          className="grid min-h-[26rem] gap-10 p-6 sm:p-10 lg:grid-cols-[0.8fr_1.2fr]"
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={active}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="contents"
            >
              <div>
                <h3 className="display text-4xl">{SCORE_COPY[active].title}</h3>
                <p className="text-accent mt-3 font-semibold">{SCORE_COPY[active].question}</p>
                <p className="text-muted mt-3">{SCORE_COPY[active].meaning}</p>
                <p className="text-muted border-line mt-6 border-t pt-4 text-sm">
                  {SCORE_COPY[active].caveat}
                </p>
                <Link
                  href="/methodology"
                  className="text-accent mt-5 inline-block text-sm font-semibold underline"
                >
                  See every weight and breakpoint
                </Link>
              </div>
              <ul className="space-y-4 self-center">
                {factors.map((factor, index) => (
                  <li key={factor.name}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span>{factor.name}</span>
                      <span className="text-muted num">{factor.weightPct}%</span>
                    </div>
                    <div className="bg-line mt-1.5 h-1.5 overflow-hidden rounded-full">
                      <motion.div
                        className="bg-brand h-full origin-left rounded-full"
                        style={{ width: `${String((factor.weightPct / max) * 100)}%` }}
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 0.7, delay: 0.1 + index * 0.06, ease: EASE }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </motion.div>
          </AnimatePresence>
        </div>
      </Reveal>
    </section>
  );
}
