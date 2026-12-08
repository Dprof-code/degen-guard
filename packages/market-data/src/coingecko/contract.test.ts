import { readdirSync, readFileSync } from 'node:fs';
import {
  cgApiUsageResponse,
  cgHoldersChartResponse,
  cgOhlcvResponse,
  cgPoolDetailResponse,
  cgPoolListResponse,
  cgPoolMultiResponse,
  cgTokenInfoResponse,
  cgTokenResponse,
  cgTopHoldersResponse,
  cgTradesResponse,
} from '@degenguard/validation';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { readResponse } from '../read-response.js';

// Real responses saved by `pnpm verify:providers`, trimmed and with token text removed.
const DIR = new URL('../../../../fixtures/coingecko/verify/', import.meta.url);

const SCHEMAS: Record<string, z.ZodType> = {
  // The saved /key sample keeps the plan limits only.
  key: cgApiUsageResponse.omit({ current_remaining_monthly_calls: true }),
  token_with_top_pools: cgTokenResponse,
  'token_info_blue-chip': cgTokenInfoResponse,
  token_info_trending: cgTokenInfoResponse,
  'token_info_pump-fun': cgTokenInfoResponse,
  'token_info_active-authorities': cgTokenInfoResponse,
  pool: cgPoolDetailResponse,
  pools_multi: cgPoolMultiResponse,
  ohlcv_5m: cgOhlcvResponse,
  trades: cgTradesResponse,
  top_holders: cgTopHoldersResponse,
  holders_chart: cgHoldersChartResponse,
  megafilter: cgPoolListResponse,
  new_pools: cgPoolListResponse,
  trending_pools: cgPoolListResponse,
};

const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8'));

describe('recorded CoinGecko responses match our schemas', () => {
  it('has a schema for every recorded file', () => {
    const files = readdirSync(DIR).map((file) => file.replace(/\.json$/, ''));

    expect(files.sort()).toEqual(Object.keys(SCHEMAS).sort());
  });

  it.each(Object.entries(SCHEMAS))('%s', (name, schema) => {
    expect(readResponse(schema, read(name))).toMatchObject({ ok: true, problems: [] });
  });

  it('reports authorities as "yes" or "no"', () => {
    const authorities = (name: string) => {
      const { attributes } = cgTokenInfoResponse.parse(read(name)).data;
      return [attributes.mint_authority, attributes.freeze_authority];
    };

    expect(authorities('token_info_active-authorities')).toEqual(['yes', 'yes']);
    expect(authorities('token_info_blue-chip')).toEqual(['no', 'no']);
  });
});
