import type { Metadata } from 'next';

import { WatchlistView } from '@/components/watch/watchlist-view';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Watchlist' };

export default function WatchlistPage() {
  return (
    <>
      <PageHeader
        title="Watchlist"
        description={
          <>Tokens you are keeping an eye on. Scores are from the last check, not live.</>
        }
      />
      <div className="max-w-2xl">
        <WatchlistView />
      </div>
    </>
  );
}
