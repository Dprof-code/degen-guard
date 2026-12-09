// Scenario files (MONITORING §14): a recording plus changes that happen at set times.
import { z } from 'zod';
import { parse } from 'yaml';

/**
 * What a step may change (DECISIONS D-146). Each name maps to one field of the recorded
 * pool data in `transform.ts`; a name outside this list is an error, not ignored.
 */
export const STEP_KEYS = [
  'liquidityUsd',
  'priceUsd',
  'priceChangeH1',
  'priceChangeH24',
  'volumeH1',
  'sellShareH1',
  'sellerSurge',
  /** 1 puts an authority on the mint, 0 removes it (recorded onchain data). */
  'mintAuthorityActive',
  'freezeAuthorityActive',
] as const;
export type StepKey = (typeof STEP_KEYS)[number];

const stepKey = z.enum(STEP_KEYS);
const values = z.partialRecord(stepKey, z.number());

const offset = z
  .string()
  .regex(/^\d{2}:[0-5]\d:[0-5]\d$/, 'Use HH:MM:SS')
  .transform((text) => {
    const [h = 0, m = 0, s = 0] = text.split(':').map(Number);
    return ((h * 60 + m) * 60 + s) * 1000;
  });

/** What can be switched off for a while (D-155). Telegram is the bot's side, not a provider. */
export const OUTAGE_TARGETS = ['coingecko', 'jupiter', 'solana', 'telegram'] as const;
export type OutageTarget = (typeof OUTAGE_TARGETS)[number];
const targets = z.array(z.enum(OUTAGE_TARGETS)).min(1);

const stepSchema = z
  .object({
    at: offset,
    multiply: values.optional(),
    set: values.optional(),
    /** Starts failing from this time, until a step lists it under `recover`. */
    fail: targets.optional(),
    recover: targets.optional(),
  })
  .strict()
  .superRefine((step, ctx) => {
    if (!step.multiply && !step.set && !step.fail && !step.recover) {
      ctx.addIssue({ code: 'custom', message: 'A step needs multiply, set, fail or recover' });
    }
    for (const key of ['mintAuthorityActive', 'freezeAuthorityActive'] as const) {
      const value = step.set?.[key];
      if (value !== undefined && value !== 0 && value !== 1) {
        ctx.addIssue({ code: 'custom', message: `${key} is 0 or 1` });
      }
      if (step.multiply?.[key] !== undefined) {
        ctx.addIssue({ code: 'custom', message: `${key} can be set, not multiplied` });
      }
    }
    for (const [key, factor] of Object.entries(step.multiply ?? {})) {
      if (factor < 0)
        ctx.addIssue({ code: 'custom', message: `multiply ${key} must not be negative` });
    }
    const share = step.set?.sellShareH1;
    if (share !== undefined && (share < 0 || share > 1)) {
      ctx.addIssue({ code: 'custom', message: 'sellShareH1 is a share between 0 and 1' });
    }
  });

const scenarioFile = z
  .object({
    name: z.string().min(1),
    description: z.string().min(1).max(300).optional(),
    base: z.string().min(1),
    token_label: z.string().min(1).max(32).optional(),
    speed: z.number().positive().max(100).default(1),
    steps: z.array(stepSchema).default([]),
  })
  .strict();

export type ScenarioStep = z.output<typeof stepSchema>;
export type Scenario = {
  name: string;
  description: string | null;
  /** Folder of the recording, relative to the repository. */
  base: string;
  tokenLabel: string | null;
  speed: number;
  steps: ScenarioStep[];
};

/** Reads a scenario file. Throws with the first problem named, so a typo is easy to find. */
export function parseScenario(text: string): Scenario {
  const result = scenarioFile.safeParse(parse(text));
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue ? issue.path.join('.') : '';
    throw new Error(
      `invalid scenario${where ? ` at ${where}` : ''}: ${issue?.message ?? 'unreadable'}`,
    );
  }
  const file = result.data;
  for (let i = 1; i < file.steps.length; i += 1) {
    const [previous, current] = [file.steps[i - 1], file.steps[i]];
    if (previous && current && current.at < previous.at) {
      throw new Error(`invalid scenario at steps.${String(i)}.at: steps must be in time order`);
    }
  }
  return {
    name: file.name,
    description: file.description ?? null,
    base: file.base,
    tokenLabel: file.token_label ?? null,
    speed: file.speed,
    steps: file.steps,
  };
}

/** Steps change the data, so it is a simulation; a recording played as it was is not. */
export const isSimulation = (scenario: Scenario | null) =>
  scenario !== null && scenario.steps.length > 0;
