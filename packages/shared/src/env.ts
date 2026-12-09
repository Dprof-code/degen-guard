import { z } from 'zod';

// Variable names and defaults: TDD §4.4. Server processes only; never import from the web app.

const secret = z.string().min(1).optional();

const envSchema = z
  .object({
    DATA_MODE: z.enum(['live', 'replay']).default('replay'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),

    COINGECKO_API_KEY: secret,
    COINGECKO_BASE_URL: z.url().default('https://pro-api.coingecko.com/api/v3'),
    SOLANA_RPC_URL: z.url().optional(),
    JUPITER_API_KEY: secret,
    JUPITER_BASE_URL: z.url().default('https://api.jup.ag'),

    TELEGRAM_BOT_TOKEN: secret,
    TELEGRAM_BOT_USERNAME: z.string().optional(),
    TELEGRAM_WEBHOOK_SECRET: secret,
    TELEGRAM_WEBHOOK_PATH_SECRET: secret,
    TELEGRAM_MODE: z.enum(['webhook', 'polling']).default('polling'),
    /** Only for tests against a stand-in server. Normally unset, which means api.telegram.org. */
    TELEGRAM_API_BASE_URL: z.url().optional(),

    ANTHROPIC_API_KEY: secret,
    AI_MODEL_FAST: z.string().default('claude-haiku-5-5'),
    AI_MODEL_ANALYST: z.string().default('claude-sonnet-5-5'),

    RESEND_API_KEY: secret,
    EMAIL_FROM: z.string().optional(),

    SESSION_SECRET: secret,
    APP_URL: z.url().default('http://localhost:3000'),
    API_HOST: z.string().optional(),
    ADMIN_EMAILS: z
      .string()
      .default('')
      .transform((list) =>
        list
          .split(',')
          .map((email) => email.trim().toLowerCase())
          .filter((email) => email !== ''),
      )
      .pipe(z.array(z.email())),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
  })
  .superRefine((env, ctx) => {
    const requireWhen = (key: keyof typeof env, reason: string) => {
      if (env[key] === undefined) {
        ctx.addIssue({ code: 'custom', path: [key], message: `required ${reason}` });
      }
    };

    if (env.DATA_MODE === 'live') {
      requireWhen('COINGECKO_API_KEY', 'when DATA_MODE=live');
    }
    if (env.TELEGRAM_MODE === 'webhook' && env.TELEGRAM_BOT_TOKEN !== undefined) {
      requireWhen('TELEGRAM_WEBHOOK_SECRET', 'when TELEGRAM_MODE=webhook');
      requireWhen('TELEGRAM_WEBHOOK_PATH_SECRET', 'when TELEGRAM_MODE=webhook');
    }
  });

export type Env = z.infer<typeof envSchema>;

export const ENV_KEYS: readonly string[] = Object.keys(envSchema.shape);

/** Carries variable names and reasons only, never the values. */
export class EnvValidationError extends Error {
  readonly variables: readonly string[];

  constructor(issues: readonly { variable: string; message: string }[]) {
    const lines = issues.map((issue) => `  ${issue.variable}: ${issue.message}`);
    super(`Invalid environment:\n${lines.join('\n')}`);
    this.name = 'EnvValidationError';
    this.variables = issues.map((issue) => issue.variable);
  }
}

export function parseEnv(source: Readonly<Record<string, string | undefined>>): Env {
  // `KEY=` in a .env file means "not set".
  const present = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const result = envSchema.safeParse(present);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => ({
        variable: String(issue.path[0]),
        message: issue.message,
      })),
    );
  }
  return result.data;
}

/** Call once at process start so a bad configuration fails fast. */
export function loadEnv(): Env {
  return parseEnv(process.env);
}
