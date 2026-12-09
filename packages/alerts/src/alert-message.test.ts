import { AlertType } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { alertMessage } from './alert-message.js';

const evidence = {
  value: 0.0421,
  threshold: 0.04,
  before: 100000,
  after: 60000,
  window: '60m',
  metric: 'safetyScore',
  direction: 'below',
};
// CLAUDE.md §3.6
const FORBIDDEN = /\bbuy\b|sell now|\bsafe\b|\bunsafe\b|guaranteed|100\s?%|\brug/i;

describe('alertMessage', () => {
  it.each(AlertType)('%s reads plainly and gives no trade instruction', (type) => {
    for (const symbol of ['XYZ', null]) {
      for (const e of [evidence, {}]) {
        const m = alertMessage(type, { evidence: e }, symbol, false);
        const text = `${m.title} ${m.plainSummary} ${m.suggestedAction}`;
        expect(text).not.toMatch(FORBIDDEN);
        expect(text).not.toMatch(/undefined|NaN|null|\[object/);
        expect(m.plainSummary.endsWith('.')).toBe(true);
        expect(m.title.charAt(0)).toBe(m.title.charAt(0).toUpperCase());
      }
    }
  });

  it("puts the user's numbers in the message", () => {
    const m = alertMessage('PRICE_ABOVE', { evidence }, 'XYZ', false);
    expect(m.title).toBe('$XYZ reached $0.04');
    expect(m.plainSummary).toBe('The price is $0.0421, at or above the $0.04 you set.');
  });

  it('writes tiny prices without an exponent', () => {
    const tiny = { evidence: { value: 0.0000000123, threshold: 0.00000001 } };
    const m = alertMessage('PRICE_ABOVE', tiny, 'XYZ', false);
    expect(m.title).toBe('$XYZ reached $0.00000001');
    expect(m.plainSummary).toContain('$0.0000000123');
    expect(m.plainSummary).not.toContain('e-');
  });

  it('marks simulated events', () => {
    const m = alertMessage('STOP_HIT', { evidence }, 'XYZ', true);
    expect(m.title.startsWith('[SIMULATION] ')).toBe(true);
    expect(m.plainSummary.startsWith('[SIMULATION] ')).toBe(true);
  });
});
