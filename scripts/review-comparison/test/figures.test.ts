import { describe, expect, it } from 'vitest';
import { computeFigures, pooledShare } from '../figures.ts';
import { parseRunTriage, unitFindings } from '../findings.ts';

const UNIT_HEADER = '| Finding | Restated | Raised by | Verdict | Outcome |\n|---|---|---|---|---|';
const RUN_HEADER = '| Finding | Restatement | One with | Verdict | Still on v2 |\n|---|---|---|---|---|';

function unitTriage(rows: readonly string[]): string {
  return `# Triage\n\n${UNIT_HEADER}\n${rows.join('\n')}\n`;
}

function runTriage(rows: readonly string[]): string {
  return `# Run\n\n${RUN_HEADER}\n${rows.join('\n')}\n`;
}

/** A table small enough to work by hand; the expected figures below were worked out on paper. */
const A = unitFindings(
  'RA',
  'pA',
  unitTriage([
    '| c1 | x | codex | holds | fixed |',
    '| g1 | x | gemini | holds | fixed |',
    '| b1 | x | both | holds in part | fixed |',
    '| c2 | x | codex | does not hold | rejected |',
  ]),
  new Map([
    [1, runTriage(['| x1 | x | c1 | holds | no |', '| x2 | x | new | holds | yes |', '| x3 | x | new | does not hold | no |'])],
    [2, runTriage(['| y1 | x | run1:x2 | holds | yes |', '| y2 | x | b1 | holds in part | no |'])],
  ]),
);
const B = unitFindings(
  'RB',
  'pB',
  unitTriage(['| c1 | x | codex | holds | fixed |']),
  new Map([
    [1, runTriage(['| x1 | x | c1 | holds | no |'])],
    [2, runTriage([])],
  ]),
);
const OPTIONS = { seed: 's', resamples: 400, runs: 2 };

describe('the findings table', () => {
  it('joins a run\'s finding to a known one and to an earlier run\'s new one', () => {
    expect(A.findings.map((finding) => [finding.key, finding.runs])).toEqual([
      ['known:c1', [1]], ['known:g1', []], ['known:b1', [2]], ['known:c2', []], ['run1:x2', [1, 2]], ['run1:x3', [1]],
    ]);
  });

  it('refuses a reference to a finding no table holds, or to a later run', () => {
    const triage = unitTriage(['| c1 | x | codex | holds | fixed |']);
    expect(() => unitFindings('R', 'p', triage, new Map([[1, runTriage(['| x | x | c9 | holds | no |'])]]))).toThrow(/c9, which no table holds/);
    expect(() => unitFindings('R', 'p', triage, new Map([[1, runTriage(['| x | x | run1:x | holds | no |'])]]))).toThrow(/not an earlier run's/);
  });

  it('lists a run row whose verdict it cannot class, and refuses a file with no such table', () => {
    expect(parseRunTriage(runTriage(['| x | x | new | maybe | no |']), 'f').unclassed).toEqual([{ file: 'f', line: 5, finding: 'x', reason: 'verdict not classed: "maybe"' }]);
    expect(() => parseRunTriage('no table', 'f')).toThrow(/opens with no table/);
  });
});

describe('the six figures, worked by hand', () => {
  const with_ = computeFigures([A, B], OPTIONS, 'in-part-holds');
  const without = computeFigures([A, B], OPTIONS, 'in-part-left-out');

  it('1: known findings that hold, raised by each run and by any', () => {
    expect([with_.knownHeldRaised.run1?.numerator, with_.knownHeldRaised.run1?.denominator]).toEqual([2, 4]);
    expect([with_.knownHeldRaised.run2?.numerator, with_.knownHeldRaised.run2?.denominator]).toEqual([1, 4]);
    expect([with_.knownHeldRaised['any-run']?.numerator, with_.knownHeldRaised['any-run']?.denominator]).toEqual([3, 4]);
    expect([without.knownHeldRaised.run1?.numerator, without.knownHeldRaised.run1?.denominator]).toEqual([2, 3]);
  });

  it('2: new findings that hold', () => {
    expect(with_.newHolding).toEqual({ run1: 1, run2: 1 });
  });

  it('3: a run\'s findings that do not hold', () => {
    expect([with_.notHolding.run1?.numerator, with_.notHolding.run1?.denominator]).toEqual([1, 4]);
    expect([with_.notHolding.run2?.numerator, with_.notHolding.run2?.denominator]).toEqual([0, 2]);
    expect([without.notHolding.run2?.numerator, without.notHolding.run2?.denominator]).toEqual([0, 1]);
  });

  it('4: what one reviewer\'s holding findings the other raised', () => {
    expect([with_.overlap['codex>gemini']?.numerator, with_.overlap['codex>gemini']?.denominator]).toEqual([1, 3]);
    expect([with_.overlap['codex>run1']?.numerator, with_.overlap['codex>run1']?.denominator]).toEqual([2, 3]);
    expect([without.overlap['codex>gemini']?.numerator, without.overlap['codex>gemini']?.denominator]).toEqual([0, 2]);
  });

  it('5: one run against another', () => {
    expect([with_.selfOverlap['run1>run2']?.numerator, with_.selfOverlap['run1>run2']?.denominator]).toEqual([1, 3]);
    expect(with_.overlap['run1>run2']).toBeUndefined();
  });

  it('6: findings that hold which only one reviewer raised', () => {
    expect(with_.onlyOne).toEqual({ codex: 0, gemini: 1, run1: 1 });
  });

  it('is the same for the same seed', () => {
    expect(computeFigures([A, B], OPTIONS, 'in-part-holds')).toEqual(with_);
  });
});

describe('the interval', () => {
  it('is a point where every unit gives the same share', () => {
    expect(pooledShare([{ num: 1, den: 2 }, { num: 2, den: 4 }], 's', 200)).toMatchObject({ share: 0.5, interval: [0.5, 0.5], resamples: 200 });
  });

  it('spans 0 to 1 where half the units hold and half do not', () => {
    expect(pooledShare([{ num: 0, den: 1 }, { num: 1, den: 1 }], 'fixed', 1000).interval).toEqual([0, 1]);
  });

  it('leaves out a resample whose denominator is 0, and gives no share for none', () => {
    const share = pooledShare([{ num: 0, den: 0 }, { num: 1, den: 1 }], 'fixed', 100);
    expect(share.resamples).toBeLessThan(100);
    expect(pooledShare([], 'fixed', 10)).toMatchObject({ share: null, interval: null, resamples: 0 });
  });
});
