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

  it('takes a command that is a bare program name and then only files, and refuses any other (R44a, #67)', () => {
    const one = { path: 'checks/a.check.cjs', onBase: 'fails' };
    const taken: string[][] = [['node', 'checks/a.check.cjs'], ['sh', 'checks/a.check.cjs', 'scripts/serve.sh'], ['python3.12', 'checks/a.check.cjs'], ['python', 'checks/a.check.cjs'], ['bash', 'checks/a.check.cjs']];
    for (const command of taken) expect(parseDeclarations({ tests: [{ ...one, command }] }, 'd').ok, JSON.stringify(command)).toBe(true);
    const refused: string[][] = [
      // A flag, and inline code: what runs is not the files named.
      ['node', '-e', 'process.exit(40)', 'checks/a.check.cjs'], ['node', '--require', 'checks/a.check.cjs'], ['node', '--import=x.mjs', 'checks/a.check.cjs'],
      // A shell string, whose tokens name paths nobody listed.
      ['sh', '-c', 'node checks/a.check.cjs'], ['sh', 'node scripts/later.mjs'],
      // A program that is a path is a file of the tree.
      ['./node', 'checks/a.check.cjs'], ['bin/run', 'checks/a.check.cjs'], ['C:\\node.exe', 'checks/a.check.cjs'],
      // A path that is not in its normal form, leaves the tree, or is absolute.
      ['node', './checks/a.check.cjs'], ['node', 'checks/../checks/a.check.cjs'], ['node', '../a.check.cjs'], ['node', '/workspace/checks/a.check.cjs'], ['node', 'checks\\a.check.cjs'],
      // A program and no file.
      ['node'],
      // A program that reads its first operand as code and not as a file to run: the file named need only exist (codex-1).
      ['awk', 'checks/a.check.cjs'], ['sed', 'checks/a.check.cjs'], ['perl', 'checks/a.check.cjs'], ['env', 'checks/a.check.cjs'], ['xargs', 'checks/a.check.cjs'],
      // The file the program runs is the test itself, never another file with the test named after it.
      ['node', 'scripts/other.cjs', 'checks/a.check.cjs'],
    ];
    for (const command of refused) {
      const parsed = parseDeclarations({ tests: [{ ...one, command }] }, 'd');
      expect(parsed.ok, JSON.stringify(command)).toBe(false);
      if (!parsed.ok) expect(parsed.problems.map((p) => [p.path, p.code]), JSON.stringify(command)).toEqual([['d.tests[0].command', 'not-a-declaration']]);
    }
  });

  it('holds a manifest\'s failsWith to a behavioral check and to the one code (R44a)', () => {
    const behavioral = { id: 'b', kind: 'behavioral', onBase: 'fails', command: ['node', 'checks/a.check.cjs'], required: true, timeoutMs: 1 };
    const codes = (checks: unknown[]): string[] => {
      const parsed = parseManifest({ checks }, { alone: false });
      return parsed.ok ? [] : parsed.problems.map((p) => `${p.path}:${p.code}`);
    };
    expect(codes([behavioral])).toEqual([]);
    expect(codes([{ ...behavioral, failsWith: 40 }])).toEqual([]);
    for (const failsWith of [1, 0, 41, '40', true, null]) expect(codes([{ ...behavioral, failsWith }]), String(failsWith)).toEqual(['manifest.checks[0].failsWith:not-integer']);
    expect(codes([{ id: 'a', kind: 'acceptance', onBase: 'fails', tests: ['a.test.ts'], required: true, timeoutMs: 1, failsWith: 40 }])).toEqual(['manifest.checks[0].failsWith:not-applicable']);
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
      { id: 'drafted-cli', onBase: 'fails', required: true, timeoutMs: 45_000, kind: 'behavioral', command: ['node', 'test/cli.check.cjs'], failsWith: 40 },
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

describe('a behavioral check that did not choose its failure (R44a, #286)', () => {
  const check = (onBase: 'fails' | 'passes', failsWith?: 40): CheckSpec => ({ id: 'b', kind: 'behavioral', onBase, command: ['node', 'checks/a.check.cjs'], required: true, timeoutMs: 1, ...(failsWith === undefined ? {} : { failsWith }) });
  const record = (exitCode: number): BaseRunRecord => ({
    checks: [{ checkId: 'b', exitCode, stdout: '', stderr: '', suiteCount: null, expectation: null, findings: null, property: null, tests: null, durationMs: 1, startedAt: '' }],
  } as unknown as BaseRunRecord);
  const causes = (spec: CheckSpec, exitCode: number): string[] => baseMismatches([spec], record(exitCode)).map((m) => m.cause);

  it('accepts a check declared to fail only on the exit it carries', () => {
    expect(causes(check('fails', 40), 40)).toEqual([]);
    // What Node and Python give for a file that could not load and for an error nothing caught, a missing file, a missing program, a kill.
    for (const exit of [1, 2, 127, 137, 39, 41]) expect(causes(check('fails', 40), exit), String(exit)).toEqual(['did-not-load']);
    expect(causes(check('fails', 40), 0)).toEqual(['contrary']);
  });

  it('judges a check declared to pass by a zero exit, whatever it carries', () => {
    expect(causes(check('passes', 40), 0)).toEqual([]);
    expect(causes(check('passes', 40), 40)).toEqual(['contrary']);
    expect(causes(check('passes', 40), 1)).toEqual(['contrary']);
  });

  it('judges a check that carries no failure code on its exit alone, as a manifest written before the field', () => {
    expect(causes(check('fails'), 1)).toEqual([]);
    expect(causes(check('fails'), 40)).toEqual([]);
    expect(causes(check('fails'), 0)).toEqual(['contrary']);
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
