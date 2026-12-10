import type { Metadata } from 'next';

import { FeedView } from '@/components/discover/feed-view';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Discover tokens' };

export default function DiscoverPage() {
  return (
    <>
      <PageHeader
        title="Discover tokens"
        description={
          <>
            Solana tokens we found and checked. Each shows three separate scores: how the setup
            looks, how many warning signs there are, and whether you could sell. A strong setup with
            weak safety is labelled as a trade-off, and never shown as a top pick.
          </>
        }
      />
      <div className="">
        <FeedView kind="feed" />
      </div>
    </>
  );
}
