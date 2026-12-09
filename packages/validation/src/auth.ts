import { IdentityProvider, isSolanaAddress, Severity, UserRole } from '@degenguard/shared';
import { z } from 'zod';

// TDD §6.4. Email addresses are compared in lower case.
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const emailStartSchema = z.object({ email, link: z.boolean().default(false) });
export const emailStartResponseSchema = z.object({
  sent: z.literal(true),
  expiresInSeconds: z.number(),
  resendAllowedInSeconds: z.number(),
});

export const emailVerifySchema = z.object({
  email,
  code: z.string().regex(/^\d{6}$/),
  link: z.boolean().default(false),
});

const identity = z.object({ provider: z.enum(IdentityProvider), subject: z.string() });

export const signInResponseSchema = z.object({
  user: z.object({
    id: z.string(),
    role: z.enum(UserRole),
    identities: z.array(identity),
  }),
  isNewUser: z.boolean(),
});

export const timezoneSchema = z.string().refine((zone) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}, 'Not a known time zone');

export const settingsSchema = z.object({
  defaultExitSizeUsd: z.string(),
  telegramMinSeverity: z.enum(Severity),
  hideCriticalDefault: z.boolean(),
  timezone: z.string(),
});

export const settingsPatchSchema = z
  .object({
    defaultExitSizeUsd: z
      .number()
      .min(10)
      .max(1_000_000)
      .transform((value) => value.toFixed(2)),
    telegramMinSeverity: z.enum(Severity),
    hideCriticalDefault: z.boolean(),
    timezone: timezoneSchema,
  })
  .partial()
  .strict();

export const meResponseSchema = z.object({
  user: z.object({
    id: z.string(),
    role: z.enum(UserRole),
    displayName: z.string().nullable(),
    createdAt: z.string(),
  }),
  identities: z.array(identity.extend({ id: z.string(), verifiedAt: z.string() })),
  settings: settingsSchema,
  telegram: z.object({
    linked: z.boolean(),
    status: z.string().nullable(),
    username: z.string().nullable(),
  }),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const walletNonceSchema = z.object({ publicKey: z.string().refine(isSolanaAddress) });
export const walletNonceResponseSchema = z.object({
  nonce: z.string(),
  message: z.string(),
  expiresAt: z.string(),
});
export const walletVerifySchema = z.object({
  publicKey: z.string().refine(isSolanaAddress),
  message: z.string().max(1000),
  signature: z.string().max(200),
  link: z.boolean().default(false),
});

// The signed fields are whatever Telegram sent, so unknown ones are kept for the check.
export const telegramVerifySchema = z.looseObject({
  id: z.number().int().positive(),
  auth_date: z.number().int(),
  hash: z.string().max(100),
  link: z.boolean().default(false),
});
