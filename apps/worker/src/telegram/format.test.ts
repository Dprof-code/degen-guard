import { describe, expect, it } from 'vitest';

import { alertText, digestText, escapeHtml, resolvedText, type MessageEvent } from './format.js';

const APP = 'https://app.example';
const event: MessageEvent = {
  severity: 'critical',
  title: 'Liquidity on $XYZ fell 46% in 15 minutes',
  plainSummary: 'Liquidity fell from $182,400 to $98,500.',
  suggestedAction: 'Review your position.',
  sourceObservedAt: new Date('2026-12-09T14:17:00Z'),
  detectedAt: new Date('2026-12-09T14:17:41Z'),
  isSimulated: false,
  mint: 'So11111111111111111111111111111111111111112',
};

describe('alertText', () => {
  it('follows the beginner-readable layout', () => {
    expect(alertText(event, APP)).toBe(
      [
        '🔴 <b>CRITICAL</b> · Liquidity on $XYZ fell 46% in 15 minutes',
        'Liquidity fell from $182,400 to $98,500.',
        '',
        'What you can do: Review your position. DegenGuard never trades for you.',
        'Data: observed 14:17 UTC · detected 14:17:41 UTC',
        'Data powered by <a href="https://www.coingecko.com/en/api?utm_source=degenguard&amp;utm_medium=referral">CoinGecko API</a> · <a href="https://www.geckoterminal.com?utm_source=degenguard&amp;utm_medium=referral">GeckoTerminal</a>',
        `<a href="${APP}/t/${event.mint}">Open analysis</a>`,
      ].join('\n'),
    );
  });

  it('uses the marker and word of each severity', () => {
    expect(alertText({ ...event, severity: 'high' }, APP)).toContain('🟠 <b>HIGH</b>');
    expect(alertText({ ...event, severity: 'warning' }, APP)).toContain('🟡 <b>WARNING</b>');
    expect(alertText({ ...event, severity: 'info' }, APP)).toContain('ℹ️ <b>NOTE</b>');
  });

  it('starts a simulated event with [SIMULATION]', () => {
    expect(alertText({ ...event, isSimulated: true }, APP).startsWith('[SIMULATION] 🔴')).toBe(
      true,
    );
    expect(alertText(event, APP)).not.toContain('SIMULATION');
  });

  it('leaves out the observed time when there is none', () => {
    const text = alertText({ ...event, sourceObservedAt: null }, APP);
    expect(text).toContain('Data: detected 14:17:41 UTC');
    expect(text).not.toContain('observed');
  });

  it('escapes anything that came from data, so it cannot add markup', () => {
    const text = alertText(
      { ...event, title: '<b>x</b> & "y"', plainSummary: '<a href="evil">z</a>' },
      APP,
    );
    expect(text).toContain('&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;');
    expect(text).toContain('&lt;a href=&quot;evil&quot;&gt;z&lt;/a&gt;');
    expect(text.match(/>Open analysis<\/a>/g)).toHaveLength(1);
  });

  it('never uses words the product avoids', () => {
    for (const severity of ['info', 'warning', 'high', 'critical'] as const) {
      const text = alertText({ ...event, severity }, APP);
      expect(text).not.toMatch(/\b(buy|sell now|safe|guaranteed|real-time)\b|100%/i);
    }
  });
});

describe('resolvedText', () => {
  it('says the condition no longer holds, with the time', () => {
    const text = resolvedText(event, APP, new Date('2026-12-09T15:00:00Z'));
    expect(text).toContain('🟢 <b>UPDATE</b> · Liquidity on $XYZ fell 46% in 15 minutes');
    expect(text).toContain('no longer holds (checked 15:00 UTC)');
    expect(text).toContain('Open analysis');
  });

  it('keeps the simulation prefix', () => {
    expect(
      resolvedText({ ...event, isSimulated: true }, APP, new Date()).startsWith('[SIMULATION] '),
    ).toBe(true);
  });
});

describe('digestText', () => {
  it('counts the alerts held back and links to the alerts page', () => {
    expect(digestText(3, APP)).toBe(`3 more alerts — <a href="${APP}/alerts">open DegenGuard</a>`);
    expect(digestText(1, APP)).toContain('1 more alert —');
  });
});

describe('escapeHtml', () => {
  it('escapes the four characters Telegram HTML cares about', () => {
    expect(escapeHtml('a & b < c > d "e"')).toBe('a &amp; b &lt; c &gt; d &quot;e&quot;');
  });
});

describe('simulated text and local links', () => {
  it('shows [SIMULATION] once when the stored title and summary already carry it', () => {
    const text = alertText(
      {
        ...event,
        isSimulated: true,
        title: '[SIMULATION] Liquidity is falling',
        plainSummary: '[SIMULATION] Liquidity is 46% lower.',
      },
      APP,
    );
    expect(text.match(/\[SIMULATION\]/g)).toHaveLength(1);
    expect(text.startsWith('[SIMULATION] ')).toBe(true);
  });

  it('prints a local address as text, since Telegram does not link it', () => {
    const text = alertText(event, 'http://localhost:3000');
    expect(text).not.toContain('>Open analysis</a>');
    expect(text).toContain(`Open analysis: http://localhost:3000/t/${event.mint}`);
  });

  it('links a public https address', () => {
    expect(alertText(event, APP)).toContain('<a href="https://app.example/t/');
  });
});
