import { describe, expect, it } from 'vitest';
import { safeImageUrl } from './image-url.js';

describe('safeImageUrl', () => {
  it('keeps a plain https address', () => {
    expect(safeImageUrl('https://coin-images.coingecko.com/coins/images/1/small/x.png')).toBe(
      'https://coin-images.coingecko.com/coins/images/1/small/x.png',
    );
  });

  it.each([
    ['http (not encrypted)', 'http://example.com/a.png'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['data address', 'data:image/png;base64,AAAA'],
    ['embedded login', 'https://user:pass@example.com/a.png'],
    ['recorded-fixture placeholder', 'removed'],
    ['empty text', ''],
    ['too long', `https://example.com/${'a'.repeat(600)}`],
  ])('drops %s', (_name, value) => {
    expect(safeImageUrl(value)).toBeNull();
  });

  it('drops anything that is not text', () => {
    expect(safeImageUrl(null)).toBeNull();
    expect(safeImageUrl(undefined)).toBeNull();
    expect(safeImageUrl({})).toBeNull();
  });
});
