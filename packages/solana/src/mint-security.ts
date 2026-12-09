import type { AuthorityStatus, TokenProgram } from '@degenguard/shared';
import {
  permanentDelegateState,
  solanaAccountInfoResponse,
  solanaMintAccountSchema,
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

  return {
    /** The mint as it is onchain now, or null when that cannot be established. */
    async getMintSecurity(mint: string): Promise<MintSecurity | null> {
      if (!ADDRESS.test(mint) && !(options.simulated === true && SIMULATED_ADDRESS.test(mint))) {
        return null;
      }

      let response: Response;
      let body: unknown;
      try {
        if (!(await options.limiter.acquire(timeoutMs)).ok) return null;
        response = await send(options.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'getAccountInfo',
            params: [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }],
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        });
        body = response.ok ? await response.json() : undefined;
      } catch (error) {
        const timedOut = error instanceof Error && error.name === 'TimeoutError';
        return fail({ kind: timedOut ? 'timeout' : 'network' });
      }

      const httpStatus = response.status;
      if (httpStatus === 429) {
        const seconds = Number(response.headers.get('retry-after'));
        await options.limiter.pause(seconds > 0 ? seconds * 1000 : 30_000).catch(() => undefined);
        return fail({ kind: 'rate_limited', httpStatus });
      }
      if (!response.ok) return fail({ kind: 'http_error', httpStatus });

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
  };
}

export type SolanaRpc = ReturnType<typeof createSolanaRpc>;
