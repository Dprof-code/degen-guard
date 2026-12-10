import type { Metadata } from 'next';

import { OnboardingView } from '@/components/onboarding/onboarding-view';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Get started' };

export default function OnboardingPage() {
  return (
    <>
      <PageHeader
        title="Get started"
        description={
          <>
            Three short steps. DegenGuard only watches and warns. It never trades for you or asks
            for keys.
          </>
        }
      />
      <div className="max-w-2xl">
        <OnboardingView />
      </div>
    </>
  );
}
