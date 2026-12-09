import { describe, expect, it } from 'vitest';

import { isSimulation, parseScenario } from './scenario.js';

const FILE = `
name: liquidity-drain-demo
base: fixtures/recordings/MINT/20261209T020425Z
token_label: "DEMO-SIM"
speed: 10
steps:
  - at: "00:06:00"
    multiply: { liquidityUsd: 0.55 }
  - at: "00:06:30"
    set: { sellShareH1: 0.78, sellerSurge: 3.4, priceChangeH1: -22 }
  - at: "00:08:00"
    multiply: { liquidityUsd: 0.6 }
`;

describe('parseScenario', () => {
  it('reads the example from MONITORING §14', () => {
    const scenario = parseScenario(FILE);
    expect(scenario).toMatchObject({
      name: 'liquidity-drain-demo',
      tokenLabel: 'DEMO-SIM',
      speed: 10,
    });
    expect(scenario.steps.map((s) => s.at)).toEqual([360_000, 390_000, 480_000]);
    expect(scenario.steps[1]?.set).toEqual({
      sellShareH1: 0.78,
      sellerSurge: 3.4,
      priceChangeH1: -22,
    });
    expect(isSimulation(scenario)).toBe(true);
  });

  it('treats a file without steps as a plain recording, at speed 1 by default', () => {
    const scenario = parseScenario('name: plain\nbase: fixtures/recordings/M/T\n');
    expect(scenario).toMatchObject({ steps: [], speed: 1, tokenLabel: null });
    expect(isSimulation(scenario)).toBe(false);
    expect(isSimulation(null)).toBe(false);
  });

  const bad: [string, string, RegExp][] = [
    ['an unknown key', 'multiply: { liquidity: 0.5 }', /steps\.0\.multiply/],
    ['a step that changes nothing', '', /A step needs multiply, set, fail or recover/],
    ['a negative factor', 'multiply: { liquidityUsd: -1 }', /must not be negative/],
    ['a share above 1', 'set: { sellShareH1: 1.5 }', /between 0 and 1/],
  ];
  for (const [name, body, message] of bad) {
    it(`refuses ${name}`, () => {
      expect(() =>
        parseScenario(`name: x\nbase: b\nsteps:\n  - at: "00:01:00"\n    ${body}\n`),
      ).toThrow(message);
    });
  }

  it('reads fail and recover lists, and a description', () => {
    const scenario = parseScenario(`
name: s
base: b
description: CoinGecko goes quiet
steps:
  - at: "00:01:00"
    fail: [coingecko, telegram]
  - at: "00:07:00"
    recover: [coingecko]
`);
    expect(scenario.description).toBe('CoinGecko goes quiet');
    expect(scenario.steps[0]?.fail).toEqual(['coingecko', 'telegram']);
    expect(isSimulation(scenario)).toBe(true);
  });

  const withStep = (body: string) => `name: s\nbase: b\nsteps:\n  - at: "00:01:00"\n    ${body}\n`;

  it('refuses an unknown outage target and an empty list', () => {
    expect(() => parseScenario(withStep('fail: [twitter]'))).toThrow();
    expect(() => parseScenario(withStep('fail: []'))).toThrow();
  });

  it('allows authority steps only as 0 or 1 and only with set', () => {
    expect(parseScenario(withStep('set: { mintAuthorityActive: 1 }')).steps).toHaveLength(1);
    expect(() => parseScenario(withStep('set: { mintAuthorityActive: 2 }'))).toThrow(/0 or 1/);
    expect(() => parseScenario(withStep('multiply: { freezeAuthorityActive: 1 }'))).toThrow(
      /set, not multiplied/,
    );
  });

  it('refuses a time that is not HH:MM:SS', () => {
    expect(() =>
      parseScenario(
        'name: x\nbase: b\nsteps:\n  - at: "6:00"\n    multiply: { liquidityUsd: 1 }\n',
      ),
    ).toThrow(/HH:MM:SS/);
  });

  it('refuses steps out of time order', () => {
    const file = `name: x\nbase: b\nsteps:\n  - at: "00:02:00"\n    multiply: { liquidityUsd: 1 }\n  - at: "00:01:00"\n    multiply: { liquidityUsd: 1 }\n`;
    expect(() => parseScenario(file)).toThrow(/time order/);
  });

  it('refuses an unknown top-level field and a speed above 100', () => {
    expect(() => parseScenario('name: x\nbase: b\nflavour: spicy\n')).toThrow();
    expect(() => parseScenario('name: x\nbase: b\nspeed: 500\n')).toThrow();
  });
});
