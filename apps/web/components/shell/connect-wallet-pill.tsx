'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { useState } from 'react';

import { useMe } from '@/components/auth/use-me';
import { WalletSignInButton } from '@/components/auth/wallet-sign-in-button';
import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/cn';
import { shortAddress } from '@/lib/format';
import { safeNextPath } from '@/lib/next-path';

const PILL =
  'border-accent/60 text-ink hover:bg-raised inline-flex h-10 items-center gap-2 rounded-full border px-3 text-sm font-semibold transition-colors sm:px-4';

/**
 * Header pill. For a guest it signs in with a wallet; for someone signed in without a wallet it
 * links one; once a wallet is linked it shows the address and opens the wallet page.
 * A wallet is only ever asked to sign a message.
 */
export function ConnectWalletPill({
  className,
  variant = 'pill',
}: {
  className?: string;
  /** "form" is a full-width button for the sign-in page. */
  variant?: 'pill' | 'form';
}) {
  const { data: me } = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const form = variant === 'form';
  const style = cn(PILL, form && 'h-12 w-full justify-center text-base', className);
  const linked = me?.identities.find((identity) => identity.provider === 'wallet');
  if (linked) {
    return (
      <Link
        href="/wallet"
        aria-label={`Wallet ${shortAddress(linked.subject)}, open wallet page`}
        className={style}
      >
        <span aria-hidden className="bg-good-fg size-2 rounded-full" />
        <span className="font-mono">{shortAddress(linked.subject)}</span>
      </Link>
    );
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger aria-label="Connect wallet" className={style}>
        <Icon name="wallet" className="text-lg" />
        <span className={form ? undefined : 'hidden sm:inline'}>Connect wallet</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content
          aria-describedby="connect-wallet-note"
          className="border-line-strong bg-surface fixed top-1/2 left-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-(--radius-panel) border p-5 shadow-2xl"
        >
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="font-display text-xl font-bold">
              {me ? 'Link a wallet' : 'Connect a wallet'}
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close"
              className="text-muted hover:bg-raised grid size-9 place-items-center rounded-lg"
            >
              <Icon name="close" />
            </Dialog.Close>
          </div>
          <p id="connect-wallet-note" className="text-muted mt-1 text-sm">
            {me
              ? 'Prove a wallet is yours to see its tokens.'
              : 'Connecting signs you in. A wallet is optional: email and Telegram work too.'}
          </p>
          <div className="mt-4">
            <WalletSignInButton
              link={me != null}
              onDone={(result) => {
                void queryClient.invalidateQueries({ queryKey: ['me'] });
                void queryClient.invalidateQueries({ queryKey: ['holdings'] });
                setOpen(false);
                // On the sign-in page, go where the visitor was headed. Elsewhere, stay put.
                if (pathname === '/login') {
                  const next = safeNextPath(
                    new URLSearchParams(window.location.search).get('next') ?? undefined,
                  );
                  router.replace(result?.isNewUser === true && next === '/' ? '/onboarding' : next);
                } else if (result?.isNewUser === true) {
                  router.push('/onboarding');
                }
                router.refresh();
              }}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
