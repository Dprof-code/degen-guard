import type { Metadata } from 'next';

import { FeedView } from '@/components/discover/feed-view';

export const metadata: Metadata = { title: 'Token screener' };

export default function ScreenerPage() {
  return (
    <div className="py-6">
      <h1 className="font-display text-3xl font-bold">Token screener</h1>
      <p className="text-muted mt-2">
        The same checked tokens as Discover, with more filters: pool age, liquidity stability,
        volume trend and launchpad status. A filter on a figure we do not have leaves that token
        out.
      </p>
      <FeedView kind="screener" />
    </div>
  );
}
