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
    ['a step that changes nothing', '', /multiply or set/],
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
