// Providers that play a recording back as if it were happening now (MONITORING §14).
//
// The recording is moved in time so its opening lands on the moment the run starts, and what
// each request sees depends on the replay clock: the latest response recorded by then. Scenario
// steps are applied on top. The token and its pools get a `SIM-` identity so a replayed token
// can never be mistaken for, or collide with, a real one.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { SIM_PREFIX } from '@degenguard/shared';

import type { Providers } from '../observe/collect.js';
import type { RecordedResponse } from '../record/capture.js';
import { openingTime, providersOver, readRecording, RECORDED_HOSTS } from '../record/replay.js';
import { createReplayClock, type ReplayClock } from './clock.js';
import { isSimulation, type Scenario } from './scenario.js';
import { outagesAt, transformResponse } from './transform.js';

export const simMint = (mint: string) => `${SIM_PREFIX}${mint}`;

export type ReplayRun = {
  /** The recorded token's real mint. */
  mint: string;
  /** The identity the rest of the system sees. */
  simMint: string;
  scenario: Scenario | null;
  /** Steps change the data: shown as a simulation. Otherwise "Recorded data". */
  simulated: boolean;
  clock: ReplayClock;
  /** Real ids that are renamed: the mint and its pools. */
  ids: string[];
  responses: RecordedResponse[];
  /** Moves the recording so its opening is the start of the run. */
  shiftMs: number;
};

/** Every pool address a recording mentions, not only the ones it polled. */
function poolAddresses(responses: RecordedResponse[]): string[] {
  const found = new Set<string>();
  for (const response of responses) {
    if (response.provider !== 'coingecko') continue;
    const data = (response.body as { data?: unknown } | null)?.data;
    for (const item of Array.isArray(data) ? data : [data]) {
      const address = (item as { attributes?: { address?: unknown } } | null)?.attributes?.address;
      if (typeof address === 'string' && response.kind.startsWith('pool')) found.add(address);
      if (typeof address === 'string' && response.kind === 'token_pools') found.add(address);
    }
  }
  return [...found];
}

export function createReplayRun(options: {
  mint: string;
  pools: string[];
  responses: RecordedResponse[];
  scenario: Scenario | null;
  startedAt: number;
  speed?: number;
  realNow: () => number;
}): ReplayRun {
  const { mint, pools, responses, scenario, startedAt, realNow } = options;
  return {
    mint,
    simMint: simMint(mint),
    scenario,
    simulated: isSimulation(scenario),
    clock: createReplayClock({
      startedAt,
      speed: options.speed ?? scenario?.speed ?? 1,
      realNow,
    }),
    ids: [...new Set([mint, ...pools, ...poolAddresses(responses)])],
    responses,
    shiftMs: startedAt - openingTime(responses),
  };
}

type RecordingFile = { mint: string; pools: string[] };

/** Reads a recording folder written by the recorder. */
export async function loadRecording(directory: string) {
  const index = JSON.parse(
    await readFile(join(directory, 'recording.json'), 'utf8'),
  ) as RecordingFile;
  return { mint: index.mint, pools: index.pools, responses: await readRecording(directory) };
}

/** The newest recording of a token under `fixtures/recordings/<mint>/`. */
export async function latestRecording(recordingsDir: string, mint: string) {
  const starts = (await readdir(join(recordingsDir, mint))).sort();
  const latest = starts.at(-1);
  if (!latest) throw new Error(`no recording for ${mint}`);
  return join(recordingsDir, mint, latest);
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

function shiftIso(text: string, ms: number) {
  const moved = new Date(Date.parse(text) + ms).toISOString();
  return text.includes('.') ? moved : moved.replace('.000Z', 'Z');
}

function shiftTimes(value: unknown, ms: number): unknown {
  if (typeof value === 'string') return ISO.test(value) ? shiftIso(value, ms) : value;
  if (Array.isArray(value)) return value.map((item) => shiftTimes(item, ms));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shiftTimes(v, ms)]));
  }
  return value;
}

/** Candle times are Unix seconds, not text, so they are moved by kind. */
function shiftCandles(body: unknown, ms: number) {
  const list = (body as { data?: { attributes?: { ohlcv_list?: unknown } } } | null)?.data
    ?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) return;
  for (const row of list as unknown[]) {
    if (Array.isArray(row) && typeof row[0] === 'number') row[0] += Math.round(ms / 1000);
  }
}

function relabel(body: unknown, label: string) {
  const attributes = (body as { data?: { attributes?: Record<string, unknown> } } | null)?.data
    ?.attributes;
  if (attributes && 'symbol' in attributes) attributes['symbol'] = label;
}

/** Drops the pools nobody asked for from a recorded pools/multi answer. */
function keepPools(body: unknown, only: Set<string>) {
  const answer = body as { data?: { attributes?: { address?: string } }[] } | null;
  if (!answer || !Array.isArray(answer.data)) return;
  answer.data = answer.data.filter((pool) => only.has(String(pool.attributes?.address)));
}

/** What a request sees: the recorded response for this moment, changed by the steps. */
function present(run: ReplayRun, response: RecordedResponse, only?: Set<string>): string {
  const stepped = run.scenario
    ? transformResponse(response, run.scenario.steps, run.clock.elapsedMs())
    : response;
  const body = shiftTimes(structuredClone(stepped.body), run.shiftMs);
  if (only) keepPools(body, only);
  if (response.kind === 'ohlcv') shiftCandles(body, run.shiftMs);
  if (run.scenario?.tokenLabel && (response.kind === 'token' || response.kind === 'token_info')) {
    relabel(body, run.scenario.tokenLabel);
  }
  // Longest first, so an id that contains another is not renamed twice.
  let text = JSON.stringify(body);
  for (const id of [...run.ids].sort((a, b) => b.length - a.length)) {
    text = text.split(id).join(simMint(id));
  }
  return text;
}

/** Of the candidates, the latest one recorded by the replay clock, else the first. */
function byTime(run: ReplayRun, candidates: RecordedResponse[]) {
  const now = run.clock.now();
  const ordered = [...candidates].sort((a, b) => a.sequence - b.sequence);
  let best: RecordedResponse | undefined;
  for (const response of ordered) {
    if (Date.parse(response.fetchedAt) + run.shiftMs <= now) best = response;
  }
  return best ?? ordered[0];
}

type Quote = { inputMint?: string; outputMint?: string; amount?: string };

function findQuote(run: ReplayRun, asked: Quote) {
  const matching = run.responses.filter((r) => {
    if (r.provider !== 'jupiter') return false;
    const query = r.request['query'] as Quote;
    return query.inputMint === asked.inputMint && query.outputMint === asked.outputMint;
  });
  const offBy = (r: RecordedResponse) =>
    Math.abs(Number((r.request['query'] as Quote).amount) - Number(asked.amount));
  const closest = Math.min(...matching.map(offBy));
  // A different size bucket would answer a different question.
  if (!(closest <= Number(asked.amount) * 0.1)) return undefined;
  return byTime(
    run,
    matching.filter((r) => offBy(r) === closest),
  );
}

const MULTI = /\/pools\/multi\/([^/]+)$/;
const addressesOf = (path: string) => MULTI.exec(path)?.[1]?.split(',') ?? null;

type Answer = { found: RecordedResponse; only?: Set<string> };

/**
 * A pools/multi request is answered by a recorded call that covered at least those pools,
 * in any order; the answer is cut down to the pools asked for.
 */
function findMulti(run: ReplayRun, asked: string[]): Answer | undefined {
  const wanted = new Set(asked);
  const candidates = run.responses.filter((r) => {
    if (r.provider !== 'coingecko' || r.kind !== 'pools_multi') return false;
    const recorded = new Set(addressesOf(String(r.request['path'])) ?? []);
    return [...wanted].every((address) => recorded.has(address));
  });
  const found = byTime(run, candidates);
  return found && { found, only: wanted };
}

function findResponse(run: ReplayRun, url: URL): Answer | undefined {
  let found: RecordedResponse | undefined;
  if (url.origin === RECORDED_HOSTS.solana) {
    found = byTime(
      run,
      run.responses.filter((r) => r.provider === 'solana'),
    );
  } else if (url.origin === RECORDED_HOSTS.jupiter) {
    found = findQuote(run, Object.fromEntries(url.searchParams));
  } else {
    const asked = addressesOf(url.pathname);
    if (asked) return findMulti(run, asked);
    found = byTime(
      run,
      run.responses.filter((r) => r.provider === 'coingecko' && r.request['path'] === url.pathname),
    );
  }
  return found && { found };
}

/** Which ids a request mentions, with any `SIM-` taken off. */
function mentioned(url: URL, requestBody: unknown): string[] {
  const parts = [...url.pathname.split('/'), ...url.searchParams.values()].flatMap((p) =>
    p.split(','),
  );
  if (url.origin === RECORDED_HOSTS.solana && typeof requestBody === 'string') {
    const params = (JSON.parse(requestBody) as { params?: unknown[] }).params;
    if (Array.isArray(params) && typeof params[0] === 'string') parts.push(params[0]);
  }
  return parts.map((part) => part.replace(SIM_PREFIX, ''));
}

export type ReplayProviders = {
  providers: Providers;
  /** Adds a run. The newest run sets what time it is. */
  start: (run: ReplayRun) => void;
  stop: (simMint: string) => void;
  /** Replay time in epoch milliseconds: the newest run's clock, or real time with none. */
  now: () => number;
  runs: () => ReplayRun[];
  /** True while the newest run's scenario has the Telegram bot API failing. */
  telegramDown: () => boolean;
};

export function createReplayProviders(realNow: () => number): ReplayProviders {
  const runs: ReplayRun[] = [];
  const now = () => runs.at(-1)?.clock.now() ?? realNow();

  const send: typeof fetch = (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : typeof input === 'string' ? input : input.href,
    );
    const asked = mentioned(url, init?.body);
    const run = [...runs]
      .reverse()
      .find((candidate) => asked.some((id) => candidate.ids.includes(id)));
    if (!run) return Promise.resolve(new Response('{}', { status: 404 }));

    const real = new URL(url.href.split(SIM_PREFIX).join(''));
    // A scenario can make a provider fail for a while (D-155).
    const provider =
      real.origin === RECORDED_HOSTS.solana
        ? 'solana'
        : real.origin === RECORDED_HOSTS.jupiter
          ? 'jupiter'
          : 'coingecko';
    if (outagesAt(run.scenario?.steps ?? [], run.clock.elapsedMs()).has(provider)) {
      return Promise.resolve(new Response('{}', { status: 503 }));
    }
    const answer = findResponse(run, real);
    if (!answer) return Promise.resolve(new Response('{}', { status: 404 }));
    const { found, only } = answer;
    return Promise.resolve(new Response(present(run, found, only), { status: found.status }));
  };

  return {
    providers: providersOver(send, now, true),
    start: (run) => {
      runs.push(run);
    },
    stop: (id) => {
      const at = runs.findIndex((run) => run.simMint === id);
      if (at >= 0) runs.splice(at, 1);
    },
    now,
    runs: () => [...runs],
    telegramDown: () => {
      const run = runs.at(-1);
      return run
        ? outagesAt(run.scenario?.steps ?? [], run.clock.elapsedMs()).has('telegram')
        : false;
    },
  };
}
