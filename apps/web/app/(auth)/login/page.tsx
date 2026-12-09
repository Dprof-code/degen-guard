import type { Metadata } from 'next';

import { SignInForm } from '@/components/auth/sign-in-form';
import { Panel } from '@/components/ui/panel';
import { safeNextPath } from '@/lib/next-path';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  return (
    <div className="grid min-h-[calc(100dvh-16rem)] place-items-center py-8">
      <Panel aria-labelledby="login-title" className="w-full max-w-md p-6 sm:p-8">
        <h1 id="login-title" className="font-display text-2xl font-bold sm:text-3xl">
          Sign in or create an account
        </h1>
        <p className="text-muted mt-2">
          Enter your email and we send you a code. No password. You can check any token without an
          account.
        </p>
        <div className="mt-6">
          <SignInForm next={safeNextPath(Array.isArray(next) ? next[0] : next)} />
        </div>
      </Panel>
    </div>
  );
}
