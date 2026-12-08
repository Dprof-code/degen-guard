import type { CgPool } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { dexType, selectPrimaryPool, topPools, USDC_MINT } from './primary-pool.js';

const MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const SOL = 'So11111111111111111111111111111111111111112';
const OTHER = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

const pool = (
  name: string,
  reserve: string | null,
  { base = MINT, quote = SOL, created = '2025-01-01T00:00:00Z' } = {},
) =>
  ({
    attributes: { address: name, reserve_in_usd: reserve, pool_created_at: created },
    relationships: {
      base_token: { data: { id: `solana_${base}` } },
      quote_token: { data: { id: `solana_${quote}` } },
    },
  }) as unknown as CgPool;

const chosen = (pools: CgPool[]) => selectPrimaryPool(MINT, pools)?.pool.attributes.address;

describe('selectPrimaryPool', () => {
  it('takes the deepest pool quoted in SOL, USDC or USDT', () => {
    const pools = [
      pool('small', '10', { quote: USDC_MINT }),
      pool('deepest-but-exotic', '999', { quote: OTHER }),
      pool('deep', '50'),
    ];

    expect(selectPrimaryPool(MINT, pools)).toMatchObject({
      pool: { attributes: { address: 'deep' } },
      quoteSymbol: 'SOL',
    });
  });

  it('breaks a tie with the older pool', () => {
    const pools = [pool('young', '5'), pool('old', '5', { created: '2024-01-01T00:00:00Z' })];

    expect(chosen(pools)).toBe('old');
  });

  it('ignores pools where the token is the quote side', () => {
    expect(chosen([pool('inverted', '100', { base: OTHER, quote: MINT })])).toBeUndefined();
    expect(selectPrimaryPool(MINT, [])).toBeNull();
  });
});

describe('topPools', () => {
  it('keeps the five deepest, treating an unreported reserve as last', () => {
    const pools = ['3', null, '9', '1', '7', '5', '2'].map((reserve) =>
      pool(String(reserve), reserve),
    );

    expect(topPools(pools).map((p) => p.attributes.address)).toEqual(['9', '7', '5', '3', '2']);
  });
});

describe('dexType', () => {
  it('does not guess for a DEX it does not know', () => {
    expect(dexType('pump-fun')).toBe('bonding_curve');
    expect(dexType('some-new-dex')).toBe('unknown');
    expect(dexType(null)).toBe('unknown');
  });
});
