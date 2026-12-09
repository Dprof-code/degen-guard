// What the bot does with a message (MONITORING §12). Every outside effect comes in through
// `deps`, so this is tested without Telegram, Redis or a database.
import { isSolanaAddress, type Severity, type TelegramStatus } from '@degenguard/shared';
import type { TelegramUpdate } from '@degenguard/validation';

export type BotWatchResult =
  | { status: 'unknown_token' }
  | { status: 'added' | 'already'; symbol: string | null; alertCreated: boolean }
  | { status: 'list_full' };

export type Score = { value: number | null; label: string; confidence: number; asOf: Date };
export type Summary = {
  symbol: string | null;
  name: string | null;
  isSimulated: boolean;
  scores: { entry: Score | null; safety: Score | null; exitability: Score | null };
};
export type OpenEvent = { severity: Severity; title: string; isSimulated: boolean };

export type BotDeps = {
  appUrl: string;
  now: () => Date;
  send: (chatId: number, text: string) => Promise<void>;
  /** Reads and removes a link token in one step, so it works once. Null when unknown or used. */
  takeLinkToken: (token: string) => Promise<string | null>;
  link: (
    userId: string,
    chatId: number,
    username: string | null,
  ) => Promise<{ ok: true } | { ok: false; reason: 'chat_in_use' }>;
  userForTelegramId: (telegramId: string) => Promise<string | null>;
  userForChat: (chatId: number) => Promise<{ userId: string; status: TelegramStatus } | null>;
  setStatus: (chatId: number, status: TelegramStatus) => Promise<void>;
  watch: (userId: string, mint: string) => Promise<BotWatchResult>;
  summary: (mint: string) => Promise<Summary | null>;
  /** Starts the first analysis of a token. */
  startAnalysis: (mint: string) => Promise<void>;
  /** False once the user has used their checks for this minute. */
  allowAnalyze: (userId: string) => Promise<boolean>;
  openEvents: (userId: string, limit: number) => Promise<OpenEvent[]>;
  log: (message: string, fields?: Record<string, unknown>) => void;
};

const MARKERS: Record<Severity, string> = {
  critical: '🔴',
  high: '🟠',
  warning: '🟡',
  info: 'ℹ️',
};

const HELP = [
  'DegenGuard checks Solana tokens and warns you when something gets worse. It never trades or holds your money.',
  '',
  '/watch <token address> – keep an eye on a token',
  '/analyze <token address> – see its scores',
  '/alerts – your latest open alerts',
  '/settings – change your alert settings',
  '/stop – pause alerts in this chat',
  '/help – show this list',
].join('\n');

/** "/watch@MyBot abc" → { command: "watch", arg: "abc" }. */
export function parseCommand(text: string): { command: string; arg: string } | null {
  const match = /^\/([A-Za-z_]+)(?:@\w+)?(?:\s+(.*))?$/s.exec(text.trim());
  if (!match) return null;
  return { command: (match[1] ?? '').toLowerCase(), arg: (match[2] ?? '').trim() };
}

const label = (summary: { symbol: string | null }, mint: string) =>
  summary.symbol ? `$${summary.symbol}` : `${mint.slice(0, 4)}…${mint.slice(-4)}`;

function describeScore(name: string, score: Score | null): string {
  if (!score) return `${name}: not checked yet`;
  if (score.value === null) return `${name}: not enough data (${score.label})`;
  return `${name} ${String(score.value)} – ${score.label} (confidence ${String(Math.round(score.confidence * 100))}%)`;
}

export function summaryText(summary: Summary, mint: string, appUrl: string, now: Date): string {
  const scores = [summary.scores.entry, summary.scores.safety, summary.scores.exitability];
  const newest = scores.reduce<Date | null>(
    (latest, score) => (score && (!latest || score.asOf > latest) ? score.asOf : latest),
    null,
  );
  const minutes = newest
    ? Math.max(0, Math.round((now.getTime() - newest.getTime()) / 60_000))
    : null;
  const lines = [
    `${summary.isSimulated ? '[SIMULATION] ' : ''}${label(summary, mint)}${summary.name ? ` (${summary.name})` : ''}`,
    describeScore('Entry', summary.scores.entry),
    describeScore('Safety', summary.scores.safety),
    describeScore('Exit', summary.scores.exitability),
    newest && minutes !== null
      ? `Data as of ${newest.toISOString().slice(11, 16)} UTC (${minutes < 1 ? 'just now' : `${String(minutes)} min ago`}).`
      : 'No data yet.',
    'These are indicators, not predictions or advice.',
    `${appUrl}/t/${mint}`,
  ];
  return lines.join('\n');
}

/** Handles one update. Never throws for a user's mistake; a failed reply is logged, not retried. */
export async function handleUpdate(deps: BotDeps, update: TelegramUpdate): Promise<void> {
  const message = update.message;
  // Only typed messages in a private chat. Groups, channels and bots are ignored.
  if (!message || message.chat.type !== 'private' || message.from?.is_bot === true) return;
  if (message.text === undefined) return;

  const chatId = message.chat.id;
  const reply = async (text: string) => {
    try {
      await deps.send(chatId, text);
    } catch (error) {
      deps.log('telegram reply failed', {
        reason: error instanceof Error ? error.name : 'unknown',
      });
    }
  };
  const connect = `Open ${deps.appUrl}/settings and choose Connect Telegram.`;

  const parsed = parseCommand(message.text);
  if (!parsed) {
    await reply('I did not understand that. Send /help to see what I can do.');
    return;
  }
  const { command, arg } = parsed;

  if (command === 'help') {
    await reply(HELP);
    return;
  }

  if (command === 'start') {
    await start(deps, reply, chatId, message.from, arg, connect);
    return;
  }

  const chat = await deps.userForChat(chatId);
  if (!chat) {
    await reply(`This chat is not connected to a DegenGuard account yet. ${connect}`);
    return;
  }
  const { userId } = chat;

  switch (command) {
    case 'stop':
      await deps.setStatus(chatId, 'PAUSED');
      await reply(
        'Telegram alerts are paused. Your alerts on the web keep working. Send /start to turn them back on.',
      );
      return;
    case 'settings':
      await reply(`Change your alert settings here: ${deps.appUrl}/settings`);
      return;
    case 'alerts': {
      const events = await deps.openEvents(userId, 5);
      if (events.length === 0) {
        await reply('You have no open alerts. New ones show up here and on the web.');
        return;
      }
      const lines = events.map(
        (event) =>
          `${MARKERS[event.severity]} ${event.isSimulated ? '[SIMULATION] ' : ''}${event.title}`,
      );
      await reply([...lines, '', `${deps.appUrl}/alerts`].join('\n'));
      return;
    }
    case 'watch':
    case 'analyze':
      await mintCommand(deps, reply, command, userId, arg);
      return;
    default:
      await reply('I did not know that command. Send /help to see what I can do.');
  }
}

type Reply = (text: string) => Promise<void>;

async function start(
  deps: BotDeps,
  reply: Reply,
  chatId: number,
  from: { id: number; username?: string | undefined } | undefined,
  token: string,
  connect: string,
): Promise<void> {
  const username = from?.username ?? null;
  if (token !== '') {
    const userId = await deps.takeLinkToken(token);
    if (userId === null) {
      await reply(`That link has expired or was already used. ${connect}`);
      return;
    }
    await finishLink(deps, reply, userId, chatId, username);
    return;
  }

  // No token: a returning user, or someone who signed in with Telegram on the web.
  const chat = await deps.userForChat(chatId);
  if (chat) {
    if (chat.status !== 'ACTIVE') await deps.setStatus(chatId, 'ACTIVE');
    await reply('Telegram alerts are on. Send /help to see what I can do.');
    return;
  }
  const known = from ? await deps.userForTelegramId(String(from.id)) : null;
  if (known !== null) {
    await finishLink(deps, reply, known, chatId, username);
    return;
  }
  await reply(
    `Welcome to DegenGuard. To get alerts here, connect this chat to your account. ${connect}`,
  );
}

async function finishLink(
  deps: BotDeps,
  reply: Reply,
  userId: string,
  chatId: number,
  username: string | null,
): Promise<void> {
  const result = await deps.link(userId, chatId, username);
  if (!result.ok) {
    await reply('This Telegram chat is already connected to a different DegenGuard account.');
    return;
  }
  await reply(
    'Connected. I will message you here when a token you watch gets a serious warning. Send /help to see what I can do.',
  );
}

async function mintCommand(
  deps: BotDeps,
  reply: Reply,
  command: 'watch' | 'analyze',
  userId: string,
  mint: string,
): Promise<void> {
  if (!isSolanaAddress(mint)) {
    await reply(`Send the command with a token address, like: /${command} <token address>`);
    return;
  }
  if (command === 'analyze' && !(await deps.allowAnalyze(userId))) {
    await reply('That is a lot of checks. Try again in a minute.');
    return;
  }
  const checking =
    'I have not checked this token yet, so I started now. Send the same command again in about a minute.';

  if (command === 'analyze') {
    const summary = await deps.summary(mint);
    if (!summary) {
      await deps.startAnalysis(mint);
      await reply(checking);
      return;
    }
    await reply(summaryText(summary, mint, deps.appUrl, deps.now()));
    return;
  }

  const result = await deps.watch(userId, mint);
  switch (result.status) {
    case 'unknown_token':
      await deps.startAnalysis(mint);
      await reply(checking);
      return;
    case 'list_full':
      await reply('Your watchlist is full. Remove a token on the web first.');
      return;
    case 'already':
      await reply(`You are already watching ${label(result, mint)}.`);
      return;
    case 'added':
      await reply(
        `Watching ${label(result, mint)}. I will message you here if a serious warning shows up.${
          result.alertCreated
            ? ''
            : ' You have reached your alert limit, so no automatic warning alert was added.'
        }`,
      );
  }
}
