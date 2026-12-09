import type { Metadata } from 'next';

import { WatchlistView } from '@/components/watch/watchlist-view';

export const metadata: Metadata = { title: 'Watchlist' };

export default function WatchlistPage() {
  return (
    <div className="max-w-2xl py-6">
      <h1 className="font-display text-3xl font-bold">Watchlist</h1>
      <p className="text-muted mt-1">
        Tokens you are keeping an eye on. Scores are from the last check, not live.
      </p>
      <WatchlistView />
    </div>
  );
}
