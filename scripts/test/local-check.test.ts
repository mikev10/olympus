/**
 * The local check's judgment (D-TOOLING-13): which failures of a conformance
 * run a checkout may report as "not run here", and that everything else,
 * including anything it cannot read, stays a failure.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { affectedIds, ALWAYS_IDS, changedPackages, changedPaths, nulPaths, choiceNote, chooseEntries, choosingFor, dependents, outsidePackages, notRunHere, ownText, unplacedChanges, wholeRunEnv, withReach, classify, listedIds, idPattern, isPaid, isRegistryId, outcomesOf, problemLines, RECONCILIATION_ID, runnerProblems, unexecuted, unproven, type TestOutcome } from '../local-check.ts';

const REGISTRY = 'test/registry.test.ts';
const AGGREGATE = 'no entry is missing, no record is malformed, and no pending count exceeds its baseline';
const COMPLETE = '[I8.registry-complete] every invariant and capability claim is asserted';
/** What the registry's test for that entry throws when the shard that ran it reported it failed. */
const SHARD_REFUSED = 'Error: I8.registry-complete: shard local reported it as failed (registry shard report: test-failed)';

const external = (id: string, pkg: string, file: string, status = 'failed'): TestOutcome => ({ file: REGISTRY, title: `[${id}] a title (external: ${pkg} ${file})`, status });
const local = (id: string, status: string): TestOutcome => ({ file: REGISTRY, title: `[${id}] a title`, status });
const stale = (id: string, pkg: string): string => `${id}: ${pkg} has changed since its tests ran (${RECONCILIATION_ID}: stale)`;

const PAID = external('I1.driver-executes-inside-the-sandbox', '@olympus-ai/driver-claude-code', 'test/assertions.test.ts');
const PAID_LINE = external('I2.line-usage-is-metered', '@olympus-ai/api', 'test/paid/line.paid.test.ts');
const CLAIM = external('driver.hooks.codex', '@olympus-ai/driver-codex', 'test/claims.paid.test.ts');

describe('which reports only CI writes', () => {
  test('the two model drivers, and the api package under test/paid/ only', () => {
    expect(isPaid('@olympus-ai/driver-claude-code', 'test/x.test.ts')).toBe(true);
    expect(isPaid('@olympus-ai/driver-codex', 'test/x.test.ts')).toBe(true);
    expect(isPaid('@olympus-ai/api', 'test/paid/line.paid.test.ts')).toBe(true);
    expect(isPaid('@olympus-ai/api', 'test/line.test.ts')).toBe(false);
    expect(isPaid('@olympus-ai/driver-openai-compatible', 'test/driver.test.ts')).toBe(false);
    expect(isPaid('@olympus-ai/sandbox', 'test/paid/x.test.ts')).toBe(false);
  });
});

describe('classify', () => {
  test('a failed entry of a paid suite is not run here, and the aggregates fail for it alone', () => {
    const outcomes = [PAID, PAID_LINE, CLAIM, { file: REGISTRY, title: AGGREGATE, status: 'failed' }, { file: REGISTRY, title: COMPLETE, status: 'failed', message: SHARD_REFUSED }, local('I9.x', 'passed')];
    const problems = [
      stale('I1.driver-executes-inside-the-sandbox', '@olympus-ai/driver-claude-code'),
      stale('I2.line-usage-is-metered', '@olympus-ai/api'),
      stale('driver.hooks.codex', '@olympus-ai/driver-codex'),
      'driver.hooks: missing (no assertion and no pending owner)',
    ];
    const verdict = classify(outcomes, problems);
    expect(verdict.failed).toEqual([]);
    expect(verdict.notRunHere).toEqual(['I1.driver-executes-inside-the-sandbox', 'I2.line-usage-is-metered', 'driver.hooks.codex']);
    expect(verdict.aggregates).toEqual([AGGREGATE, COMPLETE]);
  });

  test('the registry-complete entry is excused where it ran and where the registry reads its shard report, and for nothing else (R78)', () => {
    const ENTRY_FILE = 'test/registry/I8.test.ts';
    const shardLine = (id: string, refusal: string): string => `${id}: shard local reported it as failed (registry shard report: ${refusal})`;
    const incomplete = 'Error: I8: the registry is incomplete\nConformance registry';
    const refused = `Error: ${shardLine('I8.registry-complete', 'test-failed')}`;
    const outcomes = [PAID, { file: ENTRY_FILE, title: COMPLETE, status: 'failed', message: incomplete }, { file: REGISTRY, title: AGGREGATE, status: 'failed' }, { file: REGISTRY, title: COMPLETE, status: 'failed', message: refused }];
    const paidLine = stale('I1.driver-executes-inside-the-sandbox', '@olympus-ai/driver-claude-code');
    const excused = classify(outcomes, [paidLine, shardLine('I8.registry-complete', 'test-failed')]);
    expect(excused.failed).toEqual([]);
    expect(excused.aggregates).toEqual([COMPLETE, AGGREGATE, COMPLETE]);
    for (const other of [shardLine('I8.registry-complete', 'id-not-run'), shardLine('I4.something', 'test-failed'), shardLine('I4.something', 'tree-changed')]) {
      const verdict = classify(outcomes, [paidLine, other]);
      expect(verdict.failed, other).toContain(`registry problem: ${other}`);
      expect(verdict.failed, other).toContain(`${ENTRY_FILE}: ${COMPLETE}`);
    }
    expect(classify([PAID, { file: 'test/registry/I4.test.ts', title: AGGREGATE, status: 'failed' }], [paidLine]).failed).toEqual([`test/registry/I4.test.ts: ${AGGREGATE}`]);
  });

  test('the registry-complete entry is excused only for the failure it is known to have (codex-6)', () => {
    const ENTRY_FILE = 'test/registry/I8.test.ts';
    const paidLine = stale('I1.driver-executes-inside-the-sandbox', '@olympus-ai/driver-claude-code');
    const shard = 'I8.registry-complete: shard local reported it as failed (registry shard report: test-failed)';
    for (const message of [undefined, '', 'TypeError: cannot read properties of undefined', 'Error: something else is incomplete']) {
      const where = String(message);
      const entry = classify([PAID, { file: ENTRY_FILE, title: COMPLETE, status: 'failed', message }], [paidLine, shard]);
      expect(entry.failed, where).toEqual([`${ENTRY_FILE}: ${COMPLETE}`]);
      const registry = classify([PAID, { file: REGISTRY, title: COMPLETE, status: 'failed', message }], [paidLine, shard]);
      expect(registry.failed, where).toEqual([`${REGISTRY}: ${COMPLETE}`]);
    }
  });

  test('a report carries each failed test\'s message, and a failure with none has an empty one', () => {
    const report = { testResults: [{ name: 'a.test.ts', status: 'failed', assertionResults: [
      { title: 'one', status: 'failed', failureMessages: ['Error: first', 'Error: second'] },
      { title: 'two', status: 'failed' },
      { title: 'three', status: 'passed', failureMessages: [] },
    ] }] };
    expect(outcomesOf(report).map((o) => o.message)).toEqual(['Error: first\nError: second', '', undefined]);
  });

  test('a failed local entry is a failure', () => {
    expect(classify([local('I9.draft-is-read-through-the-api', 'failed')], []).failed).toEqual([`${REGISTRY}: [I9.draft-is-read-through-the-api] a title`]);
  });

  test('a failed external entry of a suite that runs here is a failure', () => {
    const free = external('I1.openai-compatible-driver-executes-inside-the-sandbox', '@olympus-ai/driver-openai-compatible', 'test/driver.test.ts');
    const unpaidApi = external('I5.x', '@olympus-ai/api', 'test/line.test.ts');
    expect(classify([free, unpaidApi], []).failed).toHaveLength(2);
    expect(classify([free, unpaidApi], []).notRunHere).toEqual([]);
  });

  test('one problem line about anything else fails the aggregates and is named', () => {
    const outcomes = [PAID, { file: REGISTRY, title: AGGREGATE, status: 'failed' }];
    for (const other of [
      'I4.something: pending count 3 exceeds its baseline 2',
      'driver.steering: missing (no assertion and no pending owner)',
      stale('I1.openai-compatible-driver-executes-inside-the-sandbox', '@olympus-ai/driver-openai-compatible'),
      'I1.driver-executes-inside-the-sandbox: the record is malformed',
    ]) {
      const verdict = classify(outcomes, [stale('I1.driver-executes-inside-the-sandbox', '@olympus-ai/driver-claude-code'), other]);
      expect(verdict.aggregates, other).toEqual([]);
      expect(verdict.failed, other).toContain(`${REGISTRY}: ${AGGREGATE}`);
      expect(verdict.failed, other).toContain(`registry problem: ${other}`);
    }
  });

  test('an aggregate that failed with no problem list read, or with no entry not run, is a failure', () => {
    expect(classify([PAID, { file: REGISTRY, title: AGGREGATE, status: 'failed' }], []).failed).toEqual([`${REGISTRY}: ${AGGREGATE}`]);
    const passedPaid = { ...PAID, status: 'passed' };
    expect(classify([passedPaid, { file: REGISTRY, title: AGGREGATE, status: 'failed' }], [stale('I1.driver-executes-inside-the-sandbox', '@olympus-ai/driver-claude-code')]).failed).toEqual([`${REGISTRY}: ${AGGREGATE}`]);
  });

  test('a test in another file with an aggregate title, or a title that only quotes an external suffix, is a failure', () => {
    expect(classify([PAID, { file: 'test/other.test.ts', title: AGGREGATE, status: 'failed' }], [stale('I1.driver-executes-inside-the-sandbox', '@olympus-ai/driver-claude-code')]).failed).toEqual([`test/other.test.ts: ${AGGREGATE}`]);
    expect(classify([{ file: REGISTRY, title: 'no id (external: @olympus-ai/driver-codex test/x.test.ts)', status: 'failed' }], []).failed).toHaveLength(1);
  });

  test('nothing failed is nothing reported', () => {
    expect(classify([local('I9.x', 'passed'), { ...PAID, status: 'passed' }], [])).toEqual({ failed: [], notRunHere: [], aggregates: [] });
  });
});

describe('reading a run', () => {
  test('problem lines are the indented lines after the last Problems heading, colour removed', () => {
    const output = ['Problems', '  an earlier one', '', 'Conformance registry', 'Pending entries: 2', '', '\u001b[31mProblems\u001b[39m', '  first: a', '  second: b', '', '  not one'].join('\r\n');
    expect(problemLines(output)).toEqual(['first: a', 'second: b']);
    expect(problemLines('Conformance registry\n\nAssertions: 3\n')).toEqual([]);
  });

  test('a report gives each test, and a file that failed outside any test is a failure of its own', () => {
    const report = { testResults: [
      { name: 'a.test.ts', status: 'passed', assertionResults: [{ title: 'one', status: 'passed' }] },
      { name: 'b.test.ts', status: 'failed', assertionResults: [] },
      { name: 'c.test.ts', status: 'failed', assertionResults: [{ title: 'two', status: 'failed' }] },
    ] };
    expect(outcomesOf(report)).toEqual([
      { file: 'a.test.ts', title: 'one', status: 'passed' },
      { file: 'b.test.ts', title: '(the file failed outside any test)', status: 'failed' },
      { file: 'c.test.ts', title: 'two', status: 'failed', message: '' },
    ]);
    expect(classify(outcomesOf(report), []).failed).toHaveLength(2);
  });

  test('a report that is not one throws', () => {
    for (const bad of [null, {}, { testResults: 'x' }, { testResults: [{ name: 'a' }] }, { testResults: [{ name: 'a', assertionResults: [{ title: 1, status: 'passed' }] }] }]) {
      expect(() => outcomesOf(bad)).toThrow(/local-check/u);
    }
  });
});

describe('naming registry entries', () => {
  test('an id is accepted only in the registry form', () => {
    for (const id of ['I9.draft-is-read-through-the-api', 'driver.hooks.codex', 'I10.no-greek-names-in-code']) expect(isRegistryId(id), id).toBe(true);
    for (const id of ['', 'I9', '--flag', 'I9.a|b', 'I9.a b', 'I9.(x)', '.I9', 'I9..a', 'I9.a"']) expect(isRegistryId(id), id).toBe(false);
  });

  test('the pattern matches each named entry by its bracketed id and no longer one', () => {
    const pattern = new RegExp(idPattern(['I9.a-b', 'driver.hooks']), 'u');
    expect(pattern.test('[I9.a-b] title')).toBe(true);
    expect(pattern.test('[driver.hooks] title')).toBe(true);
    expect(pattern.test('[driver.hooks.codex] title')).toBe(false);
    expect(pattern.test('[I9xa-b] title')).toBe(false);
  });

  test('an id no passed test carried is unproven', () => {
    const outcomes = [local('I9.a', 'passed'), local('I9.b', 'skipped'), local('I9.c', 'failed'), local('I9.a.longer', 'passed')];
    expect(unproven(['I9.a', 'I9.b', 'I9.c', 'I9.d'], outcomes)).toEqual(['I9.b', 'I9.c', 'I9.d']);
  });
});

describe('which packages a change touches', () => {
  const packages = [{ name: 'api', dir: 'packages/api' }, { name: 'codex', dir: 'packages/drivers/codex' }, { name: 'cli', dir: 'packages/cli' }];
  test('a path belongs to the package whose directory holds it, and to none otherwise', () => {
    expect(changedPackages(['packages/api/src/x.ts', 'packages\\drivers\\codex\\test\\y.ts', 'docs/decisions/R3.md', 'packages/apix/z.ts', 'scripts/a.ts'], packages).map((p) => p.name)).toEqual(['api', 'codex']);
    expect(changedPackages([], packages)).toEqual([]);
  });
});

/** A scratch repository with git's own identity set, removed after `body` runs. */
async function inRepo(body: (repo: string, git: (...args: string[]) => void) => Promise<void>): Promise<void> {
  const repo = mkdtempSync(join(tmpdir(), 'local-check-paths-'));
  try {
    const git = (...args: string[]): void => { execFileSync('git', args, { cwd: repo, stdio: 'ignore' }); };
    git('init', '--quiet');
    await body(repo, git);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

const COMMIT = ['-c', 'user.name=local-check', '-c', 'user.email=local-check@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '--message'];

describe('a changed path that is not plain ASCII (#426)', () => {
  const packages = [{ name: 'api', dir: 'packages/api' }, { name: 'core', dir: 'packages/core' }];

  test('is read as git holds it, tracked or not, and belongs to its package', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'local-check-paths-'));
    try {
      const git = (...args: string[]): void => { execFileSync('git', args, { cwd: repo, stdio: 'ignore' }); };
      mkdirSync(join(repo, 'packages', 'api', 'src'), { recursive: true });
      mkdirSync(join(repo, 'packages', 'core', 'src'), { recursive: true });
      writeFileSync(join(repo, 'packages', 'api', 'src', 'größe.ts'), 'export const a = 1;\n');
      git('init', '--quiet');
      // Quoted as git quotes by default, whatever the host's own setting, so the test fails if `-z` is dropped (review of #426, gemini-3).
      git('config', 'core.quotePath', 'true');
      git('add', '--all');
      git(...COMMIT, 'base');
      // One tracked file changed since the base, and one file git does not track yet.
      writeFileSync(join(repo, 'packages', 'api', 'src', 'größe.ts'), 'export const a = 2;\n');
      writeFileSync(join(repo, 'packages', 'core', 'src', 'é.ts'), 'export const b = 1;\n');
      const paths = await changedPaths('HEAD', repo);
      expect(paths).toEqual(['packages/api/src/größe.ts', 'packages/core/src/é.ts']);
      expect(changedPackages(paths, packages).map((p) => p.name)).toEqual(['api', 'core']);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe('what the reader of changed paths takes from git (review of #426)', () => {
  test('a warning git writes to standard error is not read as a path (codex-5, gemini-3)', async () => {
    await inRepo(async (repo, git) => {
      // With CRLF conversion on, git warns on standard error about a file whose line ends it would change.
      git('config', 'core.autocrlf', 'true');
      writeFileSync(join(repo, 'a.ts'), 'export const a = 1;\n');
      git('add', '--all');
      git(...COMMIT, 'base');
      writeFileSync(join(repo, 'a.ts'), 'export const a = 2;\n');
      // The case is real only if git warned here.
      expect(spawnSync('git', ['diff', '--no-renames', '--name-only', 'HEAD', '-z'], { cwd: repo, encoding: 'utf8' }).stderr).toMatch(/warning/u);
      expect(await changedPaths('HEAD', repo)).toEqual(['a.ts']);
    });
  });

  test('a git command that fails is a refusal, not an empty list (codex-5, gemini-3)', async () => {
    await inRepo(async (repo) => {
      await expect(changedPaths('no-such-base', repo)).rejects.toThrow(/exited/u);
    });
  });

  test('git\'s output is read whole, and output that is not UTF-8 is refused (codex-4, codex-5)', () => {
    const e = Buffer.from('packages/core/src/é.ts', 'utf8');
    // The two bytes of é, as two chunks would split them, are one character once joined.
    expect(nulPaths(Buffer.concat([Buffer.from('a.ts\0'), e.subarray(0, e.length - 1), e.subarray(e.length - 1), Buffer.from('\0')]))).toEqual(['a.ts', 'packages/core/src/é.ts']);
    expect(() => nulPaths(Buffer.from([0x61, 0xff, 0x2e, 0x74, 0x73, 0x00]))).toThrow(/not UTF-8/u);
  });
});

describe('a changed path git could pair with another', () => {
  const packages = [{ name: 'api', dir: 'packages/api' }, { name: 'core', dir: 'packages/core' }];

  test('a file moved out of its package is read as changed where it was and where it is (review of #426, codex-1, gemini-1)', async () => {
    await inRepo(async (repo, git) => {
      mkdirSync(join(repo, 'packages', 'api', 'test'), { recursive: true });
      // Enough lines that git pairs the two paths as one rename.
      writeFileSync(join(repo, 'packages', 'api', 'test', 'guard.test.ts'), Array.from({ length: 40 }, (_, i) => `export const line${String(i)} = ${String(i)};\n`).join(''));
      git('add', '--all');
      git(...COMMIT, 'base');
      mkdirSync(join(repo, 'docs'), { recursive: true });
      git('mv', 'packages/api/test/guard.test.ts', 'docs/guard.test.ts');
      git(...COMMIT, 'moved');
      const paths = await changedPaths('HEAD~1', repo);
      expect([...paths].sort()).toEqual(['docs/guard.test.ts', 'packages/api/test/guard.test.ts']);
      expect(changedPackages(paths, packages).map((p) => p.name)).toEqual(['api']);
    });
  });

  test('a file taken out of the index and kept on disk is read once, though both git calls print it (review of #426, gemini-6)', async () => {
    await inRepo(async (repo, git) => {
      writeFileSync(join(repo, 'package.json'), '{}\n');
      git('add', '--all');
      git(...COMMIT, 'base');
      git('rm', '--cached', '--quiet', 'package.json');
      writeFileSync(join(repo, 'package.json'), '{ "private": true }\n');
      expect(await changedPaths('HEAD', repo)).toEqual(['package.json']);
    });
  });
});

describe('a changed file outside every workspace package (#426)', () => {
  const packages = [{ name: 'api', dir: 'packages/api' }, { name: 'codex', dir: 'packages/drivers/codex' }];
  const ROOT_FILES = ['package.json', 'pnpm-lock.yaml', 'tsconfig.base.json'];
  const RAN = 'only the ids named and those always run are run';

  test('is every path no package directory holds, with forward slashes', () => {
    expect(outsidePackages(['packages/api/src/x.ts', 'package.json', 'docs\\plan\\STATUS.md', 'packages/apix/z.ts', 'packages\\drivers\\codex\\y.ts', 'scripts/a.ts'], packages))
      .toEqual(['package.json', 'docs/plan/STATUS.md', 'packages/apix/z.ts', 'scripts/a.ts']);
    expect(outsidePackages(['packages/api/src/x.ts'], packages)).toEqual([]);
  });

  test('alone, still runs the step that chooses entries, which is named for it', () => {
    expect(choosingFor({ named: [], gate: false, own: 0, outside: ROOT_FILES })).toBe('3 changed file(s) outside every workspace package');
    expect(choosingFor({ named: ['@olympus-ai/api'], gate: true, own: 2, outside: ['package.json'] }))
      .toBe('@olympus-ai/api, 2 changed file(s) of @olympus-ai/conformance, 1 changed file(s) outside every workspace package');
  });

  test('a change to nothing the step reads runs no step, and a change inside packages alone is named as before', () => {
    expect(choosingFor({ named: [], gate: false, own: 0, outside: [] })).toBeNull();
    expect(choosingFor({ named: ['@olympus-ai/api'], gate: false, own: 0, outside: [] })).toBe('@olympus-ai/api');
    expect(choosingFor({ named: [], gate: true, own: 1, outside: [] })).toBe('1 changed file(s) of @olympus-ai/conformance');
  });

  test('alone, the note says no package changed and names the files that chose no entry', () => {
    const note = choiceNote({ chosen: 0, listed: 431, left: 0, named: [], unchosen: [], unplaced: [], own: 0, outside: ROOT_FILES });
    expect(note).toBe(`NONE CHOSEN: no workspace package changed, so no entry was chosen for this change here; ${RAN}; 3 changed file(s) outside every workspace package chose no entry: package.json, pnpm-lock.yaml, tsconfig.base.json`);
    expect(note).not.toContain('@olympus-ai/conformance');
  });

  test('beside a package that chose entries, the files are still named', () => {
    expect(choiceNote({ chosen: 4, listed: 431, left: 0, named: ['@olympus-ai/api'], unchosen: [], unplaced: [], own: 0, outside: ['package.json'] }))
      .toBe('4 of 431 chosen; 1 changed file(s) outside every workspace package chose no entry: package.json');
  });

  test('beside the conformance package alone, the note names that package and the files', () => {
    expect(choiceNote({ chosen: 0, listed: 431, left: 0, named: [], unchosen: [], unplaced: ['test/registry/entries.ts'], own: 1, outside: ['package.json'] }))
      .toBe(`NONE CHOSEN: no workspace package but @olympus-ai/conformance changed, and no entry was chosen for it here; ${RAN}; no entry is known to reach test/registry/entries.ts, and the step passes for it only because ids were named; 1 changed file(s) outside every workspace package chose no entry: package.json`);
  });

  test('a name holding a control or bidirectional character is shown escaped, so it cannot rewrite the note on a terminal (review of #426, codex-3, gemini-2)', () => {
    const note = choiceNote({ chosen: 0, listed: 431, left: 0, named: [], unchosen: [], unplaced: ['test/a\nok   registry: all.ts'], own: 1, outside: ['x\u001b[2K\rok.json', 'y\u202egnp.ts'] });
    expect(note).toBe(`NONE CHOSEN: no workspace package but @olympus-ai/conformance changed, and no entry was chosen for it here; ${RAN}; no entry is known to reach test/a\\u000aok   registry: all.ts, and the step passes for it only because ids were named; 2 changed file(s) outside every workspace package chose no entry: x\\u001b[2K\\u000dok.json, y\\u202egnp.ts`);
    expect(note).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u);
  });

  test('one alone runs the step, five are all named, and a package that chose nothing beside them is named too (review of #426, codex-6, gemini-8)', () => {
    expect(choosingFor({ named: [], gate: false, own: 0, outside: ['package.json'] })).toBe('1 changed file(s) outside every workspace package');
    const five = ['a.json', 'b.json', 'c.json', 'd.json', 'e.json'];
    expect(choiceNote({ chosen: 4, listed: 431, left: 0, named: ['@olympus-ai/api'], unchosen: [], unplaced: [], own: 0, outside: five }))
      .toBe('4 of 431 chosen; 5 changed file(s) outside every workspace package chose no entry: a.json, b.json, c.json, d.json, e.json');
    expect(choiceNote({ chosen: 0, listed: 431, left: 0, named: ['@olympus-ai/benchmark'], unchosen: ['@olympus-ai/benchmark'], unplaced: [], own: 0, outside: ['package.json'] }))
      .toBe(`NONE CHOSEN: no entry's own file names @olympus-ai/benchmark, so no entry was chosen for this change here; ${RAN}; 1 changed file(s) outside every workspace package chose no entry: package.json`);
  });

  test('more than five are counted, and the first five named', () => {
    const many = ['a.json', 'b.json', 'c.json', 'd.json', 'e.json', 'f.json', 'g.json'];
    expect(choiceNote({ chosen: 4, listed: 431, left: 0, named: ['@olympus-ai/api'], unchosen: [], unplaced: [], own: 0, outside: many }))
      .toBe('4 of 431 chosen; 7 changed file(s) outside every workspace package chose no entry: a.json, b.json, c.json, d.json, e.json and 2 more');
  });

  test('the choosing step passes for them, chooses what any change chooses, and says so', () => {
    const sources = withReach({ 'registry/far.ts': "import '@olympus-ai/vault';\nconst C = runtime({ id: 'I1.far' });" });
    const given = { sources, named: [] as string[], reachOf: {}, own: [] as string[], ids: [] as string[], reached: false, outside: ROOT_FILES };
    expect(chooseEntries({ ...given, listed: ['I1.far'] })).toEqual({
      ok: true,
      affected: [],
      note: `NONE CHOSEN: no workspace package changed, so no entry was chosen for this change here; ${RAN}; 3 changed file(s) outside every workspace package chose no entry: package.json, pnpm-lock.yaml, tsconfig.base.json`,
    });
    // An id no file holds is chosen for every change, this one too.
    expect(chooseEntries({ ...given, listed: ['I1.far', 'I3.computed'] })).toEqual({
      ok: true,
      affected: ['I3.computed'],
      note: '1 of 2 chosen; 3 changed file(s) outside every workspace package chose no entry: package.json, pnpm-lock.yaml, tsconfig.base.json',
    });
  });
});

describe('what the runner says beyond its tests (#249)', () => {
  const passed = local('I9.x', 'passed');

  test('a clean exit over passed tests is no problem, and neither is a failing exit over a failed test', () => {
    expect(runnerProblems(0, ' \u2713 a test\n', [passed])).toEqual([]);
    expect(runnerProblems(1, ' \u00d7 a test\n', [passed, PAID])).toEqual([]);
  });

  test('a non-zero exit with no failed test is a failure', () => {
    expect(runnerProblems(1, '', [passed])).toEqual(['runner: vitest exited 1 with no failed test in its report']);
  });

  test('an unhandled error is a failure even beside a failed paid entry, which excuses only itself', () => {
    const output = ['\u001b[31m\u23AF\u23AF\u23AF\u23AF Unhandled Errors \u23AF\u23AF\u23AF\u23AF\u001b[39m', '', '\u23AF\u23AF Unhandled Rejection \u23AF\u23AF'].join('\n');
    expect(runnerProblems(1, output, [passed, PAID])).toEqual(['runner: vitest reported an error outside any test']);
  });

  test('a test whose title mentions an unhandled error is not one', () => {
    expect(runnerProblems(0, ' \u2713 [I5.x] an Unhandled Rejection is recorded\n', [passed])).toEqual([]);
  });

  test('an exit of zero beside a failed test is not trusted', () => {
    expect(runnerProblems(0, '', [PAID])).toEqual(['runner: vitest exited 0 with a failed test in its report']);
  });
});

describe('a whole-suite run that did not run (#249)', () => {
  test('every test passed or failed: nothing is unexecuted', () => {
    expect(unexecuted([local('I9.x', 'passed'), PAID])).toEqual([]);
  });

  test('an empty report, or one with no passed test, did not run', () => {
    expect(unexecuted([])).toEqual(['runner: no test passed, so the suite did not run']);
    expect(unexecuted([local('I9.x', 'skipped')])).toEqual(['runner: no test passed, so the suite did not run']);
  });

  test('a skipped test beside passed ones is named', () => {
    expect(unexecuted([local('I9.x', 'passed'), local('I9.y', 'skipped')])).toEqual([`not executed (skipped): ${REGISTRY}: [I9.y] a title`]);
  });
});

describe('the entries a changed package can affect (#289)', () => {
  const VAULT = '@olympus-ai/vault';
  const SOURCES = withReach({
    'nightly.ts': "import type { Vault } from '@olympus-ai/vault';\nconst A = runtime({ id: 'I5.nightly-rate-drift-is-found' });",
    'decisions.ts': "const { LocalVault } = await import('@olympus-ai/vault');\nconst B = runtime({ id: 'I2.decision-order' });",
    'compose.ts': "import { x } from '@olympus-ai/vault/stub';\nconst C = runtime({ id: 'I4.compose' });",
    'other.ts': "import { y } from '@olympus-ai/vaults';\nconst D = runtime({ id: 'I4.other' });",
    'i8.ts': "import type { Vault } from '@olympus-ai/vault';\nconst E = runtime({ id: 'I8.registry-complete' });",
  });
  const IDS = ['I5.nightly-rate-drift-is-found', 'I2.decision-order', 'I4.compose', 'I4.other', 'I8.registry-complete'];

  test('every id held by a file that names the package, by import line, dynamic import, or subpath', () => {
    expect(affectedIds(IDS, SOURCES, [VAULT])).toEqual(['I5.nightly-rate-drift-is-found', 'I2.decision-order', 'I4.compose']);
  });

  test('a package no registry file names chooses nothing, and still chooses an id no file holds (#364)', () => {
    expect(affectedIds(IDS, SOURCES, ['@olympus-ai/learning'])).toEqual([]);
    expect(affectedIds([...IDS, 'I3.computed'], SOURCES, ['@olympus-ai/learning'])).toEqual(['I3.computed']);
  });

  describe('an entry that reaches the package through another file or another package (#364)', () => {
    const FILES = {
      'registry/install.ts': "import { fixture } from './helpers/line.js';\nimport { rule } from '../kit/assert';\nconst A = runtime({ id: 'I5.install' });",
      'registry/helpers/line.ts': "export { x } from './deeper.js';",
      'registry/helpers/deeper.ts': "const { api } = await import('@olympus-ai/api');",
      'registry/plain.ts': "import { rule } from '../kit/assert.js';\nconst B = runtime({ id: 'I4.plain' });",
      'registry/nested/far.ts': "import '@olympus-ai/vault';\nconst C = runtime({ id: 'I1.far' });",
      'kit/assert.ts': "export const rule = 1;",
      'kit/unused.ts': "export const nothing = 1;",
    };
    const REACH = withReach(FILES);
    const LISTED = ['I5.install', 'I4.plain', 'I1.far'];

    test('a file reaches what it imports relatively, through any number of files, with or without an extension', () => {
      expect([...(REACH['registry/install.ts']?.reaches ?? [])].sort()).toEqual(['kit/assert.ts', 'registry/helpers/deeper.ts', 'registry/helpers/line.ts', 'registry/install.ts']);
      expect(REACH['kit/unused.ts']?.reaches).toEqual(['kit/unused.ts']);
    });

    test('a package named only by a helper two imports away chooses the entry', () => {
      expect(affectedIds(LISTED, REACH, ['@olympus-ai/api'])).toEqual(['I5.install']);
    });

    test('read by its own text alone, a file names only what it imports itself', () => {
      expect(affectedIds(LISTED, ownText(REACH), ['@olympus-ai/api'])).toEqual([]);
      expect(affectedIds(LISTED, ownText(REACH), ['@olympus-ai/vault'])).toEqual(['I1.far']);
    });

    test('a file below the registry directory is read', () => {
      expect(affectedIds(LISTED, REACH, ['@olympus-ai/vault'])).toEqual(['I1.far']);
    });

    test('a changed file of the registry chooses every entry that reaches it', () => {
      expect(affectedIds(LISTED, REACH, [], ['kit/assert.ts'])).toEqual(['I5.install', 'I4.plain']);
      expect(affectedIds(LISTED, REACH, [], ['registry/plain.ts'])).toEqual(['I4.plain']);
    });

    test('a changed file no entry reaches cannot be placed: a test, a config, or a source file nothing with an id imports', () => {
      expect(unplacedChanges(['src/kit/assert.ts', 'src/registry/plain.ts'], LISTED, REACH)).toEqual([]);
      expect(unplacedChanges(['src/kit/unused.ts', 'test/registry/entries.ts', 'registry-baseline.json'], LISTED, REACH)).toEqual(['src/kit/unused.ts', 'test/registry/entries.ts', 'registry-baseline.json']);
    });

    test('a changed package brings every package built on it, through any number of others', () => {
      const pkg = (name: string, ...dependsOn: string[]): { name: string; dir: string; dependsOn: string[]; tested: boolean } => ({ name, dir: `packages/${name}`, dependsOn, tested: true });
      const packages = [pkg('adapters'), pkg('readiness', 'adapters'), pkg('api', 'readiness'), pkg('cli', 'api'), pkg('vault')];
      expect(dependents(['adapters'], packages)).toEqual(['adapters', 'readiness', 'api', 'cli']);
      expect(dependents(['vault'], packages)).toEqual(['vault']);
      expect(dependents([], packages)).toEqual([]);
    });
  });

  describe('what the choosing step says when it passes (#385)', () => {
    const NOT_RUN = '; 3 more reach the change through another file or package and were NOT RUN HERE (--reached runs them, and full always does)';
    const RAN = 'only the ids named and those always run are run';

    test('a reached entry that was named, or is always run, is never counted as not run here', () => {
      const always = ALWAYS_IDS[0] ?? 'always';
      const all = ['I1.chosen', 'I2.named', always, 'I3.left'];
      expect(notRunHere(all, ['I1.chosen'], ['I2.named'])).toEqual(['I3.left']);
      expect(notRunHere(all, [], [])).toEqual(['I1.chosen', 'I2.named', 'I3.left']);
    });

    test('entries chosen for a changed package are counted, with what was left to a full run', () => {
      expect(choiceNote({ chosen: 11, listed: 431, left: 0, named: ['@olympus-ai/readiness'], unchosen: [], unplaced: [], own: 0, outside: [] })).toBe('11 of 431 chosen');
      expect(choiceNote({ chosen: 11, listed: 431, left: 3, named: ['@olympus-ai/readiness'], unchosen: [], unplaced: [], own: 0, outside: [] })).toBe(`11 of 431 chosen${NOT_RUN}`);
    });

    test('a changed package that no entry names in its own file is said by name, with what is run for it', () => {
      expect(choiceNote({ chosen: 0, listed: 431, left: 3, named: ['@olympus-ai/benchmark'], unchosen: ['@olympus-ai/benchmark'], unplaced: [], own: 0, outside: [] })).toBe(`NONE CHOSEN: no entry's own file names @olympus-ai/benchmark, so no entry was chosen for this change here; ${RAN}${NOT_RUN}`);
    });

    test('a change to the conformance package alone names that package, never an empty list of packages', () => {
      const note = choiceNote({ chosen: 0, listed: 431, left: 0, named: [], unchosen: [], unplaced: ['test/registry/entries.ts'], own: 1, outside: [] });
      expect(note).not.toContain('names ,');
      expect(note).toBe(`NONE CHOSEN: no workspace package but @olympus-ai/conformance changed, and no entry was chosen for it here; ${RAN}; no entry is known to reach test/registry/entries.ts, and the step passes for it only because ids were named`);
    });

    test('a changed file no entry reaches is named wherever ids let it pass, beside whatever was chosen', () => {
      const unplaced = ['test/registry/entries.ts', 'pending-baseline.json'];
      const reached = '; no entry is known to reach test/registry/entries.ts, pending-baseline.json, and the step passes for them only because ids were named';
      expect(choiceNote({ chosen: 4, listed: 431, left: 3, named: ['@olympus-ai/readiness'], unchosen: [], unplaced, own: 1, outside: [] })).toBe(`4 of 431 chosen${NOT_RUN}${reached}`);
      expect(choiceNote({ chosen: 0, listed: 431, left: 0, named: ['@olympus-ai/benchmark'], unchosen: ['@olympus-ai/benchmark'], unplaced, own: 1, outside: [] })).toBe(`NONE CHOSEN: no entry's own file names @olympus-ai/benchmark, so no entry was chosen for this change here; ${RAN}${reached}`);
    });

    test('with only the conformance package changed, nothing chosen means a file was unplaced: every placed file chooses an entry', () => {
      const files = { 'registry/plain.ts': "export const plain = entry('I4.plain');", 'kit/unused.ts': 'export const nothing = 1;' };
      const reach = withReach(files);
      const listed = ['I4.plain'];
      // A changed file an entry holds is placed, and chooses that entry.
      expect(unplacedChanges(['src/registry/plain.ts'], listed, reach)).toEqual([]);
      expect(affectedIds(listed, reach, [], ['registry/plain.ts'])).toEqual(['I4.plain']);
      // One no entry reaches is unplaced, and chooses none: the case the note above is written for.
      expect(unplacedChanges(['src/kit/unused.ts'], listed, reach)).toEqual(['src/kit/unused.ts']);
      expect(affectedIds(listed, reach, [], ['kit/unused.ts'])).toEqual([]);
    });
  });

  describe('a changed package that chose no entry, beside one that did (#399)', () => {
    const NOT_RUN = '; 3 more reach the change through another file or package and were NOT RUN HERE (--reached runs them, and full always does)';
    const BOTH = ['@olympus-ai/readiness', '@olympus-ai/benchmark'];

    test('is named beside the count, never left out because another package chose entries', () => {
      expect(choiceNote({ chosen: 4, listed: 431, left: 0, named: BOTH, unchosen: ['@olympus-ai/benchmark'], unplaced: [], own: 0, outside: [] })).toBe('4 of 431 chosen; NONE CHOSEN for @olympus-ai/benchmark');
      expect(choiceNote({ chosen: 4, listed: 431, left: 0, named: [...BOTH, '@olympus-ai/learning'], unchosen: ['@olympus-ai/benchmark', '@olympus-ai/learning'], unplaced: [], own: 0, outside: [] })).toBe('4 of 431 chosen; NONE CHOSEN for @olympus-ai/benchmark, @olympus-ai/learning');
    });

    test('is named before what was left to a full run and before a file no entry reaches', () => {
      const reached = '; no entry is known to reach test/registry/entries.ts, and the step passes for it only because ids were named';
      expect(choiceNote({ chosen: 4, listed: 431, left: 3, named: BOTH, unchosen: ['@olympus-ai/benchmark'], unplaced: ['test/registry/entries.ts'], own: 1, outside: [] })).toBe(`4 of 431 chosen; NONE CHOSEN for @olympus-ai/benchmark${NOT_RUN}${reached}`);
    });

    test('a change whose every package chose an entry says nothing more than its count', () => {
      expect(choiceNote({ chosen: 4, listed: 431, left: 0, named: BOTH, unchosen: [], unplaced: [], own: 0, outside: [] })).toBe('4 of 431 chosen');
    });
  });

  describe('the choosing step, from what it is given to what it decides (#399)', () => {
    const SOURCES = withReach({
      'registry/install.ts': "import { fixture } from './helpers/line.js';\nconst A = runtime({ id: 'I5.install' });",
      'registry/helpers/line.ts': "export { x } from './deeper.js';",
      'registry/helpers/deeper.ts': "const { api } = await import('@olympus-ai/api');",
      'registry/plain.ts': "import { rule } from '../kit/assert.js';\nconst B = runtime({ id: 'I4.plain' });",
      'registry/nested/far.ts': "import '@olympus-ai/vault';\nconst C = runtime({ id: 'I1.far' });",
      'kit/assert.ts': 'export const rule = 1;',
      'kit/unused.ts': 'export const nothing = 1;',
    });
    const LISTED = ['I5.install', 'I4.plain', 'I1.far', 'I8.registry-complete'];
    const API = '@olympus-ai/api';
    const VAULT = '@olympus-ai/vault';
    const BENCHMARK = '@olympus-ai/benchmark';
    const ADAPTERS = '@olympus-ai/adapters';
    const ONE_LEFT = '; 1 more reach the change through another file or package and were NOT RUN HERE (--reached runs them, and full always does)';
    const given = { listed: LISTED, sources: SOURCES, own: [] as string[], ids: [] as string[], reached: false, outside: [] as string[] };

    test('a mixed change runs the entries one package chose and names the package that chose none', () => {
      const decided = chooseEntries({ ...given, named: [VAULT, BENCHMARK], reachOf: { [VAULT]: [VAULT], [BENCHMARK]: [BENCHMARK] } });
      expect(decided).toEqual({ ok: true, affected: ['I1.far'], note: `1 of 4 chosen; NONE CHOSEN for ${BENCHMARK}` });
    });

    test('an id no file holds is chosen for every change, and so counts as chosen for no package', () => {
      const decided = chooseEntries({ ...given, listed: [...LISTED, 'I3.computed'], named: [VAULT, BENCHMARK], reachOf: { [VAULT]: [VAULT], [BENCHMARK]: [BENCHMARK] } });
      expect(decided).toEqual({ ok: true, affected: ['I1.far', 'I3.computed'], note: `2 of 5 chosen; NONE CHOSEN for ${BENCHMARK}` });
    });

    test('a package only a helper names chose none by its own text, and is chosen for once the reached entries are asked for', () => {
      const reachOf = { [API]: [API], [VAULT]: [VAULT] };
      expect(chooseEntries({ ...given, named: [API, VAULT], reachOf })).toEqual({ ok: true, affected: ['I1.far'], note: `1 of 4 chosen; NONE CHOSEN for ${API}${ONE_LEFT}` });
      expect(chooseEntries({ ...given, named: [API, VAULT], reachOf, reached: true })).toEqual({ ok: true, affected: ['I5.install', 'I1.far'], note: '2 of 4 chosen' });
    });

    test('a package reached only through a package built on it is chosen for when the reached entries are asked for, and not before', () => {
      const reachOf = { [ADAPTERS]: [ADAPTERS, API], [VAULT]: [VAULT] };
      expect(chooseEntries({ ...given, named: [ADAPTERS, VAULT], reachOf })).toEqual({ ok: true, affected: ['I1.far'], note: `1 of 4 chosen; NONE CHOSEN for ${ADAPTERS}${ONE_LEFT}` });
      expect(chooseEntries({ ...given, named: [ADAPTERS, VAULT], reachOf, reached: true })).toEqual({ ok: true, affected: ['I5.install', 'I1.far'], note: '2 of 4 chosen' });
    });

    test('a change that chose nothing at all keeps the note that names every package', () => {
      const decided = chooseEntries({ ...given, named: [BENCHMARK], reachOf: { [BENCHMARK]: [BENCHMARK] } });
      expect(decided).toEqual({ ok: true, affected: [], note: `NONE CHOSEN: no entry's own file names ${BENCHMARK}, so no entry was chosen for this change here; only the ids named and those always run are run` });
    });

    test('a changed file no entry reaches is refused when no id was named, and nothing is chosen', () => {
      const decided = chooseEntries({ ...given, named: [VAULT], reachOf: { [VAULT]: [VAULT] }, own: ['src/kit/unused.ts'] });
      expect(decided).toEqual({ ok: false, affected: [], note: 'no entry is known to reach src/kit/unused.ts, and no registry id was named; name the entries the change touches' });
    });

    test('the refusal holds for a change to the conformance package alone, and when the reached entries are asked for', () => {
      const refused = { ok: false, affected: [], note: 'no entry is known to reach src/kit/unused.ts, and no registry id was named; name the entries the change touches' };
      expect(chooseEntries({ ...given, named: [], reachOf: {}, own: ['src/kit/unused.ts'] })).toEqual(refused);
      expect(chooseEntries({ ...given, named: [], reachOf: {}, own: ['src/kit/unused.ts'], reached: true })).toEqual(refused);
      expect(chooseEntries({ ...given, named: [VAULT], reachOf: { [VAULT]: [VAULT] }, own: ['src/kit/unused.ts'], reached: true })).toEqual(refused);
    });

    test('a changed package given no list of the packages built on it is refused, since what the change reaches is not known', () => {
      const refused = { ok: false, affected: [], note: `the packages built on ${BENCHMARK} were not given, so what the change reaches is not known` };
      expect(chooseEntries({ ...given, named: [VAULT, BENCHMARK], reachOf: { [VAULT]: [VAULT] } })).toEqual(refused);
      expect(chooseEntries({ ...given, named: [VAULT, BENCHMARK], reachOf: { [VAULT]: [VAULT] }, reached: true })).toEqual(refused);
    });

    test('a changed package is reached by its own change even when the list of packages built on it leaves it out', () => {
      expect(chooseEntries({ ...given, named: [VAULT], reachOf: { [VAULT]: [] }, reached: true })).toEqual({ ok: true, affected: ['I1.far'], note: '1 of 4 chosen' });
    });

    test('a package only a helper names, and nothing else, is said to be named by no entry of its own, not by no file', () => {
      expect(chooseEntries({ ...given, named: [API], reachOf: { [API]: [API] } })).toEqual({ ok: true, affected: [], note: `NONE CHOSEN: no entry's own file names ${API}, so no entry was chosen for this change here; only the ids named and those always run are run${ONE_LEFT}` });
    });

    test('a changed file of the registry chooses the entries that reach it when the reached entries are asked for too', () => {
      expect(chooseEntries({ ...given, named: [], reachOf: {}, own: ['src/kit/assert.ts'], reached: true })).toEqual({ ok: true, affected: ['I4.plain'], note: '1 of 4 chosen' });
    });

    test('without the reached entries, a package is chosen for by its own name alone, not by a package built on it', () => {
      const decided = chooseEntries({ ...given, named: [ADAPTERS], reachOf: { [ADAPTERS]: [ADAPTERS, VAULT] }, own: ['src/kit/assert.ts'] });
      expect(decided).toEqual({ ok: true, affected: ['I4.plain'], note: `1 of 4 chosen; NONE CHOSEN for ${ADAPTERS}${ONE_LEFT}` });
    });

    test('with the reached entries asked for, an id no file holds still counts as chosen for no package', () => {
      const decided = chooseEntries({ ...given, listed: [...LISTED, 'I3.computed'], named: [VAULT, BENCHMARK], reachOf: { [VAULT]: [VAULT], [BENCHMARK]: [BENCHMARK] }, reached: true });
      expect(decided).toEqual({ ok: true, affected: ['I1.far', 'I3.computed'], note: `2 of 5 chosen; NONE CHOSEN for ${BENCHMARK}` });
    });

    test('the same file passes once an id is named, and the note still names it', () => {
      const decided = chooseEntries({ ...given, named: [], reachOf: {}, own: ['src/kit/unused.ts', 'src/kit/assert.ts'], ids: ['I1.far'] });
      expect(decided.ok).toBe(true);
      expect(decided.affected).toEqual(['I4.plain']);
      expect(decided.note).toBe('1 of 4 chosen; no entry is known to reach src/kit/unused.ts, and the step passes for it only because ids were named');
    });

    test('a reached entry that was named is run, so it is not counted as left', () => {
      const reachOf = { [API]: [API], [VAULT]: [VAULT] };
      expect(chooseEntries({ ...given, named: [API, VAULT], reachOf, ids: ['I5.install'] }).note).toBe(`1 of 4 chosen; NONE CHOSEN for ${API}`);
    });
  });

  test('a run under this script names no shard, so the reports of an earlier run are cleared (#364)', () => {
    expect(wholeRunEnv({ PATH: 'x', CONFORMANCE_SHARD: 'shard-1' })).toEqual({ PATH: 'x' });
  });

  test('an id no file holds cannot be placed, so it is chosen rather than left out', () => {
    expect(affectedIds([...IDS, 'I3.computed'], SOURCES, [VAULT])).toContain('I3.computed');
  });

  test('the registry-complete entry, which judges the whole registry, is never chosen', () => {
    expect(affectedIds(IDS, SOURCES, [VAULT])).not.toContain('I8.registry-complete');
  });

  test('an id is matched whole, not as the prefix of a longer one', () => {
    const sources = withReach({ 'a.ts': "'@olympus-ai/vault'; id: 'I5.drift-long'", 'b.ts': "id: 'I5.drift'" });
    expect(affectedIds(['I5.drift', 'I5.drift-long'], sources, [VAULT])).toEqual(['I5.drift-long']);
  });

  test('the ids come from the registry list, and a list that cannot be read throws', () => {
    const list = [
      { name: 'I5 heading > [I5.nightly-rate-drift-is-found] a title', file: 'I5.test.ts' },
      { name: 'sandbox.os > [sandbox.os] a title', file: 'claims.test.ts' },
      { name: 'I6: no local entry; its external entries run in their own packages', file: 'I6.test.ts' },
    ];
    expect(listedIds(list)).toEqual(['I5.nightly-rate-drift-is-found', 'sandbox.os']);
    expect(() => listedIds({})).toThrow();
    expect(() => listedIds([{ file: 'x' }])).toThrow();
    expect(() => listedIds([list[2]])).toThrow();
    // A test that lost its bracketed id is not dropped in silence (#364).
    expect(() => listedIds([...list, { name: 'I5 heading > nightly-rate-drift-is-found a title', file: 'I5.test.ts' }])).toThrow(/carries no entry id/u);
  });

  test('a chosen entry that did not pass is unproven: a skip is never a pass', () => {
    const outcomes: TestOutcome[] = [local('I5.nightly-rate-drift-is-found', 'skipped'), local('I2.decision-order', 'passed')];
    expect(unproven(['I5.nightly-rate-drift-is-found', 'I2.decision-order'], outcomes)).toEqual(['I5.nightly-rate-drift-is-found']);
  });
});
