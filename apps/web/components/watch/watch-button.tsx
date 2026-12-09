'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';

import { useMe } from '@/components/auth/use-me';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { getWatchlists, unwatchToken, watchToken } from '@/lib/watch-api';

export const WATCHLISTS_KEY = ['watchlists'] as const;

/** Watch or stop watching a token. Guests are sent to sign in and come back here. */
export function WatchButton({ mint }: { mint: string }) {
  const { data: me, isPending: loadingMe } = useMe();
  const queryClient = useQueryClient();
  const lists = useQuery({
    queryKey: WATCHLISTS_KEY,
    queryFn: getWatchlists,
    enabled: !!me,
  });

  const change = useMutation({
    mutationFn: async (watching: boolean) => {
      const all = lists.data ?? [];
      if (watching) {
        // Off from every list that holds it.
        await Promise.all(
          all
            .filter((list) => list.tokens.some((t) => t.mint === mint))
            .map((list) => unwatchToken(list.id, mint)),
        );
        return;
      }
      const first = all[0];
      if (first) await watchToken(first.id, mint);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: WATCHLISTS_KEY }),
  });

  if (loadingMe) return <div className="mt-4 h-11" aria-hidden />;
  if (!me) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(`/t/${mint}`)}`}
        className="border-line bg-surface hover:border-accent mt-4 inline-flex min-h-11 items-center rounded-lg border px-4 font-semibold"
      >
        Sign in to watch this token
      </Link>
    );
  }

  const watching = lists.data?.some((list) => list.tokens.some((t) => t.mint === mint)) ?? false;
  const failed = change.error ?? lists.error;
  return (
    <div className="mt-4">
      <Button
        variant={watching ? 'quiet' : 'primary'}
        aria-pressed={watching}
        disabled={lists.isPending || change.isPending}
        onClick={() => {
          change.mutate(watching);
        }}
      >
        {change.isPending ? 'Saving…' : watching ? 'Watching · Stop watching' : 'Watch this token'}
      </Button>
      {watching && !change.isPending && (
        <p className="text-muted mt-2 text-sm">
          We will flag serious new risks on this token.{' '}
          <Link href="/watchlist" className="text-accent underline">
            Your watchlist
          </Link>
        </p>
      )}
      {failed && (
        <p role="alert" className="text-critical-fg mt-2 font-semibold">
          {failed instanceof ApiError ? failed.message : 'Could not update your watchlist.'}
        </p>
      )}
    </div>
  );
}
