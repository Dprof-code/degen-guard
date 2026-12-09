// CoinGecko credit budget from the live configuration (MONITORING §3.3).
// Usage: pnpm budget   (reads tier caps and intervals from system_settings)
import { createPrismaClient, DEFAULT_SETTINGS } from '@degenguard/database';
import { computeBudget } from '@degenguard/shared';

// MONITORING §3.3 rows one to three: discovery, candidate screening, qualified analysis.
const DISCOVERY_CALLS_PER_DAY = 390 + 400 + 240;

// Pools refreshed per token: up to TOP_POOL_COUNT (5), but most tokens have two or three.
const POOLS_PER_TOKEN = 2.5;

const url = process.env['DATABASE_URL'];
if (!url) throw new Error('DATABASE_URL is not set');
const prisma = createPrismaClient(url);

async function setting(key: string): Promise<number> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  const value = Number(row?.value ?? DEFAULT_SETTINGS.find((s) => s.key === key)?.value);
  if (!Number.isFinite(value)) throw new Error(`setting ${key} is not a number`);
  return value;
}

try {
  const caps = {
    1: await setting('tiers.t1_cap'),
    2: await setting('tiers.t2_cap'),
    3: await setting('tiers.t3_cap'),
  };
  const budget = await setting('cg.daily_credit_budget');
  const { lines, monitoring, discovery, total } = computeBudget({
    caps,
    schedule: {
      1: { pools: await setting('tiers.t1_pool_refresh_s') },
      2: { pools: await setting('tiers.t2_pool_refresh_s') },
      3: { pools: await setting('tiers.t3_pool_refresh_s') },
    },
    poolsPerToken: POOLS_PER_TOKEN,
    discoveryCallsPerDay: DISCOVERY_CALLS_PER_DAY,
  });

  console.log(
    `Caps: tier 1 = ${String(caps[1])}, tier 2 = ${String(caps[2])}, tier 3 = ${String(caps[3])} tokens (all full)`,
  );
  for (const line of lines) {
    console.log(
      `  T${String(line.tier)} ${line.kind.padEnd(8)} ${String(line.callsPerDay).padStart(6)} calls/day`,
    );
  }
  console.log(
    `Monitoring ${String(monitoring)} + discovery ${String(discovery)} = ${String(total)} calls/day`,
  );
  const share = Math.round((total / budget) * 100);
  console.log(`Daily budget ${String(budget)}: ${String(share)} % used at full caps`);
  if (total > budget) {
    console.log(
      `OVER BUDGET by ${String(total - budget)} calls/day at full caps; the credit governor (MONITORING §3.2) slows tiers 3 and 2 before the limit.`,
    );
    process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
