'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type SyntheticEvent } from 'react';

import { AsOf } from '@/components/as-of';
import { SimulationBanner } from '@/components/simulation-banner';
import { Button } from '@/components/ui/button';
import { ScoreMeter } from '@/components/score-meter';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import {
  createWatchlist,
  deleteWatchlist,
  getWatchlists,
  renameWatchlist,
  unwatchToken,
  type Watchlist,
} from '@/lib/watch-api';
import { WATCHLISTS_KEY } from './watch-button';

const dash = '—';
const show = (value: number | null) => (value === null ? dash : String(value));

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: WATCHLISTS_KEY });
}

function problemText(error: unknown) {
  return error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
}

function ListHeader({ list }: { list: Watchlist }) {
  const refresh = useRefresh();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(list.name);
  const [confirming, setConfirming] = useState(false);
  const rename = useMutation({
    mutationFn: () => renameWatchlist(list.id, name),
    onSuccess: async () => {
      setEditing(false);
      await refresh();
    },
  });
  const remove = useMutation({ mutationFn: () => deleteWatchlist(list.id), onSuccess: refresh });

  const save = (event: SyntheticEvent) => {
    event.preventDefault();
    rename.mutate();
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {editing ? (
        <form onSubmit={save} className="flex gap-2">
          <Input
            aria-label="Watchlist name"
            value={name}
            maxLength={40}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
          <Button type="submit" disabled={rename.isPending || name.trim() === ''}>
            Save
          </Button>
          <Button
            variant="quiet"
            onClick={() => {
              setEditing(false);
              setName(list.name);
            }}
          >
            Cancel
          </Button>
        </form>
      ) : (
        <h2 className="font-display text-xl font-bold break-words">{list.name}</h2>
      )}
      {!editing && (
        <div className="flex gap-2">
          <Button
            variant="quiet"
            onClick={() => {
              setEditing(true);
            }}
          >
            Rename
          </Button>
          {confirming ? (
            <>
              <Button
                disabled={remove.isPending}
                onClick={() => {
                  remove.mutate();
                }}
              >
                Delete list and stop watching its tokens
              </Button>
              <Button
                variant="quiet"
                onClick={() => {
                  setConfirming(false);
                }}
              >
                Keep it
              </Button>
            </>
          ) : (
            <Button
              variant="quiet"
              onClick={() => {
                setConfirming(true);
              }}
            >
              Delete list
            </Button>
          )}
        </div>
      )}
      {(rename.error ?? remove.error) && (
        <p role="alert" className="text-critical-fg w-full font-semibold">
          {problemText(rename.error ?? remove.error)}
        </p>
      )}
    </div>
  );
}

function TokenRow({ listId, token }: { listId: string; token: Watchlist['tokens'][number] }) {
  const refresh = useRefresh();
  const remove = useMutation({
    mutationFn: () => unwatchToken(listId, token.mint),
    onSuccess: refresh,
  });
  const { entry, safety, exitability } = token.scores;
  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/t/${token.mint}`}
            className="text-accent text-lg font-semibold break-words underline"
          >
            {token.symbol ?? 'Unnamed token'}
          </Link>
          {token.name && <p className="text-muted text-sm break-words">{token.name}</p>}
        </div>
        <Button
          variant="quiet"
          disabled={remove.isPending}
          aria-label={`Stop watching ${token.symbol ?? token.mint}`}
          onClick={() => {
            remove.mutate();
          }}
        >
          Remove
        </Button>
      </div>
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        <div className="min-w-24">
          <dt className="text-muted text-sm">Entry</dt>
          <dd className="font-semibold tabular-nums">{show(entry)}</dd>
          <ScoreMeter kind="entry" value={entry} index={0} className="mt-1" />
        </div>
        <div className="min-w-24">
          <dt className="text-muted text-sm">Safety</dt>
          <dd className="font-semibold tabular-nums">{show(safety)}</dd>
          <ScoreMeter kind="safety" value={safety} index={1} className="mt-1" />
        </div>
        <div className="min-w-24">
          <dt className="text-muted text-sm">Exitability</dt>
          <dd className="font-semibold tabular-nums">{show(exitability)}</dd>
          <ScoreMeter kind="exitability" value={exitability} index={2} className="mt-1" />
        </div>
      </dl>
      <div className="mt-1">
        {token.asOf ? (
          <AsOf at={token.asOf} />
        ) : (
          <span className="text-muted text-sm">Not analyzed yet</span>
        )}
        {token.isSimulated && <span className="ml-2 text-sm font-semibold">Simulation</span>}
      </div>
      {remove.error && (
        <p role="alert" className="text-critical-fg mt-1 font-semibold">
          {problemText(remove.error)}
        </p>
      )}
    </li>
  );
}

export function WatchlistView() {
  const refresh = useRefresh();
  const lists = useQuery({ queryKey: WATCHLISTS_KEY, queryFn: getWatchlists });
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () => createWatchlist(name),
    onSuccess: async () => {
      setName('');
      await refresh();
    },
  });

  if (lists.isPending) return <p className="text-muted mt-6">Loading your watchlist…</p>;
  if (lists.isError) {
    return (
      <p role="alert" className="text-critical-fg mt-6 font-semibold">
        {problemText(lists.error)}
      </p>
    );
  }
  const anySimulated = lists.data.some((list) => list.tokens.some((t) => t.isSimulated));
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    create.mutate();
  };

  return (
    <div className="mt-6 space-y-8">
      {anySimulated && <SimulationBanner />}
      {lists.data.map((list) => (
        <section key={list.id} aria-label={list.name} className="space-y-2">
          <ListHeader list={list} />
          {list.tokens.length === 0 ? (
            <p className="text-muted">
              Nothing here yet. Check a token and choose “Watch this token”.
            </p>
          ) : (
            <ul className="divide-line cell border-line bg-surface/70 hover:border-line-strong rounded-xl border transition-colors duration-300 divide-y px-4">
              {list.tokens.map((token) => (
                <TokenRow key={token.mint} listId={list.id} token={token} />
              ))}
            </ul>
          )}
        </section>
      ))}
      <form onSubmit={submit} className="flex flex-wrap gap-2">
        <label htmlFor="new-list" className="sr-only">
          New watchlist name
        </label>
        <Input
          id="new-list"
          value={name}
          maxLength={40}
          placeholder="New watchlist name"
          onChange={(event) => {
            setName(event.target.value);
          }}
          className="max-w-64"
        />
        <Button type="submit" variant="quiet" disabled={create.isPending || name.trim() === ''}>
          Add watchlist
        </Button>
        {create.error && (
          <p role="alert" className="text-critical-fg w-full font-semibold">
            {problemText(create.error)}
          </p>
        )}
      </form>
    </div>
  );
}
