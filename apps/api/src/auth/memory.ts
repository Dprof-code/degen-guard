import { randomUUID } from 'node:crypto';

import { hashToken } from './crypto.js';
import type { KeyValue } from './kv.js';
import type { AuthStore, Profile, Settings } from './store.js';

/** In-memory stand-ins so route tests need no database or Redis. */
export function memoryKeyValue(): KeyValue {
  const data = new Map<string, string>();
  return {
    get: (key) => Promise.resolve(data.get(key) ?? null),
    set: (key, value) => Promise.resolve(data.set(key, value)),
    del: (key) => Promise.resolve(data.delete(key)),
    count(key) {
      const next = Number(data.get(key) ?? '0') + 1;
      data.set(key, String(next));
      return Promise.resolve(next);
    },
  };
}

const DEFAULTS: Settings = {
  defaultExitSizeUsd: '500',
  telegramMinSeverity: 'high',
  hideCriticalDefault: true,
  timezone: 'UTC',
};

export function memoryAuthStore() {
  const id = () => randomUUID();
  const users = new Map<string, Profile>();
  const sessions = new Map<
    string,
    { id: string; userId: string; expiresAt: Date; revokedAt: Date | null }
  >();

  const store: AuthStore = {
    findSession(tokenHash) {
      const row = sessions.get(tokenHash);
      const profile = row && users.get(row.userId);
      if (!row || !profile) return Promise.resolve(null);
      return Promise.resolve({ ...row, user: profile.user });
    },
    createSession({ userId, tokenHash, expiresAt }) {
      sessions.set(tokenHash, { id: id(), userId, expiresAt, revokedAt: null });
      return Promise.resolve();
    },
    extendSession(sessionId, expiresAt) {
      for (const row of sessions.values()) if (row.id === sessionId) row.expiresAt = expiresAt;
      return Promise.resolve();
    },
    revokeSession(sessionId, at) {
      for (const row of sessions.values()) if (row.id === sessionId) row.revokedAt = at;
      return Promise.resolve();
    },
    findIdentity(provider, subject) {
      for (const profile of users.values()) {
        const found = profile.identities.find(
          (i) => i.provider === provider && i.subject === subject,
        );
        if (found) return Promise.resolve({ id: found.id, userId: profile.user.id });
      }
      return Promise.resolve(null);
    },
    createUser({ provider, subject, role }) {
      const user = {
        id: id(),
        role,
        displayName: null,
        createdAt: new Date('2026-12-09T00:00:00Z'),
      };
      users.set(user.id, {
        user,
        identities: [{ id: id(), provider, subject, verifiedAt: user.createdAt }],
        settings: { ...DEFAULTS },
      });
      return Promise.resolve(user);
    },
    addIdentity(userId, provider, subject) {
      users.get(userId)?.identities.push({ id: id(), provider, subject, verifiedAt: new Date() });
      return Promise.resolve();
    },
    deleteIdentity(userId, identityId) {
      const profile = users.get(userId);
      const at = profile?.identities.findIndex((i) => i.id === identityId) ?? -1;
      if (!profile || at < 0) return Promise.resolve(false);
      profile.identities.splice(at, 1);
      return Promise.resolve(true);
    },
    setRole(userId, role) {
      const profile = users.get(userId);
      if (profile) profile.user.role = role;
      return Promise.resolve();
    },
    getProfile: (userId) => Promise.resolve(users.get(userId) ?? null),
    updateSettings(userId, patch) {
      const profile = users.get(userId);
      if (profile) Object.assign(profile.settings, patch);
      return Promise.resolve();
    },
  };
  return { store, users, sessions, hashToken };
}
