'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import { useMe } from '@/components/auth/use-me';
import { DisclaimerFooter } from '@/components/disclaimer-footer';
import { shortAddress } from '@/lib/format';
import { MobileNav } from './mobile-nav';
import { PublicHeader } from './public-header';
import { Sidebar } from './sidebar';
import { TopBar } from './top-bar';

/**
 * Two shells in one tree. A signed-in person gets the sidebar, utility bar and mobile tab bar;
 * a guest gets the public header. The page content stays in the same place in the tree,
 * so switching shells never remounts it.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { data: me, isPending } = useMe();
  const signedIn = me != null && pathname !== '/login';
  const admin = me?.user.role === 'admin';
  // The landing page draws its own frame edge to edge.
  const landing = !signedIn && pathname === '/';
  const first = me?.identities[0];
  const name =
    me?.user.displayName ??
    (first?.provider === 'wallet' ? shortAddress(first.subject) : first?.subject) ??
    'Account';

  // The sign-in page is a full-screen layout of its own: no header, sidebar or footer.
  if (pathname === '/login') return <>{children}</>;

  return (
    <div className="min-h-dvh lg:flex">
      {signedIn && <Sidebar admin={admin} />}
      <div className="flex min-w-0 flex-1 flex-col">
        {signedIn ? <TopBar name={name} /> : <PublicHeader showActions={!isPending} />}
        <main
          className={
            signedIn
              ? 'mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-28 sm:px-6 lg:pb-10'
              : landing
                ? 'w-full flex-1'
                : 'mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-10 sm:px-6'
          }
        >
          {children}
        </main>
        <DisclaimerFooter signedIn={signedIn} />
      </div>
      {signedIn && <MobileNav admin={admin} />}
    </div>
  );
}
