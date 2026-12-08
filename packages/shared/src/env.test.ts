import { readFileSync } from 'node:fs';
import { parseEnv as parseDotenv } from 'node:util';
import { describe, expect, it } from 'vitest';

import { ENV_KEYS, EnvValidationError, parseEnv } from './env.js';

const minimal = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
};

const example = parseDotenv(
  readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8'),
);

function failure(source: Record<string, string>): EnvValidationError {
  try {
    parseEnv(source);
  } catch (error) {
    if (error instanceof EnvValidationError) return error;
    throw error;
  }
  throw new Error('expected parseEnv to fail');
}

describe('parseEnv', () => {
  it('runs in replay mode with no API keys', () => {
    const env = parseEnv(minimal);

    expect(env.DATA_MODE).toBe('replay');
    expect(env.TELEGRAM_MODE).toBe('polling');
    expect(env.COINGECKO_API_KEY).toBeUndefined();
    expect(env.COINGECKO_BASE_URL).toBe('https://pro-api.coingecko.com/api/v3');
    expect(env.ADMIN_EMAILS).toEqual([]);
  });

  it('treats empty values as not set', () => {
    const env = parseEnv({ ...minimal, LOG_LEVEL: '', SOLANA_RPC_URL: '' });

    expect(env.LOG_LEVEL).toBe('info');
    expect(env.SOLANA_RPC_URL).toBeUndefined();
  });

  it('names every missing required variable', () => {
    expect(failure({}).variables).toEqual(['DATABASE_URL', 'REDIS_URL']);
  });

  it('requires a CoinGecko key in live mode', () => {
    expect(failure({ ...minimal, DATA_MODE: 'live' }).variables).toEqual(['COINGECKO_API_KEY']);
  });

  it('requires webhook secrets when a bot runs in webhook mode', () => {
    const error = failure({ ...minimal, TELEGRAM_MODE: 'webhook', TELEGRAM_BOT_TOKEN: 'token' });

    expect(error.variables).toEqual(['TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_WEBHOOK_PATH_SECRET']);
  });

  it('never puts values in the error', () => {
    const marker = 'do-not-print-me';
    const error = failure({
      DATABASE_URL: marker,
      REDIS_URL: marker,
      DATA_MODE: marker,
      SOLANA_RPC_URL: marker,
      ADMIN_EMAILS: marker,
      LOG_LEVEL: marker,
    });

    expect(error.message).not.toContain(marker);
    expect(JSON.stringify(error)).not.toContain(marker);
  });

  it('splits and normalises admin emails', () => {
    const env = parseEnv({ ...minimal, ADMIN_EMAILS: ' A@Example.com, b@example.com ,' });

    expect(env.ADMIN_EMAILS).toEqual(['a@example.com', 'b@example.com']);
  });
});

describe('.env.example', () => {
  it('lists every server variable', () => {
    // Read by Docker Compose and Next.js, not by server processes.
    const names = Object.keys(example).filter(
      (name) => name !== 'POSTGRES_PASSWORD' && !name.startsWith('NEXT_PUBLIC_'),
    );

    expect(names.sort()).toEqual([...ENV_KEYS].sort());
  });

  it('is valid as copied', () => {
    const env = parseEnv(example);

    expect(env.DATA_MODE).toBe('replay');
  });
});
