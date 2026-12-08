import { readdirSync, readFileSync } from 'node:fs';

import { jupiterErrorResponse, jupiterQuoteResponse } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

// Recorded by `pnpm verify:providers`.
const folder = new URL('../../../../fixtures/jupiter/verify/', import.meta.url);
const recorded = (file: string): unknown => JSON.parse(readFileSync(new URL(file, folder), 'utf8'));
const quotes = readdirSync(folder).filter((file) => file !== 'quote_not_tradable.json');

describe('recorded Jupiter responses', () => {
  it('has quotes for both mints at both sizes', () => {
    expect(quotes).toHaveLength(4);
  });

  it.each(quotes)('%s matches the quote schema', (file) => {
    expect(jupiterQuoteResponse.safeParse(recorded(file)).error).toBeUndefined();
  });

  it('reports an untradable token with an error code', () => {
    expect(jupiterErrorResponse.parse(recorded('quote_not_tradable.json'))).toEqual({
      errorCode: 'TOKEN_NOT_TRADABLE',
    });
  });
});
