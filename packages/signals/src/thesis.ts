// The trading thesis and its states (SCORING §7). Deterministic: no model, no clock.
// It describes a setup and what would cancel it. It never tells anyone to act.
import { acceleration, share, swingHigh, swingLow, toNumber, vwap } from '@degenguard/indicators';
import { liquidityChange1h, usable, v1 } from '@degenguard/scoring';
import type { Severity, ThesisState, TokenObservationSet } from '@degenguard/shared';
import type { ScoreResult, Thesis } from '@degenguard/validation';
import { Decimal } from 'decimal.js';

const rules = v1.thesis;
const HOUR_MS = 3_600_000;
const CANDLE_MS = 300_000;

export type ThesisFlag = { code: string; severity: Severity; message: string };

export type ThesisInput = {
  set: TokenObservationSet;
  entry: ScoreResult;
  safety: ScoreResult;
  flags: ThesisFlag[];
};

export type ThesisStep = {
  thesis: Thesis;
  /** The `ThesisStateChanged` event, when a stored thesis moved. */
  change: { from: ThesisState; to: ThesisState } | null;
  /** What has to be stored. A missing or blocked setup that never existed is not. */
  store: 'create' | 'update' | 'none';
};

const LIVE: readonly ThesisState[] = ['ACTIVE', 'CONFIRMED', 'WEAKENING'];

export const isLive = (state: ThesisState) => LIVE.includes(state);

const CONFIRMATIONS = {
  volumeAcceleration: 'Trading in the last hour is well above the day’s average',
  buyShare: 'Most of the last hour’s volume is buying',
  liquidity: 'Liquidity is holding up over the last hour',
  safety: `Safety stays at ${String(rules.confirm.safety)} or more`,
};

const INVALIDATIONS = {
  priceBreak: 'A 5-minute close more than 3 % below the 3-hour low',
  liquidityDrop: `Liquidity falls ${String(rules.invalidate.liquidityDropPct)} % from where it was`,
  safety: `Safety drops below ${String(rules.invalidate.safety)}`,
  critical: 'A critical warning appears',
  entry: `Entry stays below ${String(rules.invalidate.entry)} for two checks in a row`,
};

const amount = (value: string | null) => toNumber(value);
const asDecimal = (value: string | null) => (value === null ? null : new Decimal(value));

function confirmations({ set, safety }: ThesisInput): Thesis['confirmations'] {
  const volume = acceleration(amount(usable(set.volumeUsd.h1)), amount(usable(set.volumeUsd.h24)));
  const buying = share(amount(usable(set.buyVolumeUsd.h1)), amount(usable(set.sellVolumeUsd.h1)));
  const atLeast = (value: number | null, limit: number) => (value === null ? null : value >= limit);
  const met = {
    volumeAcceleration: atLeast(volume, rules.confirm.volumeAcceleration),
    buyShare: atLeast(buying, rules.confirm.buyShare),
    liquidity: atLeast(liquidityChange1h(set), rules.confirm.liquidityChangePct),
    safety: atLeast(safety.value, rules.confirm.safety),
  };
  return Object.entries(CONFIRMATIONS).map(([key, label]) => ({
    key,
    label,
    met: met[key as keyof typeof met],
  }));
}

const warningCodes = (flags: ThesisFlag[]) =>
  flags.filter((f) => f.severity === 'warning' || f.severity === 'high').map((f) => f.code);

const critical = (flags: ThesisFlag[]) => flags.filter((f) => f.severity === 'critical');

function inZone(thesis: Thesis, price: Decimal | null) {
  const zone = thesis.entryZone;
  if (!zone || !price) return false;
  return price.greaterThanOrEqualTo(zone.low) && price.lessThanOrEqualTo(zone.high);
}

function zoneNote(high: string, price: Decimal | null) {
  return price?.greaterThan(high) ? { note: 'Above zone — wait for a pullback' } : {};
}

/** Everything about the moment that can change while a thesis is live. */
function refresh(thesis: Thesis, input: ThesisInput): Thesis {
  const zone = thesis.entryZone;
  const price = asDecimal(usable(input.set.priceUsd));
  return {
    ...thesis,
    confirmations: confirmations(input),
    entryZone: zone && { low: zone.low, high: zone.high, ...zoneNote(zone.high, price) },
  };
}

function blockingReasons({ entry, safety, flags }: ThesisInput): string[] {
  const { entry: minEntry, safety: minSafety } = rules.eligible;
  const reasons = critical(flags).map((f) => f.message);
  if (entry.value === null) reasons.push('Entry score is not available');
  else if (entry.value < minEntry) reasons.push(`Entry below ${String(minEntry)}`);
  if (safety.value === null) reasons.push('Safety score is not available');
  else if (safety.value < minSafety) reasons.push(`Safety below ${String(minSafety)}`);
  if (entry.value !== null && entry.confidence.label === 'low') {
    reasons.push('Not enough data to trust the Entry score');
  }
  return reasons;
}

const none = (state: 'NO_SETUP' | 'BLOCKED', reasons: string[]): Thesis => ({
  state,
  reasons,
  entryZone: null,
  rationale: [],
  confirmations: [],
  invalidations: [],
  referenceLevels: [],
  baseline: null,
  lowEntryStreak: 0,
  createdAt: null,
  expiresAt: null,
  scoringVersion: v1.version,
});

function rationale({ entry, flags }: ThesisInput): Thesis['rationale'] {
  const top = entry.factors
    .flatMap((f) => (f.contribution === null ? [] : [{ ...f, contribution: f.contribution }]))
    .sort((a, b) => b.contribution - a.contribution)
    .slice(0, 3);
  return [
    ...top.map((f) => ({
      kind: 'factor' as const,
      code: f.code,
      text: `${f.name} adds ${String(Math.round(f.contribution))} points to the Entry score`,
    })),
    ...flags
      .filter((f) => f.severity !== 'info')
      .map((f) => ({ kind: 'flag' as const, code: f.code, text: f.message })),
  ];
}

/** A new setup, or why there is none. */
export function createThesis(input: ThesisInput): Thesis {
  const { set, entry, flags } = input;
  const reasons = blockingReasons(input);
  if (critical(flags).length > 0) return none('BLOCKED', reasons);
  if (reasons.length > 0 || entry.value === null) return none('NO_SETUP', reasons);

  const candles = usable(set.candles5m);
  const low = swingLow(candles);
  const high = swingHigh(candles);
  const average = vwap(candles);
  if (!low || !high || !average) return none('NO_SETUP', ['Not enough price history']);

  const thesis: Thesis = {
    ...none('NO_SETUP', []),
    state: 'ACTIVE',
    entryZone: {
      low: Decimal.max(low, average.times(rules.zone.belowVwap)).toSignificantDigits(8).toFixed(),
      high: average.times(rules.zone.aboveVwap).toSignificantDigits(8).toFixed(),
    },
    rationale: rationale(input),
    invalidations: Object.entries(INVALIDATIONS).map(([key, label]) => ({ key, label })),
    referenceLevels: [{ label: 'Recent high (3 h), not a target', priceUsd: high.toFixed() }],
    baseline: {
      entry: entry.value,
      liquidityUsd: usable(set.liquidityUsd),
      swingLowUsd: low.toFixed(),
      warningFlags: warningCodes(flags),
    },
    createdAt: set.asOf,
    expiresAt: new Date(Date.parse(set.asOf) + rules.expiryHours * HOUR_MS).toISOString(),
  };
  return advanceState(refresh(thesis, input), input);
}

/** The last candle that has finished: a forming one has no close yet. */
function lastClose(set: TokenObservationSet): Decimal | null {
  const asOf = Date.parse(set.asOf);
  const closed = usable(set.candles5m)?.filter((c) => Date.parse(c.ts) + CANDLE_MS <= asOf);
  return asDecimal(closed?.at(-1)?.close ?? null);
}

/** Why the setup no longer holds. Missing inputs never cancel it. */
function brokenBy(thesis: Thesis, input: ThesisInput, streak: number): string[] {
  const { set, safety } = input;
  const baseline = thesis.baseline;
  if (!baseline) return [];
  const limits = rules.invalidate;
  const close = lastClose(set);
  const liquidity = asDecimal(usable(set.liquidityUsd));
  const before = asDecimal(baseline.liquidityUsd);

  const broken = {
    priceBreak: close?.lessThan(new Decimal(baseline.swingLowUsd).times(limits.belowSwingLow)),
    liquidityDrop:
      liquidity &&
      before &&
      liquidity.lessThanOrEqualTo(before.times(1 - limits.liquidityDropPct / 100)),
    safety: safety.value !== null && safety.value < limits.safety,
    entry: streak >= limits.entryStreak,
  };
  return Object.entries(broken).flatMap(([key, hit]) =>
    hit === true ? [INVALIDATIONS[key as keyof typeof broken]] : [],
  );
}

/** Moves a live thesis on. Order matters: the end states come first. */
function advanceState(thesis: Thesis, input: ThesisInput): Thesis {
  const { set, entry, flags } = input;
  const baseline = thesis.baseline;
  if (!baseline) return thesis;

  const grave = critical(flags);
  if (grave.length > 0) {
    return { ...thesis, state: 'BLOCKED', reasons: grave.map((f) => f.message) };
  }
  if (thesis.expiresAt !== null && Date.parse(set.asOf) >= Date.parse(thesis.expiresAt)) {
    return { ...thesis, state: 'EXPIRED', reasons: ['The setup is more than 24 hours old'] };
  }

  const low = entry.value !== null && entry.value < rules.invalidate.entry;
  // An Entry score we could not compute neither adds to the run nor ends it.
  const lowEntryStreak =
    entry.value === null ? thesis.lowEntryStreak : low ? thesis.lowEntryStreak + 1 : 0;
  const broken = brokenBy(thesis, input, lowEntryStreak);
  const next = { ...thesis, lowEntryStreak };
  if (broken.length > 0) return { ...next, state: 'INVALIDATED', reasons: broken };

  const fell = entry.value !== null && baseline.entry - entry.value >= rules.weakeningFall;
  const warned = warningCodes(flags).some((code) => !baseline.warningFlags.includes(code));
  if (fell || warned || thesis.state === 'WEAKENING') {
    const reasons =
      fell || warned
        ? [fell ? 'Entry has fallen since the setup' : 'A new warning appeared']
        : thesis.reasons;
    return { ...next, state: 'WEAKENING', reasons };
  }

  const price = asDecimal(usable(set.priceUsd));
  const confirmed = next.confirmations.every((c) => c.met === true) && inZone(next, price);
  return { ...next, state: thesis.state === 'CONFIRMED' || confirmed ? 'CONFIRMED' : 'ACTIVE' };
}

/**
 * One evaluation. A live thesis moves on; once it has ended it stays ended, and the next
 * evaluation looks for a new setup.
 */
export function stepThesis(previous: Thesis | null, input: ThesisInput): ThesisStep {
  if (previous && isLive(previous.state)) {
    const thesis = advanceState(refresh(previous, input), input);
    const change =
      thesis.state === previous.state ? null : { from: previous.state, to: thesis.state };
    return { thesis, change, store: 'update' };
  }
  const thesis = createThesis(input);
  return { thesis, change: null, store: isLive(thesis.state) ? 'create' : 'none' };
}
