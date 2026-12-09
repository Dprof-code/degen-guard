import { scoreResultSchema, type ScoreResult } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { assessToken } from './assess.js';
import { evaluateFlags } from './flags.js';
import { missing, observations, observed } from '@degenguard/scoring/testing';
import { applyOverrides } from './overrides.js';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';

const score = (kind: ScoreResult['kind'], value: number | null): ScoreResult => ({
  ...assessToken(observations()).entry,
  kind,
  value,
  overrides: [],
});

const flagsFor = (changes: Parameters<typeof observations>[0]) =>
  evaluateFlags(observations(changes), { scores: [], issuer: null });

const mintActive = flagsFor({ mintAuthority: observed('active') });

describe('applyOverrides', () => {
  it('caps an Entry of 95 at 44 when the mint authority is active', () => {
    const result = applyOverrides(score('entry', 95), mintActive);

    expect(result.value).toBe(44);
    expect(result.label).toBe('Weak setup');
    expect(result.flags).toEqual(['MINT_AUTHORITY_ACTIVE']);
    expect(result.overrides).toEqual([
      {
        code: 'OV-1',
        from: 95,
        to: 44,
        reason: 'Entry capped at 44 because the creator can still mint new tokens.',
      },
    ]);
    expect(scoreResultSchema.parse(result)).toEqual(result);
  });

  it('leaves a score already below the cap alone and unlisted', () => {
    expect(applyOverrides(score('entry', 30), mintActive)).toMatchObject({
      value: 30,
      overrides: [],
    });
  });

  it('does not invent a score where there was none', () => {
    expect(applyOverrides(score('safety', null), mintActive).value).toBeNull();
  });

  it('sets Exitability to 0 when selling can be prevented, even with no estimate', () => {
    const flags = flagsFor({ isHoneypot: observed(true) });
    for (const from of [90, null]) {
      const result = applyOverrides(score('exitability', from), flags);
      expect(result).toMatchObject({ value: 0, status: 'OK', label: 'May not be sellable' });
      expect(result.overrides).toMatchObject([{ code: 'OV-2', from, to: 0 }]);
    }
  });

  it('caps Exitability at 24 on thin liquidity', () => {
    const result = applyOverrides(
      score('exitability', 90),
      flagsFor({ liquidityUsd: observed('100') }),
    );
    expect(result.overrides).toMatchObject([{ code: 'OV-3', to: 24 }]);
  });

  it('caps Safety at 54 for a high flag', () => {
    const flags = flagsFor({
      token2022Extensions: observed({
        permanentDelegate: false,
        transferHook: false,
        transferFeeBps: 600,
      }),
    });
    expect(applyOverrides(score('safety', 90), flags).overrides).toMatchObject([
      { code: 'OV-5', from: 90, to: 54 },
    ]);
    expect(applyOverrides(score('entry', 90), flags).value).toBe(90);
  });
});

describe('assessToken', () => {
  it('puts the gravest warning first in the summary', () => {
    const risky = assessToken(observations({ mintAuthority: observed('active') }));
    expect(risky.summary).toBe(
      `${risky.flags.find((f) => f.severity === 'critical')?.message ?? ''} Entry setup: ${risky.entry.label}.`,
    );
    expect(risky.safety.summary).toContain('capped at 24');

    const calm = assessToken(observations());
    expect(calm.summary).toBe(`${calm.safety.summary ?? ''} Entry setup: ${calm.entry.label}.`);
  });

  it('sets Exitability to 0 for a honeypot and caps it on thin liquidity', () => {
    const trapped = assessToken(observations({ isHoneypot: observed(true) }));
    expect(trapped.exitability).toMatchObject({ value: 0, label: 'May not be sellable' });
    expect(trapped.exitability.overrides.map((o) => o.code)).toEqual(['OV-2']);

    const thin = assessToken(observations({ liquidityUsd: observed('4000') }));
    expect(thin.exitability.value).toBe(24);
    expect(thin.exitability.overrides.map((o) => o.code)).toEqual(['OV-3']);
  });

  it('does not call a token that fell 95 % in a day low in warning signs', () => {
    const set = observations();
    const { safety, flags } = assessToken({
      ...set,
      priceChange: { ...set.priceChange, h24: observed(-95) },
    });

    expect(flags.map((f) => f.code)).toEqual(['PRICE_COLLAPSE']);
    expect(safety).toMatchObject({ value: 54, label: 'Caution' });
    expect(safety.overrides).toMatchObject([
      {
        code: 'OV-5',
        reason: 'Safety capped at 54 because the price fell by 70 % or more in 24 hours.',
      },
    ]);
  });

  it('cannot be lifted by momentum: both scores are capped', () => {
    const { entry, safety } = assessToken(observations({ mintAuthority: observed('active') }));

    expect(entry.value).toBeLessThanOrEqual(44);
    expect(safety.value).toBeLessThanOrEqual(24);
    expect(safety.overrides.map((o) => o.code)).toEqual(['OV-1']);
  });

  it('caps Safety at 64 and confidence at medium when authority is unknown', () => {
    const { safety, flags } = assessToken(
      observations({ mintAuthority: missing(), freezeAuthority: missing() }),
    );

    expect(flags.map((f) => f.code)).toEqual(['AUTHORITY_UNVERIFIED']);
    expect(safety.value).toBeLessThanOrEqual(64);
    expect(safety.confidence.label).not.toBe('high');
    expect(safety.overrides).toMatchObject([{ code: 'OV-4', to: 64 }]);
  });

  it.each([
    ['USDC', USDC, false],
    ['PYUSD', PYUSD, true],
  ])('reports only issuer controls, as information, for %s', (_, mint, permanentDelegate) => {
    const { flags, safety, entry } = assessToken(
      observations({
        mint,
        mintAuthority: observed('active'),
        freezeAuthority: observed('active'),
        token2022Extensions: observed({
          permanentDelegate,
          transferHook: false,
          transferFeeBps: null,
        }),
      }),
    );

    expect(flags).toEqual([
      {
        code: 'ISSUER_CONTROLS',
        severity: 'info',
        message:
          'This issuer can mint, freeze or move tokens. That is normal for regulated stablecoins.',
      },
    ]);
    expect(safety.overrides).toEqual([]);
    expect(entry.overrides).toEqual([]);
    expect(safety.value).toBeGreaterThan(54);
  });
});
