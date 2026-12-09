import { createHash } from 'node:crypto';

import type { TelegramStatus } from '@degenguard/shared';

import type { PrismaClient } from './generated/prisma/client.js';

/** Link tokens are stored only as this hash. */
export const hashLinkToken = (token: string) => createHash('sha256').update(token).digest('hex');

export type TelegramLink = { chatId: bigint; username: string | null; status: TelegramStatus };

export async function readTelegramLink(
  prisma: PrismaClient,
  userId: string,
): Promise<TelegramLink | null> {
  const row = await prisma.telegramConnection.findUnique({ where: { userId } });
  return row ? { chatId: row.chatId, username: row.username, status: row.status } : null;
}

export type LinkResult = { ok: true } | { ok: false; reason: 'chat_in_use' };

/** Connects a chat to a user. A chat that already belongs to someone else is refused. */
export async function linkTelegram(
  prisma: PrismaClient,
  input: { userId: string; chatId: bigint; username: string | null },
): Promise<LinkResult> {
  const owner = await prisma.telegramConnection.findUnique({ where: { chatId: input.chatId } });
  if (owner && owner.userId !== input.userId) return { ok: false, reason: 'chat_in_use' };
  await prisma.telegramConnection.upsert({
    where: { userId: input.userId },
    create: { userId: input.userId, chatId: input.chatId, username: input.username },
    // Linking again (a new chat, or after a block) starts active.
    update: { chatId: input.chatId, username: input.username, status: 'ACTIVE' },
  });
  return { ok: true };
}

export async function unlinkTelegram(prisma: PrismaClient, userId: string): Promise<boolean> {
  const { count } = await prisma.telegramConnection.deleteMany({ where: { userId } });
  return count > 0;
}

/** The user behind a chat, or null when the chat is not linked. */
export async function readTelegramChat(prisma: PrismaClient, chatId: bigint) {
  const row = await prisma.telegramConnection.findUnique({ where: { chatId } });
  return row ? { userId: row.userId, status: row.status } : null;
}

export async function setTelegramStatus(
  prisma: PrismaClient,
  chatId: bigint,
  status: TelegramStatus,
): Promise<void> {
  await prisma.telegramConnection.updateMany({ where: { chatId }, data: { status } });
}

/** The user who signed in with this Telegram account, if any. */
export async function findUserByTelegramId(
  prisma: PrismaClient,
  telegramId: string,
): Promise<string | null> {
  const identity = await prisma.authIdentity.findFirst({
    where: { provider: 'telegram', subject: telegramId },
    select: { userId: true },
  });
  return identity?.userId ?? null;
}
