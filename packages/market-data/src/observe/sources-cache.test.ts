import { describe, expect, it } from 'vitest';

import { buildObservationSet } from './build.js';
import { MINT, RECORDED_AT, recordedSources } from './recorded.test-support.js';
import { parseSources, serializeSources, SOURCES_VERSION, sourcesKey } from './sources-cache.js';

describe('sources cache', () => {
  it('gives back sources that build exactly the same observation set', () => {
    const original = recordedSources();
    const restored = parseSources(serializeSources(original));
    expect(restored).not.toBeNull();
    const asOf = new Date(RECORDED_AT.getTime() + 30_000);
    expect(restored && buildObservationSet(MINT, restored, asOf)).toEqual(
      buildObservationSet(MINT, original, asOf),
    );
  });

  it('brings dates back as dates', () => {
    const restored = parseSources(serializeSources(recordedSources()));
    expect(restored?.pool?.at).toBeInstanceOf(Date);
    expect(restored?.mintSecurity?.observedAt).toBeInstanceOf(Date);
    expect(restored?.pools.at.toISOString()).toBe(RECORDED_AT.toISOString());
  });

  it('keeps a missing piece missing', () => {
    const restored = parseSources(
      serializeSources(recordedSources({ trades: null, mintSecurity: null })),
    );
    expect(restored?.trades).toBeNull();
    expect(restored?.mintSecurity).toBeNull();
  });

  it.each([
    ['nothing stored', null],
    ['not JSON', '{oops'],
    ['another version', JSON.stringify({ version: SOURCES_VERSION + 1, sources: {} })],
    ['no sources', JSON.stringify({ version: SOURCES_VERSION })],
    [
      'no pools',
      JSON.stringify({ version: SOURCES_VERSION, sources: { exit: {}, liquidityHistory: [] } }),
    ],
  ])('treats %s as missing', (_name, text) => {
    expect(parseSources(text)).toBeNull();
  });

  it('keys by mint', () => {
    expect(sourcesKey('abc')).toBe('degenguard:sources:abc');
  });
});
