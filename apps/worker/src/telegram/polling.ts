// Long polling for local development (TELEGRAM_MODE=polling): no public address needed.
import type { TelegramUpdate } from '@degenguard/validation';

import { TelegramApiError, type TelegramClient } from './client.js';

export type PollingDeps = {
  client: TelegramClient;
  handle: (update: TelegramUpdate) => Promise<void>;
  /** The id after the last update handled, kept across restarts. */
  loadOffset: () => Promise<number>;
  saveOffset: (offset: number) => Promise<void>;
  log: (message: string, fields?: Record<string, unknown>) => void;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Seconds Telegram holds a request open waiting for a message. */
  waitSeconds?: number;
};

const defaultSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

const MIN_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 30_000;

/** Runs until the signal aborts. One update at a time, so replies keep their order. */
export async function runPolling(deps: PollingDeps, signal: AbortSignal): Promise<void> {
  const sleep = deps.sleep ?? defaultSleep;
  let backoff = MIN_BACKOFF_MS;
  let offset = await deps.loadOffset();

  // Updates are either pushed to a webhook or pulled; with a webhook set, pulling fails.
  try {
    await deps.client.deleteWebhook();
  } catch (error) {
    deps.log('telegram could not clear the webhook', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
  }

  const stopped = () => signal.aborted;
  while (!stopped()) {
    try {
      const { updates, lastId } = await deps.client.getUpdates(
        offset,
        deps.waitSeconds ?? 25,
        signal,
      );
      backoff = MIN_BACKOFF_MS;
      for (const update of updates) {
        try {
          await deps.handle(update);
        } catch (error) {
          // One bad update must not stop the others, or be fetched forever.
          deps.log('telegram update failed', {
            updateId: update.update_id,
            reason: error instanceof Error ? error.message : 'unknown',
          });
        }
      }
      if (lastId !== null) {
        offset = lastId + 1;
        await deps.saveOffset(offset);
      }
    } catch (error) {
      if (stopped()) return;
      const wait =
        error instanceof TelegramApiError && error.retryAfter !== undefined
          ? error.retryAfter * 1_000
          : backoff;
      deps.log('telegram polling failed', {
        reason: error instanceof Error ? error.message : 'unknown',
        retryInMs: wait,
      });
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
      await sleep(wait, signal);
    }
  }
}
