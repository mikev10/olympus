/**
 * R60's pure pieces: the declarations a test drafter writes and the manifest
 * the runtime builds from them, the stack facts composed into a
 * run-requirements part, and the base rule that tells a test that did not
 * load from one that failed. The line is driven end to end by the
 * conformance registry's R60 assertions.
 */
import { describe, expect, it } from 'vitest';
import type { CheckSpec, TestOutcome } from '@olympus-ai/integrity';
import type { BaseRunRecord } from '@olympus-ai/vault';
import { baseMismatches } from '../src/base.js';
import {
  buildManifest,
  commonDirectory,
  composeRunRequirements,
  draftedCheckIds,
  manifestBytes,
  NO_STACK_FACTS,
  parseDeclarations,
  parseManifest,
  parseRunRequirements,
  seedOf,
} from '../src/index.js';

const GRANT = { timeoutMs: 45_000, propertyRuns: 30 };

describe('a test drafter\'s declarations (R60)', () => {
  it('reads one entry per test file, of the fields a drafter judges', () => {
    const parsed = parseDeclarations({ tests: [{ path: 'test/a.test.ts', onBase: 'fails' }, { path: 'test/b.test.ts', onBase: 'passes', deniesRule: 'owner-only' }] }, 'd');
    expect(parsed).toEqual({ ok: true, declarations: [{ path: 'test/a.test.ts', onBase: 'fails' }, { path: 'test/b.test.ts', onBase: 'passes', deniesRule: 'owner-only' }] });
  });

  it('refuses a field the runtime writes, a declaration that is not one, a path declared twice, and a property test with a command', () => {
    const one = { path: 'test/a.test.ts', onBase: 'fails' };
    const refused: unknown[] = [
      {}, { tests: [] }, { tests: [one], checks: [] }, { tests: ['test/a.test.ts'] },
      { tests: [{ ...one, id: 'mine' }] }, { tests: [{ ...one, kind: 'acceptance' }] }, { tests: [{ ...one, timeoutMs: 1 }] }, { tests: [{ ...one, seed: 1 }] },
      { tests: [{ path: 'test/a.test.ts' }] }, { tests: [{ ...one, onBase: 'sometimes' }] }, { tests: [{ ...one, reproduces: false }] }, { tests: [{ ...one, command: [] }] },
      { tests: [one, { ...one, path: './test/a.test.ts' }] }, { tests: [{ ...one, property: true, command: ['node', 'test/a.test.ts'] }] },
    ];
    for (const value of refused) {
      const parsed = parseDeclarations(value, 'd');
      expect(parsed.ok, JSON.stringify(value)).toBe(false);
      if (!parsed.ok) for (const p of parsed.problems) expect(p.code).toBe('not-a-declaration');
    }
  });

  it('builds a manifest the runtime accepts: every fact is code\'s, and the kind follows the declaration', () => {
    const bytes = new TextEncoder().encode('fc.assert(...)');
    const manifest = buildManifest([
      { path: 'test/scale.test.ts', onBase: 'fails', reproduces: true },
      { path: 'test/guard.test.ts', onBase: 'passes', deniesRule: 'owner-only' },
      { path: 'test/all.property.test.ts', onBase: 'fails', property: true },
      { path: 'test/cli.check.cjs', onBase: 'fails', command: ['node', 'test/cli.check.cjs'] },
    ], 'test', GRANT, () => bytes);
    expect(manifest.checks).toEqual([
      { id: 'drafted-scale', onBase: 'fails', required: true, timeoutMs: 45_000, kind: 'acceptance', tests: ['test/scale.test.ts'], reproduces: true },
      { id: 'drafted-guard', onBase: 'passes', required: true, timeoutMs: 45_000, kind: 'acceptance', tests: ['test/guard.test.ts'], deniesRule: 'owner-only' },
      { id: 'drafted-all', onBase: 'fails', required: true, timeoutMs: 45_000, kind: 'property', tests: ['test/all.property.test.ts'], seed: seedOf(bytes), numRuns: 30 },
      { id: 'drafted-cli', onBase: 'fails', required: true, timeoutMs: 45_000, kind: 'behavioral', command: ['node', 'test/cli.check.cjs'] },
    ]);
    expect(parseManifest(JSON.parse(new TextDecoder().decode(manifestBytes(manifest))), { alone: false })).toMatchObject({ ok: true });
  });

  it('derives a seed from the file\'s bytes alone, a signed 32-bit integer, so the same file is run on the same seed', () => {
    const seed = seedOf(new TextEncoder().encode('a'));
    expect(seed).toBe(seedOf(new TextEncoder().encode('a')));
    expect(seed).not.toBe(seedOf(new TextEncoder().encode('b')));
    expect(Number.isInteger(seed) && seed >= -(2 ** 31) && seed < 2 ** 31).toBe(true);
  });

  it('names each check by its test\'s stem, and by its whole path where two tests share a stem', () => {
    expect(draftedCheckIds(['checks/hello.check.cjs'], 'checks')).toEqual(['drafted-hello']);
    expect(draftedCheckIds(['test/a.test.ts', 'test/sub/a.test.ts'], 'test')).toEqual(['drafted-a', 'drafted-sub/a']);
    expect(draftedCheckIds(['test/a.test.ts', 'test/a.spec.ts'], 'test')).toEqual(['drafted-test/a.test.ts', 'drafted-test/a.spec.ts']);
    expect(draftedCheckIds(['test/.hidden.test.ts'], 'test')).toEqual(['drafted-.hidden']);
  });
});

describe('the stack facts in a run-requirements part (R60)', () => {
  it('finds the deepest directory holding every suite, and none at the root, with no suite, or under the drafts', () => {
    expect(commonDirectory(['test/a.test.ts', 'test/unit/b.test.ts'])).toBe('test');
    expect(commonDirectory(['src/lib/a.test.ts', 'src/lib/b.test.ts'])).toBe('src/lib');
    expect(commonDirectory(['src/a.test.ts', 'test/b.test.ts'])).toBeNull();
    expect(commonDirectory(['a.test.ts'])).toBeNull();
    expect(commonDirectory([])).toBeNull();
    expect(commonDirectory(['.drafts/r/a.test.ts'])).toBeNull();
  });

  it('writes each derived fact over the drafter\'s, and leaves the drafter\'s where the base gave none', () => {
    const facts = { framework: 'vitest@4', testCommand: ['node', 'node_modules/vitest/vitest.mjs', 'run'] as const, testDirectory: 'test' };
    const composed = composeRunRequirements({ publicInterface: 'add(a, b)', framework: 'jest', testDirectory: 'src' }, facts);
    expect(composed).toEqual({ testCommand: [...facts.testCommand], framework: 'vitest@4', testDirectory: 'test', publicInterface: 'add(a, b)' });
    expect(parseRunRequirements(composed, 'p').ok).toBe(true);
    const owed = composeRunRequirements({ publicInterface: 'add(a, b)', testDirectory: 'tests' }, { ...facts, testDirectory: null });
    expect(owed).toMatchObject({ framework: 'vitest@4', testDirectory: 'tests' });
    const all = { testCommand: ['node', 'check.cjs'], framework: 'node', testDirectory: 'checks', publicInterface: 'hello.txt' };
    expect(composeRunRequirements(all, NO_STACK_FACTS)).toEqual(all);
  });

  it('leaves a field the drafter owed and left out for the part\'s parser to refuse, and a field of no part too', () => {
    const facts = { framework: 'vitest@4', testCommand: ['node', 'x'] as const, testDirectory: null };
    expect(parseRunRequirements(composeRunRequirements({ publicInterface: 'p' }, facts), 'p').ok).toBe(false);
    expect(parseRunRequirements(composeRunRequirements({ publicInterface: 'p', testDirectory: 't', extra: 1 }, facts), 'p').ok).toBe(false);
    expect(composeRunRequirements('not an object', facts)).toBe('not an object');
  });
});

describe('a test that did not load on the base (R60)', () => {
  const check = (tests: [string, ...string[]], onBase: 'fails' | 'passes' = 'fails'): CheckSpec => ({ id: 'a', kind: 'acceptance', onBase, tests, required: true, timeoutMs: 1 });
  const record = (exitCode: number, tests: TestOutcome[] | null, suiteCount = 1): BaseRunRecord => ({
    checks: [{ checkId: 'a', exitCode, stdout: '', stderr: '', suiteCount, expectation: null, findings: null, property: null, tests, durationMs: 1, startedAt: '' }],
  } as unknown as BaseRunRecord);
  const causes = (spec: CheckSpec, base: BaseRunRecord): string[] => baseMismatches([spec], base).map((m) => m.cause);

  it('accepts a check declared to fail only when every test it names loaded and failed', () => {
    expect(causes(check(['a.test.ts']), record(1, [{ path: 'a.test.ts', outcome: 'assertion-failed' }]))).toEqual([]);
    expect(causes(check(['a.test.ts']), record(1, [{ path: 'a.test.ts', outcome: 'did-not-load' }]))).toEqual(['did-not-load']);
    const two = check(['a.test.ts', 'b.test.ts']);
    expect(causes(two, record(1, [{ path: 'a.test.ts', outcome: 'assertion-failed' }, { path: 'b.test.ts', outcome: 'did-not-load' }], 2))).toEqual(['did-not-load']);
    expect(causes(two, record(1, [{ path: 'a.test.ts', outcome: 'assertion-failed' }, { path: 'b.test.ts', outcome: 'passed' }], 2))).toEqual(['contrary']);
    expect(causes(two, record(1, [{ path: 'a.test.ts', outcome: 'assertion-failed' }], 2))).toEqual(['did-not-load']);
  });

  it('never reads a report it could not read as a failure', () => {
    expect(causes(check(['a.test.ts']), record(1, null))).toEqual(['suite-count']);
    const before = { checks: [{ checkId: 'a', exitCode: 1, stdout: '', stderr: '', suiteCount: 1, expectation: null, findings: null, property: null, durationMs: 1, startedAt: '' }] } as unknown as BaseRunRecord;
    expect(causes(check(['a.test.ts']), before)).toEqual(['suite-count']);
  });

  it('accepts a check declared to pass only when every test it names loaded and passed, by the same report (codex-4)', () => {
    expect(causes(check(['a.test.ts'], 'passes'), record(0, [{ path: 'a.test.ts', outcome: 'passed' }]))).toEqual([]);
    // Exit 0 with no report the runtime could read shows no test ran: a guard that ended the process early, or skipped every case.
    expect(causes(check(['a.test.ts'], 'passes'), record(0, null))).toEqual(['suite-count']);
    expect(causes(check(['a.test.ts'], 'passes'), record(0, [{ path: 'a.test.ts', outcome: 'did-not-load' }]))).toEqual(['did-not-load']);
    expect(causes(check(['a.test.ts'], 'passes'), record(0, [{ path: 'a.test.ts', outcome: 'assertion-failed' }]))).toEqual(['contrary']);
    expect(causes(check(['a.test.ts'], 'passes'), record(1, [{ path: 'a.test.ts', outcome: 'did-not-load' }]))).toEqual(['contrary']);
  });
});
