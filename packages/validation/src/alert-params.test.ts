import { AlertType } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import {
  alertParamsSchemas,
  createAlertSchema,
  parseAlertParams,
  patchAlertSchema,
} from './alert-params.js';

describe('alert params', () => {
  it('has a schema for every alert type', () => {
    expect(Object.keys(alertParamsSchemas).sort()).toEqual([...AlertType].sort());
  });

  it.each([
    ['PRICE_ABOVE', { priceUsd: '0.0123' }],
    ['PRICE_CHANGE', { pct: -15, window: 'h1' }],
    ['LIQUIDITY_BELOW', { liquidityUsd: '5000' }],
    ['LIQUIDITY_CHANGE', { pct: -30, windowMinutes: 60 }],
    ['VOLUME_ABOVE', { volumeUsd: '100000', window: 'h24' }],
    ['ENTRY_ZONE', { low: '0.0123', high: '0.0131', minVolumeAccel: 1.5, minSafety: 45 }],
    ['STOP_HIT', { priceUsd: '0.9' }],
    ['STOP_HIT', { pnlPct: -20 }],
    ['TARGET_HIT', { pnlPct: 50 }],
    ['SCORE_THRESHOLD', { score: 'safety', direction: 'below', value: 40 }],
    ['SAFETY_RISK', {}],
    ['THESIS_STATE', {}],
  ] as const)('accepts valid %s params', (type, params) => {
    expect(parseAlertParams(type, params).success).toBe(true);
  });

  it.each([
    ['PRICE_ABOVE', { priceUsd: '0' }],
    ['PRICE_ABOVE', { priceUsd: '-1' }],
    ['PRICE_ABOVE', { priceUsd: 1 }],
    ['PRICE_CHANGE', { pct: 0, window: 'h1' }],
    ['PRICE_CHANGE', { pct: 5, window: 'd7' }],
    ['LIQUIDITY_CHANGE', { pct: 30, windowMinutes: 60 }],
    ['LIQUIDITY_CHANGE', { pct: -30, windowMinutes: 45 }],
    ['ENTRY_ZONE', { low: '2', high: '1' }],
    ['ENTRY_ZONE', { low: '1', high: '2', minBuyShare: 2 }],
    ['SCORE_THRESHOLD', { score: 'total', direction: 'below', value: 40 }],
    ['SCORE_THRESHOLD', { score: 'safety', direction: 'below', value: 140 }],
    ['THESIS_STATE', { states: [] }],
  ] as const)('rejects invalid %s params', (type, params) => {
    expect(parseAlertParams(type, params).success).toBe(false);
  });

  it('fills defaults', () => {
    const safety = parseAlertParams('SAFETY_RISK', {});
    expect(safety.success && safety.data).toEqual({ minSeverity: 'high' });
    const thesis = parseAlertParams('THESIS_STATE', {});
    expect(thesis.success && thesis.data).toEqual({ states: ['WEAKENING', 'INVALIDATED'] });
  });
});

describe('alert requests', () => {
  it('create fills mode, cooldown and channels', () => {
    const parsed = createAlertSchema.parse({ mint: 'm', type: 'PRICE_ABOVE', params: {} });
    expect(parsed).toMatchObject({
      mode: 'repeat',
      cooldownMinutes: 30,
      channels: ['web', 'telegram'],
      minSeverityForTelegram: 'high',
    });
  });

  it('create rejects an unknown type, no channel and a negative cooldown', () => {
    expect(createAlertSchema.safeParse({ mint: 'm', type: 'NOPE', params: {} }).success).toBe(
      false,
    );
    expect(
      createAlertSchema.safeParse({ mint: 'm', type: 'PRICE_ABOVE', params: {}, channels: [] })
        .success,
    ).toBe(false);
    expect(
      createAlertSchema.safeParse({
        mint: 'm',
        type: 'PRICE_ABOVE',
        params: {},
        cooldownMinutes: -1,
      }).success,
    ).toBe(false);
  });

  it('patch needs at least one field', () => {
    expect(patchAlertSchema.safeParse({}).success).toBe(false);
    expect(patchAlertSchema.safeParse({ status: 'PAUSED' }).success).toBe(true);
    expect(patchAlertSchema.safeParse({ status: 'FIRED' }).success).toBe(false);
  });
});
