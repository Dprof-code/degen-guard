// Keeps us under the Bot API limits (MONITORING §11.2): 25 messages a second overall and one
// a second to any one chat. Each caller reserves the next free slot at once, so callers that
// arrive together are spaced out in the order they came.
export type RateGateOptions = {
  perSecondGlobal: number;
  perSecondPerKey: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};

export function createRateGate(options: RateGateOptions) {
  const globalGap = 1000 / options.perSecondGlobal;
  const keyGap = 1000 / options.perSecondPerKey;
  let globalNext = 0;
  const keyNext = new Map<string, number>();

  return async (key: string): Promise<void> => {
    const now = options.now();
    const at = Math.max(now, globalNext, keyNext.get(key) ?? 0);
    globalNext = at + globalGap;
    keyNext.set(key, at + keyGap);
    // Slots in the past mean nothing, so the map does not grow without end.
    if (keyNext.size > 1_000) {
      for (const [k, next] of keyNext) if (next <= now) keyNext.delete(k);
    }
    if (at > now) await options.sleep(at - now);
  };
}
