'use client';

import type { ReactNode } from 'react';

import { useMe } from '@/components/auth/use-me';

export function AdminOnly({ children }: { children: ReactNode }) {
  const { data: me, isPending } = useMe();
  if (isPending) return <p className="text-muted mt-6">Loading…</p>;
  if (me?.user.role !== 'admin') return <p className="mt-6">Only admins can see this page.</p>;
  return children;
}
