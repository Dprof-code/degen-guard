import type { PrismaClient } from '@degenguard/database';
import { DEFAULT_WATCHLIST_NAME } from '@degenguard/shared';

import type { AuthStore } from './store.js';

export function prismaAuthStore(prisma: PrismaClient): AuthStore {
  return {
    async findSession(tokenHash) {
      const row = await prisma.session.findUnique({
        where: { tokenHash },
        include: { user: true },
      });
      if (!row) return null;
      return {
        id: row.id,
        expiresAt: row.expiresAt,
        revokedAt: row.revokedAt,
        user: { id: row.user.id, role: row.user.role, displayName: row.user.displayName },
      };
    },
    async createSession(session) {
      await prisma.session.create({ data: session });
    },
    async extendSession(id, expiresAt) {
      await prisma.session.update({ where: { id }, data: { expiresAt } });
    },
    async revokeSession(id, at) {
      await prisma.session.update({ where: { id }, data: { revokedAt: at } });
    },
    findIdentity: (provider, subject) =>
      prisma.authIdentity.findUnique({
        where: { provider_subject: { provider, subject } },
        select: { id: true, userId: true },
      }),
    async createUser({ provider, subject, role }) {
      const user = await prisma.user.create({
        data: {
          role,
          identities: { create: { provider, subject } },
          settings: { create: {} },
          watchlists: { create: { name: DEFAULT_WATCHLIST_NAME } },
        },
      });
      return { id: user.id, role: user.role, displayName: user.displayName };
    },
    async addIdentity(userId, provider, subject) {
      await prisma.authIdentity.create({ data: { userId, provider, subject } });
    },
    async deleteIdentity(userId, identityId) {
      const { count } = await prisma.authIdentity.deleteMany({ where: { id: identityId, userId } });
      return count > 0;
    },
    async setRole(userId, role) {
      await prisma.user.update({ where: { id: userId }, data: { role } });
    },
    async getProfile(userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { identities: { orderBy: { verifiedAt: 'asc' } }, settings: true },
      });
      if (!user) return null;
      const settings = user.settings ?? (await prisma.userSettings.create({ data: { userId } }));
      return {
        user: {
          id: user.id,
          role: user.role,
          displayName: user.displayName,
          createdAt: user.createdAt,
        },
        identities: user.identities.map(({ id, provider, subject, verifiedAt }) => ({
          id,
          provider,
          subject,
          verifiedAt,
        })),
        settings: {
          defaultExitSizeUsd: settings.defaultExitSizeUsd.toString(),
          telegramMinSeverity: settings.telegramMinSeverity,
          hideCriticalDefault: settings.hideCriticalDefault,
          timezone: settings.timezone,
        },
      };
    },
    async updateSettings(userId, patch) {
      await prisma.userSettings.upsert({
        where: { userId },
        create: { userId, ...patch },
        update: patch,
      });
    },
  };
}
