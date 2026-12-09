import { jupiterErrorResponse, jupiterQuoteResponse } from '@degenguard/validation';

import type { LogProviderError, ProviderFailure } from '../persistence.js';
import type { RateLimiter } from '../token-bucket.js';

/** A price quote only: no transaction is ever requested or built. */
export type SellQuote = {
  inputMint: string;
  outputMint: string;
  /** Base units. */
  inAmount: string;
  outAmount: string;
  priceImpactPct: string | null;
  /** Names of the venues on the route. */
  route: string[];
  observedAt: Date;
  latencyMs: number;
};

export type JupiterClientOptions = {
  baseUrl: string;
  apiKey: string;
  limiter: RateLimiter;
  logError: LogProviderError;
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  onInternalError?: (stage: string, error: unknown) => void;
};

const ENDPOINT = '/swap/v1/quote';
// Quotes are never executed, so a wide tolerance avoids refusals on thin pools.
const SLIPPAGE_BPS = 5000;
// These answers mean "this cannot be sold right now", not that Jupiter failed.
const NO_ROUTE = new Set([
  'TOKEN_NOT_TRADABLE',
  'NO_ROUTES_FOUND',
  'COULD_NOT_FIND_ANY_ROUTE',
  // Part of the amount cannot be sold: a quote for less would understate the loss.
  'ROUTE_PLAN_DOES_NOT_CONSUME_ALL_THE_AMOUNT',
]);

function pauseMs(headers: Headers, now: number): number {
  const retryAfter = Number(headers.get('retry-after'));
  if (retryAfter > 0) return retryAfter * 1000;
  // Unix seconds at which the next request slot frees up.
  const reset = Number(headers.get('x-ratelimit-reset')) * 1000 - now;
  return reset > 0 && reset <= 60_000 ? reset : 30_000;
}

export function createJupiterClient(options: JupiterClientOptions) {
  const send = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 4_000;
  const base = options.baseUrl.replace(/\/+$/, '');

  async function fail(failure: Pick<ProviderFailure, 'kind' | 'httpStatus'>): Promise<null> {
    try {
      await options.logError({ provider: 'jupiter', endpoint: ENDPOINT, ...failure });
    } catch (error) {
      options.onInternalError?.('log provider error', error);
    }
    return null;
  }

  return {
    /** Null when there is no route or Jupiter cannot answer in time. */
    async sellQuote(
      inputMint: string,
      outputMint: string,
      amount: bigint,
    ): Promise<SellQuote | null> {
      if (amount <= 0n) return null;
      const url = new URL(base + ENDPOINT);
      url.search = new URLSearchParams({
        inputMint,
        outputMint,
        amount: amount.toString(),
        slippageBps: String(SLIPPAGE_BPS),
      }).toString();

      let response: Response;
      let body: unknown;
      let startedAt: number;
      try {
        if (!(await options.limiter.acquire(timeoutMs)).ok) return null;
        startedAt = now();
        response = await send(url, {
          headers: { accept: 'application/json', 'x-api-key': options.apiKey },
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        });
        body = await response.json().catch(() => undefined);
      } catch (error) {
        const timedOut = error instanceof Error && error.name === 'TimeoutError';
        return fail({ kind: timedOut ? 'timeout' : 'network' });
      }

      const httpStatus = response.status;
      if (httpStatus === 429) {
        await options.limiter.pause(pauseMs(response.headers, now())).catch((error: unknown) => {
          options.onInternalError?.('pause rate limit', error);
        });
        return fail({ kind: 'rate_limited', httpStatus });
      }
      if (!response.ok) {
        const error = jupiterErrorResponse.safeParse(body);
        if (error.success && NO_ROUTE.has(error.data.errorCode)) return null;
        return fail({ kind: 'http_error', httpStatus });
      }

      const quote = jupiterQuoteResponse.safeParse(body);
      if (!quote.success) return fail({ kind: 'invalid_response', httpStatus });
      const { data } = quote;
      return {
        inputMint: data.inputMint,
        outputMint: data.outputMint,
        inAmount: data.inAmount,
        outAmount: data.outAmount,
        priceImpactPct: data.priceImpactPct ?? null,
        route: data.routePlan.flatMap((hop) => (hop.swapInfo.label ? [hop.swapInfo.label] : [])),
        observedAt: new Date(now()),
        latencyMs: now() - startedAt,
      };
    },
  };
}

export type JupiterClient = ReturnType<typeof createJupiterClient>;
