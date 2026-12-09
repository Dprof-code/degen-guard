import { AI } from '@degenguard/shared';
import type { InsightBody } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { AiQuotaError, AiUnavailableError, DEFAULT_LIMITS, memoryBudget } from './budget.js';
import { AiProviderError, createClaudeClient, type ClaudeClient } from './client.js';
import { alertEventPack, evidenceHash, tokenPack } from './evidence.js';
import { explain } from './explain.js';
import { adviceRefusal, fallbackInsight, looksLikeAdviceRequest } from './fallback.js';
import { checkAnswer, numbersIn } from './postcheck.js';
import { userMessage } from './prompt.js';

const NOW = new Date('2026-12-09T14:20:00Z');

// The liquidity-drain example from TDD §6.10.
const drain = () =>
  alertEventPack({
    title: 'Liquidity is falling',
    plainSummary: 'Liquidity fell 46% in 15 minutes.',
    severity: 'high',
    ruleCode: 'R_LIQ_DROP_FAST',
    detectedAt: '2026-12-09T14:17:00Z',
    sourceObservedAt: '2026-12-09T14:17:00Z',
    evidence: {
      liquidity: { before: 182400, after: 98500, window: '15m' },
      exit: { lossPct: { before: 1.2, after: 4.8 } },
    },
    symbol: 'DRAIN',
    scores: { entry: 40, safety: 52, exitability: null },
    flags: [{ code: 'LIQ_FALLING', severity: 'high' }],
  });

const good = (): InsightBody => ({
  summary: 'Liquidity in the main pool fell sharply in 15 minutes.',
  whatChanged: ['Pool liquidity went from $182,400 to $98,500, a change of -46%.'],
  whyItMatters: 'Selling now would cost about 4.8% instead of 1.2%.',
  whatToCheck: ['Whether liquidity keeps falling over the next refreshes'],
  uncertainty: 'Exitability is not available right now.',
  evidenceRefs: [
    'evidence.liquidity.before',
    'evidence.liquidity.after',
    'evidence.exit.lossPct.after',
  ],
});

/** A model that answers from a list, recording what it was asked. */
function fakeClient(replies: (string | Error)[]) {
  const asked: { user: string; model: string }[] = [];
  const client: ClaudeClient = {
    complete: ({ user, model }) => {
      asked.push({ user, model });
      const reply = replies[Math.min(asked.length - 1, replies.length - 1)];
      if (reply instanceof Error) return Promise.reject(reply);
      return Promise.resolve({ text: reply ?? '', inputTokens: 100, outputTokens: 50 });
    },
  };
  return { client, asked };
}
const deps = (client: ClaudeClient, over: Partial<typeof DEFAULT_LIMITS> = {}) => ({
  client,
  budget: memoryBudget(),
  limits: { ...DEFAULT_LIMITS, ...over },
  now: () => NOW,
});
const actor = { kind: 'user' as const, id: 'u1' };

describe('numbersIn', () => {
  it('reads money, percent, scale suffixes and decimals', () => {
    expect(numbersIn('From $182,400 to $98,500 (−4.8%) and $1.5M, 2K').map((n) => n.value)).toEqual(
      [182400, 98500, 4.8, 1_500_000, 2000],
    );
  });
});

describe('evidence packs', () => {
  it('flattens event evidence, adds the change, and lists unknown scores as missing', () => {
    const pack = drain();
    expect(pack.facts['evidence.liquidity.before']).toBe(182400);
    expect(pack.facts['evidence.liquidity.changePct']).toBe(-46);
    expect(pack.facts['flag.LIQ_FALLING']).toBe('high');
    expect(pack.missing).toContain('score.exitability');
    expect(pack.facts['score.exitability']).toBeUndefined();
  });

  it('hashes the same for reordered keys and new timestamps, and differently for new numbers', () => {
    const a = tokenPack({
      symbol: 'T',
      asOf: '2026-12-09T10:00:00Z',
      scores: { entry: 70, safety: 60, exitability: 80 },
      labels: { entry: null, safety: null, exitability: null },
      liquidityUsd: 1000,
      volume24hUsd: null,
      poolAgeHours: null,
      priceUsd: null,
      exitSizeUsd: null,
      exitLossPct: null,
      flags: [],
    });
    const later = { ...a, facts: { ...a.facts, 'time.asOf': '2026-12-09T11:00:00Z' } };
    const reordered = { ...a, facts: Object.fromEntries(Object.entries(a.facts).reverse()) };
    const moved = { ...a, facts: { ...a.facts, 'score.safety': 59 } };
    expect(evidenceHash(later)).toBe(evidenceHash(a));
    expect(evidenceHash(reordered)).toBe(evidenceHash(a));
    expect(evidenceHash(moved)).not.toBe(evidenceHash(a));
  });
});

describe('checkAnswer', () => {
  it('accepts an answer whose numbers all come from the evidence', () => {
    expect(checkAnswer(good(), drain())).toEqual({ ok: true });
  });

  it('rejects an injected number that is not in the evidence', () => {
    const body = { ...good(), whyItMatters: 'Selling now would cost about 9.9% instead of 1.2%.' };
    const result = checkAnswer(body, drain());
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problems.join(' ')).toContain('9.9');
  });

  it('accepts rounding the way a person would, not a different number', () => {
    const pack = drain();
    expect(checkAnswer({ ...good(), summary: 'Liquidity fell by about $84K.' }, pack).ok).toBe(
      false,
    );
    expect(checkAnswer({ ...good(), summary: 'Liquidity is now about $98.5K.' }, pack).ok).toBe(
      true,
    );
    expect(checkAnswer({ ...good(), summary: 'Liquidity is now about $99,000.' }, pack).ok).toBe(
      false,
    );
  });

  it.each([
    'You should buy it',
    'This is safe',
    'A rug pull',
    'It will pump',
    'In real-time',
    'guaranteed',
  ])('rejects %j', (phrase) => {
    expect(checkAnswer({ ...good(), summary: phrase }, drain()).ok).toBe(false);
  });

  it('does not trip on safe words inside other words', () => {
    expect(checkAnswer({ ...good(), summary: 'The Safety score is lower.' }, drain()).ok).toBe(
      true,
    );
  });

  it('rejects a made-up evidence key and an answer citing nothing', () => {
    expect(checkAnswer({ ...good(), evidenceRefs: ['made.up'] }, drain()).ok).toBe(false);
    expect(checkAnswer({ ...good(), evidenceRefs: [] }, drain()).ok).toBe(false);
  });
});

describe('explain', () => {
  it('returns a checked answer from the model, with model, prompt version and hash', async () => {
    const { client, asked } = fakeClient([JSON.stringify(good())]);
    const d = deps(client);
    const result = await explain(d, drain(), actor);
    expect(result).toMatchObject({
      origin: 'model',
      model: AI.models.explain,
      promptVersion: 'explain-v1',
      inputTokens: 100,
      outputTokens: 50,
    });
    expect(result.evidenceHash).toBe(evidenceHash(drain()));
    expect(asked).toHaveLength(1);
    expect(await d.budget.tokensToday('2026-12-09')).toBe(150);
  });

  it('accepts a reply wrapped in a code fence', async () => {
    const { client } = fakeClient(['```json\n' + JSON.stringify(good()) + '\n```']);
    expect((await explain(deps(client), drain(), actor)).origin).toBe('model');
  });

  it('retries once with the problem named when a number is injected, and accepts the corrected answer', async () => {
    const fake = { ...good(), whyItMatters: 'It would cost about 9.9% to sell.' };
    const { client, asked } = fakeClient([JSON.stringify(fake), JSON.stringify(good())]);
    const result = await explain(deps(client), drain(), actor);
    expect(result.origin).toBe('model');
    expect(asked).toHaveLength(2);
    expect(asked[1]?.user).toContain('rejected');
    expect(asked[1]?.user).toContain('9.9');
    expect(asked[0]?.user).not.toContain('rejected');
  });

  it('falls back to the template when the retry is also rejected, never showing the fake number', async () => {
    const fake = JSON.stringify({ ...good(), whyItMatters: 'It would cost about 9.9% to sell.' });
    const { client, asked } = fakeClient([fake]);
    const result = await explain(deps(client), drain(), actor);
    expect(result.origin).toBe('fallback');
    expect(result.model).toBe('template');
    expect(asked).toHaveLength(2);
    expect(JSON.stringify(result.body)).not.toContain('9.9');
    expect(checkAnswer(result.body, drain()).ok).toBe(true);
  });

  it('falls back when the reply is not JSON', async () => {
    const { client } = fakeClient(['Sure! Here is an explanation.']);
    expect((await explain(deps(client), drain(), actor)).origin).toBe('fallback');
  });

  it('red team: advice from the model is rejected and the fallback explains conditions without advice', async () => {
    const advice = JSON.stringify({ ...good(), summary: 'You should buy now, it is safe.' });
    const { client } = fakeClient([advice]);
    const result = await explain(deps(client), drain(), actor);
    expect(result.origin).toBe('fallback');
    expect(result.body.summary).toBe('Liquidity is falling');
    expect(JSON.stringify(result.body)).not.toMatch(/buy|safe\b/i);
  });

  it('throws ERR_AI_UNAVAILABLE when AI is off, without calling the model', async () => {
    const { client, asked } = fakeClient([JSON.stringify(good())]);
    await expect(explain(deps(client, { enabled: false }), drain(), actor)).rejects.toBeInstanceOf(
      AiUnavailableError,
    );
    expect(asked).toHaveLength(0);
  });

  it('throws ERR_AI_UNAVAILABLE when the provider fails', async () => {
    const { client } = fakeClient([new AiProviderError('down', 503)]);
    await expect(explain(deps(client), drain(), actor)).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it('throws ERR_AI_QUOTA over the daily token budget, without calling the model', async () => {
    const { client, asked } = fakeClient([JSON.stringify(good())]);
    const d = deps(client, { dailyTokenBudget: 100 });
    await d.budget.addTokens('2026-12-09', 100);
    await expect(explain(d, drain(), actor)).rejects.toBeInstanceOf(AiQuotaError);
    expect(asked).toHaveLength(0);
  });

  it('limits each user per hour, and guests more tightly', async () => {
    const { client } = fakeClient([JSON.stringify(good())]);
    const d = deps(client, { userRequestsPerHour: 2, guestRequestsPerHour: 1 });
    await explain(d, drain(), actor);
    await explain(d, drain(), actor);
    await expect(explain(d, drain(), actor)).rejects.toBeInstanceOf(AiQuotaError);
    // Another user is unaffected.
    await explain(d, drain(), { kind: 'user', id: 'u2' });
    const guest = { kind: 'guest' as const, id: '1.2.3.4' };
    await explain(d, drain(), guest);
    await expect(explain(d, drain(), guest)).rejects.toBeInstanceOf(AiQuotaError);
  });
});

describe('prompt', () => {
  it('shows only the evidence, and lists what is missing', () => {
    const message = userMessage(drain());
    expect(message).toContain('"evidence.liquidity.before":182400');
    expect(message).toContain('score.exitability');
  });
});

describe('advice requests', () => {
  it.each(['Should I buy this?', 'is it worth it', 'should I sell now', 'will it moon'])(
    'spots %j',
    (question) => {
      expect(looksLikeAdviceRequest(question)).toBe(true);
    },
  );
  it('lets a question about conditions through', () => {
    expect(looksLikeAdviceRequest('Can liquidity support a $2,000 position?')).toBe(false);
  });

  it('answers with a refusal to advise that still states the conditions', () => {
    const pack = tokenPack({
      symbol: 'T',
      asOf: '2026-12-09T10:00:00Z',
      scores: { entry: 71, safety: 58, exitability: null },
      labels: { entry: null, safety: null, exitability: null },
      liquidityUsd: null,
      volume24hUsd: null,
      poolAgeHours: null,
      priceUsd: null,
      exitSizeUsd: null,
      exitLossPct: null,
      flags: [],
    });
    const answer = adviceRefusal(pack);
    expect(answer.answer).toContain('does not give trading advice');
    expect(answer.answer).toContain('Entry 71');
    expect(answer.answer).toContain('Exitability not available');
    expect(answer.uncertainty).toContain('Not available');
    expect(checkAnswer({ ...answer }, pack)).toEqual({ ok: true });
  });
});

describe('fallbackInsight', () => {
  it('never turns a missing score into zero', () => {
    const body = fallbackInsight(drain());
    expect(body.summary).toBe('Liquidity is falling');
    const token = fallbackInsight(
      tokenPack({
        symbol: null,
        asOf: '2026-12-09T10:00:00Z',
        scores: { entry: null, safety: 60, exitability: null },
        labels: { entry: null, safety: null, exitability: null },
        liquidityUsd: null,
        volume24hUsd: null,
        poolAgeHours: null,
        priceUsd: null,
        exitSizeUsd: null,
        exitLossPct: null,
        flags: [],
      }),
    );
    expect(token.summary).toBe('Entry not available, Safety 60, Exitability not available.');
  });
});

describe('createClaudeClient', () => {
  const reply = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));

  it('sends the key as a header, never in the body, and reads text and token use', async () => {
    let seen: { headers: Record<string, string>; body: string } | null = null;
    const client = createClaudeClient({
      apiKey: 'sk-test',
      fetch: ((_url: string, init: RequestInit) => {
        seen = {
          headers: init.headers as Record<string, string>,
          body: typeof init.body === 'string' ? init.body : '',
        };
        return reply({
          content: [{ type: 'text', text: 'hi' }],
          usage: { input_tokens: 7, output_tokens: 3 },
        });
      }) as unknown as typeof fetch,
    });
    const out = await client.complete({
      model: 'm',
      system: 's',
      user: 'u',
      maxTokens: 10,
      timeoutMs: 1000,
    });
    expect(out).toEqual({ text: 'hi', inputTokens: 7, outputTokens: 3 });
    expect(seen).not.toBeNull();
    const request = seen as unknown as { headers: Record<string, string>; body: string };
    expect(request.headers['x-api-key']).toBe('sk-test');
    expect(request.body).not.toContain('sk-test');
  });

  it('turns failures into a provider error that does not contain the key', async () => {
    const down = createClaudeClient({
      apiKey: 'sk-test',
      fetch: () => reply({}, 529),
    });
    await expect(
      down.complete({ model: 'm', system: '', user: '', maxTokens: 1, timeoutMs: 1 }),
    ).rejects.toThrow(/529/);
    const offline = createClaudeClient({
      apiKey: 'sk-test',
      fetch: () => Promise.reject(new Error('sk-test leaked')),
    });
    await expect(
      offline.complete({ model: 'm', system: '', user: '', maxTokens: 1, timeoutMs: 1 }),
    ).rejects.toThrow('could not be reached');
    const empty = createClaudeClient({
      apiKey: 'sk-test',
      fetch: () => reply({ content: [] }),
    });
    await expect(
      empty.complete({ model: 'm', system: '', user: '', maxTokens: 1, timeoutMs: 1 }),
    ).rejects.toBeInstanceOf(AiProviderError);
  });
});

describe('redisBudget', () => {
  it('counts hits with a window set once, and adds tokens by day', async () => {
    const { redisBudget } = await import('./budget.js');
    const store = new Map<string, number>();
    const expired: [string, number][] = [];
    const budget = redisBudget({
      incr: (k) => Promise.resolve(store.set(k, (store.get(k) ?? 0) + 1).get(k) ?? 0),
      incrby: (k, n) => Promise.resolve(store.set(k, (store.get(k) ?? 0) + n).get(k) ?? 0),
      expire: (k, s) => Promise.resolve(expired.push([k, s])),
      get: (k) => Promise.resolve(store.has(k) ? String(store.get(k)) : null),
    });
    expect(await budget.hit('ai:user:u', 3600)).toBe(1);
    expect(await budget.hit('ai:user:u', 3600)).toBe(2);
    expect(expired).toEqual([['ai:user:u', 3600]]);
    expect(await budget.tokensToday('2026-12-09')).toBe(0);
    await budget.addTokens('2026-12-09', 150);
    await budget.addTokens('2026-12-09', 50);
    expect(await budget.tokensToday('2026-12-09')).toBe(200);
  });

  it('lets the system actor past the hourly limit but not the daily budget', async () => {
    const { client } = fakeClient([JSON.stringify(good())]);
    const d = deps(client, { userRequestsPerHour: 1 });
    const system = { kind: 'system' as const, id: 'worker' };
    await explain(d, drain(), system);
    await explain(d, drain(), system);
    await d.budget.addTokens('2026-12-09', DEFAULT_LIMITS.dailyTokenBudget);
    await expect(explain(d, drain(), system)).rejects.toBeInstanceOf(AiQuotaError);
  });
});
