'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

import { NotificationBell } from '@/components/alerts/notification-bell';
import { signOut } from '@/lib/auth-api';
import { ME_KEY, useMe } from './use-me';

export function AccountMenu() {
  const { data: me, isPending } = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const out = useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
      router.replace('/');
      router.refresh();
    },
  });

  // Hold the space while loading so the header does not jump.
  if (isPending) return <span className="h-6 w-16" aria-hidden />;
  if (!me) {
    if (pathname === '/login') return null;
    return (
      <Link
        href={`/login?next=${encodeURIComponent(pathname)}`}
        className="text-accent font-semibold underline"
      >
        Sign in
      </Link>
    );
  }
  return (
    <span className="flex items-center gap-4">
      <Link href="/watchlist" className="text-accent underline">
        Watchlist
      </Link>
      <Link href="/positions" className="text-accent underline">
        Positions
      </Link>
      <Link href="/wallet" className="text-accent underline">
        Wallet
      </Link>
      {me.user.role === 'admin' && (
        <>
          <Link href="/admin/status" className="text-accent underline">
            Status
          </Link>
          <Link href="/admin/replay" className="text-accent underline">
            Replay
          </Link>
        </>
      )}
      <NotificationBell />
      <Link href="/settings" className="text-accent underline">
        Settings
      </Link>
      <button
        type="button"
        disabled={out.isPending}
        onClick={() => {
          out.mutate();
        }}
        className="text-accent underline"
      >
        Sign out
      </button>
    </span>
  );
}
