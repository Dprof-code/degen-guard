import type { FeedScore, FeedSource } from '@degenguard/database';
import { FLAG_CATALOGUE } from '@degenguard/risk-engine';
import { FEED, FlagCode, Severity } from '@degenguard/shared';
import type { FeedResponse, FeedRow, ScreenerQuery } from '@degenguard/validation';

const HOUR_MS = 3_600_000;
const SEVERITY_RANK = Object.fromEntries(Severity.map((s, i) => [s, i])) as Record<
  Severity,
  number
>;

const known = (code: string): code is FlagCode => (FlagCode as readonly string[]).includes(code);

/** The most severe flag on the token's scores; ties keep the catalogue order. */
function topFlag(scores: FeedSource['scores']): FeedRow['topFlag'] {
  const codes = new Set(
    [scores.entry, scores.safety, scores.exitability].flatMap((score) => score?.flags ?? []),
  );
  let best: FeedRow['topFlag'] = null;
  for (const code of FlagCode) {
    if (!codes.has(code) || !known(code)) continue;
    const { severity, message } = FLAG_CATALOGUE[code];
    if (!best || SEVERITY_RANK[severity] > SEVERITY_RANK[best.severity]) {
      best = { code, severity, message };
    }
  }
  return best;
}

/**
 * "Strong momentum · High risk" (PRD §7.2): a strong Entry never hides a weak Safety. Both
 * scores must exist; a missing score gives no label, and no pretence of either.
 */
export function tradeOffLabel(entry: number | null, safety: number | null): string | null {
  if (entry === null || safety === null || entry < FEED.momentumMinEntry) return null;
  if (safety < FEED.highRiskSafetyBelow) return 'Strong momentum · High risk';
  if (safety < FEED.cautionSafetyBelow) return 'Strong momentum · Caution';
  return null;
}

const value = (score: FeedScore | null) => score?.value ?? null;

/** Last 6 hours' volume per hour compared with the last 24 hours' per hour; 0.2 means 20 % up. */
export function volumeGrowth(volume6h: string | null, volume24h: string | null): number | null {
  if (volume6h === null || volume24h === null) return null;
  const six = Number(volume6h);
  const day = Number(volume24h);
  if (!Number.isFinite(six) || !Number.isFinite(day) || day <= 0) return null;
  return six / 6 / (day / 24) - 1;
}

type Ranked = { row: FeedRow; source: FeedSource; growth: number | null };

function toRow(source: FeedSource, now: Date): Ranked {
  const entry = value(source.scores.entry);
  const safety = value(source.scores.safety);
  const flag = topFlag(source.scores);
  const tradeOff = tradeOffLabel(entry, safety);
  const asOf = [source.scores.entry, source.scores.safety, source.scores.exitability]
    .map((s) => s?.asOf)
    .filter((d): d is Date => d !== undefined)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const row: FeedRow = {
    mint: source.mint,
    symbol: source.symbol,
    name: source.name,
    imageUrl: source.imageUrl,
    scores: { entry, safety, exitability: value(source.scores.exitability) },
    labels: {
      entry: source.scores.entry?.label ?? null,
      safety: source.scores.safety?.label ?? null,
      exitability: source.scores.exitability?.label ?? null,
    },
    tradeOff,
    topPick: tradeOff === null,
    critical: flag?.severity === 'critical',
    topFlag: flag,
    liquidityUsd: source.liquidityUsd,
    volume24hUsd: source.volume24hUsd,
    poolAgeHours: source.poolCreatedAt
      ? Math.max(
          0,
          Math.round(((now.getTime() - source.poolCreatedAt.getTime()) / HOUR_MS) * 10) / 10,
        )
      : null,
    liquidityChange6hPct: source.liquidityChange6hPct,
    onLaunchpad: source.onLaunchpad,
    asOf: (asOf ?? source.observedAt)?.toISOString() ?? null,
  };
  return { row, source, growth: volumeGrowth(source.volume6hUsd, source.volume24hUsd) };
}

const atLeast = (actual: number | null, min: number | undefined) =>
  min === undefined || (actual !== null && actual >= min);
const atMost = (actual: number | null, max: number | undefined) =>
  max === undefined || (actual !== null && actual <= max);
const money = (v: string | null) => (v === null ? null : Number(v));

/** A filter on a figure that is missing never passes: missing is not zero. */
function passes({ row, source, growth }: Ranked, q: ScreenerQuery): boolean {
  if (q.hideCritical && row.critical) return false;

  const age = row.poolAgeHours;
  const liquidity = money(row.liquidityUsd);
  if (q.tab === 'emerging' && !(age !== null && age < FEED.emergingMaxPoolAgeHours)) return false;
  if (q.tab === 'momentum' && !atLeast(row.scores.entry, FEED.momentumMinEntry)) return false;
  if (
    q.tab === 'liquidity_growth' &&
    !atLeast(row.liquidityChange6hPct, FEED.liquidityGrowthMinPct)
  ) {
    return false;
  }
  if (
    q.tab === 'established' &&
    !(
      age !== null &&
      age > FEED.establishedMinPoolAgeHours &&
      liquidity !== null &&
      liquidity > FEED.establishedMinLiquidityUsd
    )
  ) {
    return false;
  }

  if (!atLeast(liquidity, q.minLiquidityUsd)) return false;
  if (!atLeast(money(row.volume24hUsd), q.minVolume24hUsd)) return false;
  if (!atLeast(row.scores.entry, q.minEntry)) return false;
  if (!atLeast(row.scores.safety, q.minSafety)) return false;
  if (!atLeast(age, q.poolAgeMinH) || !atMost(age, q.poolAgeMaxH)) return false;
  if (
    q.maxLiqDrawdown6hPct !== undefined &&
    !atMost(source.liquidityDrawdown6hPct, q.maxLiqDrawdown6hPct)
  ) {
    return false;
  }
  if (q.volumeTrend === 'positive' && !(growth !== null && growth > 0)) return false;
  if (q.launchpad === 'exclude' && row.onLaunchpad === true) return false;
  if (q.launchpad === 'only' && row.onLaunchpad !== true) return false;
  return true;
}

const sortKey = (item: Ranked, sort: ScreenerQuery['sort']): number | null => {
  switch (sort) {
    case 'entry':
      return item.row.scores.entry;
    case 'safety':
      return item.row.scores.safety;
    case 'liquidity':
      return money(item.row.liquidityUsd);
    case 'volume_growth':
      return item.growth;
    case 'recent':
      return item.source.publishedAt.getTime();
  }
};

/**
 * Highest first, a missing value last, then by address so the order is stable. When ranking
 * by Entry, a trade-off token goes after every other token: it is never a top pick.
 */
function compare(sort: ScreenerQuery['sort']) {
  return (a: Ranked, b: Ranked): number => {
    if (sort === 'entry' && a.row.topPick !== b.row.topPick) return a.row.topPick ? -1 : 1;
    const x = sortKey(a, sort);
    const y = sortKey(b, sort);
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      return y - x;
    }
    return a.row.mint.localeCompare(b.row.mint);
  };
}

type Cursor = { m: string; i: number };
const encodeCursor = (cursor: Cursor) => Buffer.from(JSON.stringify(cursor)).toString('base64url');
function decodeCursor(text: string | undefined): Cursor | null {
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { m, i } = parsed as Record<string, unknown>;
    return typeof m === 'string' && typeof i === 'number' && Number.isInteger(i) && i >= 0
      ? { m, i }
      : null;
  } catch {
    return null;
  }
}

/** Where the page after a cursor starts: after the row it named, wherever that row moved to. */
function startAfter(list: Ranked[], cursor: Cursor | null): number {
  if (!cursor) return 0;
  const at = list.findIndex((item) => item.row.mint === cursor.m);
  return at >= 0 ? at + 1 : Math.min(cursor.i + 1, list.length);
}

/** The feed and the screener are one query: the screener passes the extra filters (PRD §7.3). */
export function buildFeed(sources: FeedSource[], query: ScreenerQuery, now: Date): FeedResponse {
  const list = sources
    .map((source) => toRow(source, now))
    .filter((item) => passes(item, query))
    .sort(compare(query.sort));

  const start = startAfter(list, decodeCursor(query.cursor));
  const page = list.slice(start, start + query.limit);
  const hasMore = start + page.length < list.length;
  const last = page.at(-1);
  return {
    data: page.map((item) => item.row),
    meta: {
      nextCursor:
        hasMore && last ? encodeCursor({ m: last.row.mint, i: start + page.length - 1 }) : null,
      hasMore,
      updatedEvery: FEED.updatedEvery,
    },
  };
}
