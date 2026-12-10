import { z } from 'zod';

// CoinGecko Pro response shapes, confirmed against live responses recorded in
// fixtures/coingecko/verify. Only the fields we use are listed; extra fields are dropped. A field we use must be present: `null` means missing data.
// Prices and USD amounts stay as decimal strings.

const text = z.string().nullable();
const count = z.number().nullable();

const windows = <T extends z.ZodType>(value: T) =>
  z.object({ m5: value, m15: value, m30: value, h1: value, h6: value, h24: value }).nullable();

const reference = z.object({ data: z.object({ id: z.string() }) }).nullish();

const relationships = z.object({ base_token: reference, quote_token: reference, dex: reference });

const launchpad = z
  .object({
    graduation_percentage: count.optional(),
    completed: z.boolean().nullish(),
    completed_at: z.string().nullish(),
    migrated_destination_pool_address: z.string().nullish(),
  })
  .nullish();

const poolListAttributes = z.object({
  address: z.string(),
  name: text,
  base_token_price_usd: text,
  quote_token_price_usd: text,
  // Absent from list responses.
  pool_fee_percentage: text.optional(),
  reserve_in_usd: text,
  fdv_usd: text,
  market_cap_usd: text,
  pool_created_at: text,
  price_change_percentage: windows(text),
  volume_usd: windows(text),
  transactions: windows(
    z.object({ buys: count, sells: count, buyers: count, sellers: count }).nullable(),
  ),
});

/** Pool as returned by lists: Megafilter, new, trending and a token's pools. */
export const cgPoolSchema = z.object({ attributes: poolListAttributes, relationships });
export type CgPool = z.infer<typeof cgPoolSchema>;

/** Pool detail, requested with the volume breakdown and composition parameters. */
export const cgPoolDetailSchema = z.object({
  attributes: poolListAttributes.extend({
    buy_volume_usd: windows(text),
    sell_volume_usd: windows(text),
    base_token_liquidity_usd: text,
    quote_token_liquidity_usd: text,
    locked_liquidity_percentage: z.string().nullish(),
    launchpad_details: launchpad,
  }),
  relationships,
});
export type CgPoolDetail = z.infer<typeof cgPoolDetailSchema>;

export const cgPoolListResponse = z.object({ data: z.array(cgPoolSchema) });
export const cgPoolDetailResponse = z.object({ data: cgPoolDetailSchema });
export const cgPoolMultiResponse = z.object({ data: z.array(cgPoolDetailSchema) });

export const cgTokenResponse = z.object({
  data: z.object({
    attributes: z.object({
      address: z.string(),
      name: text,
      symbol: text,
      decimals: count,
      price_usd: text,
      fdv_usd: text,
      market_cap_usd: text,
      total_reserve_in_usd: text,
      launchpad_details: launchpad,
    }),
  }),
  included: z.array(cgPoolSchema).optional(),
});

export const cgTokenInfoResponse = z.object({
  data: z.object({
    attributes: z.object({
      address: z.string(),
      name: text,
      symbol: text,
      decimals: count,
      image_url: z.string().nullish(),
      mint_authority: text,
      freeze_authority: text,
      is_honeypot: z.union([z.boolean(), z.string()]).nullable(),
      gt_score: count,
      gt_score_details: z.record(z.string(), count).nullable(),
      holders: z
        .object({
          count,
          // Bucket names differ by chain, so they are read dynamically.
          distribution_percentage: z.record(z.string(), text).nullable(),
          last_updated: text,
        })
        .nullable(),
      launchpad_details: launchpad,
      websites: z.array(z.string()).nullish(),
      twitter_handle: z.string().nullish(),
      telegram_handle: z.string().nullish(),
    }),
  }),
});

/** [open time in seconds, open, high, low, close, volume] */
const candle = z.tuple([
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number().nullable(),
]);

export const cgOhlcvResponse = z.object({
  data: z.object({ attributes: z.object({ ohlcv_list: z.array(candle) }) }),
});

export const cgTradesResponse = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        tx_hash: z.string(),
        tx_from_address: text,
        block_timestamp: z.string(),
        kind: text,
        volume_in_usd: text,
        from_token_address: text,
        to_token_address: text,
      }),
    }),
  ),
});

export const cgTopHoldersResponse = z.object({
  data: z.object({
    attributes: z.object({
      last_updated_at: text,
      holders: z.array(
        z.object({
          rank: z.number(),
          address: z.string(),
          label: z.string().nullish(),
          amount: text,
          percentage: text,
          value: text,
        }),
      ),
    }),
  }),
});

export const cgHoldersChartResponse = z.object({
  data: z.object({
    attributes: z.object({
      token_holders_list: z.array(z.tuple([z.string(), z.union([z.number(), z.string()])])),
    }),
  }),
});

export const cgApiUsageResponse = z.object({
  plan: text,
  rate_limit_request_per_minute: count,
  monthly_call_credit: count,
  current_remaining_monthly_calls: count,
});
