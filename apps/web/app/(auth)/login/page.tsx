import type { Metadata } from 'next';
import Link from 'next/link';

import { SignInForm, TelegramSignIn } from '@/components/auth/sign-in-form';
import { Brand } from '@/components/shell/brand';
import { ConnectWalletPill } from '@/components/shell/connect-wallet-pill';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import { safeNextPath } from '@/lib/next-path';

export const metadata: Metadata = { title: 'Sign in' };

const HEADLINE = 'Understand the risk before you enter.';
const SUPPORT =
  'Three separate scores for any Solana token: Entry, Safety and Exitability, with the evidence behind each and how old the data is.';

const LEGAL = [
  { href: '/legal/privacy', label: 'Privacy' },
  { href: '/legal/terms', label: 'Terms' },
  { href: '/legal/disclaimer', label: 'Disclaimer' },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[1.05fr_1fr] lg:p-4">
      {/* Wide screens: the art panel. Narrow screens: a short banner with the same message. */}
      <aside className="auth-art hidden flex-col justify-between overflow-hidden rounded-3xl p-10 text-white lg:flex">
        <Brand />
        <div>
          <h2 className="font-display max-w-lg text-5xl leading-tight font-bold">{HEADLINE}</h2>
          <p className="mt-4 max-w-lg text-lg text-white/90">{SUPPORT}</p>
        </div>
      </aside>
      <div className="auth-art m-3 rounded-2xl p-5 text-white lg:hidden">
        <h2 className="font-display text-2xl leading-tight font-bold">{HEADLINE}</h2>
      </div>

      <div className="relative flex flex-col items-center px-5 pt-6 pb-8 sm:px-10">
        <div className="absolute top-4 right-4 sm:right-8">
          <ThemeToggle />
        </div>
        <div className="mt-2 text-lg lg:hidden">
          <Brand />
        </div>

        <main className="my-auto w-full max-w-md py-10">
          <h1 className="font-display text-3xl font-bold">Sign in or create an account</h1>
          <p className="text-muted mt-2">
            Enter your email and we send you a code. No password. You can check any token without an
            account.
          </p>
          <div className="mt-8">
            <SignInForm next={safeNextPath(Array.isArray(next) ? next[0] : next)} />
          </div>
          <div className="text-muted my-6 flex items-center gap-4 text-sm" role="separator">
            <span className="bg-line h-px flex-1" />
            or
            <span className="bg-line h-px flex-1" />
          </div>
          <ConnectWalletPill variant="form" />
          <TelegramSignIn next={safeNextPath(Array.isArray(next) ? next[0] : next)} />
          <p className="text-muted mt-3 text-center text-sm">
            A wallet only signs a message. No transaction, no fees.
          </p>
        </main>

        <nav aria-label="Legal" className="text-muted flex gap-5 text-sm">
          {LEGAL.map((link) => (
            <Link key={link.href} href={link.href} className="hover:text-ink underline">
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
