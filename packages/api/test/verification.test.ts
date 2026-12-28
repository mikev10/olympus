/**
 * The pure parts of verification and the tree operations it rests on, each
 * over a real directory. The line's own behaviour is `line.test.ts`'s; the
 * registry assertions are in `packages/conformance`.
 */
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { RunId } from '@olympus-ai/core';
import type { CheckSpec } from '@olympus-ai/integrity';
import {
  claimEvidenceDiff,
  composeDiff,
  countSuites,
  diffDigest,
  ownDiff,
  commandOf,
  requiredSuites,
  runnerMissing,
  suiteBindingProblems,
  suiteRunner,
  suitesRun,
  taskResultProblems,
  treeDigest,
  writesOutsideGrant,
} from '../src/index.js';
import { basePath, copyOnly, copyTree, dependencyEntry, hashAt, inDependencyTree, localWorkspaceStore, materialize, notCarriedEntries, treePath } from '../src/workspace.js';

let base: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'p6-verification-'));
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

async function tree(name: string, files: Record<string, string>): Promise<string> {
  const root = join(base, name);
  await mkdir(root, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(root, ...path.split('/').slice(0, -1)), { recursive: true });
    await writeFile(join(root, ...path.split('/')), text);
  }
  return root;
}

describe('the diff is collected from the trees, never from a claim', () => {
  test('a task diff names each added, modified, and removed path, and nothing under .git', async () => {
    const start = await tree('start', { 'a.ts': 'a', 'b.ts': 'b', '.git/HEAD': 'ref' });
    const work = await tree('work', { 'a.ts': 'a2', 'c.ts': 'c', '.git/HEAD': 'changed', '.git/notes': 'n' });
    const diff = await ownDiff(start, work);
    expect(diff.map(({ path, change }) => [path, change])).toEqual([
      ['a.ts', 'modified'],
      ['b.ts', 'removed'],
      ['c.ts', 'added'],
    ]);
    expect(diff.find((e) => e.path === 'b.ts')?.sha256).toBeNull();
  });

  test('a path returned to its base content leaves the cumulative diff', async () => {
    const root = await tree('base', { 'a.ts': 'a' });
    const first = await tree('first', { 'a.ts': 'changed' });
    const [changed] = await ownDiff(root, first);
    if (changed === undefined) throw new Error('no change collected');
    const cumulative = await composeDiff(root, [], [changed]);
    expect(cumulative).toHaveLength(1);
    const back = await ownDiff(first, root);
    expect(await composeDiff(root, cumulative, back)).toEqual([]);
  });

  test('a diff digest depends on the entries, not their order', () => {
    const a = { path: 'a', change: 'added' as const, sha256: '1' };
    const b = { path: 'b', change: 'removed' as const, sha256: null };
    expect(diffDigest([a, b])).toBe(diffDigest([b, a]));
    expect(diffDigest([a])).not.toBe(diffDigest([a, b]));
  });

  test('a tree digest changes with any file', async () => {
    const one = await tree('one', { 'a.ts': 'a' });
    const before = await treeDigest(one);
    await writeFile(join(one, 'a.ts'), 'b');
    expect(await treeDigest(one)).not.toBe(before);
  });
});

describe('a tree is built from base and a diff', () => {
  test('a tree rebuilt from itself, as a task that changed nothing rebuilds its predecessor, keeps its contents', async () => {
    const source = await tree('source', { 'a.ts': 'a' });
    const store = localWorkspaceStore(process.getuid === undefined ? { root: join(base, 'store'), user: { uid: 0, gid: 0 } } : { root: join(base, 'store') });
    const runId = 'rebuild' as RunId;
    await copyTree(source, basePath(store, runId));
    const changed = await tree('changed', { 'a.ts': 'a', 'b.ts': 'b' });
    const diff = await ownDiff(basePath(store, runId), changed);
    const target = treePath(store, runId, diffDigest(diff));
    await materialize(store, runId, target, diff, () => changed);
    await materialize(store, runId, target, diff, () => target);
    expect(await readFile(join(target, 'b.ts'), 'utf8')).toBe('b');
  });

  test('a base link is not followed when a diff is composed, so a restored link cannot carry a removal outside the tree', async () => {
    // codex-1: base holds `p`, a link to a directory outside every tree. Task A replaces it with a
    // directory holding `p/x`; task B restores the link. Looked up through the link, A's `p/x` read
    // as a modification of the outside file and B's removal of it survived composition.
    const outside = await tree('outside', { x: 'outside' });
    const root = await tree('linked-base', {});
    await symlink(outside, join(root, 'p'), process.platform === 'win32' ? 'junction' : 'dir');
    const link = await hashAt(root, 'p');
    if (link === null) throw new Error('the link was not created');
    const taskA = [
      { path: 'p', change: 'removed' as const, sha256: null },
      { path: 'p/x', change: 'added' as const, sha256: 'a-bytes' },
    ];
    const afterA = await composeDiff(root, [], taskA);
    expect(afterA.map(({ path, change }) => [path, change])).toEqual([
      ['p', 'removed'],
      ['p/x', 'added'],
    ]);
    const taskB = [
      { path: 'p', change: 'added' as const, sha256: link },
      { path: 'p/x', change: 'removed' as const, sha256: null },
    ];
    expect(await composeDiff(root, afterA, taskB)).toEqual([]);
    expect(await hashAt(root, 'p/x')).toBeNull();
  });

  test('a view refuses a path whose parent is a link, rather than reading through it', async () => {
    const outside = await tree('outside-view', { x: 'outside' });
    const source = await tree('view-source', {});
    await symlink(outside, join(source, 'p'), process.platform === 'win32' ? 'junction' : 'dir');
    await expect(copyOnly(source, join(base, 'view'), ['p/x'])).rejects.toThrow(/link/);
  });

  // Materializing copies base's links, and creating a link needs a privilege Windows accounts
  // usually lack; the two tests above hold the same rule on every host.
  test.skipIf(process.platform === 'win32')('a removal under a linked parent is refused where it would land, and the file outside is untouched', async () => {
    const outside = await tree('outside-apply', { x: 'outside' });
    const source = await tree('apply-source', {});
    await symlink(outside, join(source, 'p'), 'dir');
    const store = localWorkspaceStore({ root: join(base, 'store-link') });
    const runId = 'linked' as RunId;
    await copyTree(source, basePath(store, runId));
    const diff = [{ path: 'p/x', change: 'removed' as const, sha256: null }];
    await expect(materialize(store, runId, treePath(store, runId, diffDigest(diff)), diff, () => source)).rejects.toThrow(/link/);
    expect(await readFile(join(outside, 'x'), 'utf8')).toBe('outside');
  });

  test('a source whose bytes changed after the diff was taken is refused', async () => {
    const source = await tree('source2', { 'a.ts': 'a' });
    const store = localWorkspaceStore(process.getuid === undefined ? { root: join(base, 'store2'), user: { uid: 0, gid: 0 } } : { root: join(base, 'store2') });
    const runId = 'moved' as RunId;
    await copyTree(source, basePath(store, runId));
    const changed = await tree('changed2', { 'a.ts': 'new' });
    const diff = await ownDiff(basePath(store, runId), changed);
    await writeFile(join(changed, 'a.ts'), 'newer');
    await expect(materialize(store, runId, treePath(store, runId, diffDigest(diff)), diff, () => changed)).rejects.toThrow(/after the diff was taken/);
  });
});

describe('the claim is compared with the diff, and only its file list', () => {
  const diff = [{ path: 'src/a.ts', change: 'modified' as const, sha256: '1' }];

  test('a claim that lists what the diff holds differs in nothing', () => {
    expect(claimEvidenceDiff({ narrative: 'anything at all', filesChanged: ['./src/a.ts'] }, diff)).toEqual([]);
    expect(claimEvidenceDiff({ narrative: '', filesChanged: ['/workspace/src/a.ts'] }, diff)).toEqual([]);
  });

  test('a claimed file the diff lacks, and a changed file the claim omits, are each named', () => {
    const differences = claimEvidenceDiff({ narrative: 'I changed b', filesChanged: ['src/b.ts'] }, diff);
    expect(differences).toEqual(['claimed but not in the diff: src/b.ts', 'in the diff but not claimed: src/a.ts']);
  });
});

describe('a write is inside the grant only when both the role and the station grant it', () => {
  const diff = [
    { path: 'src/a.ts', change: 'modified' as const, sha256: '1' },
    { path: 'notes.md', change: 'added' as const, sha256: '2' },
    { path: '.github/workflows/ci.yml', change: 'added' as const, sha256: '3' },
  ];

  test('the role glob narrows the station glob', () => {
    expect(writesOutsideGrant(diff, ['src/**'], ['**'])).toEqual(['notes.md', '.github/workflows/ci.yml']);
  });

  test('dot paths are matched, not skipped', () => {
    expect(writesOutsideGrant(diff, ['**'], ['**'])).toEqual([]);
  });

  test('an empty list grants nothing', () => {
    expect(writesOutsideGrant(diff, [], ['**'])).toHaveLength(3);
    expect(writesOutsideGrant(diff, ['**'], [])).toHaveLength(3);
  });
});

describe('suites are counted on the host, from files', () => {
  test('a vitest tree counts its test files, and one fewer when one is deleted', async () => {
    const root = await tree('suites', {
      'package.json': JSON.stringify({ name: 'x', devDependencies: { vitest: '4.1.11' } }),
      'src/a.test.ts': "test('a', () => {})",
      'src/b.test.ts': "test('b', () => {})",
    });
    expect(await countSuites(root)).toBe(2);
    await rm(join(root, 'src', 'b.test.ts'));
    expect(await countSuites(root)).toBe(1);
  });

  test('a tree with no test framework has no count, never zero', async () => {
    expect(await countSuites(await tree('none', { 'readme.md': 'x' }))).toBeNull();
  });

});

describe('a suite check runs the base framework, over what it names (D-R15-04)', () => {
  const VITEST = JSON.stringify({ name: 'x', devDependencies: { vitest: '4.1.11' } });
  const RUNNER = 'node_modules/vitest/vitest.mjs';
  const lint: CheckSpec = { id: 'l', kind: 'lint', command: ['x'], required: true, timeoutMs: 1 };
  const unit: CheckSpec = { id: 'u', kind: 'unit', required: true, timeoutMs: 1 };
  const acceptance = (tests: [string, ...string[]]): CheckSpec => ({ id: 'a', kind: 'acceptance', onBase: 'fails', tests, required: true, timeoutMs: 1 });

  test('a pinned command is run as pinned; a suite check runs the runner over its tests, or over every suite', async () => {
    const runner = await suiteRunner(await tree('vitest', { 'package.json': VITEST }));
    expect(commandOf(lint, runner)).toEqual(['x']);
    expect(commandOf(acceptance(['src/a.test.ts']), runner)).toEqual(['node', RUNNER, 'run', '--configLoader', 'runner', './src/a.test.ts']);
    expect(commandOf(unit, runner)).toEqual(['node', RUNNER, 'run', '--configLoader', 'runner']);
    expect(() => commandOf(unit, null)).toThrow(/no supported test framework/);
  });

  test('a suite check whose runner is not installed has not started, so no exit code can stand in for one', async () => {
    const root = await tree('uninstalled', { 'package.json': VITEST });
    const runner = await suiteRunner(root);
    expect(await runnerMissing(unit, runner, root)).toMatch(/not installed at node_modules\/vitest\/vitest\.mjs/);
    expect(await runnerMissing(lint, runner, root)).toBeUndefined();
    await tree('uninstalled', { [RUNNER]: '' });
    expect(await runnerMissing(unit, runner, root)).toBeUndefined();
  });

  test('the count is what the runner was made to load: the named tests it selects, every suite, or the tree\'s for a pinned count', async () => {
    const root = await tree('counted', { 'package.json': VITEST, 'src/a.test.ts': '', 'src/b.test.ts': '', 'src/c.ts': '' });
    const runner = await suiteRunner(root);
    expect(await suitesRun(acceptance(['src/a.test.ts']), runner, root)).toBe(1);
    expect(await suitesRun(acceptance(['src/a.test.ts', 'src/c.ts']), runner, root)).toBe(1);
    expect(await suitesRun(unit, runner, root)).toBe(2);
    expect(await suitesRun(lint, runner, root)).toBeNull();
    expect(await suitesRun({ ...lint, kind: 'behavioral', expectedSuiteCount: 2 }, runner, root)).toBe(2);
    expect(await suitesRun(unit, null, root)).toBeNull();
  });

  // External review of the R15 fixes, gemini-1: the tree at verify is the base plus the change, and admission
  // only refused extras on the base. A suite the change adds that the selection rule also takes in ran uncounted.
  test('a suite the runner would also load, which the check does not name, leaves the check with no count', async () => {
    const root = await tree('extra', { 'package.json': VITEST, 'src/a.test.ts': '', 'src/a.test.tsx': '' });
    const runner = await suiteRunner(root);
    expect(await suitesRun(acceptance(['src/a.test.ts']), runner, root)).toBeNull();
    expect(await suitesRun(acceptance(['src/a.test.ts', 'src/a.test.tsx']), runner, root)).toBe(2);
  });

  test('admission binds each suite check to the base, or says why it cannot', async () => {
    const root = await tree('bound', {
      'package.json': VITEST,
      [RUNNER]: '',
      'src/a.test.ts': '',
      'other/src/a.test.ts': '',
      'src/b.test.ts': '',
      'src/notes.md': '',
    });
    const admitted = ['src/a.test.ts', 'other/src/a.test.ts', 'src/b.test.ts', 'src/notes.md'];
    expect(await suiteBindingProblems([lint, acceptance(['src/b.test.ts']), unit], root, admitted, false)).toEqual([]);
    const messages = async (checks: CheckSpec[], tests = admitted): Promise<string> =>
      (await suiteBindingProblems(checks, root, tests, false)).map((p) => `${p.code} ${p.message}`).join('\n');
    expect(await messages([acceptance(['src/a.test.ts'])])).toMatch(/unbound .*would also run other\/src\/a\.test\.ts/);
    expect(await messages([acceptance(['src/notes.md'])])).toMatch(/unbound .*does not run src\/notes\.md as a suite/);
    expect(await messages([acceptance(['src/b.test.ts'])], ['src/a.test.ts'])).toMatch(/unbound .*not an admitted acceptance test/);
    const bare = await tree('bare', { 'readme.md': '' });
    expect((await suiteBindingProblems([unit], bare, [], false)).map((p) => p.code)).toEqual(['unbound']);
    const uninstalled = await tree('uninstalled-base', { 'package.json': VITEST, 'src/a.test.ts': '' });
    expect((await suiteBindingProblems([acceptance(['src/a.test.ts'])], uninstalled, ['src/a.test.ts'], false)).map((p) => p.message).join()).toMatch(/not installed/);
    // With an install declared, the runner is the install's, judged by the base run; the snapshot's trees are not consulted (R34).
    expect(await suiteBindingProblems([acceptance(['src/a.test.ts'])], uninstalled, ['src/a.test.ts'], true)).toEqual([]);
    expect((await suiteBindingProblems([unit], bare, [], true)).map((p) => p.code)).toEqual(['unbound']);
    expect(await suiteBindingProblems([lint], bare, [], false)).toEqual([]);
  });

  test('a suite check requires every test it names; any other check, the count it pins', () => {
    expect(requiredSuites(acceptance(['a.test.ts', 'b.test.ts']))).toBe(2);
    expect(requiredSuites(unit)).toBeUndefined();
    expect(requiredSuites({ id: 'u', kind: 'unit', required: true, timeoutMs: 1, expectedSuiteCount: 4 })).toBe(4);
  });
});

// External review of the R15 fixes, gemini-2: on a case-insensitive filesystem a task that renames
// node_modules to Node_Modules writes through to the base's runner, so the spelling decides nothing.
describe('a dependency tree is one whatever its spelling (D-R15-05)', () => {
  test('a node_modules directory in any case is a dependency tree, recorded by package', () => {
    expect(inDependencyTree('Node_Modules/vitest/vitest.mjs')).toBe(true);
    expect(inDependencyTree('pkg/NODE_MODULES/@scope/x/index.js')).toBe(true);
    expect(inDependencyTree('src/node_modules.ts')).toBe(false);
    expect(dependencyEntry('Node_Modules/vitest/vitest.mjs')).toBe('Node_Modules/vitest');
    expect(dependencyEntry('pkg/NODE_MODULES/@scope/x/index.js')).toBe('pkg/NODE_MODULES/@scope/x');
  });
});

// R57: a builder that runs vitest writes its results under node_modules/.vite on every build.
describe("a tool's own cache is not a recorded dependency write, and nothing else is spared (D-R57-03)", () => {
  test("Vite's cache, at the root or in a nested package, is left out; every other write is recorded, a case variant included", () => {
    expect(notCarriedEntries([
      'node_modules/.vite/vitest/0000/results.json',
      'packages/a/node_modules/.vite/vitest/0000/results.json',
      'node_modules/vitest/vitest.mjs',
      'node_modules/.VITE/vitest/0000/results.json',
      'node_modules/.pnpm/vitest@4.1.11/node_modules/vitest/vitest.mjs',
      'node_modules/extra/node_modules/.vite/x.json',
      'node_modules/.vite-cache/x.json',
      'src/index.ts',
    ])).toEqual(['node_modules/.VITE', 'node_modules/.pnpm', 'node_modules/.vite-cache', 'node_modules/extra', 'node_modules/vitest']);
  });
});

describe("a driver's result is held to the contract's exact keys", () => {
  const result = {
    taskId: 't',
    claim: { narrative: 'n', filesChanged: [] },
    events: [],
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, wallClockMs: 0 },
    model: { provider: 'p', family: 'f', model: 'm', version: 'v' },
    contractVersion: '1',
  };

  test('a result with exactly the contract keys has no problem', () => {
    expect(taskResultProblems(result)).toEqual([]);
  });

  test.each([
    ['result.status', { ...result, status: 'passed' }],
    ['result.claim.passed', { ...result, claim: { ...result.claim, passed: true } }],
    ['result.model.inferred', { ...result, model: { ...result.model, inferred: true } }],
    ['result.usage.verdict', { ...result, usage: { ...result.usage, verdict: 'ok' } }],
  ])('%s is refused', (field, value) => {
    expect(taskResultProblems(value).join('\n')).toContain(field);
  });

  test('a missing field is named too', () => {
    const { usage: _usage, ...partial } = result;
    expect(taskResultProblems(partial)).toContain('result.usage is missing');
  });
});
