'use client';

import type { MeResponse } from '@degenguard/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { getMe } from '@/lib/auth-api';
import { disconnectTelegram, startTelegramLink } from '@/lib/telegram-api';
import { ME_KEY } from './use-me';

/** How often the page checks whether the bot link was used, while it waits. */
const LINK_POLL_MS = 3_000;

const STATE_COPY: Record<string, string> = {
  ACTIVE: 'On. Warnings about tokens you watch will arrive in Telegram.',
  PAUSED: 'Paused. You sent /stop. Send /start to the bot to turn it back on.',
  BLOCKED:
    'Off. Telegram says the bot was blocked or the chat deleted. Open the bot and send /start to turn it back on.',
};

type TelegramLink = { deepLink: string; expiresAt: string };

/**
 * Keeps the link on screen and also opens it. If the browser blocks the new tab, the visible
 * "Open Telegram" link still works.
 */
export function showAndOpenLink(
  link: TelegramLink,
  show: (link: TelegramLink) => void,
  open: (url: string, target: string, features: string) => unknown,
): void {
  show(link);
  open(link.deepLink, '_blank', 'noopener,noreferrer');
}

export function TelegramAlertsPanel({ telegram }: { telegram: MeResponse['telegram'] }) {
  const queryClient = useQueryClient();
  const [link, setLink] = useState<TelegramLink | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ME_KEY });

  // While a link is open, ask the account every few seconds whether the bot has used it.
  useQuery({
    queryKey: ME_KEY,
    queryFn: getMe,
    enabled: link !== null && !telegram.linked,
    refetchInterval: LINK_POLL_MS,
  });

  const start = useMutation({
    mutationFn: startTelegramLink,
    onSuccess: (created) => {
      showAndOpenLink(created, setLink, (url, target, features) =>
        window.open(url, target, features),
      );
    },
  });
  const disconnect = useMutation({
    mutationFn: disconnectTelegram,
    onSuccess: async () => {
      setLink(null);
      await refresh();
    },
  });

  const failure = start.error ?? disconnect.error;
  const notSetUp = failure instanceof ApiError && failure.code === 'ERR_PROVIDER_UNAVAILABLE';

  return (
    <section aria-labelledby="telegram-title" className="space-y-4">
      <div>
        <h2 id="telegram-title" className="font-display text-xl font-bold">
          Telegram alerts
        </h2>
        <p className="text-muted max-w-prose">
          Get warnings in Telegram as well as on the web. The bot only sends messages. It never
          trades or asks for keys.
        </p>
      </div>

      {telegram.linked ? (
        <div className="cell border-line bg-surface/70 hover:border-line-strong rounded-xl border transition-colors duration-300 space-y-3 p-4">
          <p>
            <span className="font-semibold">
              Connected{telegram.username ? ` as @${telegram.username}` : ''}.
            </span>{' '}
            {STATE_COPY[telegram.status ?? 'ACTIVE']}
          </p>
          <Button
            variant="quiet"
            disabled={disconnect.isPending}
            onClick={() => {
              disconnect.mutate();
            }}
          >
            {disconnect.isPending ? 'Disconnecting…' : 'Disconnect Telegram'}
          </Button>
        </div>
      ) : (
        <div className="cell border-line bg-surface/70 hover:border-line-strong rounded-xl border transition-colors duration-300 space-y-3 p-4">
          {link ? (
            <>
              <p>
                <a
                  href={link.deepLink}
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent font-semibold underline"
                >
                  Open Telegram and press Start
                </a>
              </p>
              <p role="status" className="text-muted text-sm">
                Waiting for you to press Start. This link works once and for 10 minutes.
              </p>
            </>
          ) : (
            <Button
              disabled={start.isPending}
              onClick={() => {
                start.mutate();
              }}
            >
              {start.isPending ? 'Preparing…' : 'Connect Telegram'}
            </Button>
          )}
        </div>
      )}

      {failure && (
        <p role="alert" className="text-critical-fg font-semibold">
          {notSetUp
            ? 'Telegram is not set up on this server yet.'
            : 'That did not work. Try again.'}
        </p>
      )}
    </section>
  );
}
