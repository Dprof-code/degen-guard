import { parseAlertParams } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { ALERT_KINDS, buildParams, describeAlert, kindOf } from './alert-forms';

const build = (type: Parameters<typeof kindOf>[0], values: Record<string, string>) => {
  const kind = kindOf(type);
  if (!kind) throw new Error(`no kind ${type}`);
  return buildParams(kind, values);
};

describe('buildParams', () => {
  it('builds a price alert and accepts $ and commas', () => {
    expect(build('PRICE_ABOVE', { priceUsd: '$1,200.50' })).toEqual({
      ok: true,
      params: { priceUsd: '1200.50' },
    });
  });

  it('asks for what is missing or wrong', () => {
    expect(build('PRICE_ABOVE', {})).toMatchObject({
      ok: false,
      errors: { priceUsd: 'Fill this in.' },
    });
    expect(build('PRICE_ABOVE', { priceUsd: '-3' })).toMatchObject({ ok: false });
    expect(build('PRICE_ABOVE', { priceUsd: 'abc' })).toMatchObject({ ok: false });
    expect(build('PRICE_ABOVE', { priceUsd: '0' })).toMatchObject({ ok: false });
  });

  it('picks the first choice when none was touched', () => {
    expect(build('PRICE_CHANGE', { pct: '-15' })).toEqual({
      ok: true,
      params: { pct: -15, window: 'm15' },
    });
    expect(build('PRICE_CHANGE', { pct: '10', window: 'h6' })).toMatchObject({
      params: { pct: 10, window: 'h6' },
    });
  });

  it('turns a liquidity fall into a negative change with a numeric window', () => {
    expect(build('LIQUIDITY_CHANGE', { fallPct: '30', windowMinutes: '60' })).toEqual({
      ok: true,
      params: { pct: -30, windowMinutes: 60 },
    });
  });

  it('checks the range and ignores empty extra conditions', () => {
    expect(build('ENTRY_ZONE', { low: '2', high: '1' })).toMatchObject({
      ok: false,
      errors: { high: 'The range must end above where it starts.' },
    });
    expect(build('ENTRY_ZONE', { low: '1', high: '2' })).toEqual({
      ok: true,
      params: { low: '1', high: '2' },
    });
  });

  it('turns the buying share from percent into a fraction', () => {
    expect(
      build('ENTRY_ZONE', { low: '1', high: '2', minBuyShare: '60', minSafety: '45' }),
    ).toEqual({
      ok: true,
      params: { low: '1', high: '2', minBuyShare: 0.6, minSafety: 45 },
    });
    expect(build('ENTRY_ZONE', { low: '1', high: '2', minSafety: '120' })).toMatchObject({
      ok: false,
    });
  });

  it('needs nothing for a setup alert', () => {
    expect(build('THESIS_STATE', {})).toEqual({ ok: true, params: {} });
  });

  it('only builds params the API accepts, for every type offered', () => {
    const samples: Record<string, Record<string, string>> = {
      PRICE_ABOVE: { priceUsd: '0.5' },
      PRICE_BELOW: { priceUsd: '0.5' },
      PRICE_CHANGE: { pct: '-20' },
      LIQUIDITY_BELOW: { liquidityUsd: '5000' },
      LIQUIDITY_CHANGE: { fallPct: '25' },
      VOLUME_ABOVE: { volumeUsd: '100000' },
      ENTRY_ZONE: {
        low: '1',
        high: '2',
        minVolumeAccel: '1.5',
        minLiquidityUsd: '9000',
        minBuyShare: '55',
        minSafety: '40',
      },
      SCORE_THRESHOLD: { value: '40' },
      THESIS_STATE: {},
    };
    for (const kind of ALERT_KINDS) {
      const built = buildParams(kind, samples[kind.type] ?? {});
      expect(built.ok, kind.type).toBe(true);
      if (built.ok) expect(parseAlertParams(kind.type, built.params).success, kind.type).toBe(true);
    }
  });
});

describe('describeAlert', () => {
  it('says in plain words what each alert waits for', () => {
    expect(describeAlert('PRICE_ABOVE', { priceUsd: '2' })).toBe('Price reaches $2 or more');
    expect(describeAlert('PRICE_BELOW', { priceUsd: '0.0123' })).toBe(
      'Price falls to $0.0123 or less',
    );
    expect(describeAlert('PRICE_CHANGE', { pct: -15, window: 'h1' })).toBe(
      'Price falls 15% within the last hour',
    );
    expect(describeAlert('LIQUIDITY_BELOW', { liquidityUsd: '5000' })).toBe(
      'Liquidity falls below $5,000',
    );
    expect(describeAlert('LIQUIDITY_CHANGE', { pct: -30, windowMinutes: 60 })).toBe(
      'Liquidity falls 30% within 60 minutes',
    );
    expect(describeAlert('ENTRY_ZONE', { low: '1', high: '2' })).toBe('Price is between $1 and $2');
    expect(
      describeAlert('SCORE_THRESHOLD', { score: 'safety', direction: 'below', value: 40 }),
    ).toBe('Safety score goes down to 40');
    expect(describeAlert('THESIS_STATE', {})).toBe('The setup weakens or stops holding');
    expect(describeAlert('SAFETY_RISK', { minSeverity: 'high' })).toBe(
      'New risks, from high severity',
    );
  });

  it('does not break on odd params', () => {
    expect(describeAlert('PRICE_ABOVE', null)).toBe('Price reaches — or more');
    expect(describeAlert('ENTRY_ZONE', 'nonsense')).toBe('Price is between — and —');
  });
});

describe('the picker', () => {
  it('offers each type once with a plain description', () => {
    const types = ALERT_KINDS.map((k) => k.type);
    expect(new Set(types).size).toBe(types.length);
    for (const kind of ALERT_KINDS) {
      expect(kind.description.length).toBeGreaterThan(20);
      expect(kind.description).not.toMatch(/\b(buy|sell now|safe|guaranteed)\b/i);
    }
  });
});
