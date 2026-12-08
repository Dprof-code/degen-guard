// Hand-written to match the documented response shapes. These are NOT recordings and
// the values are made up; recorded responses replace them after live verification.

const windows = <T>(value: T) => ({
  m5: value,
  m15: value,
  m30: value,
  h1: value,
  h6: value,
  h24: value,
});

export const MINT = 'So11111111111111111111111111111111111111112';
export const POOL = '11111111111111111111111111111111';

const listAttributes = {
  address: POOL,
  name: 'TEST / SOL',
  base_token_price_usd: '1.5',
  quote_token_price_usd: '100',
  reserve_in_usd: '1000',
  fdv_usd: null,
  market_cap_usd: null,
  pool_created_at: '2026-12-01T00:00:00Z',
  price_change_percentage: windows('1.2'),
  volume_usd: windows('10'),
  transactions: windows({ buys: 2, sells: 1, buyers: 2, sellers: 1 }),
};

const relationships = {
  base_token: { data: { id: `solana_${MINT}` } },
  quote_token: { data: { id: `solana_${MINT}` } },
  dex: { data: { id: 'test-dex' } },
};

export const listPool = { attributes: listAttributes, relationships };

export const detailPool = {
  attributes: {
    ...listAttributes,
    buy_volume_usd: windows('6'),
    sell_volume_usd: windows('4'),
    base_token_liquidity_usd: '500',
    quote_token_liquidity_usd: '500',
    locked_liquidity_percentage: null,
  },
  relationships,
};

const tokenBasics = { address: MINT, name: 'Test', symbol: 'TEST', decimals: 6 };

export const SAMPLES = {
  apiUsage: {
    plan: 'Analyst',
    rate_limit_request_per_minute: 500,
    monthly_call_credit: 500_000,
    current_remaining_monthly_calls: 499_000,
  },
  token: {
    data: {
      attributes: {
        ...tokenBasics,
        price_usd: '1.5',
        fdv_usd: '100',
        market_cap_usd: null,
        total_reserve_in_usd: '1000',
      },
    },
    included: [listPool],
  },
  tokenInfo: {
    data: {
      attributes: {
        ...tokenBasics,
        mint_authority: null,
        freeze_authority: null,
        is_honeypot: 'unknown',
        gt_score: 50,
        gt_score_details: { pool: 50 },
        holders: {
          count: 10,
          distribution_percentage: { top_10: '40', '11_20': '10' },
          last_updated: '2026-12-08T00:00:00Z',
        },
      },
    },
  },
  poolList: { data: [listPool] },
  poolDetail: { data: detailPool },
  poolMulti: { data: [detailPool] },
  ohlcv: { data: { attributes: { ohlcv_list: [[1_796_700_000, 1, 2, 0.5, 1.5, 100]] } } },
  trades: {
    data: [
      {
        attributes: {
          tx_hash: 'abc',
          tx_from_address: POOL,
          block_timestamp: '2026-12-08T00:00:00Z',
          kind: 'sell',
          volume_in_usd: '12.5',
          from_token_address: MINT,
          to_token_address: MINT,
        },
      },
    ],
  },
  topHolders: {
    data: {
      attributes: {
        last_updated_at: '2026-12-08T00:00:00Z',
        holders: [{ rank: 1, address: POOL, amount: '5', percentage: '5', value: '7.5' }],
      },
    },
  },
  holdersChart: {
    data: { attributes: { token_holders_list: [['2026-12-08T00:00:00Z', 10]] } },
  },
};
