import { describe, expect, it } from 'vitest';

import { isHeartbeatFresh } from './health.js';

const now = new Date('2026-12-08T12:02:00Z');

describe('isHeartbeatFresh', () => {
  it.each([
    ['2026-12-08T12:01:45Z', true],
    ['2026-12-08T12:01:00Z', true],
    ['2026-12-08T12:00:59Z', false],
    [null, false],
  ])('%s → %s', (stored, fresh) => {
    expect(isHeartbeatFresh(stored, now)).toBe(fresh);
  });
});
