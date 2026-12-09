import { createHash } from 'node:crypto';

import type { AiSubject } from '@degenguard/shared';

export type EvidenceValue = string | number | boolean;

/**
 * The only facts Claude sees. Keys are dotted names the answer cites (`liquidity.before`).
 * A value that is not known is left out and listed in `missing`: missing is never zero.
 * Keys starting with `time.` hold timestamps; they are shown but do not change the hash.
 */
export type EvidencePack = {
  subject: AiSubject;
  facts: Record<string, EvidenceValue>;
  missing: string[];
};

type Entries = Record<string, EvidenceValue | null | undefined>;

function pack(subject: AiSubject, entries: Entries): EvidencePack {
  const facts: Record<string, EvidenceValue> = {};
  const missing: string[] = [];
  for (const [key, value] of Object.entries(entries)) {
    if (value === undefined) continue;
    if (value === null || (typeof value === 'number' && !Number.isFinite(value))) missing.push(key);
    else facts[key] = value;
  }
  return { subject, facts, missing };
}

/** Same evidence gives the same hash, whatever the key order or the refresh times (FR-AI-02). */
export function evidenceHash(p: EvidencePack): string {
  const stable = Object.keys(p.facts)
    .filter((key) => !key.startsWith('time.'))
    .sort()
    .map((key) => [key, p.facts[key]]);
  return createHash('sha256')
    .update(JSON.stringify([p.subject, stable, [...p.missing].sort()]))
    .digest('hex');
}

export type ScoreSet = { entry: number | null; safety: number | null; exitability: number | null };
export type FlagInput = { code: string; severity: string };

const scoreEntries = (scores: ScoreSet): Entries => ({
  'score.entry': scores.entry,
  'score.safety': scores.safety,
  'score.exitability': scores.exitability,
});

const flagEntries = (flags: FlagInput[]): Entries => ({
  'flags.count': flags.length,
  ...Object.fromEntries(flags.map((flag) => [`flag.${flag.code}`, flag.severity])),
});

/** Flattens an event's evidence JSON to dotted keys, adding a percent change for each before/after pair. */
function flatten(prefix: string, value: unknown, into: Entries): void {
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
    into[prefix] = value;
    return;
  }
  if (value === null) {
    into[prefix] = null;
    return;
  }
  if (typeof value !== 'object' || Array.isArray(value)) return;
  const object = value as Record<string, unknown>;
  for (const [key, inner] of Object.entries(object)) flatten(`${prefix}.${key}`, inner, into);
  const { before, after } = object;
  if (typeof before === 'number' && typeof after === 'number' && before !== 0) {
    into[`${prefix}.changePct`] = Math.round(((after - before) / Math.abs(before)) * 1000) / 10;
  }
}

export type AlertEventEvidenceInput = {
  title: string;
  plainSummary: string;
  severity: string;
  ruleCode: string | null;
  detectedAt: string;
  sourceObservedAt: string | null;
  /** The event's stored evidence: metric, before, after, window, threshold, and so on. */
  evidence: unknown;
  symbol: string | null;
  scores: ScoreSet;
  flags: FlagInput[];
};

export function alertEventPack(input: AlertEventEvidenceInput): EvidencePack {
  const entries: Entries = {
    'event.title': input.title,
    'event.summary': input.plainSummary,
    'event.severity': input.severity,
    'event.rule': input.ruleCode,
    'token.symbol': input.symbol,
    'time.detectedAt': input.detectedAt,
    'time.sourceObservedAt': input.sourceObservedAt,
    ...scoreEntries(input.scores),
    ...flagEntries(input.flags),
  };
  flatten('evidence', input.evidence, entries);
  return pack('alert_event', entries);
}

export type TokenEvidenceInput = {
  symbol: string | null;
  asOf: string;
  scores: ScoreSet;
  labels: { entry: string | null; safety: string | null; exitability: string | null };
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  poolAgeHours: number | null;
  priceUsd: number | null;
  exitSizeUsd: number | null;
  exitLossPct: number | null;
  flags: FlagInput[];
  /** Set for a score-change question: the score and how it moved. */
  change?: { kind: string; before: number | null; after: number | null };
};

export function tokenPack(input: TokenEvidenceInput): EvidencePack {
  const change = input.change;
  const subject: AiSubject = change ? 'score_change' : 'token';
  return pack(subject, {
    'token.symbol': input.symbol,
    'time.asOf': input.asOf,
    ...scoreEntries(input.scores),
    'label.entry': input.labels.entry,
    'label.safety': input.labels.safety,
    'label.exitability': input.labels.exitability,
    'market.liquidityUsd': input.liquidityUsd,
    'market.volume24hUsd': input.volume24hUsd,
    'market.poolAgeHours': input.poolAgeHours,
    'market.priceUsd': input.priceUsd,
    'exit.sizeUsd': input.exitSizeUsd,
    'exit.lossPct': input.exitLossPct,
    ...flagEntries(input.flags),
    ...(change
      ? {
          'change.kind': change.kind,
          'change.before': change.before,
          'change.after': change.after,
        }
      : {}),
  });
}
