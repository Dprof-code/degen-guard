import { describe, expect, it } from 'vitest';

import { safeNextPath } from './next-path';

describe('safeNextPath', () => {
  it('keeps paths on this site', () => {
    expect(safeNextPath('/t/abc?x=1')).toBe('/t/abc?x=1');
    expect(safeNextPath('/watchlist')).toBe('/watchlist');
  });

  it.each([
    null,
    undefined,
    '',
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    'javascript:1',
  ])('sends %s to the home page', (value) => {
    expect(safeNextPath(value)).toBe('/');
  });

  it('does not loop back to the login page', () => {
    expect(safeNextPath('/login?next=/settings')).toBe('/');
  });
});
