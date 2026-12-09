// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import {
  findUserByTelegramId,
  hashLinkToken,
  linkTelegram,
  readTelegramChat,
  readTelegramLink,
  setTelegramStatus,
  unlinkTelegram,
} from '../src/telegram.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_telegram_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();

let admin: PrismaClient;
let prisma: PrismaClient;
let alice = '';
let bob = '';
// Bigger than 32 bits, as real chat ids can be.
const CHAT_A = 7_000_000_001n;
const CHAT_B = 7_000_000_002n;

beforeAll(async () => {
  admin = createPrismaClient(adminUrl);
  await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`);
  execSync('pnpm exec prisma migrate deploy', {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'pipe',
  });
  prisma = createPrismaClient(testUrl);
  alice = (await prisma.user.create({ data: {} })).id;
  bob = (await prisma.user.create({ data: {} })).id;
}, 120_000);

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

describe('telegram link', () => {
  it('hashes a token the same way every time and never keeps it', () => {
    expect(hashLinkToken('abc')).toBe(hashLinkToken('abc'));
    expect(hashLinkToken('abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashLinkToken('abc')).not.toContain('abc');
  });

  it('links a chat and reads it back', async () => {
    expect(await readTelegramLink(prisma, alice)).toBeNull();
    expect(
      await linkTelegram(prisma, { userId: alice, chatId: CHAT_A, username: 'alice' }),
    ).toEqual({
      ok: true,
    });
    expect(await readTelegramLink(prisma, alice)).toEqual({
      chatId: CHAT_A,
      username: 'alice',
      status: 'ACTIVE',
    });
    expect(await readTelegramChat(prisma, CHAT_A)).toEqual({ userId: alice, status: 'ACTIVE' });
  });

  it('refuses a chat that belongs to another user', async () => {
    const result = await linkTelegram(prisma, { userId: bob, chatId: CHAT_A, username: null });
    expect(result).toEqual({ ok: false, reason: 'chat_in_use' });
    expect(await readTelegramLink(prisma, bob)).toBeNull();
  });

  it('moves a user to a new chat, and linking again re-activates a blocked one', async () => {
    await setTelegramStatus(prisma, CHAT_A, 'BLOCKED');
    expect((await readTelegramLink(prisma, alice))?.status).toBe('BLOCKED');
    await linkTelegram(prisma, { userId: alice, chatId: CHAT_B, username: 'alice2' });
    expect(await readTelegramLink(prisma, alice)).toEqual({
      chatId: CHAT_B,
      username: 'alice2',
      status: 'ACTIVE',
    });
    expect(await readTelegramChat(prisma, CHAT_A)).toBeNull();
  });

  it('finds the user who signed in with a Telegram account', async () => {
    await prisma.authIdentity.create({
      data: { userId: bob, provider: 'telegram', subject: '555', verifiedAt: new Date() },
    });
    expect(await findUserByTelegramId(prisma, '555')).toBe(bob);
    expect(await findUserByTelegramId(prisma, '556')).toBeNull();
  });

  it('unlinks, once', async () => {
    expect(await unlinkTelegram(prisma, alice)).toBe(true);
    expect(await unlinkTelegram(prisma, alice)).toBe(false);
    expect(await readTelegramLink(prisma, alice)).toBeNull();
  });
});
