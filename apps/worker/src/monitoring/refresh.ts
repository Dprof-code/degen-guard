import {
  governorPolicy,
  idAddress,
  selectPrimaryPool,
  topPools,
  type Providers,
  type ProviderResult,
  type Sources,
} from '@degenguard/market-data';
import {
  POOLS_PER_CALL,
  TIER_SCHEDULE,
  type GovernorMode,
  type RefreshKind,
  type Tier,
} from '@degenguard/shared';
import { confirmJobSchema, type CgPool, type CgPoolDetail } from '@degenguard/validation';

export type SourcesCache = {
  readSources: (mint: string) => Promise<Sources | null>;
  writeSources: (mint: string, sources: Sources) => Promise<unknown>;
};

export type RefreshDeps = SourcesCache & {
  /** null when live data is switched off (DATA_MODE=replay). */
  providers: Providers | null;
  tierTokens: (tier: Tier) => Promise<{ id: string; mint: string }[]>;
  governorMode: () => Promise<GovernorMode>;
  /** The pool interval is a setting; the others come from `TIER_SCHEDULE`. */
  intervalS: (tier: Tier, kind: RefreshKind) => Promise<number | null>;
  /** Asks for a score from what was just fetched. */
  enqueueScore: (mint: string, fresh: RefreshKind[], confirm?: boolean) => Promise<unknown>;
  /** Starts a full analysis for a token with nothing cached. */
  enqueueAnalyze: (mint: string) => Promise<unknown>;
  now: () => Date;
};

export type RefreshOutcome =
  | { status: 'skipped'; reason: 'no_providers' | 'governor' | 'no_tokens' }
  | { status: 'done'; refreshed: number; failed: number; needAnalysis: number };

/**
 * The credit governor's ladder (MONITORING §3.2): tier 1 always runs; a factor of 2 runs
 * every other tick, worked out from the clock so no state is needed; null pauses the tier.
 */
export function governorAllows(
  mode: GovernorMode,
  tier: Tier,
  intervalS: number,
  now: Date,
): boolean {
  if (tier === 1) return true;
  const policy = governorPolicy(mode);
  const factor = tier === 2 ? policy.t2IntervalFactor : policy.t3IntervalFactor;
  if (factor === null) return false;
  return Math.floor(now.getTime() / (intervalS * 1000)) % factor === 0;
}

const ownPools = (mint: string, pools: CgPool[]) =>
  pools.filter((pool) => idAddress(pool.relationships.base_token) === mint);

/** The pools whose liquidity and volume are summed for a token, always with the primary one. */
export function poolsToRefresh(mint: string, sources: Sources): string[] {
  const own = ownPools(mint, sources.pools.data);
  const wanted = new Set(topPools(own).map((pool) => pool.attributes.address));
  const primary = selectPrimaryPool(mint, sources.pools.data);
  if (primary) wanted.add(primary.pool.attributes.address);
  return [...wanted];
}

const chunks = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

const fetched = <T>(result: ProviderResult<T>) =>
  result.ok ? { data: result.data, at: result.observedAt } : null;

/** One tier's pools in as few pools/multi calls as possible (FR-ALERT-02). */
async function refreshPools(
  deps: RefreshDeps,
  providers: Providers,
  tokens: { mint: string; sources: Sources }[],
): Promise<{ refreshed: string[]; failed: number }> {
  const addresses = [
    ...new Set(tokens.flatMap(({ mint, sources }) => poolsToRefresh(mint, sources))),
  ];
  const answers = new Map<string, { pool: CgPoolDetail; at: Date }>();
  for (const batch of chunks(addresses, POOLS_PER_CALL)) {
    const result = await providers.coinGecko.poolsMulti(batch);
    if (!result.ok) continue;
    for (const pool of result.data.data) {
      answers.set(pool.attributes.address, { pool, at: result.observedAt });
    }
  }

  const refreshed: string[] = [];
  let failed = 0;
  for (const { mint, sources } of tokens) {
    const wanted = poolsToRefresh(mint, sources);
    const primary = selectPrimaryPool(mint, sources.pools.data)?.pool.attributes.address;
    const detail = primary ? answers.get(primary) : undefined;
    // A token is updated only when all of its pools came back, so the sums stay consistent.
    if (!detail || !wanted.every((address) => answers.has(address))) {
      failed += 1;
      continue;
    }
    const at = detail.at;
    sources.pools = {
      at,
      data: sources.pools.data.map((entry) => {
        const update = answers.get(entry.attributes.address);
        return update
          ? { ...entry, attributes: { ...entry.attributes, ...update.pool.attributes } }
          : entry;
      }),
    };
    sources.pool = { data: detail.pool, at };
    await deps.writeSources(mint, sources);
    refreshed.push(mint);
  }
  return { refreshed, failed };
}

/** Fetches one kind of data for a single token and stores it in its sources. */
async function refreshOne(
  providers: Providers,
  kind: Exclude<RefreshKind, 'pools'>,
  mint: string,
  sources: Sources,
): Promise<boolean> {
  const { coinGecko, solana } = providers;
  const primary = selectPrimaryPool(mint, sources.pools.data)?.pool.attributes.address;
  switch (kind) {
    case 'candles': {
      if (!primary) return false;
      const next = fetched(await coinGecko.candles5m(primary, { limit: 36 }));
      if (next) sources.candles = next;
      return next !== null;
    }
    case 'trades': {
      if (!primary) return false;
      const next = fetched(await coinGecko.trades(primary));
      if (next) sources.trades = next;
      return next !== null;
    }
    case 'info': {
      const [token, info, security] = await Promise.all([
        coinGecko.token(mint),
        coinGecko.tokenInfo(mint),
        solana?.getMintSecurity(mint) ?? Promise.resolve(null),
      ]);
      const nextToken = fetched(token);
      const nextInfo = fetched(info);
      if (nextToken) sources.token = nextToken;
      if (nextInfo) sources.info = nextInfo;
      if (security) sources.mintSecurity = security;
      return nextToken !== null || nextInfo !== null || security !== null;
    }
    case 'holders': {
      const [top, chart] = await Promise.all([
        coinGecko.topHolders(mint),
        coinGecko.holdersChart(mint, '7'),
      ]);
      const nextTop = fetched(top);
      const nextChart = fetched(chart);
      if (nextTop) sources.topHolders = nextTop;
      if (nextChart) sources.holdersChart = nextChart;
      return nextTop !== null || nextChart !== null;
    }
  }
}

/** One scheduled refresh: every token in a tier, one kind of data. */
export async function refreshTier(
  deps: RefreshDeps,
  job: { tier: Tier; kind: RefreshKind },
): Promise<RefreshOutcome> {
  const { providers } = deps;
  if (!providers) return { status: 'skipped', reason: 'no_providers' };

  const intervalS = (await deps.intervalS(job.tier, job.kind)) ?? TIER_SCHEDULE[job.tier][job.kind];
  if (intervalS === null) return { status: 'skipped', reason: 'no_tokens' };
  if (!governorAllows(await deps.governorMode(), job.tier, intervalS, deps.now())) {
    return { status: 'skipped', reason: 'governor' };
  }

  const tokens = await deps.tierTokens(job.tier);
  if (tokens.length === 0) return { status: 'skipped', reason: 'no_tokens' };

  // Tokens nobody has analyzed lately have nothing to refresh yet.
  const ready: { mint: string; sources: Sources }[] = [];
  let needAnalysis = 0;
  for (const { mint } of tokens) {
    const sources = await deps.readSources(mint);
    if (sources) {
      ready.push({ mint, sources });
    } else {
      needAnalysis += 1;
      await deps.enqueueAnalyze(mint);
    }
  }

  let refreshed: string[] = [];
  let failed = 0;
  if (job.kind === 'pools') {
    ({ refreshed, failed } = await refreshPools(deps, providers, ready));
  } else {
    for (const { mint, sources } of ready) {
      if (await refreshOne(providers, job.kind, mint, sources)) {
        await deps.writeSources(mint, sources);
        refreshed.push(mint);
      } else {
        failed += 1;
      }
    }
  }
  for (const mint of refreshed) await deps.enqueueScore(mint, [job.kind]);
  return { status: 'done', refreshed: refreshed.length, failed, needAnalysis };
}

export type ConfirmOutcome =
  | { status: 'skipped'; reason: 'no_providers' | 'no_sources' }
  | { status: 'done'; pools: boolean; info: boolean };

/**
 * The confirmation fetch of a risk rule candidate (MONITORING §7): the token's pools and its
 * on-chain security are fetched again, then scored with `confirm` set so the rule can decide.
 */
export async function confirmRisk(deps: RefreshDeps, data: unknown): Promise<ConfirmOutcome> {
  const { mint } = confirmJobSchema.parse(data);
  const { providers } = deps;
  if (!providers) return { status: 'skipped', reason: 'no_providers' };
  const sources = await deps.readSources(mint);
  if (!sources) {
    await deps.enqueueAnalyze(mint);
    return { status: 'skipped', reason: 'no_sources' };
  }
  const pools = (await refreshPools(deps, providers, [{ mint, sources }])).refreshed.length > 0;
  const info = await refreshOne(providers, 'info', mint, sources);
  if (info) await deps.writeSources(mint, sources);
  const fresh: RefreshKind[] = [
    ...(pools ? (['pools'] as const) : []),
    ...(info ? (['info'] as const) : []),
  ];
  // Without fresh data the rule would be judged on what it already saw, so nothing is asked.
  if (fresh.length > 0) await deps.enqueueScore(mint, fresh, true);
  return { status: 'done', pools, info };
}
