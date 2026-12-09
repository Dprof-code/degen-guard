// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { listSettings, readLastRefreshByTier, readLatency, updateSetting } from '../src/admin.js';
import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { readNumberSetting, seedSettings } from '../src/settings.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_admin_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();
const NOW = new Date('2026-12-09T12:00:00Z');
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

let admin: PrismaClient;
let prisma: PrismaClient;
let operator = '';

beforeAll(async () => {
  admin = createPrismaClient(adminUrl);
  await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`);
  execSync('pnpm exec prisma migrate deploy', {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'pipe',
  });
  prisma = createPrismaClient(testUrl);
  await seedSettings(prisma);
  operator = (await prisma.user.create({ data: { role: 'admin' } })).id;
});

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

describe('settings', () => {
  it('changes a value, is read back at once, and writes one audit row with old, new and reason', async () => {
    const result = await updateSetting(prisma, {
      key: 'tiers.t2_pool_refresh_s',
      value: '90',
      reason: 'Spend more credits on tier 2 for the demo',
      actorId: operator,
    });
    expect(result).toMatchObject({ ok: true, oldValue: '120', row: { value: '90' } });
    expect(await readNumberSetting(prisma, 'tiers.t2_pool_refresh_s')).toBe(90);
    const audit = await prisma.auditEvent.findMany({
      where: { targetId: 'tiers.t2_pool_refresh_s' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorUserId: operator,
      action: 'setting.update',
      payloadJson: { old: '120', new: '90', reason: 'Spend more credits on tier 2 for the demo' },
    });
  });

  it('refuses a bad value and a made-up key, and writes nothing', async () => {
    const before = await prisma.auditEvent.count();
    const base = { reason: 'testing', actorId: operator };
    expect(await updateSetting(prisma, { ...base, key: 'tiers.t1_cap', value: '0' })).toMatchObject(
      { ok: false, reason: 'invalid' },
    );
    expect(
      await updateSetting(prisma, { ...base, key: 'tiers.t1_cap', value: '2.5' }),
    ).toMatchObject({ ok: false, reason: 'invalid' });
    expect(
      await updateSetting(prisma, { ...base, key: 'ai.enabled', value: 'maybe' }),
    ).toMatchObject({ ok: false, reason: 'invalid' });
    expect(
      await updateSetting(prisma, { ...base, key: 'telegram.default_min_severity', value: 'loud' }),
    ).toMatchObject({ ok: false, reason: 'invalid' });
    expect(await updateSetting(prisma, { ...base, key: 'scoring.weight', value: '1' })).toEqual({
      ok: false,
      reason: 'unknown_key',
    });
    expect(await prisma.auditEvent.count()).toBe(before);
  });

  it('lists only the operational settings, with their limits', async () => {
    const rows = await listSettings(prisma);
    expect(rows.find((r) => r.key === 'tiers.t1_cap')).toMatchObject({ min: 1, max: 100 });
    expect(rows.some((r) => /scor|weight|threshold/.test(r.key))).toBe(false);
  });
});

describe('latency and last refresh', () => {
  it('computes percentiles per stage, skipping simulated events and unsent deliveries', async () => {
    const user = (await prisma.user.create({ data: {} })).id;
    const token = await prisma.token.create({
      data: { mint: 'lat-mint', source: 'coingecko', observedAt: NOW },
    });
    const make = async (
      n: number,
      observed: number | null,
      detected: number,
      created: number,
      sentAfter: number | null,
      simulated = false,
    ) => {
      const ev = await prisma.alertEvent.create({
        data: {
          userId: user,
          tokenId: token.id,
          severity: 'high',
          title: 't',
          plainSummary: 's',
          evidenceJson: {},
          suggestedAction: 'a',
          dedupKey: `lat-${String(n)}`,
          isSimulated: simulated,
          sourceObservedAt: observed === null ? null : at(observed),
          detectedAt: at(detected),
          createdAt: at(created),
        },
      });
      if (sentAfter !== null) {
        await prisma.notificationLog.create({
          data: {
            userId: user,
            alertEventId: ev.id,
            channel: 'telegram',
            kind: 'ALERT',
            attempt: 1,
            status: 'SENT',
            createdAt: at(created + sentAfter),
          },
        });
      }
    };
    const base = -600;
    await make(1, base, base + 10, base + 11, 2);
    await make(2, base, base + 30, base + 32, 4);
    await make(3, null, base + 5, base + 6, null);
    await make(4, base, base + 999, base + 1000, 1, true);
    const w = await readLatency(prisma, NOW, 3_600_000);
    expect(w.processing.samples).toBe(3);
    expect(w.source).toMatchObject({ samples: 2, p50: 20 });
    expect(w.delivery).toMatchObject({ samples: 2, p50: 3 });
    expect(w.delivery.p95).toBeGreaterThan(3);
    expect((await readLatency(prisma, NOW, 1000)).processing.samples).toBe(0);
  });

  it('reports the newest stored reading per tier, null for an empty tier', async () => {
    const token = await prisma.token.create({
      data: { mint: 'tier-mint', source: 'coingecko', observedAt: NOW },
    });
    const pool = await prisma.pool.create({
      data: { address: 'tier-pool', tokenId: token.id, source: 'coingecko', observedAt: NOW },
    });
    await prisma.poolSnapshot.create({
      data: { poolId: pool.id, observedAt: NOW, ingestedAt: at(5), source: 'coingecko' },
    });
    await prisma.tokenMonitoring.create({
      data: { tokenId: token.id, tier: 2, reasons: ['watchlist'], assignedAt: NOW, changedAt: NOW },
    });
    const last = await readLastRefreshByTier(prisma);
    expect(last[2]).toEqual(at(5));
    expect(last[1]).toBeNull();
  });
});
