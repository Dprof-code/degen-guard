import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { TokenAvatar } from './token-avatar';

const MINT = 'So11111111111111111111111111111111111111112';

describe('TokenAvatar', () => {
  it('draws initials only when there is no picture', () => {
    const html = renderToStaticMarkup(<TokenAvatar mint={MINT} symbol="bonk" />);
    expect(html).toContain('BO');
    expect(html).not.toContain('<img');
  });

  it('puts the picture over the initials, so they remain while it loads', () => {
    const html = renderToStaticMarkup(
      <TokenAvatar mint={MINT} symbol="bonk" imageUrl="https://coin-images.coingecko.com/x.png" />,
    );
    expect(html).toContain('BO');
    expect(html).toContain('src="https://coin-images.coingecko.com/x.png"');
    expect(html).toContain('no-referrer');
  });

  it('never loads a picture that is not https', () => {
    const html = renderToStaticMarkup(
      <TokenAvatar mint={MINT} symbol="bonk" imageUrl="http://example.com/x.png" />,
    );
    expect(html).not.toContain('<img');
  });
});
