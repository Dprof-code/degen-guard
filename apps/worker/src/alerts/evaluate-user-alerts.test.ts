import type { AlertEvaluationSave, EvaluableAlert } from '@degenguard/database';
import type { Sources } from '@degenguard/market-data';
import { describe, expect, it, vi } from 'vitest';

import { mintOf, NOW, sourcesFor } from '../monitoring/test-support.js';
import { evaluateUserAlerts, type UserAlertDeps } from './evaluate-user-alerts.js';

const MINT = mintOf('U');
const minutes = (m: number) => new Date(NOW.getTime() + m * 60_000);

/** A pool priced at `price`, fetched at the evaluation time. */
function pricedAt(price: string | null, at: Date): Sources {
  const sources = sourcesFor(MINT, ['pool-1'], at);
  const entry = sources.pools.data[0];
  if (entry) entry.attributes.base_token_price_usd = price;
  return sources;
}

const zoneAlert = (overrides: Partial<EvaluableAlert> = {}): EvaluableAlert => ({
  id: 'alert-1',
  userId: 'user-1',
  type: 'ENTRY_ZONE',
  params: { low: '0.15', high: '0.25' },
  mode: 'repeat',
  cooldownMinutes: 30,
  armed: true,
  epoch: 0,
  clearStreak: 0,
  lastFiredAt: null,
  ...overrides,
});

function harness(alert: EvaluableAlert) {
  const state = { alert, now: NOW, sources: pricedAt('0.2', NOW) as Sources | null };
  const saves: AlertEvaluationSave[] = [];
  const events: AlertEvaluationSave[] = [];
  const dedup = new Set<string>();
  const enqueueDelivery = vi.fn<UserAlertDeps['enqueueDelivery']>(() => Promise.resolve());

  const deps: UserAlertDeps = {
    readSources: () => Promise.resolve(state.sources),
    readHistory: () => Promise.resolve([]),
    readToken: () => Promise.resolve({ id: 'token-1', symbol: 'XYZ', isSimulated: false }),
    readAlerts: () => Promise.resolve([state.alert]),
    readThesisState: () => Promise.resolve(null),
    enqueueDelivery,
    save: (save) => {
      saves.push(save);
      let eventId: string | null = null;
      if (save.fire) {
        // The same alert and epoch can only make one event.
        const key = `${save.alertId}:${String(save.next.epoch)}`;
        if (!dedup.has(key)) {
          dedup.add(key);
          events.push(save);
          eventId = `event-${String(events.length)}`;
        }
      }
      if (!save.skipped) {
        state.alert = {
          ...state.alert,
          ...save.next,
          ...(eventId ? { lastFiredAt: save.now } : {}),
        };
      }
      return Promise.resolve({
        eventId,
        resolved: save.resolve ? 1 : 0,
        resolvedIds: save.resolve ? ['closed-event'] : [],
      });
    },
    now: () => state.now,
  };
  const at = (minute: number, price: string | null) => {
    state.now = minutes(minute);
    state.sources = pricedAt(price, state.now);
    return evaluateUserAlerts(deps, { mint: MINT });
  };
  return { deps, state, saves, events, at, enqueueDelivery };
}

describe('evaluateUserAlerts', () => {
  it('an entry zone fires one warning, holds back inside the cooldown, and fires again after re-arming', async () => {
    const h = harness(zoneAlert());
    expect(await h.at(0, '0.2')).toMatchObject({ fired: 1 });
    expect(h.events).toHaveLength(1);
    expect(h.events[0]?.fire).toMatchObject({ severity: 'warning' });
    expect(h.events[0]?.fire?.title).toBe('$XYZ is in your price zone');

    // Still in the zone: no second event.
    expect(await h.at(1, '0.21')).toMatchObject({ fired: 0 });

    // Leaves the zone: the alert re-arms with a new epoch.
    await h.at(2, '0.5');
    expect(h.state.alert).toMatchObject({ armed: true, epoch: 1 });

    // Back in the zone 10 minutes after the first event: the cooldown holds it back.
    expect(await h.at(10, '0.2')).toMatchObject({ fired: 0 });
    expect(h.events).toHaveLength(1);
    expect(h.state.alert.armed).toBe(true);

    // After the cooldown the alert fires again.
    expect(await h.at(31, '0.2')).toMatchObject({ fired: 1 });
    expect(h.events).toHaveLength(2);
  });

  it('missing pool data fires nothing and leaves the armed state alone', async () => {
    const h = harness(zoneAlert());
    const outcome = await h.at(0, null);
    expect(outcome).toMatchObject({ status: 'done', fired: 0, unknown: 1 });
    expect(h.events).toHaveLength(0);
    expect(h.saves[0]).toMatchObject({ skipped: true, conditionValue: null });
    expect(h.state.alert).toMatchObject({ armed: true, epoch: 0, clearStreak: 0 });
  });

  it('missing data in the middle of a firing alert does not re-arm or fire it', async () => {
    const h = harness(zoneAlert());
    await h.at(0, '0.2');
    await h.at(1, null);
    expect(h.state.alert).toMatchObject({ armed: false, epoch: 0 });
    expect(h.events).toHaveLength(1);
  });

  it('resolves the open event after two evaluations with the condition false', async () => {
    const h = harness(zoneAlert());
    await h.at(0, '0.2');
    const first = await h.at(2, '0.5');
    expect(first).toMatchObject({ resolved: 0 });
    const second = await h.at(4, '0.5');
    expect(second).toMatchObject({ resolved: 1 });
    expect(h.saves.at(-1)?.resolve).toBe(true);
  });

  it('queues a Telegram delivery for a fired event and one for its resolution', async () => {
    const h = harness(zoneAlert());
    await h.at(0, '0.2');
    expect(h.enqueueDelivery).toHaveBeenCalledTimes(1);
    expect(h.enqueueDelivery).toHaveBeenLastCalledWith('event-1', 'ALERT', 'warning');
    await h.at(2, '0.5');
    await h.at(4, '0.5');
    expect(h.enqueueDelivery).toHaveBeenCalledTimes(2);
    expect(h.enqueueDelivery).toHaveBeenLastCalledWith('closed-event', 'RESOLVED', 'high');
  });

  it('queues nothing when nothing fired or resolved', async () => {
    const h = harness(zoneAlert());
    await h.at(0, '0.9');
    expect(h.enqueueDelivery).not.toHaveBeenCalled();
  });

  it('a repeated job for the same moment makes a single event', async () => {
    const h = harness(zoneAlert());
    await h.at(0, '0.2');
    // The job runs again before its first save was stored: it still sees the armed alert.
    const stale = { ...zoneAlert() };
    h.state.alert = stale;
    expect(await evaluateUserAlerts(h.deps, { mint: MINT })).toMatchObject({ fired: 0 });
    expect(h.events).toHaveLength(1);
  });

  it('a once alert is reported as fired so the store can mark it FIRED', async () => {
    const h = harness(zoneAlert({ mode: 'once' }));
    await h.at(0, '0.2');
    expect(h.events[0]?.mode).toBe('once');
  });

  it('skips unknown tokens, tokens with no alerts and tokens with nothing cached', async () => {
    const h = harness(zoneAlert());
    expect(
      await evaluateUserAlerts(
        { ...h.deps, readToken: () => Promise.resolve(null) },
        { mint: MINT },
      ),
    ).toEqual({
      status: 'skipped',
      reason: 'unknown_token',
    });
    expect(
      await evaluateUserAlerts(
        { ...h.deps, readAlerts: () => Promise.resolve([]) },
        { mint: MINT },
      ),
    ).toEqual({
      status: 'skipped',
      reason: 'no_alerts',
    });
    expect(
      await evaluateUserAlerts(
        { ...h.deps, readSources: () => Promise.resolve(null) },
        { mint: MINT },
      ),
    ).toEqual({
      status: 'skipped',
      reason: 'no_sources',
    });
  });
});
