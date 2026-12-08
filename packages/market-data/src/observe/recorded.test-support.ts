// The responses recorded by `pnpm verify:providers`, read the way the client reads them.
import { readFileSync } from 'node:fs';

import {
  cgHoldersChartResponse,
  cgOhlcvResponse,
  cgPoolDetailResponse,
  cgTokenInfoResponse,
  cgTokenResponse,
  cgTopHoldersResponse,
  cgTradesResponse,
} from '@degenguard/validation';
import type { z } from 'zod';

import { readResponse } from '../read-response.js';
import type { Sources } from './build.js';

export const RECORDED_AT = new Date('2026-12-08T21:20:00Z');
export const MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

export type Json = Record<string, unknown>;

export function recorded<S extends z.ZodType>(
  name: string,
  schema: S,
  change: (body: Json) => void = () => undefined,
): z.output<S> {
  const file = new URL(`../../../../fixtures/coingecko/verify/${name}.json`, import.meta.url);
  const body = JSON.parse(readFileSync(file, 'utf8')) as Json;
  change(body);
  const read = readResponse(schema, body);
  if (!read.ok) throw new Error(`${name} could not be read`);
  return read.data;
}

export const at = <T>(data: T) => ({ data, at: RECORDED_AT });

export function recordedSources(overrides: Partial<Sources> = {}): Sources {
  const token = recorded('token_with_top_pools', cgTokenResponse);
  return {
    token: at(token),
    info: at(recorded('token_info_blue-chip', cgTokenInfoResponse)),
    pools: at(token.included ?? []),
    pool: at(recorded('pool', cgPoolDetailResponse).data),
    candles: at(recorded('ohlcv_5m', cgOhlcvResponse)),
    trades: at(recorded('trades', cgTradesResponse)),
    topHolders: at(recorded('top_holders', cgTopHoldersResponse)),
    holdersChart: at(recorded('holders_chart', cgHoldersChartResponse)),
    mintSecurity: {
      mint: MINT,
      program: 'spl',
      decimals: 6,
      supply: '1',
      mintAuthority: 'revoked',
      freezeAuthority: 'revoked',
      token2022: null,
      observedAt: RECORDED_AT,
    },
    exit: {
      sizeUsd: '500',
      quote: {
        inputMint: MINT,
        outputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        inAmount: '2500000000',
        outAmount: '499000000',
        priceImpactPct: null,
        route: [],
        observedAt: RECORDED_AT,
        latencyMs: 1,
      },
    },
    liquidityHistory: [],
    ...overrides,
  };
}
