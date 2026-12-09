import type { Metadata } from 'next';

import { AlertsView } from '@/components/alerts/alerts-view';

export const metadata: Metadata = { title: 'Alerts' };

export default function AlertsPage() {
  return (
    <div className="max-w-2xl py-6">
      <h1 className="font-display text-3xl font-bold">Alerts</h1>
      <p className="text-muted mt-1">
        What happened on the tokens you watch. We check for new alerts every 15 seconds while this
        page is open, and the data behind them is a few minutes old.
      </p>
      <AlertsView />
    </div>
  );
}
