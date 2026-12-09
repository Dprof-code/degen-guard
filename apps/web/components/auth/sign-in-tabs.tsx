'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Tabs } from 'radix-ui';

import { EmailCodeForm } from './email-code-form';
import { telegramConfigured, TelegramLoginWidget } from './telegram-login-widget';
import { ME_KEY } from './use-me';
import { WalletSignInButton } from './wallet-sign-in-button';

const TAB =
  'min-h-11 border-b-2 border-transparent px-3 font-semibold data-[state=active]:border-accent data-[state=active]:text-accent';

export function SignInTabs({ next }: { next: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  function done(result?: { isNewUser: boolean }) {
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
    // A first sign-in goes through setup, unless they were sent here for a particular page.
    router.replace(result?.isNewUser === true && next === '/' ? '/onboarding' : next);
    router.refresh();
  }

  return (
    <Tabs.Root defaultValue="email">
      <Tabs.List aria-label="Sign-in method" className="border-line flex border-b">
        <Tabs.Trigger value="email" className={TAB}>
          Email
        </Tabs.Trigger>
        <Tabs.Trigger value="wallet" className={TAB}>
          Wallet
        </Tabs.Trigger>
        {telegramConfigured && (
          <Tabs.Trigger value="telegram" className={TAB}>
            Telegram
          </Tabs.Trigger>
        )}
      </Tabs.List>
      <Tabs.Content value="email" className="pt-4">
        <EmailCodeForm onDone={done} />
      </Tabs.Content>
      <Tabs.Content value="wallet" className="pt-4">
        <WalletSignInButton onDone={done} />
      </Tabs.Content>
      {telegramConfigured && (
        <Tabs.Content value="telegram" className="pt-4">
          <TelegramLoginWidget onDone={done} />
        </Tabs.Content>
      )}
    </Tabs.Root>
  );
}
