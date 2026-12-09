import type { Metadata } from 'next';

import { PositionDetailView } from '@/components/positions/position-detail';

export const metadata: Metadata = { title: 'Position' };

export default async function PositionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="max-w-2xl">
      <PositionDetailView id={id} />
    </div>
  );
}
