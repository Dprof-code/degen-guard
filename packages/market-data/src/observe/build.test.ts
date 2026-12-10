import { isSimulatedMint, type TokenObservationSet } from '@degenguard/shared';
import { cgPoolDetailResponse, cgTokenInfoResponse } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { buildObservationSet, type Sources } from './build.js';
import {
  at,
  MINT,
  recorded,
  RECORDED_AT,
  recordedSources,
  type Json,
} from './recorded.test-support.js';

const build = (overrides: Partial<Sources> = {}, asOf = RECORDED_AT) => {
  const set = buildObservationSet(MINT, recordedSources(overrides), asOf);
  if (!set) throw new Error('no primary pool');
  return set;
};

const attributes = (body: Json) => (body['data'] as { attributes: Json }).attributes;
const missingValue = { value: null, status: 'missing' };

describe('observation set from recorded responses', () => {
  const set = build();

  it('names the primary pool and fills the market inputs', () => {
    expect(set.primaryPool).toMatchObject({ quoteSymbol: 'SOL' });
    for (const input of [set.priceUsd, set.liquidityUsd, set.fdvUsd, set.volumeUsd.h24]) {
      expect(input).toMatchObject({ status: 'observed', source: 'coingecko' });
      expect(Number(input.value)).toBeGreaterThan(0);
    }
    expect(set.buyVolumeUsd.h1.status).toBe('observed');
    expect(set.buyVolumeUsd.h24.status).toBe('observed');
    expect(set.candles5m.value?.length).toBeGreaterThan(0);
    expect(set.trades.value?.[0]?.kind).toMatch(/^(buy|sell)$/);
  });

  it('keeps whatever holder buckets are reported', () => {
    expect(Object.keys(set.holderDistribution.value ?? {})).toEqual([
      'top_10',
      '11_20',
      '21_40',
      'rest',
    ]);
  });

  it('computes the loss from the quoted amount', () => {
    expect(set.exitQuote.value).toEqual({
      sizeUsd: '500',
      outUsd: '499.00',
      lossPct: 0.2,
      method: 'jupiter_quote',
      maxSizeForLossPct3: '10000',
    });
  });

  it('marks every input with its source and times', () => {
    expect(set.mintAuthority).toMatchObject({ value: 'revoked', source: 'solana_rpc' });
    expect(set.priceUsd.observedAt).toBe(RECORDED_AT.toISOString());
    expect(set.priceUsd.ingestedAt).toBe(RECORDED_AT.toISOString());
    expect(set.isSimulated).toBe(false);
  });
});

describe('simulated tokens', () => {
  it('is true exactly when the mint has the SIM- prefix', () => {
    expect(isSimulatedMint(`SIM-${MINT}`)).toBe(true);
    expect(isSimulatedMint(MINT)).toBe(false);
    expect(isSimulatedMint('xSIM-abc')).toBe(false);
  });
});

describe('missing data', () => {
  it('turns a removed field into a missing input', () => {
    const pool = recorded('pool', cgPoolDetailResponse, (body) => {
      delete attributes(body)['buy_volume_usd'];
    });
    const info = recorded('token_info_blue-chip', cgTokenInfoResponse, (body) => {
      delete attributes(body)['holders'];
      delete attributes(body)['gt_score'];
    });

    const set = build({ pool: at(pool.data), info: at(info) });

    expect(set.buyVolumeUsd.h1).toMatchObject(missingValue);
    expect(set.holderCount).toMatchObject(missingValue);
    expect(set.holderDistribution).toMatchObject(missingValue);
    expect(set.gtScore).toMatchObject(missingValue);
    // The rest of the same responses still counts.
    expect(set.sellVolumeUsd.h1.status).toBe('observed');
    expect(set.isHoneypot.source).toBe('coingecko');
  });

  it('survives every optional source failing, without inventing zeros', () => {
    const set = build({
      token: null,
      info: null,
      pool: null,
      candles: null,
      trades: null,
      topHolders: null,
      holdersChart: null,
      mintSecurity: null,
      exit: { sizeUsd: '500', estimate: null, maxSizeUsd: null },
    });

    const unavailable: (keyof TokenObservationSet)[] = [
      'candles5m',
      'trades',
      'mintAuthority',
      'freezeAuthority',
      'token2022Extensions',
      'holderCount',
      'topHolders',
      'launchpad',
      'exitQuote',
      'lockedLiquidityPct',
    ];
    for (const key of unavailable) expect(set[key], key).toMatchObject(missingValue);
    expect(set.priceUsd.status).toBe('observed');
    expect(set.primaryPoolQuoteLiquidityUsd).toMatchObject({
      status: 'estimated',
      source: 'derived',
    });
  });

  it('ages inputs to stale and then drops them', () => {
    const after = (seconds: number) => new Date(RECORDED_AT.getTime() + seconds * 1000);

    expect(build({}, after(121)).priceUsd.status).toBe('stale');
    expect(build({}, after(481)).priceUsd).toMatchObject({ value: null, status: 'expired' });
  });
});

describe('authorities', () => {
  const rpc = recordedSources().mintSecurity;

  it('records a disagreement and keeps the onchain value', () => {
    const set = build({ mintSecurity: rpc && { ...rpc, mintAuthority: 'active' } });

    expect(set.mintAuthority.value).toBe('active');
    expect(set.disagreements).toEqual(['mintAuthority']);
  });

  it('says when a value was not verified onchain', () => {
    const set = build({
      mintSecurity: null,
      info: at(recorded('token_info_blue-chip', cgTokenInfoResponse)),
    });

    expect(set.mintAuthority).toMatchObject({ source: 'coingecko', note: 'Not verified onchain' });
  });
});

describe('token picture', () => {
  const withImage = (value: unknown) => {
    const info = recorded('token_info_blue-chip', cgTokenInfoResponse, (body) => {
      attributes(body)['image_url'] = value;
    });
    return build({ info: at(info) }).token.imageUrl;
  };

  it('keeps a plain https address', () => {
    expect(withImage('https://coin-images.coingecko.com/coins/images/1/small/x.png')).toBe(
      'https://coin-images.coingecko.com/coins/images/1/small/x.png',
    );
  });

  it('has no picture when the address is unsafe, a placeholder or absent', () => {
    expect(withImage('http://example.com/x.png')).toBeNull();
    expect(withImage('removed')).toBeNull();
    expect(withImage(null)).toBeNull();
  });
});
