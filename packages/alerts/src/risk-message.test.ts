import { RiskRuleCode } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { riskMessage } from './risk-message.js';

const evidence = {
  ratio: 0.54,
  before: 182400,
  after: 98500,
  added: ['HONEYPOT'],
  changes: ['mintAuthority'],
  holders: [{}],
};

// CLAUDE.md §3.6: no "buy", "sell now", "safe", "guaranteed", "100%", and no claim of a rug pull.
const FORBIDDEN = /\bbuy\b|sell now|\bsafe\b|\bunsafe\b|guaranteed|100\s?%|\brug/i;

describe('riskMessage', () => {
  it.each(RiskRuleCode)('%s reads plainly and never gives a trade instruction', (rule) => {
    for (const symbol of ['XYZ', null]) {
      const m = riskMessage(rule, evidence, symbol, false);
      const text = `${m.title} ${m.plainSummary} ${m.suggestedAction}`;
      expect(text).not.toMatch(FORBIDDEN);
      expect(m.title.length).toBeGreaterThan(5);
      expect(m.plainSummary.endsWith('.')).toBe(true);
      expect(text).not.toMatch(/undefined|NaN|null/);
    }
  });

  it('puts real numbers in the liquidity message', () => {
    const m = riskMessage('R_LIQ_DROP_FAST', evidence, 'XYZ', false);
    expect(m.title).toBe('Liquidity on $XYZ fell quickly');
    expect(m.plainSummary).toContain('fell 46% in 15 minutes ($182,400 to $98,500)');
  });

  it('still reads well when the evidence is empty', () => {
    const m = riskMessage('R_LIQ_FLOOR', {}, null, false);
    expect(m.title).toBe('This token has very little liquidity');
    expect(m.plainSummary).toContain('under $5,000');
  });

  it('marks simulated events', () => {
    const m = riskMessage('R_PRICE_CRASH', { after: -35 }, 'XYZ', true);
    expect(m.title.startsWith('[SIMULATION] ')).toBe(true);
    expect(m.plainSummary.startsWith('[SIMULATION] ')).toBe(true);
  });
});
