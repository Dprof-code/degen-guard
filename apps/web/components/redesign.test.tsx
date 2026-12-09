import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { RiskFlags } from '@/components/token/risk-flags';
import { MetricCard } from '@/components/token/metric-card';
import { ScoreScale } from '@/components/home/score-scale';
import { ADMIN_NAV, BOTTOM_NAV, PRIMARY_NAV, SECONDARY_NAV, isActive } from '@/lib/nav';
import { bandsFor } from '@/lib/score-explainer';

describe('navigation', () => {
  it('marks the overview only on the exact path', () => {
    const home = PRIMARY_NAV[0];
    expect(home && isActive('/', home)).toBe(true);
    expect(home && isActive('/watchlist', home)).toBe(false);
  });

  it('marks a section for its sub pages but not for a look-alike', () => {
    const alerts = { href: '/alerts' };
    expect(isActive('/alerts/events/abc', alerts)).toBe(true);
    expect(isActive('/alerts-old', alerts)).toBe(false);
  });

  it('keeps the bottom bar to destinations that exist in the primary list', () => {
    const known = new Set([...PRIMARY_NAV, ...SECONDARY_NAV, ...ADMIN_NAV].map((i) => i.href));
    expect(BOTTOM_NAV.every((item) => known.has(item.href))).toBe(true);
    expect(BOTTOM_NAV.length).toBeLessThanOrEqual(4);
  });
});

describe('score explainer', () => {
  it('uses the five bands of the scoring config, lowest first, covering 0 to 100', () => {
    const bands = bandsFor('safety');
    expect(bands).toHaveLength(5);
    expect(bands[0]?.from).toBe(0);
    expect(bands.at(-1)?.to).toBe(100);
  });

  it('draws a scale without any value marker', () => {
    const html = renderToStaticMarkup(<ScoreScale kind="entry" />);
    expect(html).toContain('Strong setup');
    expect(html).not.toContain('role="meter"');
  });
});

describe('MetricCard', () => {
  it('says "No data" for a missing figure, never zero', () => {
    const html = renderToStaticMarkup(<MetricCard label="Liquidity" value={null} />);
    expect(html).toContain('No data');
    expect(html).not.toContain('$0');
  });
});

describe('RiskFlags', () => {
  const flags = [
    { code: 'NEW_POOL', severity: 'info', message: 'Pool is new.' },
    { code: 'MINT_AUTHORITY_ACTIVE', severity: 'critical', message: 'More can be made.' },
  ] as const;

  it('groups by severity with the most serious first', () => {
    const html = renderToStaticMarkup(<RiskFlags flags={[...flags]} missing={[]} />);
    expect(html.indexOf('Critical (1)')).toBeLessThan(html.indexOf('Notes (1)'));
  });

  it('lists checks that could not be made apart from findings', () => {
    const html = renderToStaticMarkup(
      <RiskFlags flags={[]} missing={[{ key: 'holders', reason: 'rpc' }]} />,
    );
    expect(html).toContain('Could not be checked (1)');
    expect(html).toContain('None of our checks raised a finding');
  });
});
