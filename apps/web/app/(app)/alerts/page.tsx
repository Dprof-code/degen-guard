import type { Metadata } from 'next';

import { AlertsView } from '@/components/alerts/alerts-view';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Alerts' };

export default function AlertsPage() {
  return (
    <>
      <PageHeader
        title="Alerts"
        description={
          <>
            What happened on the tokens you watch. We check for new alerts every 15 seconds while
            this page is open, and the data behind them is a few minutes old.
          </>
        }
      />
      <div className="max-w-2xl">
        <AlertsView />
      </div>
    </>
  );
}
