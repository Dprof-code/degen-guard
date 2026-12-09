import type { Metadata } from 'next';

import { SignInTabs } from '@/components/auth/sign-in-tabs';
import { safeNextPath } from '@/lib/next-path';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  return (
    <section className="max-w-md py-6" aria-labelledby="login-title">
      <h1 id="login-title" className="font-display text-3xl font-bold">
        Sign in
      </h1>
      <p className="text-muted mt-2">
        Sign in to watch tokens and get alerts. You can check any token without an account.
      </p>
      <div className="mt-6">
        <SignInTabs next={safeNextPath(Array.isArray(next) ? next[0] : next)} />
      </div>
    </section>
  );
}
