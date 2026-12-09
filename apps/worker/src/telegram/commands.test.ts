import { hashLinkToken } from '@degenguard/database';

import { describe, expect, it, vi } from 'vitest';

import { handleUpdate, parseCommand, type BotDeps, type Summary } from './commands.js';

const MINT = 'So11111111111111111111111111111111111111112';
const NOW = new Date('2026-12-09T13:00:00Z');
const APP = 'https://app.example';

function setup(overrides: Partial<BotDeps> = {}) {
  const sent: string[] = [];
  const links = new Map<number, { userId: string; status: 'ACTIVE' | 'PAUSED' | 'BLOCKED' }>();
  // Stored by hash, like Redis: a token works once.
  const tokens = new Map<string, string>();
  const deps: BotDeps = {
    appUrl: APP,
    now: () => NOW,
    send: (_chat, text) => {
      sent.push(text);
      return Promise.resolve();
    },
    takeLinkToken: (token) => {
      const key = hashLinkToken(token);
      const userId = tokens.get(key) ?? null;
      tokens.delete(key);
      return Promise.resolve(userId);
    },
    link: (userId, chatId) => {
      const owner = links.get(chatId);
      if (owner && owner.userId !== userId) {
        return Promise.resolve({ ok: false as const, reason: 'chat_in_use' as const });
      }
      links.set(chatId, { userId, status: 'ACTIVE' });
      return Promise.resolve({ ok: true as const });
    },
    userForTelegramId: () => Promise.resolve(null),
    userForChat: (chatId) => Promise.resolve(links.get(chatId) ?? null),
    setStatus: (chatId, status) => {
      const link = links.get(chatId);
      if (link) link.status = status;
      return Promise.resolve();
    },
    watch: () => Promise.resolve({ status: 'unknown_token' as const }),
    summary: () => Promise.resolve(null),
    startAnalysis: () => Promise.resolve(),
    allowAnalyze: () => Promise.resolve(true),
    openEvents: () => Promise.resolve([]),
    log: () => undefined,
    ...overrides,
  };
  const say = (text: string, chatId = 100, extra: object = {}) =>
    handleUpdate(deps, {
      update_id: 1,
      message: {
        message_id: 1,
        text,
        chat: { id: chatId, type: 'private' },
        from: { id: chatId, username: 'alice' },
        ...extra,
      },
    });
  return { deps, say, sent, links, tokens };
}

const summary: Summary = {
  symbol: 'XYZ',
  name: 'Xyz Coin',
  isSimulated: false,
  scores: {
    entry: {
      value: 44,
      label: 'Weak setup',
      confidence: 0.8,
      asOf: new Date('2026-12-09T12:56:00Z'),
    },
    safety: {
      value: 24,
      label: 'Very high risk',
      confidence: 0.9,
      asOf: new Date('2026-12-09T12:56:00Z'),
    },
    exitability: {
      value: null,
      label: 'Not enough data',
      confidence: 0.2,
      asOf: new Date('2026-12-09T12:56:00Z'),
    },
  },
};

describe('parseCommand', () => {
  it('reads the command and its argument, with or without the bot name', () => {
    expect(parseCommand('/watch abc')).toEqual({ command: 'watch', arg: 'abc' });
    expect(parseCommand('/Watch@DegenGuardBot  abc ')).toEqual({ command: 'watch', arg: 'abc' });
    expect(parseCommand('/help')).toEqual({ command: 'help', arg: '' });
    expect(parseCommand('hello')).toBeNull();
  });
});

describe('/start with a link token', () => {
  it('links the chat to the account that made the link', async () => {
    const { say, tokens, links, sent } = setup();
    tokens.set(hashLinkToken('good-token'), 'user-1');
    await say('/start good-token');
    expect(links.get(100)).toEqual({ userId: 'user-1', status: 'ACTIVE' });
    expect(sent[0]).toMatch(/^Connected\./);
  });

  it('rejects the same token a second time and links nothing new', async () => {
    const { say, tokens, links, sent } = setup();
    tokens.set(hashLinkToken('once'), 'user-1');
    await say('/start once');
    links.clear();
    await say('/start once', 200);
    expect(links.size).toBe(0);
    expect(sent[1]).toContain('expired or was already used');
  });

  it('rejects an unknown or expired token', async () => {
    const { say, links, sent } = setup();
    await say('/start made-up');
    expect(links.size).toBe(0);
    expect(sent[0]).toContain('expired or was already used');
  });

  it('refuses a chat that belongs to a different account', async () => {
    const { say, tokens, links, sent } = setup();
    links.set(100, { userId: 'user-1', status: 'ACTIVE' });
    tokens.set(hashLinkToken('t2'), 'user-2');
    await say('/start t2');
    expect(links.get(100)?.userId).toBe('user-1');
    expect(sent[0]).toContain('different DegenGuard account');
  });
});

describe('/start without a token', () => {
  it('links a user who signed in with Telegram', async () => {
    const { say, links, sent } = setup({ userForTelegramId: () => Promise.resolve('user-9') });
    await say('/start');
    expect(links.get(100)?.userId).toBe('user-9');
    expect(sent[0]).toMatch(/^Connected\./);
  });

  it('turns alerts back on for a paused or blocked chat', async () => {
    const { say, links, sent } = setup();
    links.set(100, { userId: 'u', status: 'BLOCKED' });
    await say('/start');
    expect(links.get(100)?.status).toBe('ACTIVE');
    expect(sent[0]).toContain('are on');
  });

  it('points a stranger to the web app', async () => {
    const { say, links, sent } = setup();
    await say('/start');
    expect(links.size).toBe(0);
    expect(sent[0]).toContain(`${APP}/settings`);
  });
});

describe('commands for a chat that is not connected', () => {
  it('asks to connect and does nothing else', async () => {
    const watch = vi.fn();
    const { say, sent } = setup({ watch });
    for (const text of ['/watch ' + MINT, '/analyze ' + MINT, '/alerts', '/stop', '/settings']) {
      await say(text);
    }
    expect(watch).not.toHaveBeenCalled();
    expect(sent).toHaveLength(5);
    for (const text of sent) expect(text).toContain('not connected');
  });

  it('still answers /help', async () => {
    const { say, sent } = setup();
    await say('/help');
    expect(sent[0]).toContain('never trades or holds your money');
  });
});

describe('connected commands', () => {
  const connected = (overrides: Partial<BotDeps> = {}) => {
    const s = setup(overrides);
    s.links.set(100, { userId: 'user-1', status: 'ACTIVE' });
    return s;
  };

  it('/stop pauses Telegram alerts', async () => {
    const { say, links, sent } = connected();
    await say('/stop');
    expect(links.get(100)?.status).toBe('PAUSED');
    expect(sent[0]).toContain('paused');
  });

  it('/watch adds a known token', async () => {
    const watch = vi.fn(() =>
      Promise.resolve({ status: 'added' as const, symbol: 'XYZ', alertCreated: true }),
    );
    const { say, sent } = connected({ watch });
    await say(`/watch ${MINT}`);
    expect(watch).toHaveBeenCalledWith('user-1', MINT);
    expect(sent[0]).toContain('Watching $XYZ');
  });

  it('/watch says so when already watching, and when the list is full', async () => {
    const a = connected({
      watch: () =>
        Promise.resolve({ status: 'already' as const, symbol: 'XYZ', alertCreated: false }),
    });
    await a.say(`/watch ${MINT}`);
    expect(a.sent[0]).toContain('already watching $XYZ');
    const b = connected({ watch: () => Promise.resolve({ status: 'list_full' as const }) });
    await b.say(`/watch ${MINT}`);
    expect(b.sent[0]).toContain('watchlist is full');
  });

  it('/watch on a token never checked starts the first check', async () => {
    const startAnalysis = vi.fn(() => Promise.resolve());
    const { say, sent } = connected({ startAnalysis });
    await say(`/watch ${MINT}`);
    expect(startAnalysis).toHaveBeenCalledWith(MINT);
    expect(sent[0]).toContain('started now');
  });

  it('/watch and /analyze need a real token address', async () => {
    const watch = vi.fn();
    const { say, sent } = connected({ watch });
    await say('/watch');
    await say('/analyze not-an-address');
    expect(watch).not.toHaveBeenCalled();
    expect(sent[0]).toContain('token address');
    expect(sent[1]).toContain('token address');
  });

  it('/analyze shows the three scores with label, confidence and time, and a link', async () => {
    const { say, sent } = connected({ summary: () => Promise.resolve(summary) });
    await say(`/analyze ${MINT}`);
    const text = sent[0] ?? '';
    expect(text).toContain('$XYZ (Xyz Coin)');
    expect(text).toContain('Entry 44 – Weak setup (confidence 80%)');
    expect(text).toContain('Safety 24 – Very high risk (confidence 90%)');
    expect(text).toContain('Exit: not enough data');
    expect(text).toContain('Data as of 12:56 UTC (4 min ago)');
    expect(text).toContain('indicators, not predictions');
    expect(text).toContain(`${APP}/t/${MINT}`);
  });

  it('/analyze labels simulated tokens', async () => {
    const { say, sent } = connected({
      summary: () => Promise.resolve({ ...summary, isSimulated: true }),
    });
    await say(`/analyze ${MINT}`);
    expect(sent[0]).toMatch(/^\[SIMULATION\] /);
  });

  it('/analyze is limited per user', async () => {
    const summaryFn = vi.fn(() => Promise.resolve(summary));
    const { say, sent } = connected({
      allowAnalyze: () => Promise.resolve(false),
      summary: summaryFn,
    });
    await say(`/analyze ${MINT}`);
    expect(summaryFn).not.toHaveBeenCalled();
    expect(sent[0]).toContain('Try again in a minute');
  });

  it('/alerts lists open alerts with severity markers, or says there are none', async () => {
    const none = connected();
    await none.say('/alerts');
    expect(none.sent[0]).toContain('no open alerts');
    const some = connected({
      openEvents: () =>
        Promise.resolve([
          {
            severity: 'critical' as const,
            title: 'Liquidity on $XYZ fell 46%',
            isSimulated: false,
          },
          { severity: 'warning' as const, title: '$ABC reached $2', isSimulated: true },
        ]),
    });
    await some.say('/alerts');
    expect(some.sent[0]).toContain('🔴 Liquidity on $XYZ fell 46%');
    expect(some.sent[0]).toContain('🟡 [SIMULATION] $ABC reached $2');
    expect(some.sent[0]).toContain(`${APP}/alerts`);
  });

  it('/settings links to the settings page', async () => {
    const { say, sent } = connected();
    await say('/settings');
    expect(sent[0]).toContain(`${APP}/settings`);
  });

  it('answers unknown commands and plain text without failing', async () => {
    const { say, sent } = connected();
    await say('/nonsense');
    await say('hello there');
    expect(sent[0]).toContain('did not know that command');
    expect(sent[1]).toContain('did not understand');
  });
});

describe('what the bot ignores', () => {
  it('ignores group chats, bots and messages without text', async () => {
    const { deps, sent } = setup();
    const base = { message_id: 1, chat: { id: 5, type: 'private' }, from: { id: 5 } };
    for (const message of [
      { ...base, text: '/help', chat: { id: 5, type: 'group' } },
      { ...base, text: '/help', from: { id: 5, is_bot: true } },
      { ...base },
    ]) {
      await handleUpdate(deps, { update_id: 1, message });
    }
    await handleUpdate(deps, { update_id: 2 });
    expect(sent).toEqual([]);
  });

  it('logs a failed reply without throwing and without the message text', async () => {
    const log = vi.fn();
    const { say } = setup({
      send: () => Promise.reject(new Error('blocked by the user')),
      log,
    });
    await expect(say('/help')).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith('telegram reply failed', { reason: 'Error' });
  });
});

describe('copy', () => {
  it('never uses the words the product avoids', async () => {
    const { say, sent, links } = setup({
      summary: () => Promise.resolve(summary),
      openEvents: () =>
        Promise.resolve([{ severity: 'high' as const, title: 'A warning', isSimulated: false }]),
    });
    links.set(100, { userId: 'u', status: 'ACTIVE' });
    for (const text of [
      '/start',
      '/help',
      '/stop',
      '/settings',
      '/alerts',
      `/analyze ${MINT}`,
      `/watch ${MINT}`,
      'hi',
    ]) {
      await say(text);
    }
    for (const text of sent) {
      expect(text).not.toMatch(/\b(buy|sell now|safe|guaranteed|real-time)\b|100%/i);
    }
  });
});
