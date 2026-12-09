import type { IdentityProvider, Severity, UserRole } from '@degenguard/shared';

export type SessionUser = { id: string; role: UserRole; displayName: string | null };

export type Identity = {
  id: string;
  provider: IdentityProvider;
  subject: string;
  verifiedAt: Date;
};

export type Settings = {
  defaultExitSizeUsd: string;
  telegramMinSeverity: Severity;
  hideCriticalDefault: boolean;
  timezone: string;
};

export type Profile = {
  user: SessionUser & { createdAt: Date };
  identities: Identity[];
  settings: Settings;
};

/** Everything the account routes need from the database. */
export type AuthStore = {
  findSession: (
    tokenHash: string,
  ) => Promise<{ id: string; expiresAt: Date; revokedAt: Date | null; user: SessionUser } | null>;
  createSession: (session: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    ip: string | null;
    userAgent: string | null;
  }) => Promise<void>;
  extendSession: (id: string, expiresAt: Date) => Promise<void>;
  revokeSession: (id: string, at: Date) => Promise<void>;
  findIdentity: (
    provider: IdentityProvider,
    subject: string,
  ) => Promise<{ id: string; userId: string } | null>;
  /** A new user with a first identity and default settings. */
  createUser: (first: {
    provider: IdentityProvider;
    subject: string;
    role: UserRole;
  }) => Promise<SessionUser>;
  addIdentity: (userId: string, provider: IdentityProvider, subject: string) => Promise<void>;
  /** True when a row of this user was deleted; someone else's ID deletes nothing. */
  deleteIdentity: (userId: string, identityId: string) => Promise<boolean>;
  setRole: (userId: string, role: UserRole) => Promise<void>;
  getProfile: (userId: string) => Promise<Profile | null>;
  updateSettings: (userId: string, patch: Partial<Settings>) => Promise<void>;
};
