// The scenario files in fixtures/scenarios must all be readable and point at a real recording.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { parseScenario } from './scenario.js';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const DIR = `${ROOT}fixtures/scenarios`;
const files = readdirSync(DIR).filter((name) => name.endsWith('.yaml'));

const REQUIRED = [
  'liquidity-drain-demo',
  'sell-pressure-spike',
  'authority-anomaly',
  'stale-provider',
  'telegram-outage',
];

describe('fixtures/scenarios', () => {
  it('has the five scenarios MONITORING §14 asks for', () => {
    expect(files.map((f) => f.replace('.yaml', '')).sort()).toEqual([...REQUIRED].sort());
  });

  for (const file of files) {
    it(`${file} is valid, named like its file, described, and has a recording`, () => {
      const scenario = parseScenario(readFileSync(`${DIR}/${file}`, 'utf8'));
      expect(scenario.name).toBe(file.replace('.yaml', ''));
      expect(scenario.description).not.toBeNull();
      expect(scenario.steps.length).toBeGreaterThan(0);
      expect(existsSync(`${ROOT}${scenario.base}/recording.json`)).toBe(true);
    });
  }
});
