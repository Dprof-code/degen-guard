import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import * as enums from './index.js';

const doc = (name: string) =>
  readFileSync(new URL(`../../../docs/${name}`, import.meta.url), 'utf8');

const tdd = doc('DegenGuard_TDD_v1_0.md');
const scoring = doc('SCORING_METHODOLOGY.md');
const monitoring = doc('MONITORING_ENGINE.md');

function section(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start);
  if (start === -1 || end === -1) throw new Error(`section not found: ${from}`);
  return text.slice(start, end);
}

/** Codes in the first column of a markdown table, e.g. "| `A` / `B` | …". */
function firstColumnCodes(table: string): string[] {
  return table
    .split('\n')
    .filter((line) => line.startsWith('| `'))
    .flatMap((line) => [...(line.split('|')[1] ?? '').matchAll(/`([A-Z_]+)`/g)])
    .map((match) => match[1] ?? '');
}

describe('shared enums match the docs', () => {
  it.each([
    'Severity',
    'RiskEventState',
    'AlertStatus',
    'AlertEventState',
    'CandidateState',
    'IdentityProvider',
    'TelegramStatus',
    'DataStatus',
  ] as const)('%s matches TDD §8', (name) => {
    expect(tdd).toContain(`\`${name}(${enums[name].join(',')})\``);
  });

  it('FlagCode matches the SCORING §5.1 catalogue', () => {
    const table = section(scoring, '### 5.1 Flag catalogue', '### 5.2');

    expect([...enums.FlagCode]).toEqual(firstColumnCodes(table));
  });

  it('AlertType matches the MONITORING §8 table', () => {
    const table = section(monitoring, '## 8. User alert definitions', '### 8.1');

    expect([...enums.AlertType]).toEqual(firstColumnCodes(table));
  });

  it('score and thesis values match SCORING', () => {
    expect(scoring).toContain("kind: 'entry' | 'safety' | 'exitability'");
    expect(scoring).toContain("status: 'OK' | 'INSUFFICIENT_DATA'");
    for (const state of enums.ThesisState) expect(scoring).toContain(state);
  });
});

describe('market data enums match SCORING', () => {
  // TypeScript union style: 'a' | 'b'
  const union = (values: readonly string[]) => values.map((value) => `'${value}'`).join(' | ');
  // Markdown table style: `a` / `b`
  const slashed = (values: readonly string[]) => values.map((value) => `\`${value}\``).join(' / ');

  it('DataSource and ExitMethod', () => {
    expect(scoring).toContain(union(enums.DataSource));
    expect(scoring).toContain(union(enums.ExitMethod));
  });

  it('AuthorityStatus and DexType', () => {
    expect(scoring).toContain(slashed(enums.AuthorityStatus));
    expect(scoring).toContain(slashed(enums.DexType));
  });
});
