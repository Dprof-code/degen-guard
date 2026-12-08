// Checks the Solana RPC and Jupiter assumptions live (DECISIONS §6, items 11 and 12).
// Run with `pnpm verify:providers`. Saved samples are response bodies only.
import { mkdir, writeFile } from 'node:fs/promises';

import { createPrismaClient } from '@degenguard/database';
import { createLiveJupiter, createLiveSolanaRpc } from '@degenguard/market-data';
import { loadEnv } from '@degenguard/shared/env';
import { Redis } from 'ioredis';

const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
// A Token-2022 mint with a permanent delegate, transfer hook and transfer fee set up.
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const MINTS = [
  { label: 'spl', mint: JUP },
  { label: 'token2022', mint: PYUSD },
];

const env = loadEnv();
const { SOLANA_RPC_URL: rpcUrl, JUPITER_API_KEY: jupiterKey, COINGECKO_API_KEY: cgKey } = env;
if (!rpcUrl || !jupiterKey || !cgKey) {
  throw new Error('SOLANA_RPC_URL, JUPITER_API_KEY and COINGECKO_API_KEY must be set in .env');
}
const secrets = [jupiterKey, cgKey, new URL(rpcUrl).search.split('=')[1] ?? rpcUrl];

let lastBody: unknown;
let lastHeaders = new Headers();
const capturingFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  lastHeaders = response.headers;
  lastBody = await response
    .clone()
    .json()
    .catch(() => undefined);
  return response;
};

const failures: string[] = [];
function report(label: string, pass: boolean, detail: string) {
  if (!pass) failures.push(label);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}: ${detail}`);
}

async function save(directory: string, name: string, body: unknown) {
  // Token names are written by whoever launched the token, so they are not kept.
  const json = JSON.stringify(
    body,
    (key, value: unknown) =>
      ['name', 'symbol', 'uri'].includes(key) && typeof value === 'string' ? 'SAMPLE' : value,
    2,
  );
  if (secrets.some((secret) => json.includes(secret))) {
    throw new Error(`refusing to save ${name}: contains a key`);
  }
  const folder = new URL(`../fixtures/${directory}/verify/`, import.meta.url);
  await mkdir(folder, { recursive: true });
  await writeFile(new URL(`${name}.json`, folder), `${json}\n`);
}

const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2 });
const prisma = createPrismaClient(env.DATABASE_URL);
const startedAt = new Date();
const shared = { redis, prisma, fetch: capturingFetch };
const rpc = createLiveSolanaRpc({ ...shared, url: rpcUrl });
const jupiter = createLiveJupiter({ ...shared, baseUrl: env.JUPITER_BASE_URL, apiKey: jupiterKey });

console.log('\n== 12. Solana mint accounts');
const decimals = new Map<string, number>();
for (const { label, mint } of MINTS) {
  const started = Date.now();
  const security = await rpc.getMintSecurity(mint);
  report(
    `${label} mint`,
    security?.program === label,
    security
      ? `program=${security.program}, mint=${security.mintAuthority}, ` +
          `freeze=${security.freezeAuthority}, decimals=${String(security.decimals)}, ` +
          `${String(Date.now() - started)} ms`
      : 'no answer',
  );
  if (!security) continue;
  decimals.set(mint, security.decimals);
  if (security.token2022) {
    const { extensions, ...controls } = security.token2022;
    console.log(`      controls: ${JSON.stringify(controls)}`);
    console.log(`      extensions: ${extensions.join(', ')}`);
  }
  await save('solana', `mint_${label}`, (lastBody as { result: { value: unknown } }).result.value);
}

console.log('\n== 11. Jupiter sell quotes to USDC');
const priceUrl = new URL(
  `${env.COINGECKO_BASE_URL.replace(/\/+$/, '')}/onchain/simple/networks/solana/token_price/` +
    MINTS.map(({ mint }) => mint).join(','),
);
const priceResponse = await fetch(priceUrl, {
  headers: { 'x-cg-pro-api-key': cgKey },
  redirect: 'error',
});
const prices = (
  (await priceResponse.json()) as { data: { attributes: { token_prices: Record<string, string> } } }
).data.attributes.token_prices;

for (const { label, mint } of MINTS) {
  const places = decimals.get(mint);
  const price = Number(prices[mint]);
  if (places === undefined || !(price > 0)) {
    report(`${label} quotes`, false, 'no decimals or price');
    continue;
  }
  for (const usd of [100, 2_000]) {
    const amount = BigInt(Math.round((usd / price) * 10 ** places));
    const quote = await jupiter.sellQuote(mint, USDC, amount);
    const outUsd = quote ? Number(quote.outAmount) / 1e6 : 0;
    report(
      `${label} $${String(usd)} sell`,
      quote !== null,
      quote
        ? `out $${outUsd.toFixed(2)}, loss ${((1 - outUsd / usd) * 100).toFixed(3)} %, ` +
            `priceImpactPct=${String(quote.priceImpactPct)}, via ${quote.route.join(' > ')}, ` +
            `${String(quote.latencyMs)} ms`
        : 'no quote',
    );
    if (quote) await save('jupiter', `quote_${label}_${String(usd)}`, lastBody);
  }
}
console.log(
  `      rate-limit headers: ${[...lastHeaders]
    .filter(([name]) => name.startsWith('x-ratelimit'))
    .map(([name, value]) => `${name}=${value}`)
    .join(', ')}`,
);

console.log('\n== No route and timeouts return null');
report(
  'untradable token',
  (await jupiter.sellQuote('4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T', USDC, 1_000_000n)) ===
    null,
  JSON.stringify(lastBody).slice(0, 100),
);
await save('jupiter', 'quote_not_tradable', lastBody);

const errors = await prisma.providerError.findMany({ where: { occurredAt: { gte: startedAt } } });
report('no provider errors so far', errors.length === 0, `${String(errors.length)} logged`);
for (const error of errors) console.log(`      ${error.provider} ${error.kind}`);

// A 1 ms budget forces a real timeout.
const hurried = { ...shared, timeoutMs: 1 };
const slowRpc = createLiveSolanaRpc({ ...hurried, url: rpcUrl });
const slowJupiter = createLiveJupiter({
  ...hurried,
  baseUrl: env.JUPITER_BASE_URL,
  apiKey: jupiterKey,
});
await new Promise((resolve) => setTimeout(resolve, 3_000));
report('RPC timeout', (await slowRpc.getMintSecurity(JUP)) === null, 'returned null');
report('quote timeout', (await slowJupiter.sellQuote(JUP, USDC, 1_000n)) === null, 'returned null');

console.log(`\n${failures.length === 0 ? 'All checks passed.' : `FAILED: ${failures.join('; ')}`}`);
process.exitCode = failures.length === 0 ? 0 : 1;
redis.disconnect();
await prisma.$disconnect();
