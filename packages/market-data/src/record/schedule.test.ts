import { describe, expect, it } from 'vitest';

import { recordingTicks } from './schedule.js';

describe('recordingTicks', () => {
  const ticks = recordingTicks(30);
  const times = (task: string) =>
    ticks.filter((tick) => (tick.tasks as string[]).includes(task)).map((tick) => tick.atS);

  it('refreshes pools every 30 seconds, including both ends', () => {
    expect(times('pools')).toHaveLength(61);
    expect(ticks.at(-1)?.atS).toBe(1800);
  });

  it('follows the T1 intervals for the slower inputs', () => {
    expect(times('candles')).toEqual([0, 300, 600, 900, 1200, 1500, 1800]);
    expect(times('trades')).toEqual(times('candles'));
    expect(times('security')).toEqual([0, 1800]);
    expect(times('holders')).toEqual([0]);
  });

  it('starts with every input', () => {
    expect(ticks[0]?.tasks).toEqual([
      'pools',
      'candles',
      'trades',
      'security',
      'holders',
      'quotes',
    ]);
  });
});
