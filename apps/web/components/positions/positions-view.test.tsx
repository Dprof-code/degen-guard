import type { PositionView } from '@degenguard/validation';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { nameOf, PnlText } from './positions-view';

const position = (over: Partial<PositionView> = {}): PositionView => ({
  id: '0193a000-0000-7000-8000-000000000000',
  mint: 'So11111111111111111111111111111111111111112',
  symbol: 'TEST',
  name: 'Test token',
  source: 'manual',
  quantity: '1000',
  entryPriceUsd: '0.25',
  openedAt: null,
  note: null,
  status: 'OPEN',
  exitSizeUsd: '500',
  createdAt: '2026-12-09T12:00:00.000Z',
  priceUsd: '0.5',
  valueUsd: '500.00',
  pnl: { usd: '250.00', pct: 100 },
  ...over,
});
const text = (p: PositionView) => renderToStaticMarkup(<PnlText position={p} />);

describe('PnlText', () => {
  it('shows the profit in dollars and percent', () => {
    const out = text(position());
    expect(out).toContain('$250');
    expect(out).toContain('100.0%');
  });

  it('marks a loss', () => {
    const out = text(position({ pnl: { usd: '-500.00', pct: -50 } }));
    expect(out).toContain('text-critical-fg');
    expect(out).toContain('-50.0%');
  });

  it('says the entry price is unknown instead of showing zero', () => {
    const out = text(position({ entryPriceUsd: null, pnl: null }));
    expect(out).toContain('Entry price unknown');
    expect(out).not.toContain('$0');
  });

  it('says the price is missing when there is an entry price but no current price', () => {
    const out = text(position({ priceUsd: null, valueUsd: null, pnl: null }));
    expect(out).toContain('Price not available yet');
  });
});

describe('nameOf', () => {
  it('uses the symbol, or a short address without one', () => {
    expect(nameOf({ symbol: 'TEST', mint: 'x' })).toBe('$TEST');
    expect(nameOf({ symbol: null, mint: 'So11111111111111111111111111111111111111112' })).toBe(
      'So11…1112',
    );
  });
});
