import type { FeedRow } from '@degenguard/validation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { FeedRowItem } from './feed-row';
import { FeedView } from './feed-view';

const row = (over: Partial<FeedRow> = {}): FeedRow => ({
  mint: 'So11111111111111111111111111111111111111112',
  symbol: 'TEST',
  name: 'Test token',
  scores: { entry: 71, safety: 58, exitability: 88 },
  labels: {
    entry: 'Decent setup',
    safety: 'Some caution',
    exitability: 'Sellable with small loss',
  },
  tradeOff: null,
  topPick: true,
  critical: false,
  topFlag: null,
  liquidityUsd: '245000',
  volume24hUsd: '610000',
  poolAgeHours: 30,
  liquidityChange6hPct: null,
  onLaunchpad: false,
  asOf: '2026-12-09T12:00:00.000Z',
  ...over,
});
const html = (r: FeedRow) =>
  renderToStaticMarkup(
    <ul>
      <FeedRowItem row={r} />
    </ul>,
  );

describe('FeedRowItem', () => {
  it('shows the three scores with their words, liquidity, volume, age and a link to the token', () => {
    const out = html(row());
    expect(out).toContain('$TEST');
    expect(out).toContain('href="/t/So11111111111111111111111111111111111111112"');
    for (const word of ['Decent setup', 'Some caution', 'Sellable with small loss']) {
      expect(out).toContain(word);
    }
    expect(out).toContain('$245.0K');
    expect(out).toContain('$610.0K');
    expect(out).toContain('30 h');
  });

  it('shows the trade-off label in words with a shape, not only colour', () => {
    const out = html(row({ tradeOff: 'Strong momentum · High risk', topPick: false }));
    expect(out).toContain('Strong momentum · High risk');
    expect(out).toContain('◆');
  });

  it('shows no trade-off label when there is none', () => {
    expect(html(row())).not.toContain('Strong momentum');
  });

  it('marks a critical risk in red and says what it is', () => {
    const out = html(
      row({
        critical: true,
        topFlag: {
          code: 'HONEYPOT',
          severity: 'critical',
          message: 'Holders may be unable to sell it.',
        },
      }),
    );
    expect(out).toContain('Critical risk found');
    expect(out).toContain('Holders may be unable to sell it.');
    expect(out).toContain('bg-critical');
  });

  it('shows a lesser flag with its severity badge, without the critical banner', () => {
    const out = html(
      row({
        topFlag: { code: 'NEW_POOL', severity: 'warning', message: 'The pool is under a day old.' },
      }),
    );
    expect(out).toContain('Warning');
    expect(out).toContain('The pool is under a day old.');
    expect(out).not.toContain('Critical risk found');
  });

  it('shows a dash for anything missing, never zero', () => {
    const out = html(
      row({
        scores: { entry: null, safety: null, exitability: null },
        labels: { entry: null, safety: null, exitability: null },
        liquidityUsd: null,
        volume24hUsd: null,
        poolAgeHours: null,
        asOf: null,
      }),
    );
    expect(out).toContain('—');
    expect(out).toContain('No data time');
    expect(out).not.toContain('>0<');
  });

  it('falls back to a short address when the token has no symbol', () => {
    expect(html(row({ symbol: null, name: null }))).toContain('So11…1112');
  });
});

describe('FeedView', () => {
  const view = (kind: 'feed' | 'screener') =>
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <FeedView kind={kind} />
      </QueryClientProvider>,
    );

  it('starts with critical risks hidden and offers every tab and sort', () => {
    const out = view('feed');
    expect(out).toContain('Hide tokens with a critical risk');
    expect(out).toMatch(/type="checkbox"[^>]*checked/);
    for (const name of ['All', 'Emerging', 'Momentum', 'Liquidity growth', 'Established']) {
      expect(out).toContain(name);
    }
    for (const sort of [
      'Entry score',
      'Safety score',
      'Liquidity',
      'Volume growth',
      'Recently found',
    ]) {
      expect(out).toContain(sort);
    }
    expect(out).toContain('Loading tokens');
  });

  it('shows the extra filters on the screener only', () => {
    expect(view('feed')).not.toContain('Launchpad tokens');
    const screener = view('screener');
    for (const label of [
      'Pool age at least',
      'Pool age at most',
      'Volume trend',
      'Launchpad tokens',
    ]) {
      expect(screener).toContain(label);
    }
  });
});
