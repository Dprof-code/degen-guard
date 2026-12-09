// Watchlist calls to /api/v1/* (TDD §6.7).
import {
  addWatchedTokenResponseSchema,
  watchlistSchema,
  watchlistsResponseSchema,
  type Watchlist,
} from '@degenguard/validation';

import { call, send } from './http';

export type { Watchlist };

export const getWatchlists = async (): Promise<Watchlist[]> =>
  (await call('GET', '/api/v1/watchlists', watchlistsResponseSchema)).data;

export const createWatchlist = (name: string) =>
  call('POST', '/api/v1/watchlists', watchlistSchema, { name });

export const renameWatchlist = (id: string, name: string) =>
  call('PATCH', `/api/v1/watchlists/${encodeURIComponent(id)}`, watchlistSchema, { name });

export const deleteWatchlist = (id: string) =>
  send('DELETE', `/api/v1/watchlists/${encodeURIComponent(id)}`);

export const watchToken = (listId: string, mint: string) =>
  call(
    'POST',
    `/api/v1/watchlists/${encodeURIComponent(listId)}/tokens`,
    addWatchedTokenResponseSchema,
    { mint, createDefaultAlert: true },
  );

export const unwatchToken = (listId: string, mint: string) =>
  send(
    'DELETE',
    `/api/v1/watchlists/${encodeURIComponent(listId)}/tokens/${encodeURIComponent(mint)}`,
  );
