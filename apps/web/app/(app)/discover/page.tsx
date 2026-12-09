import type { Metadata } from 'next';

import { FeedView } from '@/components/discover/feed-view';

export const metadata: Metadata = { title: 'Discover tokens' };

export default function DiscoverPage() {
  return (
    <div className="py-6">
      <h1 className="font-display text-3xl font-bold">Discover tokens</h1>
      <p className="text-muted mt-2">
        Solana tokens we found and checked. Each shows three separate scores: how the setup looks,
        how many warning signs there are, and whether you could sell. A strong setup with weak
        safety is labelled as a trade-off, and never shown as a top pick.
      </p>
      <FeedView kind="feed" />
    </div>
  );
}
