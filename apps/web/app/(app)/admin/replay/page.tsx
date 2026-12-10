import type { Metadata } from 'next';

import { ReplayConsole } from '@/components/admin/replay-console';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Replay console' };

export default function ReplayPage() {
  return (
    <>
      <PageHeader
        title="Replay console"
        description={
          <>
            Play a recorded token back as a labelled simulation. Everything it makes is marked as
            simulated, and the alerts go to the person you pick.
          </>
        }
      />
      <div className="max-w-3xl">
        <ReplayConsole />
      </div>
    </>
  );
}
