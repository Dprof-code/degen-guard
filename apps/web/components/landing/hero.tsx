'use client';

import { motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import type { PointerEvent } from 'react';

import { PasteAddressBox } from '@/components/paste-address-box';
import { bandColors } from '@/components/score-gauge';
import { SeverityBadge } from '@/components/severity-badge';
import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/cn';
import { bandsFor, SCORE_COPY, type ScoreKind } from '@/lib/score-explainer';
import { CountUp, glowHandlers } from './motion';

const EASE = [0.22, 1, 0.36, 1] as const;

// An illustration, not a result: a setup that looks good to enter but carries a warning sign,
// which is the case the three separate scores exist to show.
const EXAMPLE: { kind: ScoreKind; value: number }[] = [
  { kind: 'entry', value: 78 },
  { kind: 'safety', value: 41 },
  { kind: 'exitability', value: 63 },
];

function band(kind: ScoreKind, value: number) {
  const bands = bandsFor(kind);
  const index = Math.max(
    0,
    bands.findIndex((b) => value >= b.from && value < b.to),
  );
  return { label: bands[index]?.label ?? '', color: bandColors(kind)[index] ?? 'bg-brand' };
}

function ExampleCard() {
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const rotateX = useSpring(useTransform(rx, [-0.5, 0.5], [6, -6]), {
    stiffness: 140,
    damping: 18,
  });
  const rotateY = useSpring(useTransform(ry, [-0.5, 0.5], [-8, 8]), {
    stiffness: 140,
    damping: 18,
  });

  function move(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    ry.set((event.clientX - box.left) / box.width - 0.5);
    rx.set((event.clientY - box.top) / box.height - 0.5);
  }
  function leave() {
    rx.set(0);
    ry.set(0);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 36, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.9, delay: 0.25, ease: EASE }}
      style={{ perspective: 1000 }}
      onPointerMove={move}
      onPointerLeave={leave}
      className="w-full max-w-md justify-self-center lg:justify-self-end"
    >
      <motion.div
        style={{ rotateX, rotateY, transformStyle: 'preserve-3d' }}
        className="border-line-strong bg-surface/80 rounded-2xl border p-5 shadow-2xl shadow-black/30 backdrop-blur"
      >
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="font-semibold">Example token</span>
          <span className="border-line-strong text-muted rounded-full border px-2.5 py-0.5 text-xs">
            Sample data, not a live token
          </span>
        </div>

        <ul className="mt-5 space-y-5">
          {EXAMPLE.map(({ kind, value }, index) => {
            const { label, color } = band(kind, value);
            return (
              <li key={kind}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-semibold">{SCORE_COPY[kind].title}</span>
                  <span className="text-muted text-sm">{label}</span>
                  <CountUp to={value} className="font-display text-3xl font-semibold" />
                </div>
                <div className="bg-line mt-2 h-2 overflow-hidden rounded-full">
                  <motion.div
                    className={cn('h-full origin-left rounded-full', color)}
                    style={{ width: `${String(value)}%` }}
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 1.1, delay: 0.6 + index * 0.18, ease: EASE }}
                  />
                </div>
              </li>
            );
          })}
        </ul>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 1.5, ease: EASE }}
          className="border-line bg-raised/70 mt-6 flex items-center justify-between gap-3 rounded-xl border p-3"
        >
          <span className="text-sm">Mint authority is still active</span>
          <SeverityBadge severity="high" />
        </motion.div>
        <p className="text-muted mt-3 text-xs">
          Looks good to enter, still carries a warning sign. That is why the scores stay apart.
        </p>
      </motion.div>
    </motion.div>
  );
}

export function Hero() {
  return (
    <section aria-labelledby="hero" className="rule-b relative overflow-hidden" {...glowHandlers()}>
      <div aria-hidden className="dot-field-base absolute inset-0" />
      <div aria-hidden className="dot-field absolute inset-0" />
      <div className="relative grid items-center gap-12 px-5 py-16 sm:px-10 sm:py-24 lg:grid-cols-[1.1fr_0.9fr]">
        <div>
          <motion.h1
            id="hero"
            initial={{ opacity: 0, y: 26, filter: 'blur(8px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={{ duration: 0.8, ease: EASE }}
            className="display text-[clamp(2.5rem,5.4vw,4.75rem)]"
          >
            Know the risk
            <br />
            <span className="soft">before you enter.</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.12, ease: EASE }}
            className="text-muted mt-6 max-w-lg text-lg"
          >
            Paste a Solana token address. DegenGuard reads market, on-chain and price-quote data and
            gives you three separate scores, the evidence behind each, and how old that data is.
          </motion.p>
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.22, ease: EASE }}
            className="max-w-xl"
          >
            <PasteAddressBox />
            <p className="text-muted mt-3 flex items-center gap-2 text-sm">
              <Icon name="check" className="text-good-fg" />
              No account or wallet needed to check a token.
            </p>
          </motion.div>
        </div>
        <ExampleCard />
      </div>
    </section>
  );
}
