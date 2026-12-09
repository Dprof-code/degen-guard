import type { PrismaClient } from '@degenguard/database';
import {
  createLiveCoinGecko,
  createLiveExitQuotes,
  createLiveSolanaRpc,
  type Providers,
} from '@degenguard/market-data';
import type { Env } from '@degenguard/shared/env';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

/** null in replay mode, so nothing reaches a live provider. */
export async function createProviders(
  env: Env,
  { redis, prisma, log }: { redis: Redis; prisma: PrismaClient; log: Logger },
): Promise<Providers | null> {
  if (env.DATA_MODE !== 'live' || !env.COINGECKO_API_KEY) return null;

  const { client, ratePerMinute } = await createLiveCoinGecko({
    baseUrl: env.COINGECKO_BASE_URL,
    apiKey: env.COINGECKO_API_KEY,
    redis,
    prisma,
    onInternalError: (stage, error) => {
      log.warn({ stage, err: error }, 'provider bookkeeping failed');
    },
  });
  log.info({ ratePerMinute }, 'live providers ready');

  return {
    coinGecko: client,
    solana: env.SOLANA_RPC_URL
      ? createLiveSolanaRpc({ url: env.SOLANA_RPC_URL, redis, prisma })
      : null,
    exitQuotes: env.JUPITER_API_KEY
      ? createLiveExitQuotes({
          baseUrl: env.JUPITER_BASE_URL,
          apiKey: env.JUPITER_API_KEY,
          redis,
          prisma,
        })
      : null,
  };
}
