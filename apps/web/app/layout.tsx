import '@fontsource-variable/atkinson-hyperlegible-next';
import '@fontsource-variable/bricolage-grotesque';
import './globals.css';

import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { AccountMenu } from '@/components/auth/account-menu';
import { DisclaimerFooter } from '@/components/disclaimer-footer';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: 'DegenGuard', template: '%s · DegenGuard' },
  description:
    'Check a Solana token: how the setup looks, what warning signs there are and whether you could sell.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <Providers>
          <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4">
            <header className="flex items-center justify-between py-4">
              <Link href="/" className="font-display text-xl font-bold">
                DegenGuard
              </Link>
              <nav className="flex items-center gap-4" aria-label="Main">
                <Link href="/discover" className="text-accent underline">
                  Discover
                </Link>
                <Link href="/screener" className="text-accent underline">
                  Screener
                </Link>
                <Link href="/glossary" className="text-accent underline">
                  Glossary
                </Link>
                <AccountMenu />
              </nav>
            </header>
            <main className="flex-1">{children}</main>
            <DisclaimerFooter />
          </div>
        </Providers>
      </body>
    </html>
  );
}
