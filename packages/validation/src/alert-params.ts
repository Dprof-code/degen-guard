import {
  AlertChannel,
  AlertMode,
  AlertType,
  ScoreKind,
  Severity,
  ThesisState,
} from '@degenguard/shared';
import { z } from 'zod';

// MONITORING §8. Prices and USD amounts are decimal strings; the user may raise the severity
// of a warning-level alert to high.
const decimal = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'Use a positive number')
  .refine((value) => Number(value) > 0, 'Use a number above zero');
const userSeverity = z.enum(['warning', 'high']).optional();
const priceWindow = z.enum(['m15', 'h1', 'h6', 'h24']);

const price = z.object({ priceUsd: decimal, severity: userSeverity });

const confirmations = {
  minVolumeAccel: z.number().positive().max(1000).optional(),
  minLiquidityUsd: decimal.optional(),
  minBuyShare: z.number().min(0).max(1).optional(),
  minSafety: z.number().min(0).max(100).optional(),
};

export const alertParamsSchemas = {
  PRICE_ABOVE: price,
  PRICE_BELOW: price,
  PRICE_CHANGE: z.object({
    pct: z
      .number()
      .min(-1000)
      .max(1000)
      .refine((n) => n !== 0, 'Use a change other than zero'),
    window: priceWindow,
    severity: userSeverity,
  }),
  LIQUIDITY_BELOW: z.object({ liquidityUsd: decimal }),
  LIQUIDITY_CHANGE: z.object({
    pct: z
      .number()
      .min(-100)
      .max(0)
      .refine((n) => n !== 0, 'Use a fall greater than zero'),
    windowMinutes: z.union([z.literal(15), z.literal(60), z.literal(360)]),
  }),
  VOLUME_ABOVE: z.object({
    volumeUsd: decimal,
    window: z.enum(['h1', 'h24']),
    severity: userSeverity,
  }),
  ENTRY_ZONE: z
    .object({ low: decimal, high: decimal, ...confirmations, severity: userSeverity })
    .refine((p) => Number(p.low) < Number(p.high), {
      error: 'The low end must be below the high end',
      path: ['high'],
    }),
  TARGET_HIT: z.union([
    price,
    z.object({ pnlPct: z.number().positive().max(100_000), severity: userSeverity }),
  ]),
  STOP_HIT: z.union([
    price,
    z.object({ pnlPct: z.number().min(-100).max(0), severity: userSeverity }),
  ]),
  SCORE_THRESHOLD: z.object({
    score: z.enum(ScoreKind),
    direction: z.enum(['above', 'below']),
    value: z.number().min(0).max(100),
    positionSizeUsd: decimal.optional(),
    severity: userSeverity,
  }),
  SAFETY_RISK: z.object({ minSeverity: z.enum(Severity).default('high') }),
  THESIS_STATE: z.object({
    states: z.array(z.enum(ThesisState)).min(1).default(['WEAKENING', 'INVALIDATED']),
    severity: userSeverity,
  }),
} as const satisfies Record<AlertType, z.ZodType>;

export function parseAlertParams(type: AlertType, params: unknown) {
  return alertParamsSchemas[type].safeParse(params);
}

// TDD §6.8
export const createAlertSchema = z.object({
  mint: z.string(),
  type: z.enum(AlertType),
  params: z.unknown(),
  mode: z.enum(AlertMode).default('repeat'),
  cooldownMinutes: z.number().int().min(0).max(10_080).default(30),
  channels: z.array(z.enum(AlertChannel)).min(1).default(['web', 'telegram']),
  minSeverityForTelegram: z.enum(Severity).default('high'),
  /** Set by the position page's target and stop shortcuts. */
  positionId: z.uuid().optional(),
});
export type CreateAlert = z.infer<typeof createAlertSchema>;

export const patchAlertSchema = z
  .object({
    params: z.unknown().optional(),
    status: z.enum(['ACTIVE', 'PAUSED']).optional(),
    mode: z.enum(AlertMode).optional(),
    cooldownMinutes: z.number().int().min(0).max(10_080).optional(),
    channels: z.array(z.enum(AlertChannel)).min(1).optional(),
    minSeverityForTelegram: z.enum(Severity).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Send at least one field to change');
export type PatchAlert = z.infer<typeof patchAlertSchema>;

export const alertSchema = z.object({
  id: z.string(),
  mint: z.string(),
  symbol: z.string().nullable(),
  type: z.enum(AlertType),
  params: z.unknown(),
  mode: z.enum(AlertMode),
  cooldownMinutes: z.number().int(),
  channels: z.array(z.enum(AlertChannel)),
  minSeverityForTelegram: z.enum(Severity),
  status: z.enum(['ACTIVE', 'PAUSED', 'FIRED', 'DELETED']),
  /** The position this alert was made from, if any. */
  positionId: z.string().nullable(),
  armed: z.boolean(),
  epoch: z.number().int(),
  lastConditionValue: z.string().nullable(),
  lastEvaluatedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AlertDefinition = z.infer<typeof alertSchema>;

export const alertEventSchema = z.object({
  id: z.string(),
  alertId: z.string().nullable(),
  riskEventId: z.string().nullable(),
  mint: z.string(),
  symbol: z.string().nullable(),
  severity: z.enum(Severity),
  state: z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'SUPERSEDED', 'EXPIRED']),
  title: z.string(),
  plainSummary: z.string(),
  suggestedAction: z.string(),
  evidence: z.unknown(),
  sourceObservedAt: z.string().nullable(),
  detectedAt: z.string(),
  createdAt: z.string(),
  isSimulated: z.boolean(),
});
export type AlertEventView = z.infer<typeof alertEventSchema>;

export const notificationSchema = z.object({
  id: z.string(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
  event: alertEventSchema,
});
export type NotificationView = z.infer<typeof notificationSchema>;

export const eventsQuerySchema = z.object({
  state: z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'SUPERSEDED', 'EXPIRED']).optional(),
  severity: z.enum(Severity).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const readNotificationsSchema = z.union([
  z.object({ ids: z.array(z.string()).min(1).max(200) }),
  z.object({ all: z.literal(true) }),
]);
