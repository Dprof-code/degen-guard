import type { Metadata } from 'next';

import { PositionsView } from '@/components/positions/positions-view';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Positions' };

export default function PositionsPage() {
  return (
    <>
      <PageHeader
        title="Positions"
        description={
          <>
            What you hold, kept under closer watch. Values use the last price we have, not a live
            one.
          </>
        }
      />
      <div className="max-w-2xl">
        <PositionsView />
      </div>
    </>
  );
}
