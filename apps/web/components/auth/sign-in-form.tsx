'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';

import { EmailCodeForm } from './email-code-form';
import { ME_KEY } from './use-me';

/** Email sign-in with a one-time code. Wallet sign-in is the pill in the header. */
export function SignInForm({ next }: { next: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  function done(result?: { isNewUser: boolean }) {
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
    // A first sign-in goes through setup, unless they were sent here for a particular page.
    router.replace(result?.isNewUser === true && next === '/' ? '/onboarding' : next);
    router.refresh();
  }

  return <EmailCodeForm wide onDone={done} />;
}
