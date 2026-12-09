'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';

import { EmailCodeForm } from './email-code-form';
import { telegramConfigured, TelegramLoginWidget } from './telegram-login-widget';
import { ME_KEY } from './use-me';

/** What happens after any sign-in: refresh who is signed in, then go where they were headed. */
function useSignedIn(next: string) {
  const router = useRouter();
  const queryClient = useQueryClient();
  return useCallback(
    (result?: { isNewUser: boolean }) => {
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
      // A first sign-in goes through setup, unless they were sent here for a particular page.
      router.replace(result?.isNewUser === true && next === '/' ? '/onboarding' : next);
      router.refresh();
    },
    [next, queryClient, router],
  );
}

/** Email sign-in with a one-time code. Wallet sign-in is the Connect wallet button. */
export function SignInForm({ next }: { next: string }) {
  return <EmailCodeForm wide onDone={useSignedIn(next)} />;
}

/** Telegram's own login button. Shown only when the bot is configured for this site. */
export function TelegramSignIn({ next }: { next: string }) {
  const done = useSignedIn(next);
  if (!telegramConfigured) return null;
  return (
    <div className="text-muted mt-4 text-center text-sm [&>div]:flex [&>div]:flex-col [&>div]:items-center">
      <TelegramLoginWidget onDone={done} />
    </div>
  );
}
