// SCORING §10 "replay scenarios": each scenario, played through the real replay providers,
// the real scoring and the real risk rules, offline. Asserts what appears, and when.
import { readFileSync } from 'node:fs';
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

const fixtures = (path: string) =>
  fileURLToPath(new URL(`../../../fixtures/${path}`, import.meta.url));

const MINT = '6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx';
const START = Date.parse('2026-12-09T12:00:00Z');
const MIN = 60_000;

type Reading = {
  at: number;
  liquidity: number;
  flags: string[];
  scores: { entry: number | null; safety: number | null; exitability: number | null };
  firing: Map<
    string,
    { severity: string; confirmation: string; evidence: Record<string, unknown> }
  >;
};

let recording: Awaited<ReturnType<typeof loadRecording>>;
beforeAll(async () => {
  recording = await loadRecording(await latestRecording(fixtures('recordings'), MINT));
}, 60_000);

/** Reads the token at each scenario minute, with the liquidity of 16 minutes earlier as history. */
async function play(name: string, minutes: number[]): Promise<Map<number, Reading>> {
  const scenario = parseScenario(readFileSync(fixtures(`scenarios/${name}.yaml`), 'utf8'));
  const real = { now: START };
  const providers = createReplayProviders(() => real.now);
  providers.start(
    createReplayRun({ ...recording, scenario, startedAt: START, realNow: () => real.now }),
  );

  const readings = new Map<number, Reading>();
  let baseline: string | null = null;
  for (const minute of minutes) {
    real.now = START + (minute * MIN) / scenario.speed;
    const at = providers.now();
    const liquidityHistory =
      baseline === null
        ? []
        : [{ at: new Date(at - 16 * MIN).toISOString(), liquidityUsd: baseline }];
    const collected = await collectObservations(
      providers.providers,
      { mint: simMint(MINT), positionSizeUsd: '500', liquidityHistory },
      () => new Date(at),
    );
    if (collected.outcome !== 'ok')
      throw new Error(`${name} at ${String(minute)}: ${collected.outcome}`);
    const { set } = collected;
    baseline ??= set.liquidityUsd.value;

    const assessed = assessToken(set, '500');
    const detections = detectRules({
      set,
      now: new Date(at),
      tier: 1,
      criticalFlags: assessed.flags.filter((f) => f.severity === 'critical').map((f) => f.code),
      safety: { value: assessed.safety.value, confidence: assessed.safety.confidence.label },
      memos: {},
    });
    readings.set(minute, {
      at,
      liquidity: Number(set.liquidityUsd.value),
      flags: assessed.flags.map((f) => `${f.severity} ${f.code}`),
      scores: {
        entry: assessed.entry.value,
        safety: assessed.safety.value,
        exitability: assessed.exitability.value,
      },
      firing: new Map(
        detections
          .filter((d) => d.firing === true)
          .map((d) => [
            d.rule,
            { severity: d.severity, confirmation: d.confirmation, evidence: d.evidence },
          ]),
      ),
    });
  }
  return readings;
}

const at = (readings: Map<number, Reading>, minute: number) => {
  const reading = readings.get(minute);
  if (!reading) throw new Error(`no reading at ${String(minute)}`);
  return reading;
};

describe('liquidity-drain-demo (MONITORING §17 test 1)', () => {
  let readings: Map<number, Reading>;
  beforeAll(async () => {
    readings = await play('liquidity-drain-demo', [1, 15, 16, 20]);
  }, 60_000);

  it('is quiet before the drop and raises the critical rule after it, needing a confirmation fetch', () => {
    expect(at(readings, 1).firing.size).toBe(0);
    expect(at(readings, 15).firing.size).toBe(0);
    const fast = at(readings, 16).firing.get('R_LIQ_DROP_FAST');
    expect(fast).toMatchObject({ severity: 'critical', confirmation: 'fetch' });
  });

  it('lists the before and after values as evidence', () => {
    const evidence = at(readings, 16).firing.get('R_LIQ_DROP_FAST')?.evidence;
    expect(evidence).toMatchObject({ metric: expect.any(String) as string });
    const before = Number(evidence?.['before']);
    const after = Number(evidence?.['after']);
    expect(after / before).toBeCloseTo(0.55, 2);
  });

  it('lowers Exitability and never raises another score', () => {
    const before = at(readings, 1).scores;
    const after = at(readings, 16).scores;
    expect(after.exitability).toBeLessThan(before.exitability ?? 0);
    expect(after.safety).toBeLessThanOrEqual(before.safety ?? 0);
    expect(after.entry).toBeLessThanOrEqual(before.entry ?? 0);
  });

  it('does not cap Safety: a 45 % drop is below the LIQUIDITY_COLLAPSE flag (50 %)', () => {
    // D-231: the critical event comes from the rule; only a critical flag caps Safety.
    expect(at(readings, 16).flags.some((f) => f.startsWith('critical'))).toBe(false);
  });
});

describe('sell-pressure-spike', { timeout: 60_000 }, () => {
  it('raises R_SELL_PRESSURE (high) after its step and not before', async () => {
    const readings = await play('sell-pressure-spike', [1, 15, 16]);
    expect(at(readings, 1).firing.has('R_SELL_PRESSURE')).toBe(false);
    expect(at(readings, 15).firing.has('R_SELL_PRESSURE')).toBe(false);
    expect(at(readings, 16).firing.get('R_SELL_PRESSURE')).toMatchObject({ severity: 'high' });
  });
});

describe('authority-anomaly', { timeout: 60_000 }, () => {
  it('shows the critical authority flag after its step and caps Entry at 44 and Safety at 24', async () => {
    const readings = await play('authority-anomaly', [1, 4, 16]);
    expect(at(readings, 4).flags).not.toContain('critical MINT_AUTHORITY_ACTIVE');
    const after = at(readings, 16);
    expect(after.flags).toContain('critical MINT_AUTHORITY_ACTIVE');
    expect(after.scores.entry).toBeLessThanOrEqual(44);
    expect(after.scores.safety).toBeLessThanOrEqual(24);
  });
});
