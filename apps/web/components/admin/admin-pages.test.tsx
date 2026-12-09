import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { rangeHint } from './settings-view';
import { CreditsMeter, LatencyTable, seconds } from './status-view';

const none = { p50: null, p95: null, samples: 0 };

describe('status helpers', () => {
  it('shows a missing latency as "No data", never 0', () => {
    expect(seconds(null)).toBe('No data');
    expect(seconds(1.52)).toBe('1.5 s');
    const out = renderToStaticMarkup(
      <LatencyTable
        latency={{
          h1: { source: none, processing: { p50: 2, p95: 5, samples: 3 }, delivery: none },
          h24: { source: none, processing: none, delivery: none },
        }}
      />,
    );
    expect(out).toContain('2.0 s / 5.0 s');
    expect(out).toContain('No data / No data');
    expect(out).not.toContain('0.0 s');
  });

  it('shows credits used against the budget', () => {
    const out = renderToStaticMarkup(<CreditsMeter used={7500} budget={15000} />);
    expect(out).toContain('7,500');
    expect(out).toContain('15,000');
    expect(out).toContain('50%');
  });

  it('copes with a zero budget', () => {
    expect(renderToStaticMarkup(<CreditsMeter used={5} budget={0} />)).toContain('0%');
  });
});

describe('rangeHint', () => {
  it('describes each kind of setting', () => {
    expect(rangeHint({ valueType: 'int', allowedValues: [], min: 10, max: 3600 })).toBe(
      '10 to 3600',
    );
    expect(rangeHint({ valueType: 'bool', allowedValues: [], min: null, max: null })).toBe(
      'true or false',
    );
    expect(
      rangeHint({ valueType: 'enum', allowedValues: ['info', 'high'], min: null, max: null }),
    ).toBe('info, high');
  });
});
