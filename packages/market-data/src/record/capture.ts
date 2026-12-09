import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export type RecordedProvider = 'coingecko' | 'jupiter' | 'solana';

export type RecordedResponse = {
  sequence: number;
  provider: RecordedProvider;
  kind: string;
  /** What was asked, without host, headers or credentials. */
  request: Record<string, unknown>;
  fetchedAt: string;
  status: number;
  body: unknown;
};

const COINGECKO_KINDS: [RegExp, string][] = [
  [/\/tokens\/[^/]+\/info$/, 'token_info'],
  [/\/tokens\/[^/]+\/pools$/, 'token_pools'],
  [/\/tokens\/[^/]+\/top_holders$/, 'top_holders'],
  [/\/tokens\/[^/]+\/holders_chart$/, 'holders_chart'],
  [/\/tokens\/[^/]+$/, 'token'],
  [/\/pools\/multi\/[^/]+$/, 'pools_multi'],
  [/\/pools\/[^/]+\/ohlcv\/[^/]+$/, 'ohlcv'],
  [/\/pools\/[^/]+\/trades$/, 'trades'],
  [/\/pools\/[^/]+$/, 'pool'],
];

/** null means the response is not recorded. */
export function describeRequest(provider: RecordedProvider, url: URL, requestBody: unknown) {
  // An RPC address carries the key, so only the call itself is kept.
  if (provider === 'solana') {
    const call = JSON.parse(String(requestBody)) as { method?: unknown; params?: unknown };
    return { kind: 'mint_account', request: { method: call.method, params: call.params } };
  }

  const query = Object.fromEntries(url.searchParams);
  if (provider === 'jupiter') {
    return { kind: 'quote', request: { path: url.pathname, query } };
  }

  // Only market data: `/key` describes our own account.
  const start = url.pathname.indexOf('/onchain/');
  if (start === -1) return null;
  const path = url.pathname.slice(start);
  const kind = COINGECKO_KINDS.find(([pattern]) => pattern.test(path))?.[1] ?? 'other';
  return { kind, request: { path, query } };
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

// These statuses may not carry a body.
const NO_BODY = new Set([204, 205, 304]);

export type RecordingWriter = ReturnType<typeof createRecordingWriter>;

export function createRecordingWriter(options: {
  directory: string;
  /** Values that must never reach disk. */
  secrets: readonly string[];
  fetch?: typeof fetch;
  now?: () => Date;
}) {
  const send = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());
  const secrets = options.secrets.filter((secret) => secret.length >= 8);
  const saved: Record<string, number> = {};
  const problems: string[] = [];
  let sequence = 0;
  let non200 = 0;

  async function save(
    provider: RecordedProvider,
    answer: { status: number; text: string },
    url: URL,
    sent: unknown,
  ) {
    const described = describeRequest(provider, url, sent);
    if (!described) return;
    const { kind, request } = described;
    const entry: RecordedResponse = {
      sequence: (sequence += 1),
      provider,
      kind,
      request,
      fetchedAt: now().toISOString(),
      status: answer.status,
      body: parse(answer.text),
    };
    const json = JSON.stringify(entry, null, 2);
    if (secrets.some((secret) => json.includes(secret))) {
      problems.push(`${kind} #${String(entry.sequence)} not saved: it contained a key`);
      return;
    }
    const folder = join(options.directory, provider);
    await mkdir(folder, { recursive: true });
    const file = `${String(entry.sequence).padStart(5, '0')}-${kind}.json`;
    await writeFile(join(folder, file), `${json}\n`);
    saved[kind] = (saved[kind] ?? 0) + 1;
    if (answer.status !== 200) non200 += 1;
  }

  return {
    /**
     * A `fetch` that keeps a copy of every response. The body is read here and handed back
     * in a new response: `clone()` can leave the original unreadable once the copy is
     * garbage collected.
     */
    fetchFor(provider: RecordedProvider): typeof fetch {
      return async (input, init) => {
        const response = await send(input, init);
        const url = new URL(input instanceof Request ? input.url : input);
        const { status, statusText, headers } = response;
        const text = await response.text();
        try {
          await save(provider, { status, text }, url, init?.body);
        } catch (error) {
          // The error name only: a message can quote the request.
          const name = error instanceof Error ? error.name : 'unknown';
          problems.push(`${provider} response not saved: ${name}`);
        }
        return new Response(NO_BODY.has(status) ? null : text, { status, statusText, headers });
      };
    },
    summary: () => ({ saved: { ...saved }, non200, problems: [...problems] }),
  };
}
