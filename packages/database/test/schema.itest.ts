// Needs a running Postgres (compose.local.yml). Run with `pnpm test:db`.
// Works in a throwaway database that is created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { DEFAULT_SETTINGS, seedSettings } from '../src/settings.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');

const database = `degenguard_test_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();

let admin: PrismaClient;
let prisma: PrismaClient;

const observed = { source: 'coingecko', observedAt: new Date('2026-12-09T00:00:00Z') } as const;

beforeAll(async () => {
  admin = createPrismaClient(adminUrl);
  await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`);
  execSync('pnpm exec prisma migrate deploy', {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'pipe',
  });
  prisma = createPrismaClient(testUrl);
});

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

describe('migrated empty database', () => {
  it('seeds every setting once and keeps operator changes', async () => {
    expect(await seedSettings(prisma)).toBe(DEFAULT_SETTINGS.length);

    await prisma.systemSetting.update({
      where: { key: 'cg.daily_credit_budget' },
      data: { value: '9000' },
    });

    expect(await seedSettings(prisma)).toBe(0);
    const setting = await prisma.systemSetting.findUniqueOrThrow({
      where: { key: 'cg.daily_credit_budget' },
    });
    expect(setting.value).toBe('9000');
  });

  it('rejects an unknown setting type', async () => {
    await expect(
      prisma.systemSetting.create({
        data: { key: 'x', valueType: 'float', value: '1', description: 'x' },
      }),
    ).rejects.toThrow(/system_settings_value_type_check/);
  });

  it('enforces unique mints and pool addresses', async () => {
    const token = await prisma.token.create({ data: { mint: 'mint-1', ...observed } });
    await expect(
      prisma.token.create({ data: { mint: 'mint-1', ...observed } }),
    ).rejects.toMatchObject({ code: 'P2002' });

    const pool = { address: 'pool-1', tokenId: token.id, ...observed };
    await prisma.pool.create({ data: pool });
    await expect(prisma.pool.create({ data: pool })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('stores missing values as null and keeps decimal precision', async () => {
    const token = await prisma.token.create({ data: { mint: 'mint-2', ...observed } });
    const pool = await prisma.pool.create({
      data: { address: 'pool-2', tokenId: token.id, ...observed },
    });

    const snapshot = await prisma.poolSnapshot.create({
      data: { poolId: pool.id, priceUsd: '0.000000000123456789', ...observed },
    });

    expect(snapshot.reserveUsd).toBeNull();
    expect(snapshot.isSimulated).toBe(false);
    expect(snapshot.priceUsd?.toFixed()).toBe('0.000000000123456789');
    // UUIDv7: the version nibble is 7.
    expect(snapshot.id.charAt(14)).toBe('7');
  });
});
