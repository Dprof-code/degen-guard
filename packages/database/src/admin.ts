// Operator tools (TDD §5.9–5.10): editable settings with an audit trail, and the figures the
// status page shows. Methodology numbers are never settings (FR-CFG-04); only keys listed in
// DEFAULT_SETTINGS can be changed here.
import { Prisma, type PrismaClient } from './generated/prisma/client.js';
import { DEFAULT_SETTINGS } from './settings.js';

/** Allowed range for each whole-number setting. A key not listed has no range check. */
export const SETTING_RANGES: Readonly<Record<string, { min: number; max: number }>> = {
  'cg.daily_credit_budget': { min: 100, max: 1_000_000 },
  'cg.rate_limit_fraction': { min: 0.1, max: 1 },
  'tiers.t1_cap': { min: 1, max: 100 },
  'tiers.t2_cap': { min: 1, max: 500 },
  'tiers.t3_cap': { min: 1, max: 1000 },
  'tiers.t1_pool_refresh_s': { min: 10, max: 3600 },
  'tiers.t2_pool_refresh_s': { min: 30, max: 7200 },
  'tiers.t3_pool_refresh_s': { min: 60, max: 86_400 },
  'discovery.megafilter_interval_min': { min: 1, max: 1440 },
  'discovery.max_candidates_per_day': { min: 0, max: 10_000 },
  'ai.user_requests_per_hour': { min: 0, max: 1000 },
  'ai.daily_token_budget': { min: 0, max: 100_000_000 },
  'alerts.default_cooldown_min': { min: 1, max: 1440 },
  'guest.analyze_per_10min_per_ip': { min: 1, max: 100 },
};

type Typed = { valueType: string; allowedValues: readonly string[] };

/** What is wrong with a proposed value, in plain words, or null when it is acceptable. */
export function checkSettingValue(key: string, setting: Typed, raw: string): string | null {
  const range = SETTING_RANGES[key];
  switch (setting.valueType) {
    case 'bool':
      return raw === 'true' || raw === 'false' ? null : 'Must be true or false.';
    case 'int':
    case 'decimal': {
      const n = Number(raw);
      if (raw.trim() === '' || !Number.isFinite(n)) return 'Must be a number.';
      if (setting.valueType === 'int' && !Number.isInteger(n)) return 'Must be a whole number.';
      if (range && (n < range.min || n > range.max)) {
        return `Must be between ${String(range.min)} and ${String(range.max)}.`;
      }
      return null;
    }
    case 'enum':
      return setting.allowedValues.includes(raw)
        ? null
        : `Must be one of: ${setting.allowedValues.join(', ')}.`;
    default:
      return raw.length > 0 ? null : 'Must not be empty.';
  }
}

export type SettingRow = {
  key: string;
  valueType: string;
  value: string;
  allowedValues: string[];
  min: number | null;
  max: number | null;
  description: string;
  updatedAt: Date;
};

export async function listSettings(prisma: PrismaClient): Promise<SettingRow[]> {
  const rows = await prisma.systemSetting.findMany({ orderBy: { key: 'asc' } });
  return rows
    .filter((row) => DEFAULT_SETTINGS.some((d) => d.key === row.key))
    .map((row) => ({
      key: row.key,
      valueType: row.valueType,
      value: row.value,
      allowedValues: row.allowedValues,
      min: SETTING_RANGES[row.key]?.min ?? null,
      max: SETTING_RANGES[row.key]?.max ?? null,
      description: row.description,
      updatedAt: row.updatedAt,
    }));
}

export type SettingUpdate =
  | { ok: true; row: SettingRow; oldValue: string }
  | { ok: false; reason: 'unknown_key' }
  | { ok: false; reason: 'invalid'; message: string };

/** Changes one setting and writes the audit row in the same transaction (FR-CFG-03). */
export async function updateSetting(
  prisma: PrismaClient,
  input: { key: string; value: string; reason: string; actorId: string },
): Promise<SettingUpdate> {
  const current = await prisma.systemSetting.findUnique({ where: { key: input.key } });
  if (!current || !DEFAULT_SETTINGS.some((d) => d.key === input.key)) {
    return { ok: false, reason: 'unknown_key' };
  }
  const message = checkSettingValue(input.key, current, input.value);
  if (message !== null) return { ok: false, reason: 'invalid', message };

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.systemSetting.update({
      where: { key: input.key },
      data: { value: input.value, updatedBy: input.actorId },
    });
    await tx.auditEvent.create({
      data: {
        actorUserId: input.actorId,
        action: 'setting.update',
        targetType: 'setting',
        targetId: input.key,
        payloadJson: { old: current.value, new: input.value, reason: input.reason },
      },
    });
    return row;
  });
  return {
    ok: true,
    oldValue: current.value,
    row: {
      key: updated.key,
      valueType: updated.valueType,
      value: updated.value,
      allowedValues: updated.allowedValues,
      min: SETTING_RANGES[updated.key]?.min ?? null,
      max: SETTING_RANGES[updated.key]?.max ?? null,
      description: updated.description,
      updatedAt: updated.updatedAt,
    },
  };
}

export async function writeAudit(
  prisma: PrismaClient,
  event: { actorId: string; action: string; targetType: string; targetId: string; payload: object },
): Promise<void> {
  await prisma.auditEvent.create({
    data: {
      actorUserId: event.actorId,
      action: event.action,
      targetType: event.targetType,
      targetId: event.targetId,
      payloadJson: event.payload,
    },
  });
}

export type Percentiles = { p50: number | null; p95: number | null; samples: number };
export type LatencyWindow = { source: Percentiles; processing: Percentiles; delivery: Percentiles };

type LatencyRow = Record<string, number | bigint | null>;
const pick = (row: LatencyRow | undefined, name: string): Percentiles => ({
  p50: row?.[`${name}_p50`] == null ? null : Number(row[`${name}_p50`]),
  p95: row?.[`${name}_p95`] == null ? null : Number(row[`${name}_p95`]),
  samples: Number(row?.[`${name}_n`] ?? 0),
});

/**
 * Seconds from the source seeing something to us detecting it (source), to the alert existing
 * (processing), and to a Telegram message being sent (delivery). Simulated events are left out.
 */
export async function readLatency(
  prisma: PrismaClient,
  now: Date,
  windowMs: number,
): Promise<LatencyWindow> {
  const since = new Date(now.getTime() - windowMs);
  const rows = await prisma.$queryRaw<LatencyRow[]>(Prisma.sql`
    WITH ev AS (
      SELECT id, source_observed_at, detected_at, created_at
      FROM alert_events
      WHERE is_simulated = false AND created_at >= ${since}
    ),
    sent AS (
      SELECT ev.id, min(l.created_at) AS sent_at
      FROM ev JOIN notification_logs l ON l.alert_event_id = ev.id AND l.status = 'SENT'
      GROUP BY ev.id
    )
    SELECT
      percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM ev.detected_at - ev.source_observed_at))
        FILTER (WHERE ev.source_observed_at IS NOT NULL) AS source_p50,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM ev.detected_at - ev.source_observed_at))
        FILTER (WHERE ev.source_observed_at IS NOT NULL) AS source_p95,
      count(*) FILTER (WHERE ev.source_observed_at IS NOT NULL) AS source_n,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM ev.created_at - ev.detected_at)) AS processing_p50,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM ev.created_at - ev.detected_at)) AS processing_p95,
      count(*) AS processing_n,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM sent.sent_at - ev.created_at))
        FILTER (WHERE sent.sent_at IS NOT NULL) AS delivery_p50,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM sent.sent_at - ev.created_at))
        FILTER (WHERE sent.sent_at IS NOT NULL) AS delivery_p95,
      count(*) FILTER (WHERE sent.sent_at IS NOT NULL) AS delivery_n
    FROM ev LEFT JOIN sent ON sent.id = ev.id
  `);
  const row = rows[0];
  return {
    source: pick(row, 'source'),
    processing: pick(row, 'processing'),
    delivery: pick(row, 'delivery'),
  };
}

/** The newest stored price reading for tokens in each tier, which is when they last refreshed. */
export async function readLastRefreshByTier(
  prisma: PrismaClient,
): Promise<Record<1 | 2 | 3, Date | null>> {
  const rows = await prisma.$queryRaw<{ tier: number; last: Date | null }[]>(Prisma.sql`
    SELECT m.tier, max(s.ingested_at) AS last
    FROM token_monitoring m
    JOIN pools p ON p.token_id = m.token_id
    JOIN pool_snapshots s ON s.pool_id = p.id AND s.is_simulated = false
    GROUP BY m.tier
  `);
  const at = (tier: number) => rows.find((r) => r.tier === tier)?.last ?? null;
  return { 1: at(1), 2: at(2), 3: at(3) };
}

export async function readUsageToday(prisma: PrismaClient, now: Date) {
  const day = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  const rows = await prisma.apiUsageDaily.findMany({ where: { date: day } });
  return rows.map((r) => ({
    provider: r.provider,
    calls: r.calls,
    credits: Number(r.credits),
    errors: r.errors,
    rateLimited: r.rateLimited,
  }));
}
