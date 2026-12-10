// Task 6.2: MONITORING §16 failure modes, played through the real replay providers, scoring
// and rules, offline. Each outage is a scenario step (`fail` / `recover`).
import { fileURLToPath } from 'node:url';

import {
  collectObservations,
  createReplayProviders,
  createReplayRun,
  latestRecording,
  loadRecording,
  parseScenario,
  simMint,
} from '@degenguard/market-data';
import { assessToken, detectRules } from '@degenguard/risk-engine';
import { beforeAll, describe, expect, it } from 'vitest';

const recordings = fileURLToPath(new URL('../../../fixtures/recordings', import.meta.url));
const MINT = '6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx';
const START = Date.parse('2026-12-09T12:00:00Z');
const MIN = 60_000;

let recording: Awaited<ReturnType<typeof loadRecording>>;
beforeAll(async () => {
  recording = await loadRecording(await latestRecording(recordings, MINT));
}, 60_000);

/** Reads the token at each scenario minute. */
async function read(steps: string, minutes: number[]) {
  const scenario = parseScenario(`name: drill\nbase: b\nspeed: 1\nsteps:\n${steps}`);
  const real = { now: START };
  const providers = createReplayProviders(() => real.now);
  providers.start(
    createReplayRun({ ...recording, scenario, startedAt: START, realNow: () => real.now }),
  );
  const out = [];
  for (const minute of minutes) {
    real.now = START + minute * MIN;
    const at = new Date(providers.now());
    const collected = await collectObservations(
      providers.providers,
      { mint: simMint(MINT), positionSizeUsd: '500', liquidityHistory: [] },
      () => at,
    );
    if (collected.outcome !== 'ok') {
      out.push({ minute, outcome: collected.outcome });
      continue;
    }
    const assessed = assessToken(collected.set, '500');
    const firing = detectRules({
      set: collected.set,
      now: at,
      tier: 1,
      criticalFlags: [],
      safety: { value: assessed.safety.value, confidence: assessed.safety.confidence.label },
      memos: {},
    }).filter((d) => d.firing === true);
    out.push({ minute, outcome: 'ok' as const, set: collected.set, assessed, firing });
  }
  return out;
}

describe('MONITORING §16 failure drills', { timeout: 60_000 }, () => {
  it('CoinGecko down: nothing is analysed, no rule fires, and it recovers', async () => {
    const readings = await read(
      '  - at: "00:04:00"\n    fail: [coingecko]\n  - at: "00:10:00"\n    recover: [coingecko]',
      [3, 5, 9, 11],
    );
    // No data means no analysis, so no rule can fire on it; the last reading before and the
    // first after are normal.
    expect(readings.map((r) => r.outcome)).toEqual(['ok', 'unavailable', 'unavailable', 'ok']);
  });

  it('Jupiter down: Exitability falls back to a labelled pool estimate with low confidence', async () => {
    const [, down] = await read('  - at: "00:00:00"\n    fail: [jupiter]', [0, 3]);
    if (down?.outcome !== 'ok') throw new Error('expected ok');
    expect(down.assessed.exitability.method).toBe('amm_estimate');
    expect(down.assessed.exitability.confidence.label).toBe('low');
    expect(down.assessed.exitability.value).not.toBeNull();
  });

  it('RPC down: authority comes from CoinGecko and is marked as not verified onchain', async () => {
    const [up, down] = await read('  - at: "00:02:00"\n    fail: [solana]', [1, 3]);
    if (up?.outcome !== 'ok' || down?.outcome !== 'ok') throw new Error('expected ok');
    expect(up.set.mintAuthority.source).toBe('solana_rpc');
    expect(down.set.mintAuthority.source).toBe('coingecko');
    expect(down.set.mintAuthority.note).toBe('Not verified onchain');
    expect(down.set.mintAuthority.value).toBe('revoked');
    expect(down.assessed.flags.some((f) => f.severity === 'critical')).toBe(false);
  });
});
