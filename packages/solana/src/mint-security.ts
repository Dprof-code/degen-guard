import type { AuthorityStatus, TokenProgram } from '@degenguard/shared';
import {
  permanentDelegateState,
  solanaAccountInfoResponse,
  solanaMintAccountSchema,
  solanaTokenAccountsResponse,
  transferFeeState,
  transferHookState,
} from '@degenguard/validation';

export type MintSecurity = {
  mint: string;
  program: TokenProgram;
  decimals: number;
  /** Base units. */
  supply: string;
  mintAuthority: AuthorityStatus;
  freezeAuthority: AuthorityStatus;
  /** null for the original token program, which has no extensions. */
  token2022: {
    permanentDelegate: boolean;
    transferHook: boolean;
    transferFeeBps: number | null;
    extensions: string[];
  } | null;
  observedAt: Date;
};

export type RpcFailure = {
  /** The JSON-RPC method that failed, when it was not the mint check. */
  method?: string;
  kind: 'timeout' | 'network' | 'http_error' | 'rate_limited' | 'invalid_response';
  httpStatus?: number;
};

export type RpcLimiter = {
  acquire: (maxWaitMs: number) => Promise<{ ok: boolean }>;
  pause: (durationMs: number) => Promise<unknown>;
};

export type SolanaRpcOptions = {
  /** Carries the provider key, so it is never logged or put in an error. */
  url: string;
  limiter: RpcLimiter;
  onFailure?: (failure: RpcFailure) => unknown;
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  /** Accept `SIM-` mints. Set by replay only; live clients never do. */
  simulated?: boolean;
};

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
/** A wallet can hold thousands of token accounts, so this read is given longer than a mint check. */
const HOLDINGS_TIMEOUT_MS = 12_000;

export type TokenHolding = {
  mint: string;
  /** Base units, as a whole-number string. */
  amountRaw: string;
  decimals: number;
  /** Amount in tokens as exact decimal text, such as "1253551151.8525". */
  quantity: string;
  program: TokenProgram;
  observedAt: Date;
};

/** 12535511518525 with 4 decimals is "1253551151.8525"; exact, never through a float. */
export function toDecimalString(amount: bigint, decimals: number): string {
  if (decimals === 0) return amount.toString();
  const digits = amount.toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, -decimals);
  const fraction = digits.slice(-decimals).replace(/0+$/, '');
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
/** A replayed mint: a real address renamed with `SIM-`. Only replay accepts it. */
const SIMULATED_ADDRESS = /^SIM-[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const authority = (key: string | null): AuthorityStatus => (key === null ? 'revoked' : 'active');

function isMintAccount(value: unknown): boolean {
  const data = (value as { data?: { parsed?: { type?: unknown } } } | null)?.data;
  return data?.parsed?.type === 'mint';
}

/** Throws when a known extension cannot be read: unknown must not look absent. */
function readExtensions(extensions: { extension: string; state?: unknown }[]) {
  const state = (name: string) => extensions.find((e) => e.extension === name);
  const delegate = state('permanentDelegate');
  const hook = state('transferHook');
  const fee = state('transferFeeConfig');
  const fees = fee && transferFeeState.parse(fee.state);

  return {
    permanentDelegate: delegate
      ? permanentDelegateState.parse(delegate.state).delegate !== null
      : false,
    transferHook: hook ? transferHookState.parse(hook.state).programId !== null : false,
    // The higher of the current and scheduled fee, so a pending raise is not missed.
    transferFeeBps: fees
      ? Math.max(
          fees.olderTransferFee.transferFeeBasisPoints,
          fees.newerTransferFee.transferFeeBasisPoints,
        )
      : null,
    extensions: extensions.map((e) => e.extension),
  };
}

export function parseMintAccount(mint: string, value: unknown, observedAt: Date): MintSecurity {
  const { program, parsed } = solanaMintAccountSchema.parse(value).data;
  const { info } = parsed;
  const isToken2022 = program === 'spl-token-2022';

  return {
    mint,
    program: isToken2022 ? 'token2022' : 'spl',
    decimals: info.decimals,
    supply: info.supply,
    mintAuthority: authority(info.mintAuthority),
    freezeAuthority: authority(info.freezeAuthority),
    token2022: isToken2022 ? readExtensions(info.extensions ?? []) : null,
    observedAt,
  };
}

export function createSolanaRpc(options: SolanaRpcOptions) {
  const send = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 4_000;
  const now = options.now ?? Date.now;

  async function fail(failure: RpcFailure): Promise<null> {
    try {
      await options.onFailure?.(failure);
    } catch {
      // Recording a failure must never become a second failure.
    }
    return null;
  }
  /** One JSON-RPC call. Null, after recording the failure, when no usable answer came back. */
  async function call(
    method: string,
    params: unknown[],
    timeout: number,
  ): Promise<{ body: unknown; httpStatus: number } | null> {
    // The mint check is the default and is recorded without a method name, as before.
    const named = method === 'getAccountInfo' ? {} : { method };
    let response: Response;
    let body: unknown;
    try {
      if (!(await options.limiter.acquire(timeout)).ok) return null;
      response = await send(options.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
      });
      body = response.ok ? await response.json() : undefined;
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      return fail({ kind: timedOut ? 'timeout' : 'network', ...named });
    }

    const httpStatus = response.status;
    if (httpStatus === 429) {
      const seconds = Number(response.headers.get('retry-after'));
      await options.limiter.pause(seconds > 0 ? seconds * 1000 : 30_000).catch(() => undefined);
      return fail({ kind: 'rate_limited', httpStatus, ...named });
    }
    if (!response.ok) return fail({ kind: 'http_error', httpStatus, ...named });
    return { body, httpStatus };
  }

  return {
    /** The mint as it is onchain now, or null when that cannot be established. */
    async getMintSecurity(mint: string): Promise<MintSecurity | null> {
      if (!ADDRESS.test(mint) && !(options.simulated === true && SIMULATED_ADDRESS.test(mint))) {
        return null;
      }
      const answer = await call(
        'getAccountInfo',
        [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }],
        timeoutMs,
      );
      if (!answer) return null;
      const { body, httpStatus } = answer;

      const envelope = solanaAccountInfoResponse.safeParse(body);
      if (!envelope.success) return fail({ kind: 'invalid_response', httpStatus });

      // A missing account or a non-mint is an answer, not a provider fault.
      const { value } = envelope.data.result;
      if (!isMintAccount(value)) return null;
      try {
        return parseMintAccount(mint, value, new Date(now()));
      } catch {
        return fail({ kind: 'invalid_response', httpStatus });
      }
    },

    /**
     * What a wallet holds in the original token program and in Token-2022, one entry per mint
     * with the amounts of its accounts added up. Null when either program could not be read:
     * a partial list must not pass for the whole wallet.
     */
    async getTokenHoldings(owner: string): Promise<TokenHolding[] | null> {
      if (!ADDRESS.test(owner)) return null;
      const byMint = new Map<string, { amount: bigint; decimals: number; token2022: boolean }>();
      for (const [programId, token2022] of [
        [TOKEN_PROGRAM, false],
        [TOKEN_2022_PROGRAM, true],
      ] as const) {
        const answer = await call(
          'getTokenAccountsByOwner',
          [owner, { programId }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
          HOLDINGS_TIMEOUT_MS,
        );
        if (!answer) return null;
        const parsed = solanaTokenAccountsResponse.safeParse(answer.body);
        if (!parsed.success)
          return fail({
            kind: 'invalid_response',
            httpStatus: answer.httpStatus,
            method: 'getTokenAccountsByOwner',
          });
        for (const { account } of parsed.data.result.value) {
          const { mint, tokenAmount } = account.data.parsed.info;
          const amount = BigInt(tokenAmount.amount);
          if (amount === 0n) continue;
          const held = byMint.get(mint);
          byMint.set(mint, {
            amount: (held?.amount ?? 0n) + amount,
            decimals: tokenAmount.decimals,
            token2022,
          });
        }
      }
      const observedAt = new Date(now());
      return [...byMint].map(([mint, held]) => ({
        mint,
        amountRaw: held.amount.toString(),
        decimals: held.decimals,
        quantity: toDecimalString(held.amount, held.decimals),
        program: held.token2022 ? 'token2022' : 'spl',
        observedAt,
      }));
    },
  };
}

export type SolanaRpc = ReturnType<typeof createSolanaRpc>;
