// Golden fixtures (SCORING §10): recorded real data through the whole pipeline, offline.
// A changed expected file is a change in behaviour: review it, then `vitest -u`.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  collectObservations,
  openingTime,
  readRecording,
  recordedProviders,
} from '@degenguard/market-data';
import { assessToken } from '@degenguard/risk-engine';
import { v1 } from '@degenguard/scoring';
import type { TokenObservationSet } from '@degenguard/shared';
import { beforeAll, describe, expect, it } from 'vitest';

const fixtures = (path: string) =>
  fileURLToPath(new URL(`../../../fixtures/${path}`, import.meta.url));

const PROFILES = {
  'blue-chip': 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  'established-memecoin': 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  'mid-cap': '9cRCn9rGT8V2imeM2BaKs13yhMEais3ruM3rPvTGpump',
  'pre-graduation': 'G7bBXcKkTfu831xDouhuAoyvzHjnRe85scLMq6gt4YHb',
  'recently-graduated': 'CV8u678L71xAv21rGRjnaxvXkHsXvsb99w8z1NCNpump',
  collapsed: 'wjtfbqJa2fGybxjmL7gqft2fW8S7mBRnx6aXDNTpump',
  'demo-cate': 'Ai66LHZG9MCzg1WKdawwqduVAXpNDUuV8M3uyq5ppump',
  'demo-stonk': '6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx',
} as const;

const sets = new Map<string, TokenObservationSet>();

async function observe(mint: string) {
  const [recording] = readdirSync(fixtures(`recordings/${mint}`));
  const responses = await readRecording(fixtures(`recordings/${mint}/${recording ?? ''}`));
  const at = openingTime(responses);
  const collected = await collectObservations(
    recordedProviders(responses, at),
    { mint, positionSizeUsd: '500', liquidityHistory: [] },
    () => new Date(at),
  );
  if (collected.outcome !== 'ok') throw new Error(`${mint}: ${collected.outcome}`);
  return collected.set;
}

/** What a user could see, and the factor arithmetic behind it. */
function outline(set: TokenObservationSet) {
  const { entry, safety, exitability, exit, flags, summary } = assessToken(set, '500');
  return {
    mint: set.mint,
    asOf: set.asOf,
    summary,
    flags: flags.map((f) => `${f.severity} ${f.code}`),
    exit,
    scores: [entry, safety, exitability].map((s) => ({
      kind: s.kind,
      value: s.value,
      label: s.label,
      confidence: s.confidence,
      coverage: s.coverage,
      summary: s.summary,
      overrides: s.overrides.map((o) => `${o.code}: ${String(o.from)} -> ${String(o.to)}`),
      factors: s.factors.map((f) => ({
        code: f.code,
        value: f.value,
        contribution: f.contribution,
        inputs: Object.fromEntries(f.inputs.map((i) => [i.key, i.sub])),
      })),
    })),
  };
}

beforeAll(async () => {
  for (const [profile, mint] of Object.entries(PROFILES)) sets.set(profile, await observe(mint));
}, 60_000);

const everything = () => JSON.stringify([...sets.values()].map(outline));

describe('golden fixtures', () => {
  it.each(Object.keys(PROFILES))('%s', async (profile) => {
    const set = sets.get(profile);
    if (!set) throw new Error(`no recording for ${profile}`);

    await expect(`${JSON.stringify(outline(set), null, 2)}\n`).toMatchFileSnapshot(
      fixtures(`golden/${profile}.json`),
    );
  });

  // Proves the fixtures would notice: every weight that can matter changes some output.
  it('depends on every weight', () => {
    const before = everything();
    const unnoticed: string[] = [];
    const nudge = (name: string, table: { weight: number }) => {
      const { weight } = table;
      table.weight = weight * 1.5;
      if (everything() === before) unnoticed.push(name);
      table.weight = weight;
    };

    type Weighted = { weight: number };
    const groups: Record<string, Weighted & { inputs: Record<string, Weighted> }>[] = [
      v1.entry,
      v1.safety,
      v1.exitability,
    ];
    for (const group of groups) {
      for (const [code, factor] of Object.entries(group)) {
        nudge(code, factor);
        const inputs = Object.entries(factor.inputs);
        // A single input carries its factor whatever it weighs.
        if (inputs.length > 1) {
          for (const [key, input] of inputs) nudge(`${code}.${key}`, input);
        }
      }
    }
    expect(unnoticed).toEqual([]);
    expect(everything()).toBe(before);
  });
});
