// A small Telegram Bot API client. The bot token is part of every address, so errors and logs
// here never include the address, only the method name and what Telegram said.
import {
  telegramEnvelopeSchema,
  telegramUpdateSchema,
  type TelegramUpdate,
} from '@degenguard/validation';

export class TelegramApiError extends Error {
  constructor(
    readonly method: string,
    /** Telegram's error code (an HTTP status), or 0 when we could not reach Telegram. */
    readonly code: number,
    description: string,
    /** Seconds Telegram asks us to wait (code 429). */
    readonly retryAfter?: number,
  ) {
    super(`telegram ${method} failed (${String(code)}): ${description}`);
    this.name = 'TelegramApiError';
  }
}

export type TelegramClient = {
  /** Updates after `offset`, plus the highest update id seen so the caller can move past it. */
  getUpdates: (
    offset: number,
    timeoutSeconds: number,
    signal?: AbortSignal,
  ) => Promise<{ updates: TelegramUpdate[]; lastId: number | null }>;
  /** Plain text, or HTML (already escaped) for alert messages. */
  sendMessage: (
    chatId: number | bigint,
    text: string,
    options?: { html?: boolean },
  ) => Promise<void>;
  /** Long polling and a webhook cannot both be on; polling mode turns the webhook off. */
  deleteWebhook: () => Promise<void>;
};

export function createTelegramClient(options: {
  token: string;
  fetch?: typeof fetch;
  baseUrl?: string;
}): TelegramClient {
  const doFetch = options.fetch ?? fetch;
  const base = `${options.baseUrl ?? 'https://api.telegram.org'}/bot${options.token}`;

  async function call(method: string, body: object, signal?: AbortSignal): Promise<unknown> {
    let response: Response;
    try {
      response = await doFetch(`${base}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      // An abort is the caller stopping, not a failure of Telegram.
      if (error instanceof Error && error.name === 'AbortError') throw error;
      throw new TelegramApiError(method, 0, 'could not reach Telegram');
    }
    const parsed = telegramEnvelopeSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) {
      throw new TelegramApiError(method, response.status, 'unreadable answer');
    }
    if (!parsed.data.ok) {
      throw new TelegramApiError(
        method,
        parsed.data.error_code ?? response.status,
        parsed.data.description ?? 'no description',
        parsed.data.parameters?.retry_after,
      );
    }
    return parsed.data.result;
  }

  return {
    async getUpdates(offset, timeoutSeconds, signal) {
      const result = await call(
        'getUpdates',
        { offset, timeout: timeoutSeconds, allowed_updates: ['message'] },
        signal,
      );
      const raw = Array.isArray(result) ? (result as unknown[]) : [];
      let lastId: number | null = null;
      const updates: TelegramUpdate[] = [];
      for (const item of raw) {
        const parsed = telegramUpdateSchema.safeParse(item);
        // An update we cannot read is skipped, but still moved past.
        if (parsed.success) {
          updates.push(parsed.data);
          lastId = Math.max(lastId ?? 0, parsed.data.update_id);
        } else if (
          typeof item === 'object' &&
          item !== null &&
          'update_id' in item &&
          typeof item.update_id === 'number'
        ) {
          lastId = Math.max(lastId ?? 0, item.update_id);
        }
      }
      return { updates, lastId };
    },
    async sendMessage(chatId, text, sendOptions) {
      await call('sendMessage', {
        chat_id: String(chatId),
        text,
        disable_web_page_preview: true,
        ...(sendOptions?.html ? { parse_mode: 'HTML' } : {}),
      });
    },
    async deleteWebhook() {
      await call('deleteWebhook', { drop_pending_updates: false });
    },
  };
}
