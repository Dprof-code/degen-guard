// Telegram linking calls to /api/v1/* (TDD §6.9).
import { telegramLinkResponseSchema } from '@degenguard/validation';

import { call, send } from './http';

/** A one-time link that opens the bot. It works for ten minutes. */
export const startTelegramLink = () =>
  call('POST', '/api/v1/telegram/link', telegramLinkResponseSchema, {});

export const disconnectTelegram = () => send('DELETE', '/api/v1/telegram/link');
