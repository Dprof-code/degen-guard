import type { Metadata } from 'next';

import { OnboardingView } from '@/components/onboarding/onboarding-view';

export const metadata: Metadata = { title: 'Get started' };

export default function OnboardingPage() {
  return (
    <div className="max-w-2xl py-6">
      <h1 className="font-display text-3xl font-bold">Get started</h1>
      <p className="text-muted mt-1">
        Three short steps. DegenGuard only watches and warns. It never trades for you or asks for
        keys.
      </p>
      <OnboardingView />
    </div>
  );
}
