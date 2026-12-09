import { describe, expect, it } from 'vitest';

import { scoreEntry } from './entry.js';
import { scoreExitability } from './exitability.js';
import { scoreSafety } from './safety.js';
import { summarize } from './summary.js';
import { missing, observations, observed } from './testing.js';

const safety = (changes = {}) => scoreSafety(observations(changes), { allowlisted: false });

describe('summarize', () => {
  it('describes a healthy token', () => {
    expect(summarize(scoreEntry(observations()))).toMatchInlineSnapshot(
      `"The recent price pattern is holding up."`,
    );
    expect(summarize(safety())).toMatchInlineSnapshot(`"No risky token controls were found."`);
    expect(summarize(scoreExitability(observations(), '500').score)).toMatchInlineSnapshot(
      `"Selling this amount would cost little."`,
    );
  });

  it('pairs the best point with the worst one', () => {
    const concentrated = safety({
      topHolders: observed([{ address: 'whale', percentage: '60', label: null }]),
      holderCount: observed(40),
    });
    expect(summarize(concentrated)).toMatchInlineSnapshot(
      `"No risky token controls were found, but ownership is concentrated in few wallets."`,
    );
  });

  it('does not call controls clean when it cannot know or an issuer holds them', () => {
    const score = safety();
    expect(summarize({ ...score, flags: ['AUTHORITY_UNVERIFIED'] })).not.toContain('controls');
    expect(summarize({ ...score, flags: ['ISSUER_CONTROLS'] })).toContain('stablecoin');
  });

  it('leads with the reason a score was capped', () => {
    const score = safety();
    const override = {
      code: 'OV-5',
      from: 90,
      to: 54,
      reason: 'Safety capped at 54 because of X.',
    };
    expect(summarize({ ...score, value: 54, overrides: [override] })).toBe(override.reason);
  });

  it('says when there is nothing to score', () => {
    const empty = scoreExitability(
      observations({ exitQuote: missing(), primaryPoolQuoteLiquidityUsd: missing() }),
      '500',
    ).score;
    expect(summarize(empty)).toBe('We cannot estimate what selling would cost right now.');
    expect(summarize({ ...safety(), value: null })).toBe(
      'There is not enough data to score this yet.',
    );
  });

  it('never uses the words the product forbids', () => {
    const banned = /\b(buy|sell now|safe|guaranteed|rug pull)\b|100\s*%/i;
    const scores = [scoreEntry(observations()), safety()];
    for (const value of [0, 100]) {
      for (const score of scores) {
        const factors = score.factors.map((f) => ({ ...f, value }));
        expect(summarize({ ...score, factors })).not.toMatch(banned);
      }
    }
  });
});
