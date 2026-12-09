import { describe, expect, it, vi } from 'vitest';

import type { ProviderFailure } from '../persistence.js';
import { createJupiterClient } from './client.js';

const KEY = 'fake-jupiter';
const IN = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const OUT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const NOW = Date.parse('2026-12-08T12:00:00Z');

// Hand-written in the quote shape; a real recording is checked in contract.test.ts.
const QUOTE = {
  inputMint: IN,
  outputMint: OUT,
  inAmount: '500',
  outAmount: '100',
  priceImpactPct: '0.0005',
  routePlan: [{ percent: 100, swapInfo: { label: 'Venue A' } }, { swapInfo: { label: 'Venue B' } }],
};

function setup(reply: () => Promise<Response>) {
  const failures: ProviderFailure[] = [];
  const requests: { url: URL; init: RequestInit }[] = [];
  const limiter = {
    acquire: vi.fn(() => Promise.resolve({ ok: true as const })),
    pause: vi.fn(() => Promise.resolve()),
  };
  const client = createJupiterClient({
    baseUrl: 'https://jupiter.example.test/',
    apiKey: KEY,
    limiter,
    logError: (failure) => Promise.resolve(failures.push(failure)),
    now: () => NOW,
    fetch: (input, init) => {
      requests.push({ url: input as URL, init: init ?? {} });
      return reply();
    },
  });
  return { client, failures, requests, limiter };
}

const answer =
  (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  () =>
    Promise.resolve(Response.json(body, { status, headers }));

describe('Jupiter sell quote', () => {
  it('asks for a quote with the key in a header only', async () => {
    const { client, requests } = setup(answer(QUOTE));

    expect(await client.sellQuote(IN, OUT, 500n)).toMatchObject({
      outAmount: '100',
      priceImpactPct: '0.0005',
      route: ['Venue A', 'Venue B'],
      latencyMs: 0,
    });
    expect(requests[0]?.url.href).toBe(
      `https://jupiter.example.test/swap/v1/quote?inputMint=${IN}&outputMint=${OUT}&amount=500&slippageBps=5000`,
    );
    expect(requests[0]?.init).toMatchObject({ headers: { 'x-api-key': KEY }, redirect: 'error' });
  });

  it.each(['TOKEN_NOT_TRADABLE', 'NO_ROUTES_FOUND', 'ROUTE_PLAN_DOES_NOT_CONSUME_ALL_THE_AMOUNT'])(
    'returns null for %s without logging a fault',
    async (errorCode) => {
      const { client, failures } = setup(answer({ errorCode }, 400));

      expect(await client.sellQuote(IN, OUT, 500n)).toBeNull();
      expect(failures).toEqual([]);
    },
  );

  it.each([
    ['TimeoutError', 'timeout'],
    ['TypeError', 'network'],
  ])('returns null on a %s instead of throwing', async (name, kind) => {
    const error = Object.assign(new Error(`failed with ${KEY}`), { name });
    const { client, failures } = setup(() => Promise.reject(error));

    expect(await client.sellQuote(IN, OUT, 500n)).toBeNull();
    expect(failures).toEqual([{ provider: 'jupiter', endpoint: '/swap/v1/quote', kind }]);
  });

  it('pauses until the reset time given with a 429', async () => {
    const reset = String(NOW / 1000 + 7);
    const { client, limiter } = setup(answer({}, 429, { 'x-ratelimit-reset': reset }));

    expect(await client.sellQuote(IN, OUT, 500n)).toBeNull();
    expect(limiter.pause).toHaveBeenCalledWith(7_000);
  });

  it('pauses for 30 s when a 429 gives no usable time', async () => {
    const { client, limiter } = setup(answer({}, 429));

    await client.sellQuote(IN, OUT, 500n);

    expect(limiter.pause).toHaveBeenCalledWith(30_000);
  });

  it('logs a response it cannot read', async () => {
    const { client, failures } = setup(answer({ ...QUOTE, outAmount: undefined }));

    expect(await client.sellQuote(IN, OUT, 500n)).toBeNull();
    expect(failures).toMatchObject([{ kind: 'invalid_response' }]);
  });

  it('does not ask for an empty amount', async () => {
    const { client, requests } = setup(answer(QUOTE));

    expect(await client.sellQuote(IN, OUT, 0n)).toBeNull();
    expect(requests).toEqual([]);
  });
});
