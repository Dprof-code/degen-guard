import { DEFAULT_LIMITS, memoryBudget, type ClaudeClient } from '@degenguard/ai';
import type { AlertEventSource, TokenSource } from '@degenguard/database';
import { describe, expect, it } from 'vitest';

import type { InsightStore, NewInsight, StoredInsight } from '../ai/store.js';
import { buildApp } from '../app.js';
import { memoryAuthStore, memoryKeyValue } from '../auth/memory.js';
import { fakeSystem } from '../test-support.js';

const ORIGIN = 'http://localhost:3000';
const MINTS = [
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
] as const;
const UNKNOWN = '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';
const EVENT = '0193a000-0000-7000-8000-000000000001';

const token = (mint: string): TokenSource => ({
  tokenId: `t-${mint}`,
  mint,
  isSimulated: false,
  input: {
    symbol: 'TEST',
    asOf: '2026-12-09T12:00:00.000Z',
    scores: { entry: 71, safety: 58, exitability: 88 },
    labels: { entry: 'Decent setup', safety: 'Some caution', exitability: 'Easy to sell' },
    liquidityUsd: 245000,
    volume24hUsd: 610000,
    poolAgeHours: 30,
    priceUsd: 0.5,
    exitSizeUsd: 500,
    exitLossPct: 1.2,
    flags: [],
  },
});

const reply = (summary: string) =>
  JSON.stringify({
    summary,
    whatChanged: [],
    whyItMatters: 'Entry is 71 and Safety is 58.',
    whatToCheck: ['Whether the scores hold after the next refresh'],
    uncertainty: 'Based on data from the last check.',
    evidenceRefs: ['score.entry', 'score.safety'],
  });

async function setup(
  options: {
    replies?: string[];
    limits?: Partial<typeof DEFAULT_LIMITS>;
    hasClient?: boolean;
  } = {},
) {
  const saved: NewInsight[] = [];
  const asked: string[] = [];
  let clock = new Date('2026-12-09T12:00:00Z');
  const client: ClaudeClient = {
    complete: () => {
      const replies = options.replies ?? [reply('Scores are moderate.')];
      const text = replies[Math.min(asked.length, replies.length - 1)] ?? '';
      asked.push(text);
      return Promise.resolve({ text, inputTokens: 100, outputTokens: 50 });
    },
  };
  const store: InsightStore = {
    alertEventSource: (userId, eventId) =>
      Promise.resolve(
        eventId === EVENT && userId === ownerId
          ? ({
              eventId,
              tokenId: 't',
              mint: MINTS[0],
              isSimulated: false,
              input: {
                title: 'Liquidity is falling',
                plainSummary: 'It fell.',
                severity: 'high',
                ruleCode: 'R_LIQ_DROP_FAST',
                detectedAt: '2026-12-09T11:50:00.000Z',
                sourceObservedAt: null,
                evidence: {},
                symbol: 'TEST',
                scores: { entry: 71, safety: 58, exitability: null },
                flags: [],
              },
            } satisfies AlertEventSource)
          : null,
      ),
    tokenSource: (mint, kind) =>
      Promise.resolve(
        mint === UNKNOWN
          ? null
          : kind
            ? {
                ...token(mint),
                input: { ...token(mint).input, change: { kind, before: 70, after: 58 } },
              }
            : token(mint),
      ),
    find: (key) => {
      const hit = [...saved]
        .reverse()
        .find(
          (s) =>
            s.subjectType === key.subjectType &&
            s.subjectId === key.subjectId &&
            s.evidenceHash === key.evidenceHash,
        );
      return Promise.resolve(
        hit
          ? ({
              body: hit.body,
              origin: hit.origin,
              model: hit.model,
              promptVersion: hit.promptVersion,
              createdAt: createdAt.get(hit) ?? clock,
            } satisfies StoredInsight)
          : null,
      );
    },
    save: (insight) => {
      saved.push(insight);
      createdAt.set(insight, clock);
      return Promise.resolve();
    },
  };
  const createdAt = new WeakMap<NewInsight, Date>();
  const sent: { text: string }[] = [];
  let ownerId = '';
  const app = await buildApp({
    logger: false,
    isProduction: false,
    system: fakeSystem(),
    auth: {
      store: memoryAuthStore().store,
      kv: memoryKeyValue(),
      mail: (email) => {
        sent.push(email);
        return Promise.resolve();
      },
      now: () => new Date('2026-12-09T12:00:00Z'),
      isProduction: false,
      adminEmails: [],
      appUrl: ORIGIN,
    },
    ai: {
      store,
      client: options.hasClient === false ? null : client,
      budget: memoryBudget(),
      readLimits: () => Promise.resolve({ ...DEFAULT_LIMITS, ...options.limits }),
      now: () => clock,
    },
  });
  const request = (url: string, payload: object, cookie?: string) =>
    app.inject({
      method: 'POST',
      url: `/api/v1${url}`,
      payload,
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
    });
  const signIn = async (email: string) => {
    await request('/auth/email/start', { email });
    const code = /code is (\d{6})/.exec(sent.at(-1)?.text ?? '')?.[1] ?? '';
    const response = await request('/auth/email/verify', { email, code });
    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { origin: ORIGIN, cookie: `dg_session=${String(response.cookies[0]?.value)}` },
    });
    return {
      cookie: `dg_session=${String(response.cookies[0]?.value)}`,
      id: me.json<{ user: { id: string } }>().user.id,
    };
  };
  return {
    app,
    request,
    signIn,
    saved,
    asked,
    advance: (ms: number) => {
      clock = new Date(clock.getTime() + ms);
    },
    owns: (id: string) => {
      ownerId = id;
    },
    code: (response: { json: () => unknown }) =>
      (response.json() as { error: { code: string } }).error.code,
  };
}

type Explain = {
  insight: { summary: string; model: string; promptVersion: string };
  cached: boolean;
};

describe('POST /ai/explain', () => {
  it('explains a token for a guest, and a second view with unchanged evidence asks nobody', async () => {
    const { app, request, saved, asked } = await setup();
    const first = await request('/ai/explain', { subject: 'token', id: MINTS[0] });
    expect(first.statusCode).toBe(200);
    expect(first.json<Explain>()).toMatchObject({
      cached: false,
      insight: {
        summary: 'Scores are moderate.',
        model: 'claude-haiku-5-5',
        promptVersion: 'explain-v1',
      },
    });
    const second = await request('/ai/explain', { subject: 'token', id: MINTS[0] });
    expect(second.json<Explain>().cached).toBe(true);
    expect(asked).toHaveLength(1);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.evidenceHash).toMatch(/^[0-9a-f]{64}$/);
    await app.close();
  });

  it('gives guests three explanations an hour and then ERR_AI_QUOTA', async () => {
    const { app, request, code } = await setup();
    for (const mint of MINTS.slice(0, 3)) {
      expect((await request('/ai/explain', { subject: 'token', id: mint })).statusCode).toBe(200);
    }
    const over = await request('/ai/explain', { subject: 'token', id: MINTS[3] });
    expect(over.statusCode).toBe(429);
    expect(code(over)).toBe('ERR_AI_QUOTA');
    await app.close();
  });

  it('answers ERR_AI_UNAVAILABLE with AI switched off, or with no key, and asks nobody', async () => {
    for (const options of [{ limits: { enabled: false } }, { hasClient: false }]) {
      const { app, request, asked, code } = await setup(options);
      const response = await request('/ai/explain', { subject: 'token', id: MINTS[0] });
      expect(response.statusCode).toBe(503);
      expect(code(response)).toBe('ERR_AI_UNAVAILABLE');
      expect(asked).toHaveLength(0);
      await app.close();
    }
  });

  it('keeps a template answer for 15 minutes, then asks the model again', async () => {
    const { app, request, asked, advance } = await setup({
      replies: ['nonsense', 'nonsense', reply('Scores are moderate.')],
    });
    const first = await request('/ai/explain', { subject: 'token', id: MINTS[0] });
    expect(first.json<Explain>().insight.model).toBe('template');
    expect(asked).toHaveLength(2);
    expect(
      (await request('/ai/explain', { subject: 'token', id: MINTS[0] })).json<Explain>().cached,
    ).toBe(true);
    advance(16 * 60_000);
    const later = await request('/ai/explain', { subject: 'token', id: MINTS[0] });
    expect(later.json<Explain>()).toMatchObject({
      cached: false,
      insight: { model: 'claude-haiku-5-5' },
    });
    await app.close();
  });

  it('refuses a bad address, and an unknown token is not found', async () => {
    const { app, request, code } = await setup();
    expect(code(await request('/ai/explain', { subject: 'token', id: 'nope' }))).toBe(
      'ERR_INVALID_MINT',
    );
    expect((await request('/ai/explain', { subject: 'token', id: UNKNOWN })).statusCode).toBe(404);
    await app.close();
  });

  it('needs a session for an alert event or a score change', async () => {
    const { app, request } = await setup();
    expect((await request('/ai/explain', { subject: 'alert_event', id: EVENT })).statusCode).toBe(
      401,
    );
    expect(
      (await request('/ai/explain', { subject: 'score_change', id: MINTS[0], scoreKind: 'safety' }))
        .statusCode,
    ).toBe(401);
    await app.close();
  });

  it("explains an owner's alert event, and another user's event is not found", async () => {
    const { app, request, signIn, owns } = await setup();
    const alice = await signIn('a@example.com');
    const bob = await signIn('b@example.com');
    owns(alice.id);
    const mine = await request('/ai/explain', { subject: 'alert_event', id: EVENT }, alice.cookie);
    expect(mine.statusCode).toBe(200);
    expect(mine.json<Explain>().cached).toBe(false);
    expect(
      (await request('/ai/explain', { subject: 'alert_event', id: EVENT }, bob.cookie)).statusCode,
    ).toBe(404);
    await app.close();
  });

  it('explains a score change for a signed-in user and needs the score named', async () => {
    const { app, request, signIn, saved, code } = await setup();
    const alice = await signIn('a@example.com');
    const ok = await request(
      '/ai/explain',
      { subject: 'score_change', id: MINTS[0], scoreKind: 'safety' },
      alice.cookie,
    );
    expect(ok.statusCode).toBe(200);
    expect(saved[0]?.subjectId).toBe(`${MINTS[0]}#safety`);
    const missing = await request(
      '/ai/explain',
      { subject: 'score_change', id: MINTS[0] },
      alice.cookie,
    );
    expect(code(missing)).toBe('ERR_VALIDATION');
    await app.close();
  });

  it('limits a signed-in user per hour', async () => {
    const { app, request, signIn, code } = await setup({ limits: { userRequestsPerHour: 1 } });
    const alice = await signIn('a@example.com');
    expect(
      (await request('/ai/explain', { subject: 'token', id: MINTS[0] }, alice.cookie)).statusCode,
    ).toBe(200);
    const over = await request('/ai/explain', { subject: 'token', id: MINTS[1] }, alice.cookie);
    expect(code(over)).toBe('ERR_AI_QUOTA');
    await app.close();
  });
});
