/**
 * The one-sided bounds every rate carries, moved here from the API so the
 * learning package can hold a denial's rates to them without a Vault or a
 * service (R11, D-R11-02).
 */
import { describe, expect, test } from 'vitest';
import { failureRate, rateBound, successRate } from '../src/index.js';

describe('rateBound (R11, D-R11-12)', () => {
  test('is the failure rate bounded above, and the same count bounded below as the success rate is', () => {
    expect(rateBound(2, 10, 'upper')).toEqual(failureRate(2, 10));
    const lower = rateBound(8, 10, 'lower');
    expect(lower).toEqual(successRate(8, 10));
    if (lower.kind !== 'rate') throw new Error('a sample of ten has a rate');
    expect(lower.bound.value).toBeLessThan(0.8);
  });

  test('five failures in five are bounded below above what nought in five is bounded above, and nothing over nothing is no sample', () => {
    const met = rateBound(5, 5, 'lower');
    const notMet = rateBound(0, 5, 'upper');
    if (met.kind !== 'rate' || notMet.kind !== 'rate') throw new Error('a sample of five has a rate');
    expect(met.bound.value).toBeGreaterThan(notMet.bound.value);
    expect(rateBound(0, 0, 'lower')).toEqual({ kind: 'no-sample' });
  });

  test('refuses a count that is not one over its sample', () => {
    expect(() => rateBound(6, 5, 'upper')).toThrow(/not a count over a sample/);
    expect(() => rateBound(-1, 5, 'lower')).toThrow(/not a count over a sample/);
  });
});
