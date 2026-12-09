import { describe, expect, it, vi } from 'vitest';

import { createCreditGovernor } from '../governor.js';
import { createMemoryUsageStore } from '../memory-usage-store.js';
import type { ProviderFailure } from '../persistence.js';
import { createTestClock } from '../test-clock.js';
import { createMemoryTokenBucket, createRateLimiter, type RateLimiter } from '../token-bucket.js';
import { createCoinGeckoClient, type CoinGeckoClient } from './client.js';
import { detailPool, MINT, POOL, SAMPLES } from './samples.test-support.js';

const KEY = 'test-secret-key-never-log';
const BASE = 'https://pro-api.example.test/api/v3';

type Reply = () => Promise<Response>;

const json =
  (body: unknown, status = 200, headers: Record<string, string> = {}): Reply =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers }));

function setup(reply: Reply, overrides: { limiter?: RateLimiter } = {}) {
  const clock = createTestClock();
  const requests: { url: URL; init: RequestInit }[] = [];
  const failures: ProviderFailure[] = [];
  const { store } = createMemoryUsageStore();
  const limiter =
    overrides.limiter ?? createRateLimiter(createMemoryTokenBucket(), () => 400, clock);

  const client = createCoinGeckoClient({
    baseUrl: `${BASE}/`,
    apiKey: KEY,
    limiter,
    governor: createCreditGovernor({
      store,
      dailyBudget: () => Promise.resolve(15_000),
      now: clock.now,
    }),
    logError: (failure) => Promise.resolve(failures.push(failure)),
    now: clock.now,
    maxWaitMs: 1_000,
    fetch: (input, init) => {
      requests.push({ url: input as URL, init: init ?? {} });
      return reply();
    },
  });
  const usage = () => store.read('2026-12-08');
  return { client, requests, failures, usage, limiter };
}

const N = '/onchain/networks/solana';
const DETAIL = 'include_volume_breakdown=true&include_composition=true';

const endpoints: [string, (c: CoinGeckoClient) => Promise<unknown>, unknown, string][] = [
  ['key', (c) => c.apiUsage(), SAMPLES.apiUsage, '/key'],
  ['token', (c) => c.token(MINT), SAMPLES.token, `${N}/tokens/${MINT}?include=top_pools`],
  ['token info', (c) => c.tokenInfo(MINT), SAMPLES.tokenInfo, `${N}/tokens/${MINT}/info`],
  ['token pools', (c) => c.tokenPools(MINT), SAMPLES.poolList, `${N}/tokens/${MINT}/pools`],
  ['pool', (c) => c.pool(POOL), SAMPLES.poolDetail, `${N}/pools/${POOL}?${DETAIL}`],
  [
    'pools multi',
    (c) => c.poolsMulti([POOL, MINT]),
    SAMPLES.poolMulti,
    `${N}/pools/multi/${POOL},${MINT}?${DETAIL}`,
  ],
  [
    'candles',
    (c) => c.candles5m(POOL, { limit: 100 }),
    SAMPLES.ohlcv,
    `${N}/pools/${POOL}/ohlcv/minute?aggregate=5&currency=usd&include_empty_intervals=true&limit=100`,
  ],
  ['trades', (c) => c.trades(POOL), SAMPLES.trades, `${N}/pools/${POOL}/trades`],
  [
    'top holders',
    (c) => c.topHolders(MINT),
    SAMPLES.topHolders,
    `${N}/tokens/${MINT}/top_holders?holders=40`,
  ],
  [
    'holders chart',
    (c) => c.holdersChart(MINT),
    SAMPLES.holdersChart,
    `${N}/tokens/${MINT}/holders_chart?days=7`,
  ],
  [
    'megafilter',
    (c) => c.megafilter({ reserve_in_usd_min: 5000, page: 2 }),
    SAMPLES.poolList,
    '/onchain/pools/megafilter?networks=solana&reserve_in_usd_min=5000&page=2',
  ],
  ['new pools', (c) => c.newPools(), SAMPLES.poolList, `${N}/new_pools?page=1`],
  ['trending pools', (c) => c.trendingPools(), SAMPLES.poolList, `${N}/trending_pools?page=1`],
];

describe('CoinGecko client endpoints', () => {
  it.each(endpoints)('%s', async (_name, call, sample, path) => {
    const { client, requests, failures } = setup(json(sample));

    const result = await call(client);

    expect(result).toMatchObject({ ok: true });
    expect(failures).toEqual([]);
    expect(requests.map(({ url }) => url.href)).toEqual([`${BASE}${path}`]);
    expect(requests[0]?.init).toMatchObject({
      headers: { 'x-cg-pro-api-key': KEY },
      redirect: 'error',
    });
  });
});

describe('CoinGecko client failures', () => {
  it('pauses the bucket for Retry-After on a 429', async () => {
    const { client, requests, usage } = setup(json({}, 429, { 'retry-after': '45' }));

    expect(await client.tokenInfo(MINT)).toEqual({
      ok: false,
      reason: 'rate_limited',
      status: 429,
      retryAfterMs: 45_000,
    });
    // The next call is refused by the limiter without reaching the network.
    expect(await client.tokenInfo(MINT)).toMatchObject({ ok: false, reason: 'rate_limited' });
    expect(requests).toHaveLength(1);
    expect(await usage()).toMatchObject({ calls: 1, credits: 0, rateLimited: 1 });
  });

  it('pauses for 30 s when a 429 has no Retry-After', async () => {
    const { client, limiter } = setup(json({}, 429));

    await client.tokenInfo(MINT);

    expect(await limiter.acquire(0)).toEqual({ ok: false, retryAfterMs: 30_000 });
  });

  it('does not ask about a SIM- address: only replay accepts those', async () => {
    const { client, requests } = setup(json({}));

    expect(await client.token(`SIM-${MINT}`)).toEqual({ ok: false, reason: 'not_found' });
    expect(requests).toEqual([]);
  });

  it('reports an unknown token without logging a provider error', async () => {
    const { client, failures } = setup(json({ errors: [] }, 404));

    expect(await client.token(MINT)).toEqual({ ok: false, reason: 'not_found', status: 404 });
    expect(failures).toEqual([]);
  });

  it('logs a server error with the path template, not the address', async () => {
    const { client, failures } = setup(json({}, 503));

    await client.tokenInfo(MINT);

    expect(failures).toEqual([
      {
        provider: 'coingecko',
        endpoint: `${N}/tokens/{mint}/info`,
        kind: 'http_error',
        httpStatus: 503,
      },
    ]);
  });

  it.each([
    ['TimeoutError', 'timeout'],
    ['TypeError', 'network'],
  ])('turns a %s into a result and never stores its message', async (name, reason) => {
    const error = Object.assign(new Error(`failed: ${BASE}?x_cg_pro_api_key=${KEY}`), { name });
    const { client, failures } = setup(() => Promise.reject(error));

    expect(await client.apiUsage()).toEqual({ ok: false, reason });
    expect(JSON.stringify(failures)).not.toContain(KEY);
    expect(failures).toHaveLength(1);
  });

  it('keeps the readable part of a response with a removed field', async () => {
    const attributes = { ...detailPool.attributes, reserve_in_usd: undefined };
    const body = { data: { ...detailPool, attributes } };
    const { client, failures, usage } = setup(json(body));

    const result = await client.pool(POOL);

    expect(result).toMatchObject({ ok: true, data: { data: { attributes: { address: POOL } } } });
    expect(result.ok && result.data.data.attributes.reserve_in_usd).toBeNull();
    expect(failures).toMatchObject([
      { kind: 'invalid_response', message: 'data.attributes.reserve_in_usd: invalid_type' },
    ]);
    expect(await usage()).toMatchObject({ credits: 1, errors: 1 });
  });

  it('returns a result for a body that is not JSON', async () => {
    const { client } = setup(() => Promise.resolve(new Response('<html>', { status: 200 })));

    expect(await client.pool(POOL)).toMatchObject({ ok: false, reason: 'invalid_response' });
  });

  it('sends nothing when the limiter is unreachable', async () => {
    const limiter = {
      acquire: () => Promise.reject(new Error('redis down')),
      pause: () => Promise.resolve(),
    };
    const { client, requests } = setup(json(SAMPLES.poolDetail), { limiter });

    expect(await client.pool(POOL)).toEqual({ ok: false, reason: 'unavailable' });
    expect(requests).toEqual([]);
  });

  it('still returns data when our own bookkeeping fails', async () => {
    const onInternalError = vi.fn();
    const client = createCoinGeckoClient({
      baseUrl: BASE,
      apiKey: KEY,
      limiter: { acquire: () => Promise.resolve({ ok: true }), pause: () => Promise.resolve() },
      governor: { record: () => Promise.reject(new Error('redis down')) },
      logError: () => Promise.reject(new Error('database down')),
      fetch: json(SAMPLES.poolDetail),
      onInternalError,
    });

    expect(await client.pool(POOL)).toMatchObject({ ok: true });
    expect(onInternalError).toHaveBeenCalledWith('record usage', expect.any(Error));
  });

  it.each(['../key', 'a?x=1', `${MINT}/info`, ''])('never requests the address %j', async (bad) => {
    const { client, requests } = setup(json(SAMPLES.token));

    expect(await client.token(bad)).toEqual({ ok: false, reason: 'not_found' });
    expect(requests).toEqual([]);
  });

  it('rejects more than 50 pools in one call', () => {
    const { client } = setup(json(SAMPLES.poolMulti));

    expect(() => client.poolsMulti(Array.from({ length: 51 }, () => POOL))).toThrow(RangeError);
  });
});
