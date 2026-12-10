import type { Metadata } from 'next';

import { FeedView } from '@/components/discover/feed-view';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Token screener' };

export default function ScreenerPage() {
  return (
    <>
      <PageHeader
        title="Token screener"
        description={
          <>
            The same checked tokens as Discover, with more filters: pool age, liquidity stability,
            volume trend and launchpad status. A filter on a figure we do not have leaves that token
            out.
          </>
        }
      />
      <div className="">
        <FeedView kind="screener" />
      </div>
    </>
  );
}
