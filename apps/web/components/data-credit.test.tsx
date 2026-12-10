import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DataCredit } from './data-credit';

describe('DataCredit', () => {
  const html = renderToStaticMarkup(<DataCredit />);

  it('credits both sources with links, using the attribution guide wording', () => {
    expect(html).toContain('Data powered by');
    expect(html).toContain('alt="CoinGecko API"');
    expect(html).toContain('On-chain data powered by');
    expect(html).toContain('alt="GeckoTerminal"');
    expect(html).toContain(
      'href="https://www.coingecko.com/en/api?utm_source=degenguard&amp;utm_medium=referral"',
    );
    expect(html).toContain(
      'href="https://www.geckoterminal.com?utm_source=degenguard&amp;utm_medium=referral"',
    );
  });

  it('never implies a partnership or endorsement', () => {
    for (const word of [/partner/i, /collaborat/i, /endorse/i, /official/i, /together with/i]) {
      expect(html).not.toMatch(word);
    }
  });
});
