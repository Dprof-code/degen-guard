// At most N messages to one user in each window; the rest of the non-critical ones are
// counted and sent later as one digest (MONITORING §9). Critical events are never held back.
export type CounterStore = {
  /** Adds one to a counter that expires after `ttlSeconds`; returns the count and the wait left. */
  incr: (key: string, ttlSeconds: number) => Promise<{ count: number; ttlMs: number }>;
  /** True for the first caller until the key expires. */
  claim: (key: string, ttlMs: number) => Promise<boolean>;
  get: (key: string) => Promise<number>;
  clear: (key: string) => Promise<void>;
};

export type Admission =
  | { send: true }
  /** `digestInMs` is set for the first held-back message of a window: queue the digest then. */
  | { send: false; digestInMs: number | null };

export function createThrottle(
  store: CounterStore,
  options: { max: number; windowSeconds: number },
) {
  return {
    async admit(userId: string, critical: boolean): Promise<Admission> {
      const { count, ttlMs } = await store.incr(`sent:${userId}`, options.windowSeconds);
      if (critical || count <= options.max) return { send: true };
      // The digest outlives the window a little, so it is sent after the window has reset.
      await store.incr(`digest:${userId}`, options.windowSeconds * 2);
      const first = await store.claim(`digest-job:${userId}`, ttlMs + 5_000);
      return { send: false, digestInMs: first ? ttlMs + 1_000 : null };
    },
    digestCount: (userId: string) => store.get(`digest:${userId}`),
    clearDigest: (userId: string) => store.clear(`digest:${userId}`),
  };
}
