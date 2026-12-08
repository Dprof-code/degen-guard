// Checks our CoinGecko assumptions against the live API (DECISIONS §6, items 1-9 and 14).
// Run with `pnpm verify:providers`. It uses real credits (about 50).
// Items 11 and 12 are in verify-chain.ts.
// Saved samples are trimmed response bodies only: never URLs or headers.
import { mkdir, writeFile } from 'node:fs/promises';

import { createPrismaClient } from '@degenguard/database';
import { createLiveCoinGecko, type ProviderResult } from '@degenguard/market-data';
import { loadEnv } from '@degenguard/shared/env';
import { Redis } from 'ioredis';

const BLUE_CHIP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
// USDC keeps both authorities, so it shows how an active one is reported.
const WITH_AUTHORITIES = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const NETWORK = '/onchain/networks/solana';
const SAMPLE_DIR = new URL('../fixtures/coingecko/verify/', import.meta.url);

const env = loadEnv();
const apiKey = env.COINGECKO_API_KEY;
if (!apiKey) throw new Error('COINGECKO_API_KEY is not set in .env');

// --- reading untyped responses -------------------------------------------------

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const at = (value: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((node, key) => {
    if (Array.isArray(node)) return node[Number(key)] as unknown;
    return isObject(node) ? node[key] : undefined;
  }, value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const keys = (value: unknown): string[] => (isObject(value) ? Object.keys(value) : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const describe = (value: unknown): string => {
  if (value === undefined) return 'absent';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object') return 'object';
  return `${typeof value} ${JSON.stringify(value).slice(0, 40)}`;
};

// --- requests -------------------------------------------------------------------

type Captured = { status: number; body: unknown; headers: Headers };
let last: Captured | undefined;
let requests = 0;

const capturingFetch: typeof fetch = async (input, init) => {
  requests += 1;
  const response = await fetch(input, init);
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => undefined);
  last = { status: response.status, body, headers: response.headers };
  return response;
};

/** For probes the client does not allow, such as 51 pools or a missing parameter. */
async function probe(path: string, query: Record<string, string> = {}): Promise<Captured> {
  await new Promise((resolve) => setTimeout(resolve, 300));
  const url = new URL(env.COINGECKO_BASE_URL.replace(/\/+$/, '') + path);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  await capturingFetch(url, {
    headers: { accept: 'application/json', 'x-cg-pro-api-key': apiKey ?? '' },
    redirect: 'error',
  });
  if (!last) throw new Error('no response');
  return last;
}

/** Runs a client call and returns the raw body, noting whether our schema accepted it. */
async function viaClient(call: Promise<ProviderResult<unknown>>) {
  last = undefined;
  const result = await call;
  const captured = last as Captured | undefined;
  if (!result.ok) {
    throw new Error(`${result.reason} (HTTP ${String(captured?.status ?? 'none')})`);
  }
  return captured as unknown as Captured;
}

// --- reporting ------------------------------------------------------------------

const failures: string[] = [];

function report(label: string, pass: boolean, detail: string) {
  if (!pass) failures.push(label);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}: ${detail}`);
}

async function section(title: string, run: () => Promise<void>) {
  console.log(`\n== ${title}`);
  try {
    await run();
  } catch (error) {
    report(title, false, error instanceof Error ? error.message : 'unknown error');
  }
}

// Token text is written by whoever launched the token and can name people or carry
// spam, and our checks only need the shape, so it is replaced before saving.
const NAMES = new Set(['name', 'symbol', 'pool_name', 'coingecko_coin_id']);
const FREE_TEXT = new Set([
  'description',
  'websites',
  'discord_url',
  'farcaster_url',
  'zora_url',
  'telegram_handle',
  'twitter_handle',
  'image_url',
  'banner_image_url',
  'image',
  'categories',
  'gt_category_ids',
]);

function sanitize(key: string, value: unknown): unknown {
  if (value === null) return value;
  if (NAMES.has(key)) return 'SAMPLE';
  if (!FREE_TEXT.has(key)) return value;
  if (typeof value === 'string') return 'removed';
  return Array.isArray(value) ? [] : {};
}

async function save(name: string, body: unknown) {
  const json = JSON.stringify(body, sanitize, 2);
  if (json.includes(apiKey ?? '')) throw new Error(`refusing to save ${name}: contains the key`);
  await writeFile(new URL(`${name}.json`, SAMPLE_DIR), `${json}\n`);
}

/** Copies a body, keeping only the first rows of the list at `path`. */
function trim(body: unknown, path: string, rows: number): unknown {
  const copy = structuredClone(body);
  const parent = path.includes('.') ? at(copy, path.slice(0, path.lastIndexOf('.'))) : copy;
  const key = path.slice(path.lastIndexOf('.') + 1);
  if (isObject(parent)) parent[key] = list(parent[key]).slice(0, rows);
  return copy;
}

const fields = (value: unknown, names: string[]) =>
  names.map((name) => `${name}=${describe(at(value, name))}`).join(', ');

const mintOf = (pool: unknown) =>
  text(at(pool, 'relationships.base_token.data.id')).replace(/^solana_/, '');

// --- checks ---------------------------------------------------------------------

await mkdir(SAMPLE_DIR, { recursive: true });
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2 });
const prisma = createPrismaClient(env.DATABASE_URL);
const startedAt = new Date();

const { client, ratePerMinute, plan } = await createLiveCoinGecko({
  baseUrl: env.COINGECKO_BASE_URL,
  apiKey,
  redis,
  prisma,
  fetch: capturingFetch,
  onInternalError: (stage) => {
    console.log(`warning: could not ${stage}`);
  },
});

let remainingBefore: number | null = null;
let mainPool = '';
let busiestPool = '';
let candidates: unknown[] = [];

await section('1. Plan (GET /key)', async () => {
  if (!plan.ok) throw new Error(`${plan.reason} (check the key and base URL)`);
  const usage = plan.data;
  remainingBefore = usage.current_remaining_monthly_calls;
  report(
    'plan limits',
    usage.rate_limit_request_per_minute !== null,
    `plan=${String(usage.plan)}, rate/min=${String(usage.rate_limit_request_per_minute)}, ` +
      `monthly credits=${String(usage.monthly_call_credit)}, remaining=${String(remainingBefore)}, ` +
      `app limit=${String(ratePerMinute)}/min`,
  );
  await save('key', {
    plan: usage.plan,
    rate_limit_request_per_minute: usage.rate_limit_request_per_minute,
    monthly_call_credit: usage.monthly_call_credit,
  });
});
if (!plan.ok) {
  redis.disconnect();
  await prisma.$disconnect();
  process.exit(1);
}

await section('9. New and trending pools', async () => {
  const fresh = await viaClient(client.newPools());
  const trending = await viaClient(client.trendingPools());
  for (const [name, response] of [
    ['new_pools', fresh],
    ['trending_pools', trending],
  ] as const) {
    const rows = list(at(response.body, 'data'));
    report(name, rows.length > 0, `${String(rows.length)} pools per page`);
    console.log(`      attributes: ${keys(at(rows[0], 'attributes')).join(', ')}`);
    await save(name, trim(response.body, 'data', 3));
  }
  candidates = [...list(at(trending.body, 'data')), ...list(at(fresh.body, 'data'))];
});

await section('2. Token info for three tokens', async () => {
  const mints = candidates.map(mintOf).filter((mint) => mint !== '' && mint !== BLUE_CHIP);
  const pumpFun = mints.find((mint) => mint.endsWith('pump'));
  const midCap = mints.find((mint) => !mint.endsWith('pump'));
  const samples = [
    ['blue-chip', BLUE_CHIP],
    ['trending', midCap],
    ['pump-fun', pumpFun],
  ] as const;

  for (const [label, mint] of samples) {
    if (!mint) {
      report(`token info (${label})`, false, 'no such token in the new or trending lists');
      continue;
    }
    const { body } = await viaClient(client.tokenInfo(mint));
    const attributes = at(body, 'data.attributes');
    const wanted = [
      'mint_authority',
      'freeze_authority',
      'is_honeypot',
      'holders',
      'gt_score_details',
    ];
    const absent = wanted.filter((name) => at(attributes, name) === undefined);
    report(
      `token info (${label} ${mint})`,
      absent.length === 0,
      fields(attributes, ['mint_authority', 'freeze_authority', 'is_honeypot', 'gt_score']),
    );
    console.log(
      `      holders.count=${describe(at(attributes, 'holders.count'))}, ` +
        `buckets=[${keys(at(attributes, 'holders.distribution_percentage')).join(', ')}], ` +
        `gt_score_details=[${keys(at(attributes, 'gt_score_details')).join(', ')}], ` +
        `launchpad_details=${describe(at(attributes, 'launchpad_details'))} ` +
        `[${keys(at(attributes, 'launchpad_details')).join(', ')}]`,
    );
    if (absent.length > 0) console.log(`      absent: ${absent.join(', ')}`);
    await save(`token_info_${label}`, body);
  }
});

await section('2b. Active authorities', async () => {
  const { body } = await viaClient(client.tokenInfo(WITH_AUTHORITIES));
  const attributes = at(body, 'data.attributes');
  const mint = text(at(attributes, 'mint_authority'));
  const freeze = text(at(attributes, 'freeze_authority'));
  report(
    'active authorities are reported',
    ![mint, freeze].some((value) => value === '' || value === 'no'),
    fields(attributes, ['mint_authority', 'freeze_authority', 'is_honeypot']),
  );
  await save('token_info_active-authorities', body);
});

await section('3. Pool by address', async () => {
  const overview = await viaClient(client.token(BLUE_CHIP));
  await save('token_with_top_pools', trim(overview.body, 'included', 2));
  mainPool = text(at(overview.body, 'included.0.attributes.address'));
  console.log(`      token attributes: ${keys(at(overview.body, 'data.attributes')).join(', ')}`);
  const pools = at(overview.body, 'included.0.attributes');
  console.log(`      included pool attributes: ${keys(pools).join(', ')}`);
  report('token with top pools', mainPool !== '', `main pool ${mainPool}`);

  const { body } = await viaClient(client.pool(mainPool));
  const attributes = at(body, 'data.attributes');
  for (const name of ['reserve_in_usd', 'volume_usd', 'buy_volume_usd', 'sell_volume_usd']) {
    report(name, at(attributes, name) !== undefined, describe(at(attributes, name)));
  }
  const h1 = at(attributes, 'transactions.h1');
  report(
    'transactions.h1',
    ['buys', 'sells', 'buyers', 'sellers'].every((name) => at(h1, name) !== undefined),
    keys(h1).join(', '),
  );
  console.log(
    `      ${fields(attributes, ['locked_liquidity_percentage', 'base_token_liquidity_usd', 'quote_token_liquidity_usd'])}`,
  );
  console.log(`      attributes: ${keys(attributes).join(', ')}`);
  await save('pool', body);

  const plain = await probe(`${NETWORK}/pools/${mainPool}`);
  report(
    'volume breakdown needs the parameter',
    at(plain.body, 'data.attributes.buy_volume_usd') === undefined,
    `without it buy_volume_usd is ${describe(at(plain.body, 'data.attributes.buy_volume_usd'))}`,
  );
  const cache = ['cache-control', 'age', 'cf-cache-status']
    .map((name) => `${name}=${plain.headers.get(name) ?? '-'}`)
    .join(', ');
  console.log(`      caching headers: ${cache}`);
});

await section('4. pools/multi maximum', async () => {
  const addresses = new Set<string>([mainPool]);
  for (const pool of candidates) addresses.add(text(at(pool, 'attributes.address')));
  for (let page = 2; addresses.size < 51 && page <= 3; page++) {
    const { body } = await viaClient(client.trendingPools(page));
    for (const pool of list(at(body, 'data'))) addresses.add(text(at(pool, 'attributes.address')));
  }
  addresses.delete('');
  const all = [...addresses];
  const fifty = await viaClient(client.poolsMulti(all.slice(0, 50)));
  const returned = list(at(fifty.body, 'data')).length;
  report('50 addresses', returned === Math.min(50, all.length), `${String(returned)} returned`);
  await save('pools_multi', trim(fifty.body, 'data', 2));

  if (all.length > 50) {
    const over = await probe(`${NETWORK}/pools/multi/${all.slice(0, 51).join(',')}`);
    const count = list(at(over.body, 'data')).length;
    report(
      '51 addresses is over the limit',
      over.status !== 200 || count <= 50,
      `HTTP ${String(over.status)}, ${String(count)} returned`,
    );
  }
});

await section('5. 5-minute candles', async () => {
  const { body } = await viaClient(client.candles5m(mainPool, { limit: 36 }));
  const candles = list(at(body, 'data.attributes.ohlcv_list')).map(list);
  const times = candles.map((candle) => Number(candle[0]));
  const newest = Math.max(...times);
  const gaps = [...times]
    .sort((a, b) => a - b)
    .map((time, index, sorted) => time - (sorted[index - 1] ?? time - 300));
  report(
    'candle shape',
    candles.length === 36 && candles.every((candle) => candle.length === 6),
    `${String(candles.length)} candles of ${String(candles[0]?.length)} values, ` +
      `newest first=${String(times[0] === newest)}`,
  );
  report(
    'no gaps with include_empty_intervals',
    gaps.every((gap) => gap === 300),
    `spacings ${[...new Set(gaps)].join(', ')} s`,
  );
  console.log(`      newest candle opened ${String(Math.round(Date.now() / 1000 - newest))} s ago`);
  await save('ohlcv_5m', trim(body, 'data.attributes.ohlcv_list', 5));
});

await section('6. Trades', async () => {
  const { body } = await viaClient(client.trades(mainPool));
  const trades = list(at(body, 'data'));
  const first = at(trades[0], 'attributes');
  report(
    'trade fields',
    ['kind', 'volume_in_usd', 'block_timestamp'].every((name) => at(first, name) !== undefined),
    `${String(trades.length)} trades; ${keys(first).join(', ')}`,
  );
  console.log(
    `      kinds: ${[...new Set(trades.map((t) => text(at(t, 'attributes.kind'))))].join(', ')}`,
  );
  await save('trades', trim(body, 'data', 5));

  const withAnomalous = await probe(`${NETWORK}/pools/${mainPool}/trades`, {
    include_anomalous: 'true',
  });
  const rows = list(at(withAnomalous.body, 'data'));
  const flagged = rows.filter((t) => at(t, 'attributes.is_anomalous') === true).length;
  report(
    'include_anomalous',
    withAnomalous.status === 200,
    `${String(rows.length)} trades, ${String(flagged)} flagged anomalous`,
  );
});

await section('7. Holders', async () => {
  const top = await viaClient(client.topHolders(BLUE_CHIP));
  const holders = list(at(top.body, 'data.attributes.holders'));
  const labelled = holders.filter((holder) => text(at(holder, 'label')) !== '').length;
  report(
    'top_holders',
    holders.length > 0 && holders.length <= 40,
    `${String(holders.length)} holders, ${String(labelled)} labelled; ${keys(holders[0]).join(', ')}`,
  );
  await save('top_holders', trim(top.body, 'data.attributes.holders', 10));

  const chart = await viaClient(client.holdersChart(BLUE_CHIP, '7'));
  const points = list(at(chart.body, 'data.attributes.token_holders_list')).map(list);
  report(
    'holders_chart',
    points.length > 1,
    `${String(points.length)} points; first=${JSON.stringify(points[0])}, last=${JSON.stringify(points.at(-1))}`,
  );
  await save('holders_chart', trim(chart.body, 'data.attributes.token_holders_list', 10));
});

await section('8. Megafilter', async () => {
  const query = {
    reserve_in_usd_min: 20_000,
    h24_volume_usd_min: 50_000,
    pool_created_hour_max: 72,
    sort: 'h24_volume_usd_desc',
  };
  const { body } = await viaClient(client.megafilter(query));
  const rows = list(at(body, 'data'));
  const numbers = (path: string) => rows.map((row) => Number(at(row, path)));
  const volumes = numbers('attributes.volume_usd.h24');
  const oldestHours = Math.max(
    ...rows.map(
      (row) => (Date.now() - Date.parse(text(at(row, 'attributes.pool_created_at')))) / 3_600_000,
    ),
  );
  report('page size', rows.length > 0, `${String(rows.length)} pools`);
  report(
    'reserve_in_usd_min applied',
    numbers('attributes.reserve_in_usd').every((value) => value >= 20_000),
    `lowest ${String(Math.round(Math.min(...numbers('attributes.reserve_in_usd'))))}`,
  );
  report(
    'h24_volume_usd_min applied',
    volumes.every((value) => value >= 50_000),
    `lowest ${String(Math.round(Math.min(...volumes)))}`,
  );
  report('pool_created_hour_max applied', oldestHours <= 73, `oldest ${oldestHours.toFixed(1)} h`);
  report(
    'sort applied',
    volumes.every((value, index) => index === 0 || value <= (volumes[index - 1] ?? 0)),
    'h24_volume_usd_desc',
  );
  busiestPool = text(at(rows[0], 'attributes.address'));
  await save('megafilter', trim(body, 'data', 3));
});

await section('14. Source latency (10 polls, busiest pool)', async () => {
  const tradeLag: number[] = [];
  for (let poll = 0; poll < 10; poll++) {
    if (poll > 0) await new Promise((resolve) => setTimeout(resolve, 6_000));
    const trades = await viaClient(client.trades(busiestPool || mainPool));
    const newest = Math.max(
      ...list(at(trades.body, 'data')).map((t) =>
        Date.parse(text(at(t, 'attributes.block_timestamp'))),
      ),
    );
    tradeLag.push((Date.now() - newest) / 1000);
  }
  const summary = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return values.length === 0
      ? 'not available'
      : `min ${sorted[0]?.toFixed(0) ?? '?'} s, median ${sorted[Math.floor(sorted.length / 2)]?.toFixed(0) ?? '?'} s, max ${sorted.at(-1)?.toFixed(0) ?? '?'} s`;
  };
  report('latest trade age', tradeLag.length === 10, summary(tradeLag));

  const inactive = await probe(`${NETWORK}/tokens/${BLUE_CHIP}`, {
    include_inactive_source: 'true',
  });
  console.log(
    `      token last_trade_timestamp (include_inactive_source=true): ` +
      describe(at(inactive.body, 'data.attributes.last_trade_timestamp')),
  );
});

await section('Schema and credits', async () => {
  const errors = await prisma.providerError.findMany({ where: { occurredAt: { gte: startedAt } } });
  report('responses match our schemas', errors.length === 0, `${String(errors.length)} problems`);
  for (const error of errors) {
    console.log(`      ${error.kind} ${error.endpoint} ${error.message ?? ''}`);
  }
  const after = await client.apiUsage();
  if (after.ok && remainingBefore !== null && after.data.current_remaining_monthly_calls !== null) {
    console.log(
      `      requests sent: ${String(requests)}; monthly credits used between the two /key calls: ` +
        String(remainingBefore - after.data.current_remaining_monthly_calls),
    );
  }
});

console.log(`\n${failures.length === 0 ? 'All checks passed.' : `FAILED: ${failures.join('; ')}`}`);
redis.disconnect();
await prisma.$disconnect();
