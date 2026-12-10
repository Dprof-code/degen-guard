'use client';

import { useQuery } from '@tanstack/react-query';
import { motion, useInView } from 'motion/react';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { AsOf } from '@/components/as-of';
import { SeverityBadge } from '@/components/severity-badge';
import { TokenAvatar } from '@/components/token/token-avatar';
import { Icon } from '@/components/ui/icon';
import { Skeleton } from '@/components/ui/states';
import { cn } from '@/lib/cn';
import { DEFAULT_CONTROLS, getFeedPage } from '@/lib/discovery-api';
import { shortAddress } from '@/lib/format';
import { GlowCell, Reveal } from './motion';
import { SectionHead } from './section-head';

const EASE = [0.22, 1, 0.36, 1] as const;

function Cell({
  title,
  text,
  children,
  className,
  delay = 0,
}: {
  title: string;
  text: string;
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <GlowCell className={cn('border-line flex flex-col border-b p-6 sm:p-8', className)}>
      <Reveal delay={delay} className="flex h-full flex-col">
        <h3 className="display text-3xl">{title}</h3>
        <p className="text-muted mt-3 max-w-sm text-sm">{text}</p>
        <div className="mt-6 flex-1">{children}</div>
      </Reveal>
    </GlowCell>
  );
}

function ExampleTag() {
  return (
    <span className="border-line-strong text-muted mb-3 inline-block rounded-full border px-2.5 py-0.5 text-xs">
      Example
    </span>
  );
}

/* ---- Discover: the real feed, nothing invented ----------------------------------------- */

function Chip({ name, value }: { name: string; value: number | null }) {
  return (
    <span className="bg-raised flex flex-col items-center rounded-lg px-2.5 py-1 text-center">
      <span className="text-muted text-[0.65rem] leading-tight">{name}</span>
      <span className="num text-sm font-semibold">{value === null ? '—' : value}</span>
    </span>
  );
}

function DiscoverCell() {
  const feed = useQuery({
    queryKey: ['feed-preview'],
    queryFn: () => getFeedPage('feed', DEFAULT_CONTROLS),
    staleTime: 60_000,
  });
  const rows = feed.data?.data.slice(0, 4) ?? [];
  const latest = rows.map((row) => row.asOf).find((at): at is string => at !== null);

  return (
    <GlowCell className="border-line flex flex-col border-b p-6 sm:p-8 lg:col-span-2 lg:border-r">
      <Reveal className="flex h-full flex-col">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="display text-3xl">Found and checked recently</h3>
            <p className="text-muted mt-3 max-w-md text-sm">
              Straight from Discover.{' '}
              {feed.data ? `The feed updates ${feed.data.meta.updatedEvery}.` : ''}
            </p>
          </div>
          <Link
            href="/discover"
            className="text-accent inline-flex items-center gap-1 text-sm font-semibold"
          >
            Open Discover <Icon name="chevron" />
          </Link>
        </div>

        <div className="mt-6 flex-1">
          {feed.isPending && (
            <div role="status" className="space-y-2">
              <span className="sr-only">Loading discovery feed</span>
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-14" />
              ))}
            </div>
          )}
          {feed.isError && (
            <p className="text-muted text-sm">
              The discovery feed could not be loaded. You can still paste a token address above.
            </p>
          )}
          {feed.isSuccess && rows.length === 0 && (
            <p className="text-muted text-sm">
              No tokens in the feed yet. They appear here once DegenGuard has found and checked
              them.
            </p>
          )}
          <ul className="space-y-2">
            {rows.map((row, index) => (
              <motion.li
                key={row.mint}
                initial={{ opacity: 0, x: -16 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: 0.1 + index * 0.08, ease: EASE }}
              >
                <Link
                  href={`/t/${row.mint}`}
                  className="border-line bg-surface/60 hover:border-line-strong hover:bg-raised/60 flex items-center gap-3 rounded-xl border p-3 transition-colors"
                >
                  <TokenAvatar mint={row.mint} symbol={row.symbol} imageUrl={row.imageUrl} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {row.symbol ? `$${row.symbol}` : shortAddress(row.mint)}
                    </span>
                    <span className="text-muted block truncate font-mono text-xs">
                      {shortAddress(row.mint)}
                    </span>
                  </span>
                  <span className="flex gap-1.5">
                    <Chip name="Entry" value={row.scores.entry} />
                    <Chip name="Safety" value={row.scores.safety} />
                    <Chip name="Exit" value={row.scores.exitability} />
                  </span>
                </Link>
              </motion.li>
            ))}
          </ul>
          {latest && (
            <p className="text-muted mt-3 text-xs">
              Newest check in this list: <AsOf at={latest} />
            </p>
          )}
        </div>
      </Reveal>
    </GlowCell>
  );
}

/* ---- Warning signs ----------------------------------------------------------------------- */

const FLAGS = [
  { severity: 'high', text: 'Anyone can still create more of this token' },
  { severity: 'warning', text: 'A few wallets hold most of the supply' },
  { severity: 'info', text: 'The pool is less than a day old' },
] as const;

function FlagsCell() {
  return (
    <Cell
      title="Warning signs, in plain words"
      text="Every flag says what was found and how serious it is. A critical one caps the scores, so a hot chart cannot hide it."
      className="lg:border-b"
    >
      <ExampleTag />
      <ul className="fade-bottom space-y-2">
        {FLAGS.map((flag, index) => (
          <motion.li
            key={flag.text}
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.25 + index * 0.18, ease: EASE }}
            className="border-line bg-surface/60 flex items-center justify-between gap-3 rounded-xl border p-3"
          >
            <span className="text-sm">{flag.text}</span>
            <SeverityBadge severity={flag.severity} />
          </motion.li>
        ))}
      </ul>
    </Cell>
  );
}

/* ---- Alerts ------------------------------------------------------------------------------ */

const ALERT_TEXT =
  'Liquidity for $EXAMPLE fell by about a third in 20 minutes. Selling the amount you set would now lose more to price impact than before. Data read 3 minutes ago.';

function AlertCell() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: '0px 0px -15% 0px' });
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (!seen) return;
    const timer = setInterval(() => {
      setShown((n) => {
        if (n >= ALERT_TEXT.length) {
          clearInterval(timer);
          return n;
        }
        return n + 2;
      });
    }, 28);
    return () => {
      clearInterval(timer);
    };
  }, [seen]);

  return (
    <Cell
      title="Told when it gets worse"
      text="Watch a token and get a message on the web or in Telegram, with the evidence and the age of the data."
      className="lg:border-r"
      delay={0.05}
    >
      <ExampleTag />
      <div ref={ref} className="fade-bottom">
        <div className="border-line bg-surface/60 rounded-2xl rounded-tl-sm border p-4">
          <p className="text-sm font-semibold">DegenGuard alert</p>
          <p className="text-muted mt-1 min-h-28 text-sm" aria-label={ALERT_TEXT}>
            <span aria-hidden>{ALERT_TEXT.slice(0, shown)}</span>
            <span
              aria-hidden
              className={cn(
                'bg-accent ml-0.5 inline-block h-4 w-0.5 translate-y-0.5',
                shown >= ALERT_TEXT.length && 'animate-pulse',
              )}
            />
          </p>
        </div>
      </div>
    </Cell>
  );
}

/* ---- Fresh, stale and missing are different ------------------------------------------------ */

const STATES = [
  { word: 'Fresh', text: 'Read recently, used as is', dot: 'bg-good' },
  { word: 'Stale', text: 'Older than it should be, flagged', dot: 'bg-caution' },
  { word: 'Missing', text: 'Not available, never counted as zero', dot: 'bg-line-strong' },
] as const;

function DataAgeCell() {
  const [active, setActive] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setActive((n) => (n + 1) % STATES.length);
    }, 2400);
    return () => {
      clearInterval(timer);
    };
  }, []);

  return (
    <Cell
      title="Old data is shown as old"
      text="Fresh, stale and missing are three different things. Every score says which, and when it was read."
      className="lg:border-r"
      delay={0.1}
    >
      <ExampleTag />
      <ul className="space-y-2">
        {STATES.map((state, index) => (
          <li
            key={state.word}
            className="border-line relative flex items-center gap-3 rounded-xl border p-3"
          >
            {active === index && (
              <motion.span
                layoutId="data-state"
                transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                className="border-accent/60 bg-brand/10 absolute inset-0 rounded-xl border"
              />
            )}
            <span className={cn('relative size-2.5 rounded-full', state.dot)} />
            <span className="relative">
              <span className="block text-sm font-semibold">{state.word}</span>
              <span className="text-muted block text-xs">{state.text}</span>
            </span>
          </li>
        ))}
      </ul>
    </Cell>
  );
}

/* ---- Hands off --------------------------------------------------------------------------- */

const NEVER = ['Trades for you', 'Holds your funds', 'Asks for keys or a seed phrase'];

function HandsOffCell() {
  return (
    <Cell
      title="Hands off your money"
      text="DegenGuard only reads and explains. A wallet is optional, and it only signs a message to prove it is yours."
      delay={0.15}
    >
      <ul className="space-y-2">
        {NEVER.map((line, index) => (
          <motion.li
            key={line}
            initial={{ opacity: 0, x: 16 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.2 + index * 0.12, ease: EASE }}
            className="border-line flex items-center justify-between gap-3 rounded-xl border p-3"
          >
            <span className="text-sm">{line}</span>
            <span className="text-good-fg inline-flex items-center gap-1.5 text-sm font-semibold">
              <svg viewBox="0 0 20 20" className="size-4" fill="none" aria-hidden>
                <motion.path
                  d="M4 10.5l4 4 8-9"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  whileInView={{ pathLength: 1 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: 0.5 + index * 0.12 }}
                />
              </svg>
              Never
            </span>
          </motion.li>
        ))}
      </ul>
    </Cell>
  );
}

export function Bento() {
  return (
    <section aria-labelledby="features" className="rule-b">
      <SectionHead
        id="features"
        first="Everything you need"
        second="to stay out of trouble."
        aside="One place to find tokens, check them, keep watch, and understand why something changed."
      />
      <div className="grid lg:grid-cols-3">
        <DiscoverCell />
        <FlagsCell />
        <AlertCell />
        <DataAgeCell />
        <HandsOffCell />
      </div>
    </section>
  );
}
