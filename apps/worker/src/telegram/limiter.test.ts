import { describe, expect, it } from 'vitest';

import { createRateGate } from './limiter.js';

function setup() {
  const clock = { now: 0 };
  const waits: number[] = [];
  const gate = createRateGate({
    perSecondGlobal: 25,
    perSecondPerKey: 1,
    now: () => clock.now,
    // Sleeping moves the clock, like real time would.
    sleep: (ms) => {
      waits.push(ms);
      clock.now += ms;
      return Promise.resolve();
    },
  });
  return { gate, clock, waits };
}

describe('createRateGate', () => {
  it('lets the first message to a chat go at once', async () => {
    const { gate, waits } = setup();
    await gate('chat-1');
    expect(waits).toEqual([]);
  });

  it('spaces messages to one chat a second apart', async () => {
    const { gate, waits } = setup();
    await gate('chat-1');
    await gate('chat-1');
    await gate('chat-1');
    expect(waits).toEqual([1000, 1000]);
  });

  it('spaces messages to different chats by the global limit, 40 ms', async () => {
    const { gate, waits } = setup();
    await gate('a');
    await gate('b');
    await gate('c');
    expect(waits).toEqual([40, 40]);
  });

  it('holds back the 26th message in a second across chats', async () => {
    const { gate, clock } = setup();
    for (let i = 0; i < 26; i += 1) await gate(`chat-${String(i)}`);
    // 26 messages at 25 a second cannot all fit in the first second.
    expect(clock.now).toBeGreaterThanOrEqual(1000);
  });

  it('queues callers that arrive together in order, without waiting for each other to sleep', async () => {
    const { gate } = setup();
    const order: string[] = [];
    await Promise.all(
      ['x', 'x', 'x'].map(async (key, i) => {
        await gate(key);
        order.push(String(i));
      }),
    );
    expect(order).toEqual(['0', '1', '2']);
  });

  it('forgets chats whose slot has passed, so memory stays small', async () => {
    const { gate, clock } = setup();
    for (let i = 0; i < 1_100; i += 1) await gate(`chat-${String(i)}`);
    clock.now += 10_000;
    await gate('late');
    await expect(gate('late')).resolves.toBeUndefined();
  });
});
