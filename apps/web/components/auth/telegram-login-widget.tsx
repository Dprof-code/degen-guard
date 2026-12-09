'use client';

import { useEffect, useRef, useState } from 'react';

import { ApiError } from '@/lib/api';
import { verifyTelegram } from '@/lib/auth-api';

type Props = { link?: boolean; onDone: (result?: { isNewUser: boolean }) => void };

declare global {
  interface Window {
    onDegenGuardTelegramAuth?: (user: Record<string, unknown>) => void;
  }
}

// The bot's public username; not a secret. Without it the widget cannot work, so it is hidden.
const BOT = process.env['NEXT_PUBLIC_TELEGRAM_BOT_USERNAME'];

export function TelegramLoginWidget({ link = false, onDone }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const target = holder.current;
    if (!BOT || !target) return;
    window.onDegenGuardTelegramAuth = (user) => {
      setProblem(null);
      verifyTelegram(user, link).then(onDone, (error: unknown) => {
        setProblem(
          error instanceof ApiError ? error.message : 'Telegram sign-in failed. Try again.',
        );
      });
    };
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.async = true;
    script.dataset['telegramLogin'] = BOT;
    script.dataset['size'] = 'large';
    script.dataset['requestAccess'] = 'write';
    script.dataset['onauth'] = 'onDegenGuardTelegramAuth(user)';
    target.append(script);
    return () => {
      target.replaceChildren();
      delete window.onDegenGuardTelegramAuth;
    };
  }, [link, onDone]);

  if (!BOT) return null;
  return (
    <div className="space-y-3">
      <p>Telegram tells us your name and ID only. Nothing is posted for you.</p>
      <div ref={holder} />
      {problem && (
        <p role="alert" className="text-critical-fg font-semibold">
          {problem}
        </p>
      )}
    </div>
  );
}

export const telegramConfigured = BOT !== undefined && BOT !== '';
