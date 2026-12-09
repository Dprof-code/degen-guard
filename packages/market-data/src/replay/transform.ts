// Applies scenario steps to a recorded response (MONITORING §14, DECISIONS D-146). Steps change
// pool data only: reserves, price, price change, volume and the buy/sell counts. Candles and
// the trade list stay as recorded.
import { Decimal } from 'decimal.js';

import type { RecordedResponse } from '../record/capture.js';
import type { OutageTarget, ScenarioStep, StepKey } from './scenario.js';

export type StepState = Partial<Record<StepKey, { absolute: number | null; factor: number }>>;

/** What every step up to `elapsedMs` has done so far. A later `set` starts that key over. */
export function stateAt(steps: ScenarioStep[], elapsedMs: number): StepState {
  const state: StepState = {};
  for (const step of steps) {
    if (step.at > elapsedMs) break;
    for (const [key, value] of Object.entries(step.set ?? {}) as [StepKey, number][]) {
      state[key] = { absolute: value, factor: 1 };
    }
    for (const [key, factor] of Object.entries(step.multiply ?? {}) as [StepKey, number][]) {
      const current = state[key] ?? { absolute: null, factor: 1 };
      state[key] = { absolute: current.absolute, factor: current.factor * factor };
    }
  }
  return state;
}

/** Who is failing at `elapsedMs`: switched on by `fail` and off again by `recover`. */
export function outagesAt(steps: ScenarioStep[], elapsedMs: number): Set<OutageTarget> {
  const down = new Set<OutageTarget>();
  for (const step of steps) {
    if (step.at > elapsedMs) break;
    for (const target of step.fail ?? []) down.add(target);
    for (const target of step.recover ?? []) down.delete(target);
  }
  return down;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The result of a key on a recorded number: the set value if any, times the factors. */
function changed(state: StepState, key: StepKey, recorded: unknown): Decimal | null {
  const entry = state[key];
  if (!entry) return null;
  const base = entry.absolute ?? (recorded === null || recorded === undefined ? null : recorded);
  if (base === null) return null;
  try {
    return new Decimal(base as Decimal.Value).mul(entry.factor);
  } catch {
    return null;
  }
}

function replaceNumber(target: Json, field: string, value: Decimal | null, places: number) {
  if (value !== null) target[field] = value.toDecimalPlaces(places).toFixed();
}

/** The share a step asks for: the set value, or the recorded share, times the factors. */
function wantedShare(entry: { absolute: number | null; factor: number }, recorded: number) {
  const share = (entry.absolute ?? recorded) * entry.factor;
  return Math.min(1, Math.max(0, share));
}

/** Moves a recorded pair (buys and sells, or their volumes) to the share the step asks for. */
function splitByStep(
  buys: unknown,
  sells: unknown,
  entry: { absolute: number | null; factor: number },
) {
  const [b, s] = [Number(buys), Number(sells)];
  const total = b + s;
  if (!Number.isFinite(total) || total <= 0) return null;
  const nextSells = total * wantedShare(entry, s / total);
  return { buys: total - nextSells, sells: nextSells };
}

function transformPool(attributes: Json, state: StepState) {
  replaceNumber(
    attributes,
    'reserve_in_usd',
    changed(state, 'liquidityUsd', attributes['reserve_in_usd']),
    4,
  );
  replaceNumber(
    attributes,
    'base_token_price_usd',
    changed(state, 'priceUsd', attributes['base_token_price_usd']),
    18,
  );

  const change = attributes['price_change_percentage'];
  if (isObject(change)) {
    replaceNumber(change, 'h1', changed(state, 'priceChangeH1', change['h1']), 3);
    replaceNumber(change, 'h24', changed(state, 'priceChangeH24', change['h24']), 3);
  }
  const volume = attributes['volume_usd'];
  if (isObject(volume)) replaceNumber(volume, 'h1', changed(state, 'volumeH1', volume['h1']), 4);

  const share = state.sellShareH1;
  const surge = state.sellerSurge;
  const txns = attributes['transactions'];
  const h1 = isObject(txns) ? txns['h1'] : undefined;
  if (isObject(h1)) {
    if (share) {
      const trades = splitByStep(h1['buys'], h1['sells'], share);
      const traders = splitByStep(h1['buyers'], h1['sellers'], share);
      if (trades)
        Object.assign(h1, { buys: Math.round(trades.buys), sells: Math.round(trades.sells) });
      if (traders)
        Object.assign(h1, { buyers: Math.round(traders.buys), sellers: Math.round(traders.sells) });
    }
    // A surge multiplies the number of sellers, after any change of share.
    if (surge && typeof h1['sellers'] === 'number') {
      h1['sellers'] = Math.round(h1['sellers'] * (surge.absolute ?? 1) * surge.factor);
    }
  }
  const buyVolume = attributes['buy_volume_usd'];
  const sellVolume = attributes['sell_volume_usd'];
  if (share && isObject(buyVolume) && isObject(sellVolume)) {
    const split = splitByStep(buyVolume['h1'], sellVolume['h1'], share);
    if (split) {
      buyVolume['h1'] = new Decimal(split.buys).toDecimalPlaces(4).toFixed();
      sellVolume['h1'] = new Decimal(split.sells).toDecimalPlaces(4).toFixed();
    }
  }
}

/** The pool attribute objects in a pool response, whether it holds one pool or a list. */
function poolAttributes(body: unknown): Json[] {
  if (!isObject(body)) return [];
  const data = body['data'];
  const items = Array.isArray(data) ? data : [data];
  return items.flatMap((item) =>
    isObject(item) && isObject(item['attributes']) ? [item['attributes']] : [],
  );
}

const POOL_KINDS = new Set(['token_pools', 'pools_multi', 'pool']);

/** The address a re-enabled authority points at: obviously not a real key. */
const SIM_AUTHORITY = 'SIMAuthority1111111111111111111111111111111';

/** Puts an authority on the recorded mint, or takes it off. */
function transformMint(body: unknown, state: StepState) {
  const info = (body as { result?: { value?: { data?: { parsed?: { info?: Json } } } } } | null)
    ?.result?.value?.data?.parsed?.info;
  if (!info) return;
  const pairs = [
    ['mintAuthorityActive', 'mintAuthority'],
    ['freezeAuthorityActive', 'freezeAuthority'],
  ] as const;
  for (const [key, field] of pairs) {
    const entry = state[key];
    if (entry?.absolute !== null && entry?.absolute !== undefined) {
      info[field] = entry.absolute === 1 ? SIM_AUTHORITY : null;
    }
  }
}

/** A copy of the response with the steps applied. Other kinds are returned as they are. */
export function transformResponse(
  response: RecordedResponse,
  steps: ScenarioStep[],
  elapsedMs: number,
): RecordedResponse {
  const state = stateAt(steps, elapsedMs);
  if (Object.keys(state).length === 0) return response;
  if (response.kind === 'mint_account') {
    const body: unknown = structuredClone(response.body);
    transformMint(body, state);
    return { ...response, body };
  }
  if (!POOL_KINDS.has(response.kind)) return response;
  const body: unknown = structuredClone(response.body);
  for (const attributes of poolAttributes(body)) transformPool(attributes, state);
  return { ...response, body };
}
