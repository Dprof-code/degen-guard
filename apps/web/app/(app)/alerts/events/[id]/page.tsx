import type { Metadata } from 'next';

import { EventDetail } from '@/components/alerts/event-detail';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Alert' };

export default async function AlertEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <>
      <PageHeader title="Alert details" />
      <div className="max-w-2xl">
        <EventDetail id={id} />
      </div>
    </>
  );
}
