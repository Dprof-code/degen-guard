import type { ReplayRunView, ScenarioInfo } from '@degenguard/validation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ReplayConsole, RunRow, ScenarioCard } from './replay-console';

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>,
  );

const scenario: ScenarioInfo = {
  name: 'liquidity-drain-demo',
  description: 'Liquidity falls.',
  tokenLabel: 'DRAIN-SIM',
  speed: 10,
  steps: 1,
};
const run = (over: Partial<ReplayRunView> = {}): ReplayRunView => ({
  id: '01a25aed-f553-7261-8f26-c59e794726a7',
  scenario: 'liquidity-drain-demo',
  status: 'RUNNING',
  speed: 10,
  simulated: true,
  mint: 'MINT',
  simMint: 'SIM-MINT',
  targetUserId: null,
  error: null,
  startedAt: '2026-12-09T12:00:00.000Z',
  stoppedAt: null,
  purgedAt: null,
  ...over,
});
const row = (over: Partial<ReplayRunView> = {}) =>
  wrap(<RunRow run={run(over)} busy={false} onStop={() => undefined} onPurge={() => undefined} />);

describe('ScenarioCard', () => {
  it('shows the scenario with its own speed and a way to start it', () => {
    const html = wrap(
      <ScenarioCard scenario={scenario} disabled={false} onStarted={() => undefined} />,
    );
    expect(html).toContain('liquidity-drain-demo');
    expect(html).toContain('Liquidity falls.');
    expect(html).toContain('value="10"');
    expect(html).toContain('Start replay');
    expect(html).not.toContain('disabled=""');
  });

  it('caps the default speed at 20, which is all the API accepts', () => {
    const html = wrap(
      <ScenarioCard
        scenario={{ ...scenario, speed: 50 }}
        disabled={false}
        onStarted={() => undefined}
      />,
    );
    expect(html).toContain('value="20"');
  });

  it('cannot start while another replay is running', () => {
    const html = wrap(<ScenarioCard scenario={scenario} disabled onStarted={() => undefined} />);
    expect(html).toContain('disabled=""');
  });
});

describe('RunRow', () => {
  it('lets you stop a run that is playing or starting, and nothing else', () => {
    expect(row()).toContain('Stop');
    expect(row({ status: 'STARTING' })).toContain('Stop');
    expect(row()).not.toContain('Remove its data');
  });

  it('lets you remove the data of a stopped run once', () => {
    expect(row({ status: 'STOPPED' })).toContain('Remove its data');
    const removed = row({ status: 'STOPPED', purgedAt: '2026-12-09T13:00:00.000Z' });
    expect(removed).not.toContain('Remove its data');
    expect(removed).toContain('data removed');
  });

  it('shows why a run failed, with nothing to purge when it never made a token', () => {
    const html = row({ status: 'FAILED', error: 'no such scenario', simMint: null });
    expect(html).toContain('Failed');
    expect(html).toContain('no such scenario');
    expect(html).not.toContain('Remove its data');
  });
});

describe('ReplayConsole', () => {
  it('waits for the account before saying anything about access', () => {
    expect(wrap(<ReplayConsole />)).toContain('Loading');
  });
});
