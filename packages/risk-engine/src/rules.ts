// MONITORING §7. Pure: the caller supplies the clock, the history and each rule's memory.
import { toNumber } from '@degenguard/indicators';
import { usable } from '@degenguard/scoring';
import type { FlagCode, RiskRuleCode, Severity, TokenObservationSet } from '@degenguard/shared';

import { RULE_THRESHOLDS as T } from './config/rules.js';

export type Confirmation = 'none' | 'fetch' | 'consecutive';
export type Memo = Record<string, unknown>;

export type Detection = {
  rule: RiskRuleCode;
  /** null: the inputs were missing, so the rule's state must not change. */
  firing: boolean | null;
  severity: Severity;
  confirmation: Confirmation;
  /** metric, before, after, window, threshold and the observedAt values it came from. */
  evidence: Record<string, unknown>;
  /** What the rule wants remembered for the next evaluation. */
  memo?: Memo;
};

export type RuleInput = {
  set: TokenObservationSet;
  now: Date;
  tier: 1 | 2 | 3 | null;
  /** Critical flags of the current assessment. */
  criticalFlags: FlagCode[];
  safety: { value: number | null; confidence: 'low' | 'medium' | 'high' };
  memos: Partial<Record<RiskRuleCode, Memo>>;
};

const MIN = 60_000;
const num = (value: string | null | undefined) => toNumber(value ?? null);
const rank = (label: 'low' | 'medium' | 'high') => ['low', 'medium', 'high'].indexOf(label);

type Point = { at: number; usd: number };

/** The liquidity history plus the current value, oldest first. */
function liquidityPoints(set: TokenObservationSet): { points: Point[]; current: number | null } {
  const current = num(usable(set.liquidityUsd));
  const history = usable(set.liquiditySeries) ?? [];
  const points = history.flatMap(({ at, liquidityUsd }) => {
    const usd = num(liquidityUsd);
    return usd === null ? [] : [{ at: Date.parse(at), usd }];
  });
  return { points, current };
}

const none = (rule: RiskRuleCode, severity: Severity, confirmation: Confirmation): Detection => ({
  rule,
  firing: null,
  severity,
  confirmation,
  evidence: {},
});

function liqDropFast({ set, now }: RuleInput): Detection {
  const { points, current } = liquidityPoints(set);
  const cut = now.getTime() - T.liqDropFast.windowMin * MIN;
  const before = [...points].reverse().find((p) => p.at <= cut);
  if (current === null || !before || cut - before.at > T.liqDropFast.maxAgeMin * MIN) {
    return none('R_LIQ_DROP_FAST', 'high', 'fetch');
  }
  const ratio = before.usd > 0 ? current / before.usd : 1;
  const critical = ratio <= T.liqDropFast.criticalRatio || current < T.liqFloorUsd;
  return {
    rule: 'R_LIQ_DROP_FAST',
    firing: ratio <= T.liqDropFast.ratio,
    severity: critical ? 'critical' : 'high',
    confirmation: 'fetch',
    evidence: {
      metric: 'liquidityUsd',
      before: before.usd,
      after: current,
      ratio,
      window: `${String(T.liqDropFast.windowMin)}m`,
      threshold: T.liqDropFast.ratio,
      beforeObservedAt: new Date(before.at).toISOString(),
      observedAt: set.liquidityUsd.observedAt,
    },
  };
}

function liqDropSlow({ set, now }: RuleInput): Detection {
  const { points, current } = liquidityPoints(set);
  const since = now.getTime() - T.liqDropSlow.windowHours * 3_600_000;
  const recent = points.filter((p) => p.at >= since);
  const peak = recent.reduce((max, p) => Math.max(max, p.usd), 0);
  if (current === null || peak <= 0) return none('R_LIQ_DROP_SLOW', 'high', 'consecutive');
  const ratio = current / peak;
  return {
    rule: 'R_LIQ_DROP_SLOW',
    firing: ratio <= T.liqDropSlow.ratio,
    severity: 'high',
    confirmation: 'consecutive',
    evidence: {
      metric: 'liquidityUsd',
      before: peak,
      after: current,
      ratio,
      window: `${String(T.liqDropSlow.windowHours)}h`,
      threshold: T.liqDropSlow.ratio,
      observedAt: set.liquidityUsd.observedAt,
    },
  };
}

function liqFloor({ set }: RuleInput): Detection {
  const { current } = liquidityPoints(set);
  if (current === null) return none('R_LIQ_FLOOR', 'critical', 'consecutive');
  return {
    rule: 'R_LIQ_FLOOR',
    firing: current < T.liqFloorUsd,
    severity: 'critical',
    confirmation: 'consecutive',
    evidence: {
      metric: 'liquidityUsd',
      after: current,
      threshold: T.liqFloorUsd,
      observedAt: set.liquidityUsd.observedAt,
    },
  };
}

function sellPressure({ set }: RuleInput): Detection {
  const buy = num(usable(set.buyVolumeUsd.h1));
  const sell = num(usable(set.sellVolumeUsd.h1));
  const sellers1 = usable(set.txns.h1)?.sellers ?? null;
  const sellers24 = usable(set.txns.h24)?.sellers ?? null;
  const price = usable(set.priceChange.h1);
  if (buy === null || sell === null || sellers1 === null || sellers24 === null || price === null) {
    return none('R_SELL_PRESSURE', 'high', 'none');
  }
  const total = buy + sell;
  const share = total > 0 ? sell / total : 0;
  const hourly = sellers24 / 24;
  const surge = hourly > 0 ? sellers1 / hourly : 0;
  return {
    rule: 'R_SELL_PRESSURE',
    firing:
      share >= T.sellPressure.sellShare &&
      surge >= T.sellPressure.sellerSurge &&
      price <= T.sellPressure.priceH1Pct,
    severity: 'high',
    confirmation: 'none',
    evidence: {
      metric: 'sellShareH1',
      after: share,
      sellerSurge: surge,
      priceChangeH1Pct: price,
      window: '1h',
      threshold: T.sellPressure,
      observedAt: set.sellVolumeUsd.h1.observedAt,
    },
  };
}

function priceCrash({ set, now }: RuleInput): Detection {
  const change = usable(set.priceChange.m15);
  const candles = usable(set.candles5m);
  if (change === null || candles === null) return none('R_PRICE_CRASH', 'high', 'fetch');
  const since = now.getTime() - T.priceCrash.volumeWindowMin * MIN;
  const volume = candles
    .filter((c) => Date.parse(c.ts) >= since)
    .reduce((sum, c) => sum + (num(c.volumeUsd) ?? 0), 0);
  return {
    rule: 'R_PRICE_CRASH',
    firing: change <= T.priceCrash.m15Pct && volume > 0,
    severity: 'high',
    confirmation: 'fetch',
    evidence: {
      metric: 'priceChangeM15Pct',
      after: change,
      volumeUsdM15: volume,
      window: '15m',
      threshold: T.priceCrash.m15Pct,
      observedAt: set.priceChange.m15.observedAt,
    },
  };
}

type HolderMemo = { holders: { address: string; pct: number }[]; observedAt: string | null };

function largeHolderExit({ set, memos }: RuleInput): Detection {
  const rule = 'R_LARGE_HOLDER_EXIT';
  const list = usable(set.topHolders);
  if (list === null) return none(rule, 'high', 'none');
  const holders = list.flatMap((h) => {
    const pct = num(h.percentage);
    // Pools, burn wallets and labelled exchange accounts are not people selling.
    const known = h.label !== null || h.address === set.primaryPool.address;
    return pct === null || known ? [] : [{ address: h.address, pct }];
  });
  const observedAt = set.topHolders.observedAt;
  const previous = memos[rule] as HolderMemo | undefined;
  const memo: HolderMemo = { holders, observedAt };
  // The same snapshot seen twice says nothing new.
  if (previous?.observedAt === observedAt) {
    return { rule, firing: null, severity: 'high', confirmation: 'none', evidence: {} };
  }
  const exited = previous
    ? previous.holders.flatMap((before) => {
        if (before.pct < T.largeHolderExit.minSharePct) return [];
        const now = holders.find((h) => h.address === before.address)?.pct ?? 0;
        const reduction = 1 - now / before.pct;
        return reduction >= T.largeHolderExit.minReduction
          ? [{ address: before.address, before: before.pct, after: now, reduction }]
          : [];
      })
    : [];
  return {
    rule,
    firing: previous ? exited.length > 0 : false,
    severity: 'high',
    confirmation: 'none',
    evidence: {
      metric: 'holderSharePct',
      holders: exited,
      threshold: T.largeHolderExit,
      observedAt,
    },
    memo,
  };
}

function largeSell({ set }: RuleInput): Detection {
  const liquidity = num(usable(set.liquidityUsd));
  const trades = usable(set.trades);
  if (liquidity === null || liquidity <= 0 || trades === null) {
    return none('R_LARGE_SELL', 'warning', 'none');
  }
  const limit = liquidity * T.largeSell.shareOfLiquidity;
  const largest = trades
    .filter((t) => t.kind === 'sell')
    .reduce((max, t) => Math.max(max, num(t.volumeUsd) ?? 0), 0);
  return {
    rule: 'R_LARGE_SELL',
    firing: largest >= limit,
    severity: 'warning',
    confirmation: 'none',
    evidence: {
      metric: 'sellUsd',
      after: largest,
      liquidityUsd: liquidity,
      threshold: T.largeSell.shareOfLiquidity,
      observedAt: set.trades.observedAt,
    },
  };
}

type AuthorityMemo = { mint?: string; freeze?: string; delegate?: boolean; hook?: boolean };

function authorityChange({ set, memos }: RuleInput): Detection {
  const rule = 'R_AUTHORITY_CHANGE';
  const mint = usable(set.mintAuthority);
  const freeze = usable(set.freezeAuthority);
  const extensions = usable(set.token2022Extensions);
  const previous = memos[rule] as AuthorityMemo | undefined;
  const memo: AuthorityMemo = {
    ...(mint ? { mint } : previous?.mint ? { mint: previous.mint } : {}),
    ...(freeze ? { freeze } : previous?.freeze ? { freeze: previous.freeze } : {}),
    ...(extensions
      ? { delegate: extensions.permanentDelegate, hook: extensions.transferHook }
      : { ...(previous?.delegate !== undefined ? { delegate: previous.delegate } : {}) }),
  };
  const changes = [
    previous?.mint === 'revoked' && mint === 'active' ? 'mintAuthority' : null,
    previous?.freeze === 'revoked' && freeze === 'active' ? 'freezeAuthority' : null,
    previous?.delegate === false && extensions?.permanentDelegate ? 'permanentDelegate' : null,
    previous?.hook === false && extensions?.transferHook ? 'transferHook' : null,
  ].filter((c): c is string => c !== null);
  if (!previous) {
    return { rule, firing: false, severity: 'critical', confirmation: 'fetch', evidence: {}, memo };
  }
  return {
    rule,
    firing: changes.length > 0,
    severity: 'critical',
    confirmation: 'fetch',
    evidence: { metric: 'authority', changes, observedAt: set.mintAuthority.observedAt },
    memo,
  };
}

type FlagMemo = { critical: FlagCode[] };

function newCriticalFlag({ criticalFlags, memos }: RuleInput): Detection {
  const rule = 'R_NEW_CRITICAL_FLAG';
  const previous = memos[rule] as FlagMemo | undefined;
  const added = criticalFlags.filter((flag) => !previous?.critical.includes(flag));
  // A flag already present when monitoring began is not new.
  const memo: FlagMemo = { critical: criticalFlags };
  return {
    rule,
    firing: previous ? added.length > 0 : false,
    severity: 'critical',
    confirmation: 'none',
    evidence: { metric: 'flags', added },
    memo,
  };
}

type SafetyMemo = { history: { at: number; value: number }[] };

function safetyDrop({ safety, now, memos }: RuleInput): Detection {
  const rule = 'R_SAFETY_DROP';
  const previous = memos[rule] as SafetyMemo | undefined;
  const since = now.getTime() - T.safetyDrop.windowMin * MIN;
  const kept = (previous?.history ?? []).filter((h) => h.at >= since);
  const trusted = safety.value !== null && rank(safety.confidence) >= rank('medium');
  const history =
    trusted && safety.value !== null ? [...kept, { at: now.getTime(), value: safety.value }] : kept;
  const memo: SafetyMemo = { history };
  if (!trusted || safety.value === null) return { ...none(rule, 'high', 'none'), memo };
  const peak = kept.reduce((max, h) => Math.max(max, h.value), safety.value);
  return {
    rule,
    firing: peak - safety.value >= T.safetyDrop.points,
    severity: 'high',
    confirmation: 'none',
    evidence: {
      metric: 'safetyScore',
      before: peak,
      after: safety.value,
      window: `${String(T.safetyDrop.windowMin)}m`,
      threshold: T.safetyDrop.points,
    },
    memo,
  };
}

function dataStale({ set, now, tier }: RuleInput): Detection {
  if (tier !== 1) return { ...none('R_DATA_STALE', 'info', 'none'), firing: false };
  const at = set.liquidityUsd.observedAt;
  const age = at === null ? null : now.getTime() - Date.parse(at);
  return {
    rule: 'R_DATA_STALE',
    firing: age === null ? true : age > T.dataStale.maxAgeMin * MIN,
    severity: 'info',
    confirmation: 'none',
    evidence: {
      metric: 'poolDataAgeS',
      after: age === null ? null : Math.round(age / 1000),
      observedAt: at,
    },
  };
}

export function detectRules(input: RuleInput): Detection[] {
  return [
    liqDropFast(input),
    liqDropSlow(input),
    liqFloor(input),
    sellPressure(input),
    priceCrash(input),
    largeHolderExit(input),
    largeSell(input),
    authorityChange(input),
    newCriticalFlag(input),
    safetyDrop(input),
    dataStale(input),
  ];
}
