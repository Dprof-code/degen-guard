import { describe, expect, it, vi } from 'vitest';

import { fanoutRiskEvent, type FanoutDeps } from './fanout.js';

const NOW = new Date('2026-12-09T12:00:00Z');

function setup(event: Awaited<ReturnType<FanoutDeps['readEvent']>>) {
  const fanOut = vi.fn<FanoutDeps['fanOut']>(() =>
    Promise.resolve({ created: 2, superseded: 0, eventIds: ['a1', 'b1'] }),
  );
  const resolve = vi.fn(() => Promise.resolve({ count: 2, ids: ['a1', 'b1'] }));
  const enqueueDelivery = vi.fn<FanoutDeps['enqueueDelivery']>(() => Promise.resolve());
  const deps: FanoutDeps = {
    readEvent: () => Promise.resolve(event),
    fanOut,
    resolve,
    enqueueDelivery,
    now: () => NOW,
  };
  return { deps, fanOut, resolve, enqueueDelivery };
}

const active = {
  ruleCode: 'R_LIQ_DROP_FAST',
  severity: 'critical' as const,
  evidence: { ratio: 0.54, before: 100000, after: 54000 },
  symbol: 'XYZ',
  isSimulated: false,
  state: 'active',
};

describe('fanoutRiskEvent', () => {
  it('writes the message and fans out', async () => {
    const { deps, fanOut } = setup(active);
    expect(await fanoutRiskEvent(deps, { riskEventId: 'e1', kind: 'opened' })).toEqual({
      created: 2,
      superseded: 0,
    });
    expect(fanOut).toHaveBeenCalledTimes(1);
    const [id, message, now] = fanOut.mock.calls[0] ?? [];
    expect(id).toBe('e1');
    expect(message?.title).toBe('Liquidity on $XYZ fell quickly');
    expect(message?.plainSummary).toContain('fell 46% in 15 minutes ($100,000 to $54,000)');
    expect(now).toEqual(NOW);
  });

  it('labels simulated events', async () => {
    const { deps, fanOut } = setup({ ...active, isSimulated: true });
    await fanoutRiskEvent(deps, { riskEventId: 'e1', kind: 'escalated' });
    expect(fanOut.mock.calls[0]?.[1].title.startsWith('[SIMULATION] ')).toBe(true);
  });

  it('queues a Telegram delivery for each event it made, at the risk event severity', async () => {
    const { deps, enqueueDelivery } = setup(active);
    await fanoutRiskEvent(deps, { riskEventId: 'e1', kind: 'opened' });
    expect(enqueueDelivery).toHaveBeenCalledTimes(2);
    expect(enqueueDelivery).toHaveBeenCalledWith('a1', 'ALERT', 'critical');
    expect(enqueueDelivery).toHaveBeenCalledWith('b1', 'ALERT', 'critical');
  });

  it('queues resolution messages for the events a resolved risk event closed', async () => {
    const { deps, enqueueDelivery } = setup(active);
    await fanoutRiskEvent(deps, { riskEventId: 'e1', kind: 'resolved' });
    expect(enqueueDelivery).toHaveBeenCalledWith('a1', 'RESOLVED', 'high');
    expect(enqueueDelivery).toHaveBeenCalledWith('b1', 'RESOLVED', 'high');
  });

  it('queues nothing when the risk event is not active', async () => {
    const { deps, enqueueDelivery } = setup({ ...active, state: 'resolved' });
    await fanoutRiskEvent(deps, { riskEventId: 'e1', kind: 'opened' });
    expect(enqueueDelivery).not.toHaveBeenCalled();
  });

  it('closes the alert events of a resolved risk event instead', async () => {
    const { deps, fanOut, resolve } = setup(active);
    expect(await fanoutRiskEvent(deps, { riskEventId: 'e1', kind: 'resolved' })).toEqual({
      resolved: 2,
    });
    expect(resolve).toHaveBeenCalledWith('e1');
    expect(fanOut).not.toHaveBeenCalled();
  });

  it('does nothing for an event that is gone or no longer active', async () => {
    for (const event of [
      null,
      { ...active, state: 'resolved' },
      { ...active, ruleCode: 'R_NOPE' },
    ]) {
      const { deps, fanOut } = setup(event);
      expect(await fanoutRiskEvent(deps, { riskEventId: 'e1', kind: 'opened' })).toEqual({
        created: 0,
        superseded: 0,
      });
      expect(fanOut).not.toHaveBeenCalled();
    }
  });
});
