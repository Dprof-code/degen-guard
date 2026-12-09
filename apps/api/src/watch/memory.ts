import { randomUUID } from 'node:crypto';

import { DEFAULT_WATCHLIST_NAME } from '@degenguard/shared';
import type { Watchlist } from '@degenguard/validation';

import type { WatchStore } from './store.js';

type List = { id: string; userId: string; name: string; tokenIds: Map<string, Date> };
type Alert = { id: string; userId: string; tokenId: string; deleted: boolean };

/** In-memory stand-in so route tests need no database. Tokens are added with `knowToken`. */
export function memoryWatchStore() {
  const lists = new Map<string, List>();
  const tokens = new Map<string, { id: string; mint: string }>();
  const alerts: Alert[] = [];

  const mintOf = (tokenId: string) =>
    [...tokens.values()].find((t) => t.id === tokenId)?.mint ?? '';
  const present = (list: List): Watchlist => ({
    id: list.id,
    name: list.name,
    createdAt: '2026-12-09T00:00:00.000Z',
    tokens: [...list.tokenIds.keys()].map((tokenId) => ({
      mint: mintOf(tokenId),
      symbol: null,
      name: null,
      scores: { entry: null, safety: null, exitability: null },
      asOf: null,
      isSimulated: false,
      latestFlag: null,
      tier: null,
    })),
  });
  const owned = (userId: string, listId: string) => {
    const list = lists.get(listId);
    return list?.userId === userId ? list : undefined;
  };
  const make = (userId: string, name: string) => {
    const list: List = { id: randomUUID(), userId, name, tokenIds: new Map() };
    lists.set(list.id, list);
    return list;
  };
  const mine = (userId: string) => [...lists.values()].filter((l) => l.userId === userId);

  const store: WatchStore = {
    ensureDefaultList(userId) {
      if (mine(userId).length === 0) make(userId, DEFAULT_WATCHLIST_NAME);
      return Promise.resolve();
    },
    lists: (userId) => Promise.resolve(mine(userId).map(present)),
    listCount: (userId) => Promise.resolve(mine(userId).length),
    createList: (userId, name) => Promise.resolve(present(make(userId, name))),
    renameList(userId, listId, name) {
      const list = owned(userId, listId);
      if (list) list.name = name;
      return Promise.resolve(list ? present(list) : null);
    },
    deleteList(userId, listId) {
      return Promise.resolve(owned(userId, listId) !== undefined && lists.delete(listId));
    },
    listInfo(userId, listId) {
      const list = owned(userId, listId);
      return Promise.resolve(list ? { tokenCount: list.tokenIds.size } : null);
    },
    tokenByMint: (mint) => Promise.resolve(tokens.get(mint) ?? null),
    addToken(listId, tokenId) {
      const list = lists.get(listId);
      const existing = list?.tokenIds.get(tokenId);
      if (existing) return Promise.resolve({ added: false, addedAt: existing });
      const addedAt = new Date('2026-12-09T12:00:00Z');
      list?.tokenIds.set(tokenId, addedAt);
      return Promise.resolve({ added: true, addedAt });
    },
    removeToken(userId, listId, mint) {
      const id = tokens.get(mint)?.id;
      const list = owned(userId, listId);
      return Promise.resolve(id !== undefined && list?.tokenIds.delete(id) === true);
    },
    alertCount: (userId) =>
      Promise.resolve(alerts.filter((a) => a.userId === userId && !a.deleted).length),
    findSafetyAlert: (userId, tokenId) =>
      Promise.resolve(
        alerts.find((a) => a.userId === userId && a.tokenId === tokenId && !a.deleted)?.id ?? null,
      ),
    createSafetyAlert(userId, tokenId) {
      const alert = { id: randomUUID(), userId, tokenId, deleted: false };
      alerts.push(alert);
      return Promise.resolve(alert.id);
    },
    retireOrphanSafetyAlerts(userId) {
      for (const alert of alerts) {
        const stillWatched = mine(userId).some((l) => l.tokenIds.has(alert.tokenId));
        if (alert.userId === userId && !stillWatched) alert.deleted = true;
      }
      return Promise.resolve();
    },
  };

  return {
    store,
    alerts,
    knowToken(mint: string) {
      const token = { id: randomUUID(), mint };
      tokens.set(mint, token);
      return token;
    },
  };
}
