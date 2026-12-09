import { describe, expect, it } from 'vitest';

import { startReplayJobSchema, stopReplayJobSchema } from './monitoring.js';

const MINT = '6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx';

describe('startReplayJobSchema', () => {
  it('takes a scenario name or a recorded mint, with an optional speed', () => {
    expect(
      startReplayJobSchema.safeParse({ scenario: 'liquidity-drain-demo', speed: 10 }).success,
    ).toBe(true);
    expect(startReplayJobSchema.safeParse({ mint: MINT }).success).toBe(true);
  });

  it('refuses both, neither, and names that could leave the scenarios folder', () => {
    expect(startReplayJobSchema.safeParse({ scenario: 'a', mint: MINT }).success).toBe(false);
    expect(startReplayJobSchema.safeParse({}).success).toBe(false);
    for (const scenario of ['../secrets', 'a/b', 'A', '']) {
      expect(startReplayJobSchema.safeParse({ scenario }).success).toBe(false);
    }
  });

  it('refuses a mint that is not an address, and a speed outside 0 to 100', () => {
    expect(startReplayJobSchema.safeParse({ mint: `SIM-${MINT}` }).success).toBe(false);
    expect(startReplayJobSchema.safeParse({ mint: MINT, speed: 0 }).success).toBe(false);
    expect(startReplayJobSchema.safeParse({ mint: MINT, speed: 101 }).success).toBe(false);
  });
});

describe('stopReplayJobSchema', () => {
  it('only stops a SIM- token', () => {
    expect(stopReplayJobSchema.safeParse({ simMint: `SIM-${MINT}` }).success).toBe(true);
    expect(stopReplayJobSchema.safeParse({ simMint: MINT }).success).toBe(false);
  });
});
