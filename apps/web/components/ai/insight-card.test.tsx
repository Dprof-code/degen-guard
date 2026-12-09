import type { Insight } from '@degenguard/validation';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ApiError } from '@/lib/api';
import { InsightBody, InsightProblem } from './insight-card';

const insight = (over: Partial<Insight> = {}): Insight => ({
  summary: 'Liquidity fell sharply in 15 minutes.',
  whatChanged: ['Liquidity went from $182,400 to $98,500.'],
  whyItMatters: 'Selling now would cost about 4.8% instead of 1.2%.',
  whatToCheck: ['Whether liquidity keeps falling'],
  uncertainty: 'Holder data is 3 hours old.',
  evidenceRefs: ['evidence.liquidity.before'],
  model: 'claude-haiku-5-5',
  promptVersion: 'explain-v1',
  createdAt: '2026-12-09T14:17:00.000Z',
  ...over,
});

describe('InsightBody', () => {
  it('shows the facts, why it matters, what to check, the uncertainty and that it is not advice', () => {
    const out = renderToStaticMarkup(<InsightBody insight={insight()} />);
    for (const text of [
      'Liquidity fell sharply',
      '$182,400',
      'Why it matters',
      'What you could check',
      'Holder data is 3 hours old.',
      'not advice',
    ]) {
      expect(out).toContain(text);
    }
    expect(out).toContain('checked against it');
  });

  it('says plainly when a template answer was used', () => {
    const out = renderToStaticMarkup(<InsightBody insight={insight({ model: 'template' })} />);
    expect(out).toContain('AI writer was not used');
  });

  it('leaves out empty lists', () => {
    const out = renderToStaticMarkup(
      <InsightBody insight={insight({ whatChanged: [], whatToCheck: [] })} />,
    );
    expect(out).not.toContain('What changed');
    expect(out).not.toContain('What you could check');
  });
});

describe('InsightProblem', () => {
  it('says "Explanation unavailable" and that scores are unaffected', () => {
    const out = renderToStaticMarkup(<InsightProblem error={new ApiError('ERR_AI_UNAVAILABLE')} />);
    expect(out).toContain('Explanation unavailable');
    expect(out).toContain('not affected');
  });

  it('explains a used-up quota differently', () => {
    const out = renderToStaticMarkup(<InsightProblem error={new ApiError('ERR_AI_QUOTA')} />);
    expect(out).toContain('No explanations left for now');
  });
});
