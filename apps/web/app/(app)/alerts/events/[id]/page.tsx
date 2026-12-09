import type { Metadata } from 'next';

import { EventDetail } from '@/components/alerts/event-detail';

export const metadata: Metadata = { title: 'Alert' };

export default async function AlertEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="max-w-2xl py-6">
      <h1 className="font-display text-3xl font-bold">Alert details</h1>
      <EventDetail id={id} />
    </div>
  );
}
