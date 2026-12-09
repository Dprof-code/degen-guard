// Serves a recording to the real provider clients, so recorded data goes through
// exactly the same validation and normalization as live data. No network is used.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createSolanaRpc } from '@degenguard/solana';

import { createCoinGeckoClient } from '../coingecko/client.js';
import { createJupiterClient } from '../jupiter/client.js';
import { createExitQuotes, type QuoteStore } from '../jupiter/exit-quotes.js';
import type { Providers } from '../observe/collect.js';
import type { RateLimiter } from '../token-bucket.js';
import type { RecordedProvider, RecordedResponse } from './capture.js';

const HOSTS: Record<RecordedProvider, string> = {
  coingecko: 'https://coingecko.recorded',
  jupiter: 'https://jupiter.recorded',
  solana: 'https://solana.recorded',
};

type Query = { inputMint?: string; outputMint?: string; amount?: string };

/** The files of a recording, in the order they were fetched. */
export async function readRecording(directory: string): Promise<RecordedResponse[]> {
  const all: RecordedResponse[] = [];
  for (const provider of Object.keys(HOSTS)) {
    const folder = join(directory, provider);
    const names = await readdir(folder).catch(() => []);
    for (const name of names) {
      all.push(JSON.parse(await readFile(join(folder, name), 'utf8')) as RecordedResponse);
    }
  }
  return all.sort((a, b) => a.sequence - b.sequence);
}

/** The first of each kind: what an analysis at the start of the recording saw. */
export function openingTime(responses: RecordedResponse[]): number {
  const first = new Map<string, number>();
  for (const response of responses) {
    if (!first.has(response.kind)) first.set(response.kind, Date.parse(response.fetchedAt));
  }
  return Math.max(...first.values());
}

/** The earliest quote for the same pair whose amount is closest to the one asked. */
function closestQuote(responses: RecordedResponse[], asked: Query) {
  let best: { response: RecordedResponse; off: number } | undefined;
  for (const response of responses) {
    if (response.provider !== 'jupiter') continue;
    const query = response.request['query'] as Query;
    if (query.inputMint !== asked.inputMint || query.outputMint !== asked.outputMint) continue;
    const off = Math.abs(Number(query.amount) - Number(asked.amount));
    if (!best || off < best.off) best = { response, off };
  }
  // A different size bucket would answer a different question.
  return best && best.off <= Number(asked.amount) * 0.1 ? best.response : undefined;
}

function find(responses: RecordedResponse[], url: URL): RecordedResponse | undefined {
  if (url.origin === HOSTS.solana) return responses.find((r) => r.provider === 'solana');
  if (url.origin === HOSTS.jupiter) {
    return closestQuote(responses, Object.fromEntries(url.searchParams));
  }
  return responses.find((r) => r.provider === 'coingecko' && r.request['path'] === url.pathname);
}

const unlimited: RateLimiter = {
  acquire: () => Promise.resolve({ ok: true }),
  pause: () => Promise.resolve(),
};
const ignore = () => Promise.resolve();

function memoryStore(): QuoteStore {
  const values = new Map<string, string>();
  return {
    read: (key) => Promise.resolve(values.get(key) ?? null),
    write: (key, value) => Promise.resolve(values.set(key, value)),
  };
}

/** The real provider clients, wired to answer through `send` instead of the network. */
export function providersOver(
  send: typeof fetch,
  now: () => number,
  simulated = false,
): Providers {
  const common = { fetch: send, now, simulated };
  return {
    coinGecko: createCoinGeckoClient({
      ...common,
      baseUrl: HOSTS.coingecko,
      apiKey: 'recorded',
      limiter: unlimited,
      governor: { record: ignore },
      logError: ignore,
    }),
    solana: createSolanaRpc({ ...common, url: HOSTS.solana, limiter: unlimited }),
    exitQuotes: createExitQuotes({
      jupiter: createJupiterClient({
        ...common,
        baseUrl: HOSTS.jupiter,
        apiKey: 'recorded',
        limiter: unlimited,
        logError: ignore,
      }),
      store: memoryStore(),
    }),
  };
}

/** The hosts the clients are pointed at, so a fetch can tell which provider is asked. */
export const RECORDED_HOSTS = HOSTS;

/** Providers that answer from the recording, with the clock stopped at `at`. */
export function recordedProviders(responses: RecordedResponse[], at: number): Providers {
  const send: typeof fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const found = find(responses, url);
    return Promise.resolve(
      new Response(JSON.stringify(found?.body ?? {}), { status: found?.status ?? 404 }),
    );
  };
  return providersOver(send, () => at);
}
