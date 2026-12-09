import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { evidenceKeyWords } from '@/lib/ai-api';
import { AnswerWithEvidence } from './ask-box';

describe('AnswerWithEvidence', () => {
  const props = {
    answer: 'The sell estimate is for $500 and would lose about 1.2%.',
    evidenceRefs: ['exit.sizeUsd', 'exit.lossPct', 'flag.LIQ_FALLING'],
    uncertainty: 'A $2,000 sale has not been checked.',
    model: 'claude-sonnet-5-5',
  };

  it('lists the facts used in plain words, not raw keys', () => {
    const out = renderToStaticMarkup(<AnswerWithEvidence {...props} />);
    expect(out).toContain('Size of the sell estimate');
    expect(out).toContain('Estimated cost of selling');
    expect(out).toContain('Risk flag LIQ_FALLING');
    expect(out).not.toContain('exit.lossPct');
    expect(out).toContain('not advice');
  });

  it('says a fixed reply was not written by the model', () => {
    const out = renderToStaticMarkup(<AnswerWithEvidence {...props} model="template" />);
    expect(out).toContain('A fixed reply');
  });
});

describe('evidenceKeyWords', () => {
  it('falls back to the key itself for one it does not know', () => {
    expect(evidenceKeyWords('evidence.liquidity.before')).toBe('evidence.liquidity.before');
  });
});
