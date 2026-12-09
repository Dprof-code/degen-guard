import type { Metadata } from 'next';

import { PositionsView } from '@/components/positions/positions-view';

export const metadata: Metadata = { title: 'Positions' };

export default function PositionsPage() {
  return (
    <div className="max-w-2xl py-6">
      <h1 className="font-display text-3xl font-bold">Positions</h1>
      <p className="text-muted mt-1">
        What you hold, kept under closer watch. Values use the last price we have, not a live one.
      </p>
      <PositionsView />
    </div>
  );
}
