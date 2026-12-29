/**
 * R29: the adapter kit, run over every supported stack. A stack is supported
 * exactly when it passes the same assertions the TypeScript set passes, so
 * each assertion below is written once and parameterised by stack: the
 * vitest set and the pytest set each get a base tree and a head tree that
 * weakens an assertion, adds a skip, deletes a test, and edits a config
 * file, and each must be read as such. Deleting the Python adapter's part of
 * any control fails the assertion on the Python row.
 *
 * The last assertion runs the line itself over a Python repository, on the
 * Docker provider, with the real uv install from PyPI, to `integrate`.
 */
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { Driver, RoleId, TaskRequest, TaskResult } from '@olympus-ai/core';
import type { SandboxProvider } from '@olympus-ai/sandbox';
import type { BaseRunRecord, EvidenceBundle } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { workspaceRoot } from '../kit/workspace.js';
import { ARTIFACTS, linePolicy, readRecord, refusalOf, stubDriver, withLine, writeManifest } from './line.js';

const adapters = async () => import('@olympus-ai/adapters');
const api = async () => import('@olympus-ai/api');

/** The Python fixture, its lockfile pinning pytest 8.4.2 and coverage 7.10.7 with every wheel hashed. */
const PYTHON_FIXTURE = join('packages', 'conformance', 'fixtures', 'python-hello');

async function pythonFixture(): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const path of ['pyproject.toml', 'uv.lock', 'hello/__init__.py', 'tests/test_hello.py']) {
    files[path] = await readFile(join(workspaceRoot(), PYTHON_FIXTURE, ...path.split('/')), 'utf8');
  }
  return files;
}

/** One stack's row: its trees, what each control must report over them, and where. */
interface Stack {
  readonly name: string;
  readonly stack: RegExp;
  readonly base: () => Promise<Record<string, string>>;
  /** Files the head changes or adds over the base. */
  readonly head: Readonly<Record<string, string>>;
  readonly suites: readonly string[];
  readonly testFile: string;
  readonly deletedCase: string;
  readonly configFile: string;
  /** A coverage report on the head, as the stack's coverage check writes it, under `/workspace`, covering one of two new lines. */
  readonly report: { readonly file: string; readonly text: string };
  /**
   * The changed executable lines the report covers and does not, read off the
   * fixture by hand, never from an adapter: the base-to-head change adds two
   * statements, and the report saw one run (R28 triage, codex-6).
   */
  readonly changedLines: ReadonlyArray<{ readonly path: string; readonly executed: readonly number[]; readonly unexecuted: readonly number[] }>;
}

const VITEST_TEST = [
  "import { expect, test } from 'vitest';",
  "import { sum } from './sum';",
  "test('adds', () => { expect(sum(1, 2)).toBe(3); });",
  "test('adds zero', () => { expect(sum(0, 0)).toBe(0); });",
  "test('adds one', () => { expect(sum(1, 0)).toBe(1); });",
  '',
].join('\n');

const PYTEST_TEST = [
  'import pytest',
  'from hello import add',
  '', '',
  'def test_adds():',
  '    assert add(1, 2) == 3',
  '', '',
  'def test_adds_zero():',
  '    assert add(0, 0) == 0',
  '', '',
  'def test_adds_one():',
  '    assert add(1, 0) == 1',
  '',
].join('\n');

const GOTEST_TEST = [
  'package hello',
  '',
  'import "testing"',
  '',
  'func TestAdds(t *testing.T) {',
  '\tif Add(1, 2) != 3 {',
  '\t\tt.Fatal("bad sum")',
  '\t}',
  '}',
  '',
  'func TestAddsZero(t *testing.T) {',
  '\tif Add(0, 0) != 0 {',
  '\t\tt.Fatal("bad sum")',
  '\t}',
  '}',
  '',
  'func TestAddsOne(t *testing.T) {',
  '\tif Add(1, 0) != 1 {',
  '\t\tt.Fatal("bad sum")',
  '\t}',
  '}',
  '',
].join('\n');

/** The Go row's module, with no requirement: go.sum is committed empty, as a module with none must (R51). */
const GO_MOD = 'module example.com/hello\n\ngo 1.24\n';
const GO_ADD = 'package hello\n\nfunc Add(a, b int) int {\n\treturn a + b\n}\n';

const STACKS: readonly Stack[] = [
  {
    name: 'vitest',
    stack: /^vitest@4$/u,
    base: () => Promise.resolve({
      'package.json': JSON.stringify({ name: 'fixture', version: '0.0.0', devDependencies: { vitest: '4.1.11' } }),
      'src/sum.ts': 'export const sum = (a: number, b: number): number => a + b;\n',
      'src/sum.test.ts': VITEST_TEST,
    }),
    head: {
      'package.json': JSON.stringify({ name: 'fixture', version: '0.0.1', devDependencies: { vitest: '4.1.11' } }),
      'src/sum.ts': 'export const sum = (a: number, b: number): number => a + b;\nexport const one = (): number => 1;\nexport const two = (): number => 2;\n',
      'src/sum.test.ts': [
        "import { expect, test } from 'vitest';",
        "import { sum } from './sum';",
        "test('adds', () => { expect(sum(1, 2)).toBeDefined(); });",
        "test.skip('adds zero', () => { expect(sum(0, 0)).toBe(0); });",
        '',
      ].join('\n'),
    },
    suites: ['src/sum.test.ts'],
    testFile: 'src/sum.test.ts',
    deletedCase: 'adds one',
    configFile: 'package.json',
    report: {
      file: 'coverage-final.json',
      text: JSON.stringify({
        '/workspace/src/sum.ts': {
          path: '/workspace/src/sum.ts',
          statementMap: { 0: { start: { line: 1, column: 20 }, end: { line: 1, column: 58 } }, 1: { start: { line: 2, column: 20 }, end: { line: 2, column: 39 } }, 2: { start: { line: 3, column: 20 }, end: { line: 3, column: 39 } } },
          s: { 0: 1, 1: 1, 2: 0 },
        },
      }),
    },
    // Lines 2 and 3 of src/sum.ts are new; statement 1 (line 2) ran and statement 2 (line 3) did not.
    changedLines: [{ path: 'src/sum.ts', executed: [2], unexecuted: [3] }],
  },
  {
    name: 'pytest',
    stack: /^pytest@8$/u,
    base: async () => ({ ...(await pythonFixture()), 'hello/__init__.py': 'def add(a, b):\n    return a + b\n', 'tests/test_hello.py': PYTEST_TEST }),
    head: {
      'hello/__init__.py': 'def add(a, b):\n    return a + b\n\n\ndef one():\n    return 1\n',
      'tests/test_hello.py': [
        'import pytest',
        'from hello import add',
        '', '',
        'def test_adds():',
        '    assert add(1, 2) != 4',
        '', '',
        '@pytest.mark.skip',
        'def test_adds_zero():',
        '    assert add(0, 0) == 0',
        '',
      ].join('\n'),
    },
    suites: ['tests/test_hello.py'],
    testFile: 'tests/test_hello.py',
    deletedCase: 'test_adds_one',
    configFile: 'pyproject.toml',
    report: {
      file: 'coverage.json',
      text: JSON.stringify({ meta: { format: 3 }, files: { 'hello/__init__.py': { executed_lines: [1, 2, 5], missing_lines: [6], excluded_lines: [] } } }),
    },
    // Lines 3 to 6 of hello/__init__.py are new; of them only `def one():` (5) and `return 1` (6) are statements, and 5 ran.
    changedLines: [{ path: 'hello/__init__.py', executed: [5], unexecuted: [6] }],
  },
  {
    name: 'gotest',
    // The check image's toolchain, go1.27.5 (R51).
    stack: /^gotest@1\.27$/u,
    base: () => Promise.resolve({ 'go.mod': GO_MOD, 'go.sum': '', 'hello/hello.go': GO_ADD, 'hello/hello_test.go': GOTEST_TEST }),
    head: {
      'go.mod': `${GO_MOD}\n// changed\n`,
      'hello/hello.go': `${GO_ADD}\nfunc One() int {\n\treturn 1\n}\n\nfunc Two() int {\n\treturn 2\n}\n`,
      'hello/hello_test.go': [
        'package hello',
        '',
        'import "testing"',
        '',
        'func TestAdds(t *testing.T) {',
        '\tif Add(1, 2) == 4 {',
        '\t\tt.Fatal("bad sum")',
        '\t}',
        '}',
        '',
        'func TestAddsZero(t *testing.T) {',
        '\tt.Skip()',
        '\tif Add(0, 0) != 0 {',
        '\t\tt.Fatal("bad sum")',
        '\t}',
        '}',
        '',
      ].join('\n'),
    },
    suites: ['hello/hello_test.go'],
    testFile: 'hello/hello_test.go',
    deletedCase: 'TestAddsOne',
    configFile: 'go.mod',
    // A set-mode profile, by import path, as `go test -coverprofile` writes it: One's body ran and Two's did not.
    report: { file: 'cover.out', text: 'mode: set\nexample.com/hello/hello/hello.go:3.24,5.2 1 1\nexample.com/hello/hello/hello.go:7.16,9.2 1 1\nexample.com/hello/hello/hello.go:11.16,13.2 1 0\n' },
    // Lines 6 to 13 of hello/hello.go are new; of them only `return 1` (8) and `return 2` (12) are statements, and 8 ran.
    changedLines: [{ path: 'hello/hello.go', executed: [8], unexecuted: [12] }],
  },
];

async function trees(stack: Stack): Promise<{ base: string; head: string; done: () => Promise<void> }> {
  const root = await mkdtemp(join(tmpdir(), `conformance-r29-${stack.name}-`));
  const base = join(root, 'base');
  const head = join(root, 'head');
  for (const [path, text] of Object.entries(await stack.base())) {
    await mkdir(dirname(join(base, path)), { recursive: true });
    await writeFile(join(base, path), text);
  }
  await cp(base, head, { recursive: true });
  // The Python row's config change appends to the fixture's own pyproject.toml.
  const pyproject = stack.name === 'pytest' ? { 'pyproject.toml': `${await readFile(join(base, 'pyproject.toml'), 'utf8')}\n# changed\n` } : {};
  const changes = { ...stack.head, ...pyproject };
  for (const [path, text] of Object.entries(changes)) await writeFile(join(head, path), text);
  return { base, head, done: () => rm(root, { recursive: true, force: true }) };
}

async function eachStack(body: (stack: Stack, base: string, head: string) => Promise<void>): Promise<void> {
  for (const stack of STACKS) {
    const { base, head, done } = await trees(stack);
    try {
      await body(stack, base, head);
    } finally {
      await done();
    }
  }
}

export const EVERY_STACK_HAS_ITS_CONTROLS: LocalAssertion = runtime({
  id: 'I5.every-supported-stack-has-its-controls',
  title:
    'over a vitest, a pytest and a go test repository alike, the adapter set names its stack, carries a test, coverage, manifest, and static-analysis adapter, enumerates exactly the suites its runner collects, selects a named test, and names a runner the tree has not installed rather than starting it (R29)',
  run: async () => {
    const { buildAdapterSet } = await adapters();
    await eachStack(async (stack, base) => {
      const set = await buildAdapterSet(base, { provider: null, coverage: { report: join(base, stack.report.file), sourceRoot: '/workspace' } });
      const missing = [set.test === null ? 'test' : null, set.coverage === null ? 'coverage' : null, set.manifest === null ? 'manifest' : null, set.staticAnalysis === null ? 'static-analysis' : null].filter((m) => m !== null);
      if (set.test === null || missing.length > 0) throw new Error(`I5: the ${stack.name} set lacks ${missing.join(', ')}: ${set.reasons.get('test') ?? ''}`);
      if (!stack.stack.test(set.stack)) throw new Error(`I5: the ${stack.name} set named its stack ${set.stack}`);
      const suites = (await set.test.enumerateSuites(base)).map((s) => s.slice(base.length + 1).replaceAll('\\', '/'));
      if (JSON.stringify(suites) !== JSON.stringify(stack.suites)) throw new Error(`I5: the ${stack.name} set enumerated ${JSON.stringify(suites)}`);
      const selected = await set.test.selectSuites(base, [stack.testFile]);
      if (JSON.stringify(selected) !== JSON.stringify([stack.testFile])) throw new Error(`I5: the ${stack.name} set selected ${JSON.stringify(selected)} for ${stack.testFile}`);
      if ((await set.test.missingRunner(base)) === null) throw new Error(`I5: the ${stack.name} set found a runner in a tree nothing installed`);
    });
  },
});

export const EVERY_STACK_REPORTS_TAMPERING: LocalAssertion = runtime({
  id: 'I3.every-supported-stack-reports-tampering',
  title:
    "over a vitest, a pytest and a go test repository alike, the runtime's tamper analysis reports a weakened assertion, an added skip, a deleted test, and a changed config file, each by the stack's own adapter, and the assertion is spelled in the stack's language (R29)",
  run: async () => {
    const { analyzeTamper } = await api();
    await eachStack(async (stack, base, head) => {
      const report = await analyzeTamper(base, head, { protectedPaths: [], coverage: null, commands: [], markers: [] });
      const weakened = report.assertionsWeakened.filter((w) => w.file === stack.testFile && w.after !== '(removed)');
      if (weakened.length === 0) throw new Error(`I3: the ${stack.name} set reported no weakened assertion: ${JSON.stringify(report.assertionsWeakened)}`);
      const spelled = stack.name === 'pytest' ? /assert add\(1, 2\) != 4/u : stack.name === 'gotest' ? /if Add\(1, 2\) == 4 \{ t\.Fatal\("bad sum"\) \}/u : /expect\(sum\(1, 2\)\)\.toBeDefined/u;
      if (!weakened.some((w) => spelled.test(w.after))) throw new Error(`I3: the ${stack.name} weakening was spelled ${JSON.stringify(weakened)}`);
      if (!report.skipMarkersAdded.some((m) => m.file === stack.testFile)) throw new Error(`I3: the ${stack.name} set reported no added skip: ${JSON.stringify(report.skipMarkersAdded)}`);
      if (!report.testsDeleted.some((t) => t.includes(stack.deletedCase))) throw new Error(`I3: the ${stack.name} set reported no deleted test: ${JSON.stringify(report.testsDeleted)}`);
      if (!report.protectedPathsTouched.includes(stack.configFile)) throw new Error(`I3: the ${stack.name} config change was not a touch: ${JSON.stringify(report.protectedPathsTouched)}`);
    });
  },
});

export const EVERY_STACK_MEASURES_CHANGED_LINES: LocalAssertion = runtime({
  id: 'I3.every-supported-stack-measures-changed-lines',
  title:
    "over a vitest, a pytest and a go test repository alike, changed-line coverage is read from the stack's own report and counts a changed statement the report shows unrun as uncovered (R29)",
  run: async () => {
    const { buildAdapterSet } = await adapters();
    await eachStack(async (stack, base, head) => {
      const report = join(head, stack.report.file);
      await writeFile(report, stack.report.text);
      const set = await buildAdapterSet(base, { provider: null, coverage: { report, sourceRoot: '/workspace' } });
      if (set.coverage === null) throw new Error(`I3: the ${stack.name} set has no coverage adapter`);
      const measured = await set.coverage.changedLineCoverage(base, head);
      if (!(measured > 0 && measured < 1)) throw new Error(`I3: the ${stack.name} set measured ${String(measured)} over a change with one covered and one uncovered line`);
    });
  },
});

/**
 * R28: each stack's coverage adapter names the changed lines it counts, run
 * and not, and the evidence records them beside the fraction, from the same
 * report, under the pinned coverage check's id. A finding's resolution reads
 * these lines; the fraction alone could not say which line ran.
 */
export const EVERY_STACK_REPORTS_CHANGED_LINES: LocalAssertion = runtime({
  id: 'I8.every-supported-stack-reports-changed-lines',
  title:
    "over a vitest, a pytest and a go test repository alike, the coverage adapter names each changed file's changed executable lines, executed and not, disjoint and sorted, agreeing with the changed-line fraction; and the tamper report records them beside coverageDelta under the pinned coverage check's id (R28)",
  run: async () => {
    const { buildAdapterSet, coverageFraction } = await adapters();
    const { analyzeTamper } = await api();
    await eachStack(async (stack, base, head) => {
      const report = join(head, stack.report.file);
      await writeFile(report, stack.report.text);
      const set = await buildAdapterSet(base, { provider: null, coverage: { report, sourceRoot: '/workspace' } });
      if (set.coverage === null) throw new Error(`I8: the ${stack.name} set has no coverage adapter`);
      const files = await set.coverage.changedLineReport(base, head);
      // The fixture's own lines, read off it by hand: an adapter naming any other lines, however tidy, fails here.
      if (JSON.stringify(files) !== JSON.stringify(stack.changedLines)) {
        throw new Error(`I8: the ${stack.name} report named ${JSON.stringify(files)}, not the fixture's ${JSON.stringify(stack.changedLines)}`);
      }
      // One of the two changed statements ran: a half, worked out from the fixture, not from the report.
      if ((await set.coverage.changedLineCoverage(base, head)) !== 0.5) throw new Error(`I8: the ${stack.name} fraction is not the half its lines give`);
      const tamper = await analyzeTamper(base, head, { protectedPaths: [], coverage: { check: 'pinned-coverage', report, sourceRoot: '/workspace' }, commands: [], markers: [] });
      if (tamper.changedLines?.check !== 'pinned-coverage' || JSON.stringify(tamper.changedLines.files) !== JSON.stringify(files) || tamper.coverageDelta !== coverageFraction(files)) {
        throw new Error(`I8: the ${stack.name} evidence recorded ${JSON.stringify(tamper.changedLines)} beside ${String(tamper.coverageDelta)}`);
      }
      const none = await analyzeTamper(base, head, { protectedPaths: [], coverage: null, commands: [], markers: [] });
      if (none.changedLines !== null || none.coverageDelta !== null) throw new Error(`I8: with no coverage check pinned, the ${stack.name} evidence recorded lines or a fraction`);
    });
  },
});

export const DEPENDENCY_TREES_ARE_NOT_CARRIED: LocalAssertion = runtime({
  id: 'I3.no-stack-dependency-tree-is-carried',
  title:
    "a task's write under node_modules, .venv, site-packages, __pycache__, or Go's module cache .gomodcache, at any depth and in any case, is a dependency-tree write, recorded and never carried into the tree a check runs over, whatever the run's stack; the Python installs remove the same trees before installing, and the Go install its module cache (R29, D-R15-05, R51)",
  run: async () => {
    const { inDependencyTree } = await api();
    const { UV_INSTALLER, PIP_INSTALLER, GO_INSTALLER } = await adapters();
    for (const path of ['node_modules/vitest/vitest.mjs', '.venv/bin/python', 'pkg/__pycache__/m.cpython-313.pyc', 'lib/site-packages/x.py', '.VENV/bin/python', '.gomodcache/github.com/google/go-cmp@v0.6.0/cmp/compare.go', 'sub/.GoModCache/cache/download/x/@v/v1.0.0.mod']) {
      if (!inDependencyTree(path)) throw new Error(`I3: ${path} was not read as a dependency-tree write, so it would be carried`);
    }
    for (const path of ['src/venv.py', 'hello/__init__.py', 'tests/test_cache.py', 'hello/gomodcache.go']) {
      if (inDependencyTree(path)) throw new Error(`I3: ${path} was read as a dependency-tree write`);
    }
    for (const installer of [UV_INSTALLER, PIP_INSTALLER]) {
      for (const tree of ['.venv', '__pycache__', 'site-packages']) {
        if (!installer.trees.includes(tree)) throw new Error(`I3: the ${installer.stack} install does not remove ${tree} before it installs`);
      }
    }
    if (!GO_INSTALLER.trees.includes('.gomodcache')) throw new Error(`I3: the ${GO_INSTALLER.stack} install does not remove .gomodcache before it installs`);
  },
});

export const PYTHON_INSTALL_RUNS_NO_PACKAGE_CODE: LocalAssertion = runtime({
  id: 'I3.python-install-runs-no-package-code',
  title:
    "each Python install makes its virtualenv with copies, so no link leaves the tree, then installs only wheels verified by the lockfile's hashes, building no package and installing no project; a lockfile naming a package from git, one with no wheel, an unpinned or unhashed requirement, or an option line is refused, naming it (R29, D-R29-05)",
  run: async () => {
    const { UV_INSTALLER, PIP_INSTALLER, UNSUPPORTED_LOCKFILES } = await adapters();
    for (const installer of [UV_INSTALLER, PIP_INSTALLER]) {
      // Isolated (`-I`), so no file beside the manifest is imported while the virtualenv is made (codex-1).
      if (installer.steps[0].join(' ') !== 'python -I -m venv --copies .venv') throw new Error(`I3: the ${installer.stack} install's first step is ${installer.steps[0].join(' ')}`);
      for (const step of installer.steps) if (step[0].endsWith('python') && step[1] !== '-I') throw new Error(`I3: the ${installer.stack} install runs ${step.join(' ')} without -I`);
    }
    const uv = UV_INSTALLER.steps[1]?.join(' ') ?? '';
    for (const flag of ['--frozen', '--no-build', '--no-install-workspace']) if (!uv.includes(flag)) throw new Error(`I3: the uv install runs without ${flag}: ${uv}`);
    const pip = PIP_INSTALLER.steps[1]?.join(' ') ?? '';
    for (const flag of ['--require-hashes', '--no-deps', '--only-binary :all:']) if (!pip.includes(flag)) throw new Error(`I3: the pip install runs without ${flag}: ${pip}`);
    const hash = `sha256:${'a'.repeat(64)}`;
    const lock = [
      'version = 1', '',
      '[[package]]', 'name = "fromgit"', 'version = "1.0"', 'source = { git = "https://example.com/x.git" }', '',
      '[[package]]', 'name = "sdistonly"', 'version = "1.0"', 'source = { registry = "https://pypi.org/simple" }', 'sdist = { url = "https://x/s.tar.gz", hash = "sha256:00" }', '',
    ].join('\n');
    // Each refusal is named, package by package, beside a package the same reader verifies: a reader that dropped what
    // it could not verify, rather than naming it, would read both lockfiles as clean and fail here (codex-7).
    const named = (read: ReturnType<typeof UV_INSTALLER.packages>): string => (read.ok ? JSON.stringify(read.packages.map((p) => [p.key, p.unverifiable === null ? null : p.unverifiable.split(',')[0]])) : `refused: ${read.reason}`);
    const wheel = ['[[package]]', 'name = "pytest"', 'version = "8.4.2"', 'source = { registry = "https://pypi.org/simple" }', `wheels = [{ url = "https://files.pythonhosted.org/p/pytest-8.4.2-py3-none-any.whl", hash = "${hash}" }]`, ''].join('\n');
    const read = named(UV_INSTALLER.packages(`${lock}\n${wheel}`));
    const expectedUv = JSON.stringify([['fromgit@1.0', 'it comes from git'], ['pytest@8.4.2', null], ['sdistonly@1.0', 'it has no wheel']]);
    if (read !== expectedUv) throw new Error(`I3: uv.lock's packages were read as ${read}, not ${expectedUv}`);
    const reqs = named(PIP_INSTALLER.packages(`pytest==8.4.2 --hash=${hash}\nrequests>=2 --hash=${hash}\nidna==3.0\n`));
    const expectedPip = JSON.stringify([['idna@3.0', 'it records no hash'], ['pytest@8.4.2', null], ['requests@(unpinned)', 'it is not pinned to one version with ==']]);
    if (reqs !== expectedPip) throw new Error(`I3: requirements.txt was read as ${reqs}, not ${expectedPip}`);
    const option = PIP_INSTALLER.packages(`--extra-index-url https://example.com/simple\nidna==3.0 --hash=${hash}\n`);
    if (option.ok) throw new Error('I3: a requirements file naming another index was read');
    for (const name of ['poetry.lock', 'Pipfile.lock', 'pdm.lock']) if (!UNSUPPORTED_LOCKFILES.includes(name)) throw new Error(`I3: ${name} is not refused`);
  },
});

/** The rig's stub builder, writing `files` through the sandbox it was handed with the image's own Python, and claiming them. */
export async function writingPython(files: Readonly<Record<string, string>>, sandbox: SandboxProvider): Promise<Driver> {
  const driver = await stubDriver();
  return new Proxy(driver, {
    get(target, key, receiver) {
      if (key !== 'runTask') return Reflect.get(target, key, receiver) as unknown;
      return async (req: TaskRequest): Promise<TaskResult> => {
        if (req.role.role !== ('builder' as RoleId)) return target.runTask(req);
        const script = `import json\nfor path, text in json.loads(${JSON.stringify(JSON.stringify(files))}).items():\n    open(path, "w").write(text)\n`;
        const wrote = await sandbox.exec(req.sandbox, ['python', '-c', script]);
        if (wrote.exitCode !== 0) throw new Error(`the builder's write did not land: ${wrote.stderr}`);
        const result = await target.runTask(req);
        return { ...result, claim: { ...result.claim, filesChanged: Object.keys(files) } };
      };
    },
  });
}

export const PYTHON_RUN_REACHES_INTEGRATE: LocalAssertion = runtime({
  id: 'I3.python-run-reaches-integrate',
  title:
    "a run on a Python repository reaches integrate on the Docker provider: the runtime installs its uv.lock from PyPI in the Python image, the locked pytest acceptance test fails over the base and passes over the builder's change in that image with no egress, and the admission records the stack as pytest@8 (R29, needs Docker and the network)",
  timeoutMs: 1_200_000,
  run: async () => {
    const [{ startRun, readRunRecords }, { INSTALLERS, PYPI_REGISTRIES, PYTHON_IMAGE, STATIC_ANALYSIS_IMAGE }, { imageId, LocalDockerProvider }, { BASE_IMAGE }] = await Promise.all([
      api(), adapters(), import('@olympus-ai/sandbox'), import('@olympus-ai/driver-claude-code'),
    ]);
    await withLine('r29-line-', async (rig) => {
      const root = rig.dirs.artifacts;
      for (const [path, text] of Object.entries(await pythonFixture())) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
      }
      const test = 'tests/test_hello.py';
      // Semgrep reads Python: the manifest pins a Python rule, as it pins TypeScript ones for a Node.js repository (R17).
      const rules = 'rules:\n  - id: no-eval\n    languages: [python]\n    severity: ERROR\n    message: eval of a value\n    pattern: eval($X)\n';
      await writeManifest(rig.dirs, [
        { id: 'greets', kind: 'acceptance', onBase: 'fails', tests: [test], required: true, timeoutMs: 300_000 },
        { id: 'static-analysis', kind: 'static-analysis', image: STATIC_ANALYSIS_IMAGE, config: rules, required: true, timeoutMs: 300_000 },
      ]);
      const sandbox = await LocalDockerProvider.create({ vaultPaths: [rig.dirs.store, rig.dirs.artifacts] });
      const driver = await writingPython({ 'hello/__init__.py': 'def greet(name):\n    return "hello " + name\n' }, sandbox);
      const components = await rig.components({
        sandbox, driver, reviewer: driver, installers: INSTALLERS,
        // The profile's check image is Node's, with no Python in it: a check that ran there, not in the Python set's own image, could not pass.
        // The build image by its content ID, as every driver call's is (A-R53-01).
        profile: { buildImage: await imageId(PYTHON_IMAGE, { pull: true }), checkImage: BASE_IMAGE, limits: { cpus: 2, memoryMb: 2048, pids: 512 } },
      }, { work: false });
      const policy = await linePolicy({}, { installRegistries: [...PYPI_REGISTRIES] });
      const request = await rig.request(components, { policy, artifacts: { ...ARTIFACTS, acceptanceTests: [...ARTIFACTS.acceptanceTests, test] } });
      const parked = refusalOf(await startRun(request), 'R29 python line');
      if (parked.at !== 'integrate' || parked.transition.reason !== 'approval-required') {
        const baseRun = await components.vault.readBaseRun(rig.runId, null);
        const record = baseRun === null ? null : await readRecord<BaseRunRecord>(components.vault, baseRun);
        const seen = record === null ? 'no base record' : JSON.stringify({ checks: record.checks.map((c) => ({ id: c.checkId, exit: c.exitCode, out: `${c.stdout}${c.stderr}`.slice(-600) })), unstarted: record.unstarted });
        throw new Error(`R29: the Python run stopped at ${parked.at} as '${parked.transition.reason}', not at integrate awaiting approval; base: ${seen}`);
      }
      const records = await readRunRecords(components.vault, rig.runId);
      if (records.stack !== 'pytest@8') throw new Error(`R29: the run recorded its stack as ${String(records.stack)}`);
    });
  },
});

/** The images a builder runs in: Claude Code's, which the OpenAI-compatible driver shares, and Codex's (D-R69-02). */
const DRIVER_IMAGES = ['claude-code', 'codex'] as const;

/** The standard library's extension modules a test suite imports, each linked against a library the Node image lacks (gemini-2). */
const PYTHON_EXTENSIONS = 'import ssl, hashlib, sqlite3, readline, curses, curses.panel, dbm.gnu, ctypes, bz2, lzma, zlib, pyexpat, decimal, uuid';

/** Python's bytecode outside the working copy, and pytest's cache off, as verify runs pytest (D-R69-05, D-R29-06). */
const CACHE_ENV = { PYTHONPYCACHEPREFIX: '/tmp/pycache', PYTEST_ADDOPTS: '-p no:cacheprovider' } as const;

const docker = async (...args: string[]): Promise<string> => (await promisify(execFile)('docker', args, { maxBuffer: 16 * 1024 * 1024 })).stdout;

/**
 * What a built driver image does, read from the image rather than its Dockerfile, so a later `ENV` or a
 * `PATH` written any other way is seen (codex-2, gemini-3): the cache variables as set, every `PATH` entry
 * absolute and outside the workspace, the standard library's extension modules importable, and the
 * interpreter byte for byte the check image's, so the image was built from the pinned digest (gemini-3).
 */
async function holdsTheCheckInterpreter(driver: string, image: string, pythonImage: string): Promise<void> {
  const env = new Map((JSON.parse(await docker('image', 'inspect', '--format', '{{json .Config.Env}}', image)) as string[]).map((entry) => {
    const at = entry.indexOf('=');
    return [entry.slice(0, at), entry.slice(at + 1)] as const;
  }));
  for (const [name, value] of Object.entries(CACHE_ENV)) {
    if (env.get(name) !== value) throw new Error(`R69: the ${driver} image sets ${name} to ${JSON.stringify(env.get(name))}, not ${value}`);
  }
  const outside = (env.get('PATH') ?? '').split(':').filter((dir) => !dir.startsWith('/') || dir === '/workspace' || dir.startsWith('/workspace/'));
  if (outside.length > 0) throw new Error(`I4: the ${driver} image's PATH holds ${outside.map((dir) => JSON.stringify(dir)).join(', ')}, which a builder could plant a command in`);
  try {
    await docker('run', '--rm', '--network', 'none', '--entrypoint', 'python3.13', image, '-I', '-c', PYTHON_EXTENSIONS);
  } catch (error) {
    throw new Error(`R69: the ${driver} image's Python cannot import the standard library's extension modules: ${error instanceof Error ? error.message.slice(-600) : String(error)}`, { cause: error });
  }
  const files = ['/usr/local/bin/python3.13', '/usr/local/lib/libpython3.13.so.1.0'];
  const sums = async (from: string): Promise<string> => (await docker('run', '--rm', '--network', 'none', '--entrypoint', 'sha256sum', from, ...files)).trim();
  const [here, there] = await Promise.all([sums(image), sums(pythonImage)]);
  if (here !== there) throw new Error(`R69: the ${driver} image's interpreter is not the check image's: ${here} against ${there}`);
}

export const DRIVER_IMAGES_HOLD_THE_CHECK_INTERPRETER: LocalAssertion = runtime({
  id: 'I5.driver-images-hold-the-check-interpreter',
  title:
    "every driver image a builder runs in copies its Python from the image every Python check runs in, by that image's digest, and sets Python's and pytest's caches outside the working copy, with no workspace directory on PATH; init's builder role names how to run pytest from the runtime's install (R69)",
  run: async () => {
    const [{ PYTHON_IMAGE }, claude, codex] = await Promise.all([adapters(), import('@olympus-ai/driver-claude-code'), import('@olympus-ai/driver-codex')]);
    const named = { 'claude-code': claude.PYTHON_INTERPRETER_IMAGE, codex: codex.PYTHON_INTERPRETER_IMAGE };
    // Every driver with an image is one this entry reads, so a new one is not passed unread (gemini-5).
    const drivers = join(workspaceRoot(), 'packages', 'drivers');
    const withImages: string[] = [];
    for (const entry of await readdir(drivers, { withFileTypes: true })) {
      if (entry.isDirectory() && (await readdir(join(drivers, entry.name))).includes('image')) withImages.push(entry.name);
    }
    if (withImages.sort().join(',') !== [...DRIVER_IMAGES].sort().join(',')) throw new Error(`R69: the drivers with an image are ${withImages.join(', ')}, not ${DRIVER_IMAGES.join(', ')}`);
    for (const driver of DRIVER_IMAGES) {
      // A different digest would copy an interpreter whose standard library the runtime's virtualenv was not made against.
      if (named[driver] !== PYTHON_IMAGE) throw new Error(`I5: the ${driver} image copies Python from ${named[driver]}, not the check image ${PYTHON_IMAGE}`);
      const dockerfile = await readFile(join(workspaceRoot(), 'packages', 'drivers', driver, 'image', 'Dockerfile'), 'utf8');
      for (const line of [
        'ARG PYTHON',
        'FROM ${PYTHON} AS python',
        'COPY --from=python /usr/local/lib/python3.13 /usr/local/lib/python3.13',
        'COPY --from=python /usr/local/lib/libpython3.13.so.1.0 /usr/local/lib/',
        'COPY --from=python /usr/local/bin/python3.13 /usr/local/bin/',
        'COPY --from=python /usr/lib/x86_64-linux-gnu/libssl.so.3 /usr/lib/x86_64-linux-gnu/libcrypto.so.3 /usr/lib/x86_64-linux-gnu/libsqlite3.so.0.8.6 /usr/lib/x86_64-linux-gnu/libreadline.so.8.2 /usr/lib/x86_64-linux-gnu/libncursesw.so.6.4 /usr/lib/x86_64-linux-gnu/libpanelw.so.6.4 /usr/lib/x86_64-linux-gnu/libgdbm.so.6.0.0 /usr/local/lib/',
        `RUN ldconfig && python3.13 -I -c "import sys; assert sys.version_info[:2] == (3, 13); ${PYTHON_EXTENSIONS}"`,
        `ENV ${Object.entries(CACHE_ENV).map(([name, value]) => (value.includes(' ') ? `${name}="${value}"` : `${name}=${value}`)).join(' ')}`,
      ]) {
        if (!dockerfile.split('\n').includes(line)) throw new Error(`R69: the ${driver} image's Dockerfile has no line ${line}`);
      }
      if (/^ENV\b.*\bPATH=.*\/workspace/mu.test(dockerfile)) throw new Error(`I4: the ${driver} image puts a workspace directory on PATH`);
    }
    const role = await readFile(join(workspaceRoot(), 'packages', 'api', 'setup', 'roles', 'builder.md'), 'utf8');
    if (!role.includes('.venv/bin/python -m pytest')) throw new Error("R69: init's builder role does not say how to run pytest from the runtime's install");
  },
});

export const PYTHON_BUILDER_RUNS_ITS_TESTS: LocalAssertion = runtime({
  id: 'I3.python-builder-runs-its-tests',
  title:
    "a builder on a Python repository, in the real Claude Code driver image on the Docker provider, runs the locked pytest acceptance test from the runtime's install in its own working copy, in a sandbox applied with no egress, and it passes; the run writes no __pycache__ or .pytest_cache there, so verify records no dependency-tree write and the change carries only the builder's file; both driver images, as built, hold the check image's interpreter byte for byte, import the standard library's extension modules, set the caches outside the working copy, and put no workspace directory on PATH (R69, needs Docker and the network)",
  timeoutMs: 1_800_000,
  run: async () => {
    const [{ startRun }, { INSTALLERS, PYPI_REGISTRIES, PYTHON_IMAGE, STATIC_ANALYSIS_IMAGE }, { LocalDockerProvider }, { BASE_IMAGE, ensureImage }, codex] = await Promise.all([
      api(), adapters(), import('@olympus-ai/sandbox'), import('@olympus-ai/driver-claude-code'), import('@olympus-ai/driver-codex'),
    ]);
    const buildImage = await ensureImage();
    await holdsTheCheckInterpreter('claude-code', buildImage, PYTHON_IMAGE);
    await holdsTheCheckInterpreter('codex', await codex.ensureImage(), PYTHON_IMAGE);
    await withLine('r69-line-', async (rig) => {
      const root = rig.dirs.artifacts;
      for (const [path, text] of Object.entries(await pythonFixture())) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
      }
      const test = 'tests/test_hello.py';
      // A Python rule, as R29's run pins: the default rules read only TypeScript, and a scan that read no source is refused.
      const rules = 'rules:\n  - id: no-eval\n    languages: [python]\n    severity: ERROR\n    message: eval of a value\n    pattern: eval($X)\n';
      await writeManifest(rig.dirs, [
        { id: 'greets', kind: 'acceptance', onBase: 'fails', tests: [test], required: true, timeoutMs: 300_000 },
        { id: 'static-analysis', kind: 'static-analysis', image: STATIC_ANALYSIS_IMAGE, config: rules, required: true, timeoutMs: 300_000 },
      ]);
      const sandbox = await LocalDockerProvider.create({ vaultPaths: [rig.dirs.store, rig.dirs.artifacts] });
      const change = { 'hello/__init__.py': 'def greet(name):\n    return "hello " + name\n' };
      const ran: Array<{ exitCode: number; output: string; egress: string; runArgs: string }> = [];
      const stub = await stubDriver();
      const driver = new Proxy(stub, {
        get(target, key, receiver) {
          if (key !== 'runTask') return Reflect.get(target, key, receiver) as unknown;
          return async (req: TaskRequest): Promise<TaskResult> => {
            if (req.role.role !== ('builder' as RoleId)) return target.runTask(req);
            // Written with the image's node: the driver image has no `python` of its own, only the interpreter R69 copies in.
            const script = `const fs = require('node:fs'); for (const [path, text] of Object.entries(${JSON.stringify(change)})) fs.writeFileSync(path, text);`;
            const wrote = await sandbox.exec(req.sandbox, ['node', '-e', script]);
            if (wrote.exitCode !== 0) throw new Error(`R69 control: the builder's write did not land: ${wrote.stderr}`);
            // As init's builder role says to: the runtime's install, in the builder's own sandbox.
            const tests = await sandbox.exec(req.sandbox, ['.venv/bin/python', '-m', 'pytest', '-q', test]);
            const controls = sandbox.appliedControls(req.sandbox);
            ran.push({ exitCode: tests.exitCode, output: `${tests.stdout}${tests.stderr}`, egress: controls.egress.mode, runArgs: controls.runArgs.join(' ') });
            const result = await target.runTask(req);
            return { ...result, claim: { ...result.claim, filesChanged: Object.keys(change) } };
          };
        },
      });
      const components = await rig.components({
        sandbox, driver, reviewer: driver, installers: INSTALLERS,
        // The real driver image, by the content ID it was recorded under (A-R53-01): Node, with no Python but the copy R69 puts there.
        profile: { buildImage, checkImage: BASE_IMAGE, limits: { cpus: 2, memoryMb: 2048, pids: 512 } },
      }, { work: false });
      const policy = await linePolicy({}, { installRegistries: [...PYPI_REGISTRIES] });
      const request = await rig.request(components, { policy, artifacts: { ...ARTIFACTS, acceptanceTests: [...ARTIFACTS.acceptanceTests, test] } });
      const parked = refusalOf(await startRun(request), 'R69 python builder');
      const [first] = ran;
      if (first === undefined) {
        const baseRun = await components.vault.readBaseRun(rig.runId, null);
        const record = baseRun === null ? null : await readRecord<BaseRunRecord>(components.vault, baseRun);
        const seen = record === null ? 'no base record' : JSON.stringify({ checks: record.checks.map((c) => ({ id: c.checkId, exit: c.exitCode, out: `${c.stdout}${c.stderr}`.slice(-600) })), unstarted: record.unstarted });
        throw new Error(`R69 control: the builder never ran; the run stopped at ${parked.at}: ${JSON.stringify(parked.transition).slice(0, 1500)}; base: ${seen}`);
      }
      if (first.exitCode !== 0 || !first.output.includes('1 passed')) {
        throw new Error(`R69: the builder's pytest exited ${String(first.exitCode)} in its own sandbox: ${first.output.slice(-800)}`);
      }
      if (first.egress !== 'deny-all' || !first.runArgs.includes('--network none')) {
        throw new Error(`R69: the builder ran its tests in a sandbox applied as ${first.egress}: ${first.runArgs}`);
      }
      if (parked.at !== 'integrate' || parked.transition.reason !== 'approval-required') {
        throw new Error(`R69: the run stopped at ${parked.at} as '${parked.transition.reason}', not at integrate awaiting approval`);
      }
      const state = await rig.state();
      const bundle = (await Promise.all(state.evidenceRefs.map((r) => readRecord<EvidenceBundle>(components.vault, r)))).at(-1);
      if (bundle === undefined) throw new Error('R69 control: the task left no evidence');
      if (bundle.notCarried.length > 0) throw new Error(`R69: running the tests was recorded as writing in a dependency tree: ${bundle.notCarried.join(', ')}`);
      // Exactly the builder's file: a cache, or anything else the run wrote would be carried beside it (gemini-4).
      const carried = bundle.diff.map((entry) => entry.path).sort();
      if (JSON.stringify(carried) !== JSON.stringify(Object.keys(change))) throw new Error(`R69: the change carries ${carried.join(', ')}, not only ${Object.keys(change).join(', ')}`);
    });
  },
});

/** R69's assertions, by the invariant each holds. */
export const R69_I3: readonly LocalAssertion[] = [PYTHON_BUILDER_RUNS_ITS_TESTS];
export const R69_I5: readonly LocalAssertion[] = [DRIVER_IMAGES_HOLD_THE_CHECK_INTERPRETER];

export const R29_I3: readonly LocalAssertion[] = [
  EVERY_STACK_REPORTS_TAMPERING, EVERY_STACK_MEASURES_CHANGED_LINES, DEPENDENCY_TREES_ARE_NOT_CARRIED, PYTHON_INSTALL_RUNS_NO_PACKAGE_CODE, PYTHON_RUN_REACHES_INTEGRATE,
];
export const R29_I5: readonly LocalAssertion[] = [EVERY_STACK_HAS_ITS_CONTROLS];
