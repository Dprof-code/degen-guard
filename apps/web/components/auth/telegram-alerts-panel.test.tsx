import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { showAndOpenLink, TelegramAlertsPanel } from './telegram-alerts-panel';

const render = (telegram: Parameters<typeof TelegramAlertsPanel>[0]['telegram']) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <TelegramAlertsPanel telegram={telegram} />
    </QueryClientProvider>,
  );

describe('TelegramAlertsPanel', () => {
  it('offers to connect when nothing is linked', () => {
    const html = render({ linked: false, status: null, username: null });
    expect(html).toContain('Connect Telegram');
    expect(html).not.toContain('Disconnect');
  });

  it('shows the connection and a way to remove it', () => {
    const html = render({ linked: true, status: 'ACTIVE', username: 'alice' });
    expect(html).toContain('Connected as @alice');
    expect(html).toContain('arrive in Telegram');
    expect(html).toContain('Disconnect Telegram');
  });

  it('explains a paused and a blocked connection', () => {
    expect(render({ linked: true, status: 'PAUSED', username: null })).toContain('Send /start');
    expect(render({ linked: true, status: 'BLOCKED', username: null })).toContain('blocked');
  });

  it('says it never trades or asks for keys', () => {
    expect(render({ linked: false, status: null, username: null })).toContain(
      'never trades or asks for keys',
    );
  });

  it('opens the Telegram link as soon as it is created and still shows it', () => {
    const shown: unknown[] = [];
    const opened: string[][] = [];
    const link = {
      deepLink: 'https://t.me/example_bot?start=abc',
      expiresAt: '2026-12-10T10:00:00Z',
    };
    showAndOpenLink(
      link,
      (l) => shown.push(l),
      (...args) => opened.push(args),
    );
    expect(shown).toEqual([link]);
    expect(opened).toEqual([[link.deepLink, '_blank', 'noopener,noreferrer']]);
  });
});
