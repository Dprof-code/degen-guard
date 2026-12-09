import type { Holding, ImportHoldingsResponse } from '@degenguard/validation';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { HoldingsTable, ImportResult, NoKeysNotice } from './wallet-view';

const holding = (over: Partial<Holding> = {}): Holding => ({
  mint: 'So11111111111111111111111111111111111111112',
  symbol: 'WSOL',
  quantity: '1000',
  valueUsd: '500.00',
  priced: true,
  imported: false,
  ...over,
});

describe('NoKeysNotice', () => {
  it('says no seed phrase and no transaction are ever asked for', () => {
    const out = renderToStaticMarkup(<NoKeysNotice />);
    expect(out).toContain('never asks for your seed phrase or a transaction');
  });
});

describe('HoldingsTable', () => {
  it('shows the value, or "Not priced" rather than zero', () => {
    const out = renderToStaticMarkup(
      <HoldingsTable
        holdings={[
          holding(),
          holding({
            mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
            symbol: null,
            valueUsd: null,
            priced: false,
          }),
        ]}
        selected={new Set()}
        onToggle={() => undefined}
      />,
    );
    expect(out).toContain('$500');
    expect(out).toContain('Not priced');
    expect(out).toContain('EPjF…Dt1v');
    expect(out).not.toContain('$0');
  });

  it('shows a tracked token as tracked with no checkbox, and disables more boxes at ten', () => {
    const tracked = renderToStaticMarkup(
      <HoldingsTable
        holdings={[holding({ imported: true })]}
        selected={new Set()}
        onToggle={() => undefined}
      />,
    );
    expect(tracked).toContain('Tracked');
    expect(tracked).not.toContain('type="checkbox"');

    const ten = new Set(Array.from({ length: 10 }, (_, i) => `m${String(i)}`));
    const full = renderToStaticMarkup(
      <HoldingsTable holdings={[holding()]} selected={ten} onToggle={() => undefined} />,
    );
    expect(full).toContain('disabled');
  });
});

describe('ImportResult', () => {
  it('says the entry price is unknown and names why a token was skipped', () => {
    const result: ImportHoldingsResponse = {
      positions: [
        {
          id: '0193a000-0000-7000-8000-000000000001',
          mint: 'm',
          symbol: null,
          name: null,
          source: 'wallet',
          quantity: '1',
          entryPriceUsd: null,
          openedAt: null,
          note: null,
          status: 'OPEN',
          exitSizeUsd: null,
          createdAt: '2026-12-09T12:00:00.000Z',
          priceUsd: null,
          valueUsd: null,
          pnl: null,
        },
      ],
      skipped: [{ mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', reason: 'not_supported' }],
    };
    const out = renderToStaticMarkup(<ImportResult result={result} />);
    expect(out).toContain('Added 1 position');
    expect(out).toContain('Entry price unknown');
    expect(out).toContain('no trading pool');
  });
});
