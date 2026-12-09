import { describe, expect, it } from 'vitest';

import { buildQuery, DEFAULT_CONTROLS } from './discovery-api';
import { formatAge } from './format';

describe('buildQuery', () => {
  it('sends the tab, sort and the hide-critical choice, and nothing for empty filters', () => {
    expect(buildQuery(DEFAULT_CONTROLS, 'feed')).toBe('tab=all&sort=entry&hideCritical=true');
  });

  it('sends the filters that are filled in, and drops text that is not a number', () => {
    const query = buildQuery(
      { ...DEFAULT_CONTROLS, minLiquidityUsd: '50000', minEntry: ' 65 ', minSafety: 'abc' },
      'feed',
    );
    expect(query).toContain('minLiquidityUsd=50000');
    expect(query).toContain('minEntry=65');
    expect(query).not.toContain('minSafety');
  });

  it('keeps the screener-only filters out of the feed', () => {
    const controls = {
      ...DEFAULT_CONTROLS,
      poolAgeMinH: '24',
      volumeTrend: 'positive' as const,
      launchpad: 'only' as const,
    };
    expect(buildQuery(controls, 'feed')).not.toContain('poolAgeMinH');
    expect(buildQuery(controls, 'feed')).not.toContain('launchpad');
    const screener = buildQuery(controls, 'screener');
    expect(screener).toContain('poolAgeMinH=24');
    expect(screener).toContain('volumeTrend=positive');
    expect(screener).toContain('launchpad=only');
  });

  it('adds the cursor, and says when critical risks are shown', () => {
    const query = buildQuery({ ...DEFAULT_CONTROLS, hideCritical: false }, 'feed', 'abc');
    expect(query).toContain('hideCritical=false');
    expect(query).toContain('cursor=abc');
  });
});

describe('formatAge', () => {
  it('reads in hours, days and months, and shows a dash when unknown', () => {
    expect(formatAge(null)).toBe('—');
    expect(formatAge(0.4)).toBe('under 1 h');
    expect(formatAge(30.9)).toBe('30 h');
    expect(formatAge(72)).toBe('3 days');
    expect(formatAge(24 * 100)).toBe('3 months');
  });
});
