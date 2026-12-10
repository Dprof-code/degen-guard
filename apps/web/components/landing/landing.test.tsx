import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { GuestHome } from '@/components/home/guest-home';
import { CountUp } from './motion';
import { Strip } from './strip';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

function page() {
  const client = new QueryClient();
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <GuestHome />
    </QueryClientProvider>,
  );
}

describe('landing page', () => {
  const html = page();

  it('labels every illustration as an example, never as a live token', () => {
    expect(html).toContain('Sample data, not a live token');
    expect(html.match(/>Example</g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('never claims real-time data, trading or a guaranteed result', () => {
    // Only the words a person reads, not style values such as width: 100%.
    const text = html.replace(/<[^>]*>/g, ' ');
    for (const phrase of [
      /real-time/i,
      /realtime/i,
      /guarantee/i,
      /100%/,
      /buy now/i,
      /sell now/i,
    ]) {
      expect(text).not.toMatch(phrase);
    }
  });

  it('keeps the three scores apart and names each one', () => {
    for (const name of ['Entry', 'Safety', 'Exitability']) expect(html).toContain(name);
  });

  it('puts the token address box in the first section', () => {
    expect(html.indexOf('Paste a Solana token address')).toBeLessThan(html.indexOf('Three scores'));
  });
});

describe('count-up', () => {
  it('is sent with its real value, so nothing depends on the animation running', () => {
    expect(renderToStaticMarkup(<CountUp to={3} />)).toContain('>3<');
  });
});

describe('sources strip', () => {
  it('lists where the data comes from, and reads out as plain text', () => {
    const html = renderToStaticMarkup(<Strip />);
    expect(html).toContain('CoinGecko onchain data');
    expect(html).toContain('Solana RPC');
    expect(html).toContain('Jupiter quotes');
  });
});
