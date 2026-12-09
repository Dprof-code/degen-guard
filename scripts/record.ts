// Records real provider responses for replay and golden fixtures (MONITORING §14).
//   pnpm record --mint <MINT> [--mint <MINT> …] --minutes 60 --tier 1
// Spends CoinGecko credits. Only response bodies and fetch times are written.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { createPrismaClient } from '@degenguard/database';
import {
  createLiveCoinGecko,
  createLiveJupiter,
  createLiveSolanaRpc,
  createRecordingWriter,
  recordToken,
  T1_SCHEDULE_S,
} from '@degenguard/market-data';
import { isSolanaAddress } from '@degenguard/shared';
import { loadEnv } from '@degenguard/shared/env';
import { Redis } from 'ioredis';

const { values } = parseArgs({
  options: {
    mint: { type: 'string', multiple: true },
    minutes: { type: 'string', default: '60' },
    tier: { type: 'string', default: '1' },
  },
});
const mints = [...new Set(values.mint ?? [])];
const minutes = Number(values.minutes);
if (mints.length === 0 || !mints.every(isSolanaAddress)) {
  throw new Error('--mint <Solana mint address> is required');
}
if (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60) {
  throw new Error('--minutes must be a whole number from 1 to 1440');
}
if (values.tier !== '1') throw new Error('only --tier 1 is supported');

const env = loadEnv();
const { COINGECKO_API_KEY: cgKey, SOLANA_RPC_URL: rpcUrl, JUPITER_API_KEY: jupiterKey } = env;
if (!cgKey) throw new Error('COINGECKO_API_KEY must be set in .env');
if (!rpcUrl) console.warn('SOLANA_RPC_URL is not set: no mint accounts will be recorded');
if (!jupiterKey) console.warn('JUPITER_API_KEY is not set: no quotes will be recorded');

const rpcSecrets = rpcUrl ? [rpcUrl, ...new URL(rpcUrl).searchParams.values()] : [];
const secrets = [cgKey, jupiterKey ?? '', ...rpcSecrets];

const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2 });
const prisma = createPrismaClient(env.DATABASE_URL);
const startedAt = new Date();
// ISO 8601 basic format: Windows does not allow colons in folder names.
const startIso = startedAt.toISOString().replace(/[-:]|\.\d{3}/g, '');

async function record(mint: string) {
  const folder = new URL(`../fixtures/recordings/${mint}/${startIso}/`, import.meta.url);
  const directory = fileURLToPath(folder);
  const writer = createRecordingWriter({ directory, secrets });
  const shared = { redis, prisma };

  const { client: coinGecko } = await createLiveCoinGecko({
    ...shared,
    baseUrl: env.COINGECKO_BASE_URL,
    apiKey: cgKey ?? '',
    fetch: writer.fetchFor('coingecko'),
  });
  const solana = rpcUrl
    ? createLiveSolanaRpc({ ...shared, url: rpcUrl, fetch: writer.fetchFor('solana') })
    : null;
  const jupiter = jupiterKey
    ? createLiveJupiter({
        ...shared,
        baseUrl: env.JUPITER_BASE_URL,
        apiKey: jupiterKey,
        fetch: writer.fetchFor('jupiter'),
        // Long enough to wait out a queue of quotes for several tokens.
        timeoutMs: 120_000,
      })
    : null;

  const manifest = async (extra: Record<string, unknown>) => {
    await mkdir(folder, { recursive: true });
    const body = { mint, tier: 1, minutes, startedAt, schedule: T1_SCHEDULE_S, ...extra };
    await writeFile(new URL('recording.json', folder), `${JSON.stringify(body, null, 2)}\n`);
  };

  // Written at the start too, so an interrupted run still says what it is.
  await manifest({ endedAt: null });
  const result = await recordToken({ coinGecko, solana, jupiter }, { mint, minutes });
  const summary = writer.summary();
  await manifest({ endedAt: new Date(), ...result, ...summary });

  const total = Object.values(summary.saved).reduce((sum, count) => sum + count, 0);
  console.log(
    `${mint}: ${result.outcome}, ${String(total)} responses ` +
      `(${String(summary.non200)} not 200, ${String(summary.problems.length)} not saved, ` +
      `${String(result.outcome === 'ok' ? result.missedPolls : 0)} polls missed)`,
  );
  return result.outcome === 'ok' && summary.problems.length === 0;
}

console.log(`Recording ${String(mints.length)} token(s) for ${String(minutes)} min, ${startIso}`);
const results = await Promise.allSettled(mints.map(record));
for (const result of results) {
  if (result.status === 'rejected') {
    console.error(result.reason instanceof Error ? result.reason.name : 'recording failed');
  }
}

redis.disconnect();
await prisma.$disconnect();
process.exitCode = results.every((r) => r.status === 'fulfilled' && r.value) ? 0 : 1;
