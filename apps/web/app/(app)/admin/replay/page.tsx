import type { Metadata } from 'next';

import { ReplayConsole } from '@/components/admin/replay-console';

export const metadata: Metadata = { title: 'Replay console' };

export default function ReplayPage() {
  return (
    <div className="max-w-3xl py-6">
      <h1 className="font-display text-3xl font-bold">Replay console</h1>
      <p className="text-muted mt-2">
        Play a recorded token back as a labelled simulation. Everything it makes is marked as
        simulated, and the alerts go to the person you pick.
      </p>
      <ReplayConsole />
    </div>
  );
}
