import { describe, expect, it, vi } from 'vitest';

import { createTelegramClient, TelegramApiError } from './client.js';

const TOKEN = '123456:SECRET-TOKEN-VALUE';

const answer = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('telegram client', () => {
  it('sends a message as plain text to the right method', async () => {
    const fetchMock = vi.fn(() => answer({ ok: true, result: {} }));
    const client = createTelegramClient({
      token: TOKEN,
      fetch: fetchMock,
    });
    await client.sendMessage(7_000_000_001n, 'hello');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(JSON.parse(init.body as string)).toEqual({
      chat_id: '7000000001',
      text: 'hello',
      disable_web_page_preview: true,
    });
  });

  it('reads updates and moves past ones it cannot read', async () => {
    const good = {
      update_id: 10,
      message: { message_id: 1, text: 'hi', chat: { id: 1, type: 'private' } },
    };
    const client = createTelegramClient({
      token: TOKEN,
      fetch: () =>
        answer({
          ok: true,
          result: [good, { update_id: 11, weird: true }, { nope: 1 }],
        }),
    });
    const { updates, lastId } = await client.getUpdates(0, 25);
    expect(updates).toHaveLength(2);
    expect(lastId).toBe(11);
  });

  it('turns an error answer into an error with the retry wait, and never shows the token', async () => {
    const client = createTelegramClient({
      token: TOKEN,
      fetch: () =>
        answer(
          {
            ok: false,
            error_code: 429,
            description: 'Too Many Requests',
            parameters: { retry_after: 7 },
          },
          429,
        ),
    });
    const error = await client.sendMessage(1, 'x').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TelegramApiError);
    expect((error as TelegramApiError).code).toBe(429);
    expect((error as TelegramApiError).retryAfter).toBe(7);
    expect((error as Error).message).not.toContain('SECRET');
  });

  it('reports a network failure without the address, which holds the token', async () => {
    const client = createTelegramClient({
      token: TOKEN,
      fetch: () => Promise.reject(new Error(`connect failed for /bot${TOKEN}/sendMessage`)),
    });
    const error = await client.sendMessage(1, 'x').catch((e: unknown) => e);
    expect((error as TelegramApiError).code).toBe(0);
    expect((error as Error).message).not.toContain('SECRET');
  });

  it('reports a blocked user as a 403', async () => {
    const client = createTelegramClient({
      token: TOKEN,
      fetch: () =>
        answer(
          { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' },
          403,
        ),
    });
    const error = await client.sendMessage(1, 'x').catch((e: unknown) => e);
    expect((error as TelegramApiError).code).toBe(403);
  });
});
