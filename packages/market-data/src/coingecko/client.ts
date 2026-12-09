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
import type { z } from 'zod';

import type { CallOutcome, CreditGovernor } from '../governor.js';
import type { LogProviderError, ProviderFailure } from '../persistence.js';
import { readResponse } from '../read-response.js';
import type { RateLimiter } from '../token-bucket.js';

export type FailureReason =
  | 'rate_limited'
  | 'not_found'
  | 'http_error'
  | 'timeout'
  | 'network'
  | 'invalid_response'
  // The limiter could not be consulted, so nothing was sent.
  | 'unavailable';

export type ProviderResult<T> =
  | { ok: true; data: T; observedAt: Date }
  | { ok: false; reason: FailureReason; status?: number; retryAfterMs?: number };

export type CoinGeckoClientOptions = {
  baseUrl: string;
  apiKey: string;
  limiter: RateLimiter;
  governor: CreditGovernor;
  logError: LogProviderError;
  fetch?: typeof fetch;
  /** Accept `SIM-` addresses. Set by replay only; live clients never do. */
  simulated?: boolean;
  now?: () => number;
  timeoutMs?: number;
  /** Longest a request waits for a rate-limit token before giving up. */
  maxWaitMs?: number;
  /** Failures of our own bookkeeping (Redis, database). They never fail a request. */
  onInternalError?: (stage: string, error: unknown) => void;
};

export type MegafilterQuery = {
  reserve_in_usd_min?: number;
  h24_volume_usd_min?: number;
  pool_created_hour_min?: number;
  pool_created_hour_max?: number;
  sort?: string;
  page?: number;
};

export const MAX_POOLS_PER_CALL = 50;
export const MAX_TOP_HOLDERS = 40;
const DEFAULT_PAUSE_MS = 30_000;
const NETWORK = '/onchain/networks/solana';
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
/** A replayed token or pool: a real address renamed with `SIM-`. Only replay accepts it. */
const SIMULATED_ADDRESS = /^SIM-[1-9A-HJ-NP-Za-km-z]{32,44}$/;

type Request<S> = {
  /** Path template, safe to store and log. */
  endpoint: string;
  /** Values substituted into the template. Only Solana addresses are accepted. */
  addresses?: Record<string, string | readonly string[]>;
  query?: Record<string, string | number | boolean | undefined>;
  schema: S;
};

function retryAfterMs(header: string | null, now: number): number {
  if (header === null) return DEFAULT_PAUSE_MS;
  const seconds = Number(header);
  const ms = Number.isNaN(seconds) ? Date.parse(header) - now : seconds * 1000;
  return Number.isFinite(ms) && ms > 0 ? ms : DEFAULT_PAUSE_MS;
}

function buildPath(
  endpoint: string,
  addresses: Request<unknown>['addresses'],
  simulated: boolean,
): string | null {
  let path = endpoint;
  for (const [name, value] of Object.entries(addresses ?? {})) {
    const list = typeof value === 'string' ? [value] : value;
    // Anything else could change which URL is requested.
    const valid = (address: string) =>
      ADDRESS.test(address) || (simulated && SIMULATED_ADDRESS.test(address));
    if (!list.every(valid)) return null;
    path = path.replace(`{${name}}`, list.join(','));
  }
  return path;
}

export function createCoinGeckoClient(options: CoinGeckoClientOptions) {
  const send = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const base = options.baseUrl.replace(/\/+$/, '');

  async function safely(stage: string, work: () => Promise<unknown>) {
    try {
      await work();
    } catch (error) {
      options.onInternalError?.(stage, error);
    }
  }

  const record = (outcome: CallOutcome) =>
    safely('record usage', () => options.governor.record(outcome));

  const logFailure = (failure: Omit<ProviderFailure, 'provider'>) =>
    safely('log provider error', () => options.logError({ provider: 'coingecko', ...failure }));

  async function request<S extends z.ZodType>(
    spec: Request<S>,
  ): Promise<ProviderResult<z.output<S>>> {
    const { endpoint } = spec;
    const path = buildPath(endpoint, spec.addresses, options.simulated === true);
    if (path === null) return { ok: false, reason: 'not_found' };

    let slot;
    try {
      slot = await options.limiter.acquire(options.maxWaitMs ?? 30_000);
    } catch (error) {
      options.onInternalError?.('rate limit', error);
      return { ok: false, reason: 'unavailable' };
    }
    if (!slot.ok) return { ok: false, reason: 'rate_limited', retryAfterMs: slot.retryAfterMs };

    const url = new URL(base + path);
    for (const [name, value] of Object.entries(spec.query ?? {})) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }

    let response: Response;
    let body: unknown;
    try {
      response = await send(url, {
        headers: { accept: 'application/json', 'x-cg-pro-api-key': options.apiKey },
        // A redirect would carry the key header to another address.
        redirect: 'error',
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      });
      body = response.ok ? await response.json().catch(() => undefined) : undefined;
    } catch (error) {
      // The thrown message is not stored: it can quote the request.
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      const reason = timedOut ? 'timeout' : 'network';
      await record('error');
      await logFailure({ endpoint, kind: reason });
      return { ok: false, reason };
    }

    const { status } = response;
    if (status === 429) {
      const pauseMs = retryAfterMs(response.headers.get('retry-after'), now());
      await safely('pause rate limit', () => options.limiter.pause(pauseMs));
      await record('rate_limited');
      await logFailure({ endpoint, kind: 'rate_limited', httpStatus: status });
      return { ok: false, reason: 'rate_limited', status, retryAfterMs: pauseMs };
    }
    if (!response.ok) {
      await record('error');
      // An unknown token or pool is an answer, not a provider fault.
      if (status === 404) return { ok: false, reason: 'not_found', status };
      await logFailure({ endpoint, kind: 'http_error', httpStatus: status });
      return { ok: false, reason: 'http_error', status };
    }

    const read = readResponse(spec.schema, body);
    await record(read.ok && read.problems.length === 0 ? 'success' : 'invalid');
    if (read.problems.length > 0) {
      const message = read.problems.slice(0, 10).join('; ');
      await logFailure({ endpoint, kind: 'invalid_response', httpStatus: status, message });
    }
    return read.ok
      ? { ok: true, data: read.data, observedAt: new Date(now()) }
      : { ok: false, reason: 'invalid_response', status };
  }

  const poolDetailQuery = { include_volume_breakdown: true, include_composition: true };

  return {
    apiUsage: () => request({ endpoint: '/key', schema: cgApiUsageResponse }),

    token: (mint: string) =>
      request({
        endpoint: `${NETWORK}/tokens/{mint}`,
        addresses: { mint },
        query: { include: 'top_pools' },
        schema: cgTokenResponse,
      }),

    tokenInfo: (mint: string) =>
      request({
        endpoint: `${NETWORK}/tokens/{mint}/info`,
        addresses: { mint },
        schema: cgTokenInfoResponse,
      }),

    tokenPools: (mint: string) =>
      request({
        endpoint: `${NETWORK}/tokens/{mint}/pools`,
        addresses: { mint },
        schema: cgPoolListResponse,
      }),

    pool: (pool: string) =>
      request({
        endpoint: `${NETWORK}/pools/{pool}`,
        addresses: { pool },
        query: poolDetailQuery,
        schema: cgPoolDetailResponse,
      }),

    poolsMulti: (pools: readonly string[]) => {
      if (pools.length === 0 || pools.length > MAX_POOLS_PER_CALL) {
        throw new RangeError(`poolsMulti takes 1 to ${String(MAX_POOLS_PER_CALL)} addresses`);
      }
      return request({
        endpoint: `${NETWORK}/pools/multi/{pools}`,
        addresses: { pools },
        query: poolDetailQuery,
        schema: cgPoolMultiResponse,
      });
    },

    /** 5-minute USD candles, including intervals without swaps. */
    candles5m: (
      pool: string,
      query: { limit?: number; before_timestamp?: number; token?: string } = {},
    ) =>
      request({
        endpoint: `${NETWORK}/pools/{pool}/ohlcv/minute`,
        addresses: { pool },
        query: { aggregate: 5, currency: 'usd', include_empty_intervals: true, ...query },
        schema: cgOhlcvResponse,
      }),

    /** Latest trades (up to 300, past 24 h). */
    trades: (pool: string, query: { token?: string } = {}) =>
      request({
        endpoint: `${NETWORK}/pools/{pool}/trades`,
        addresses: { pool },
        query,
        schema: cgTradesResponse,
      }),

    topHolders: (mint: string) =>
      request({
        endpoint: `${NETWORK}/tokens/{mint}/top_holders`,
        addresses: { mint },
        query: { holders: MAX_TOP_HOLDERS },
        schema: cgTopHoldersResponse,
      }),

    holdersChart: (mint: string, days: '7' | '30' | 'max' = '7') =>
      request({
        endpoint: `${NETWORK}/tokens/{mint}/holders_chart`,
        addresses: { mint },
        query: { days },
        schema: cgHoldersChartResponse,
      }),

    megafilter: (query: MegafilterQuery = {}) =>
      request({
        endpoint: '/onchain/pools/megafilter',
        query: { networks: 'solana', ...query },
        schema: cgPoolListResponse,
      }),

    newPools: (page = 1) =>
      request({ endpoint: `${NETWORK}/new_pools`, query: { page }, schema: cgPoolListResponse }),

    trendingPools: (page = 1) =>
      request({
        endpoint: `${NETWORK}/trending_pools`,
        query: { page },
        schema: cgPoolListResponse,
      }),
  };
}

export type CoinGeckoClient = ReturnType<typeof createCoinGeckoClient>;
