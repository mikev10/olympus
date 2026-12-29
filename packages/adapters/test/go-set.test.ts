/**
 * The Go set beyond the test-file reader (R51): which files are suites and
 * which are markers (run 5), what a check starts and under what (runs 12,
 * 13, 14, 16), what the set refuses (runs 12, 13, 21), what the reporter
 * reads from `go test -json` (runs 2 and 4), and what the install is held to
 * after its step (runs 9 and 11). Each expectation about the toolchain is
 * its own behaviour in the pinned check image, as `docs/decisions/R51.md`
 * records.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  buildAdapterSet, GO_IMAGE, GO_INSTALLER, GoCoverageAdapter, GoTestAdapter, goOutcomes, hash1, INSTALLERS, planInstall, testReporter, UNSUPPORTED_LOCKFILES,
} from '../src/index.js';
import { cleanup, pkg, repo, write } from './repo.js';

afterEach(cleanup);

const PLATFORM = { os: 'linux', arch: 'amd64', minor: 27 } as const;
const MOD = 'module example.com/m\n\ngo 1.24\n';
const PASSING = 'package a\n\nimport "testing"\n\nfunc TestA(t *testing.T) {\n\tif 1 != 1 {\n\t\tt.Fatal("no")\n\t}\n}\n';

describe('which test files are suites (run 5)', () => {
  test('a file the build leaves out is no suite, and is a marker naming why', async () => {
    const root = await repo({
      'go.mod': MOD,
      'a/a.go': 'package a\n',
      'a/a_test.go': PASSING,
      'a/b_windows_test.go': PASSING.replace('TestA', 'TestB'),
      'a/c_test.go': `//go:build ignore\n\n${PASSING.replace('TestA', 'TestC')}`,
      'a/_d_test.go': PASSING.replace('TestA', 'TestD'),
      'a/testdata/e_test.go': PASSING.replace('TestA', 'TestE'),
      '.hidden/f_test.go': PASSING.replace('TestA', 'TestF'),
      'sub/go.mod': 'module example.com/sub\n\ngo 1.24\n',
      'sub/g_test.go': PASSING.replace('TestA', 'TestG'),
      'sub/deep/h_test.go': PASSING.replace('TestA', 'TestH'),
      'i/i_test.go': `/* c */ package a\n\n// +build ignore\n\n${PASSING.replace('package a\n', '').replace('TestA', 'TestI')}`,
    });
    const go = new GoTestAdapter(PLATFORM);
    expect(await go.enumerateSuites(root)).toEqual([join(root, 'a', 'a_test.go'), join(root, 'i', 'i_test.go')]);
    expect((await go.detectSkipMarkers(join(root, 'a', 'b_windows_test.go'))).join('\n')).toMatch(/^left out of the build: .*windows/u);
    expect((await go.detectSkipMarkers(join(root, 'a', 'c_test.go'))).join('\n')).toMatch(/^left out of the build: .*ignore/u);
    expect((await go.detectSkipMarkers(join(root, 'a', 'a_test.go')))).toEqual([]);
    // A nested module's tests are its own module's, which go test ./... does not run (R51 review, codex-9, gemini-6).
    for (const nested of [['sub', 'g_test.go'], ['sub', 'deep', 'h_test.go']]) expect((await go.detectSkipMarkers(join(root, ...nested))).join('\n')).toMatch(/^left out of the build: it is in a module of its own/u);
    // A constraint after the package clause is not one (R51 review, gemini-11).
    expect(await go.detectSkipMarkers(join(root, 'i', 'i_test.go'))).toEqual([]);
    expect(await go.skipSources(root)).toContain(join(root, 'a', 'a.go'));
  });

  test('a named file selects every test file its package builds', async () => {
    const root = await repo({ 'go.mod': MOD, 'a/a_test.go': PASSING, 'a/b_test.go': PASSING.replace('TestA', 'TestB'), 'c/c_test.go': PASSING.replace('package a', 'package c') });
    const go = new GoTestAdapter(PLATFORM);
    expect(await go.selectSuites(root, ['a/a_test.go'])).toEqual(['a/a_test.go', 'a/b_test.go']);
    expect(await go.selectSuites(root, ['c/c_test.go'])).toEqual(['c/c_test.go']);
  });
});

describe('what a check starts', () => {
  test('every package, or the packages of the named files, uncached and unvetted (runs 14, 16)', () => {
    const go = new GoTestAdapter(PLATFORM);
    expect(go.invocation(null)).toEqual(['go', 'test', '-json', '-count=1', '-vet=off', './...']);
    expect(go.invocation(['a/a_test.go', 'a/b_test.go', 'x_test.go'])).toEqual(['go', 'test', '-json', '-count=1', '-vet=off', './a', '.']);
  });

  test('under variables the tree cannot redirect (runs 12, 13)', () => {
    const go = new GoTestAdapter(PLATFORM);
    expect(go.environment).toMatchObject({
      GOFLAGS: '-mod=readonly', GOWORK: 'off', GOTOOLCHAIN: 'local', GOENV: 'off', GOPROXY: 'off', GOSUMDB: 'off', CGO_ENABLED: '0',
      GOOS: 'linux', GOARCH: 'amd64', GOMODCACHE: '/workspace/.gomodcache',
    });
    expect(go.stack).toBe('gotest@1.27');
  });

  test('a tree with no module cache has no runner', async () => {
    const root = await repo({ 'go.mod': MOD });
    const go = new GoTestAdapter(PLATFORM);
    expect(await go.missingRunner(root)).toMatch(/\.gomodcache/u);
    await mkdir(join(root, '.gomodcache'));
    expect(await go.missingRunner(root)).toBeNull();
  });
});

describe('the set', () => {
  test('a go.mod gives the Go set, in the Go image', async () => {
    const set = await buildAdapterSet(await repo({ 'go.mod': MOD, 'a/a_test.go': PASSING }), { provider: null, coverage: null });
    expect(set.test).toBeInstanceOf(GoTestAdapter);
    expect(set.stack).toMatch(/^gotest@1\.27$/u);
    expect(set.checkImage).toBe(GO_IMAGE);
    expect(set.dependencyTrees).toEqual(['.gomodcache']);
  });

  test.each([
    ['a go.work', { 'go.work': 'go 1.24\n\nuse .\n' }, /go\.work/u],
    ['a vendor directory', { 'vendor/modules.txt': '# example.com/x v1.0.0\n' }, /vendor\/modules\.txt/u],
    ['a newer go line', { 'go.mod': 'module example.com/m\n\ngo 1.99\n' }, /1\.99.*1\.27\.5|1\.27\.5.*1\.99/u],
    ['a replace outside the tree', { 'go.mod': `${MOD}\nreplace example.com/x => ../x\n` }, /outside the tree/u],
    // The toolchain reads a parenthesis as a token of its own, and a word as ended by a comment (R51 review, gemini-2).
    ['a replace block opened with no space', { 'go.mod': `${MOD}\nreplace(\n\texample.com/x => ../x\n)\n` }, /outside the tree/u],
    ['a replace whose target a comment ends', { 'go.mod': `${MOD}\nreplace example.com/x => ../x//c\n` }, /outside the tree/u],
    ['a directive a go.mod does not hold', { 'go.mod': `${MOD}\nfrobnicate x\n` }, /'frobnicate' directive/u],
  ])('%s is refused by name (runs 12, 13, 21)', async (_label, extra, reason) => {
    const set = await buildAdapterSet(await repo({ 'go.mod': MOD, 'a/a_test.go': PASSING, ...extra }), { provider: null, coverage: null });
    expect(set.test).toBeNull();
    expect(set.reasons.get('test')).toMatch(reason);
  });

  test('a replace inside the tree is the change\'s own code, and the set is built', async () => {
    const set = await buildAdapterSet(await repo({ 'go.mod': `${MOD}\nreplace example.com/x => ./x\n`, 'a/a_test.go': PASSING }), { provider: null, coverage: null });
    expect(set.test).toBeInstanceOf(GoTestAdapter);
  });

  // A stack the tree declares and its adapter refuses is still declared (R51 review, codex-8).
  test.each([
    ['vitest and jest beside a go.mod', { 'go.mod': MOD, 'a/a_test.go': PASSING, 'package.json': pkg({ vitest: '^3.0.0', jest: '^29.0.0' }) }],
    ['a go.mod with a go.work beside vitest', { 'go.mod': MOD, 'go.work': 'go 1.24\n\nuse .\n', 'a/a_test.go': PASSING, 'package.json': pkg({ vitest: '^3.0.0' }) }],
  ])('%s is refused, not read as the stack that was not refused', async (_label, files) => {
    const set = await buildAdapterSet(await repo(files), { provider: null, coverage: null });
    expect(set.test).toBeNull();
    expect(set.reasons.get('test')).toMatch(/is declared beside a (node|go) stack the set refuses \(.*(vitest and jest|go\.work).*\), and which suite is authoritative/u);
  });

  test('Go and another stack are two stacks, refused as two are', async () => {
    const set = await buildAdapterSet(await repo({ 'go.mod': MOD, 'a/a_test.go': PASSING, 'package.json': pkg({ vitest: '^3.0.0' }) }), { provider: null, coverage: null });
    expect(set.test).toBeNull();
    expect(set.reasons.get('test')).toMatch(/which suite is authoritative is not something to guess/u);
  });
});

describe('the reporter reads go test -json (runs 2, 4)', () => {
  const declared = new Map([['a/a_test.go', ['TestA', 'TestB']]]);
  const ev = (o: Record<string, unknown>): string => JSON.stringify({ Package: 'example.com/m/a', ...o });
  const report = (...lines: string[]): string => `${lines.join('\n')}\n`;

  test('a file passes when each test it declares and its package pass', () => {
    const text = report(ev({ Action: 'run', Test: 'TestA' }), ev({ Action: 'pass', Test: 'TestA' }), ev({ Action: 'pass', Test: 'TestB' }), ev({ Action: 'pass', Test: 'TestB/sub' }), ev({ Action: 'pass' }));
    expect(goOutcomes(text, ['a/a_test.go'], declared, 'example.com/m')).toEqual([{ path: 'a/a_test.go', outcome: 'passed' }]);
  });

  test('a skipped subtest leaves its file short of a pass, and a subtest of an undeclared test is no outcome (R51 review, codex-2)', () => {
    const skipped = report(ev({ Action: 'pass', Test: 'TestA' }), ev({ Action: 'skip', Test: 'TestB/sub' }), ev({ Action: 'pass', Test: 'TestB' }), ev({ Action: 'pass' }));
    expect(goOutcomes(skipped, ['a/a_test.go'], declared, 'example.com/m')?.[0]?.outcome).not.toBe('passed');
    const stray = report(ev({ Action: 'pass', Test: 'TestA' }), ev({ Action: 'pass', Test: 'TestB' }), ev({ Action: 'pass', Test: 'TestZ/sub' }), ev({ Action: 'pass' }));
    expect(goOutcomes(stray, ['a/a_test.go'], declared, 'example.com/m')).toBeNull();
  });

  test('a file fails where one of its tests fails', () => {
    const text = report(ev({ Action: 'pass', Test: 'TestA' }), ev({ Action: 'fail', Test: 'TestB' }), ev({ Action: 'fail' }));
    expect(goOutcomes(text, ['a/a_test.go'], declared, 'example.com/m')).toEqual([{ path: 'a/a_test.go', outcome: 'assertion-failed' }]);
  });

  test('a package that did not build is every named file not loading', () => {
    const text = report(JSON.stringify({ ImportPath: 'example.com/m/a', Action: 'build-output', Output: 'x' }), ev({ Action: 'fail', FailedBuild: 'example.com/m/a' }));
    expect(goOutcomes(text, ['a/a_test.go'], declared, 'example.com/m')).toEqual([{ path: 'a/a_test.go', outcome: 'did-not-load' }]);
  });

  test.each([
    ['a test no named file declares', [ev({ Action: 'pass', Test: 'TestA' }), ev({ Action: 'pass', Test: 'TestB' }), ev({ Action: 'pass', Test: 'TestForged' }), ev({ Action: 'pass' })]],
    ['a second terminal event for one test', [ev({ Action: 'fail', Test: 'TestA' }), ev({ Action: 'pass', Test: 'TestA' }), ev({ Action: 'pass', Test: 'TestB' }), ev({ Action: 'pass' })]],
    ['a named test with no terminal event (run 4)', [ev({ Action: 'pass', Test: 'TestA' }), ev({ Action: 'pass' })]],
    ['no event for the package', [ev({ Action: 'pass', Test: 'TestA' }), ev({ Action: 'pass', Test: 'TestB' })]],
    ['a package nobody named', [JSON.stringify({ Package: 'example.com/m/b', Action: 'pass' })]],
    ['a line that is not an event', ['PASS']],
  ])('%s is not an outcome', (_label, lines) => {
    expect(goOutcomes(report(...lines), ['a/a_test.go'], declared, 'example.com/m')).toBeNull();
  });
});

describe('what the install wrote is held to go.sum (A-R51-04)', () => {
  // go-cmp v0.6.0's go.mod, and the line go.sum holds for it, as proxy.golang.org served them in run 8.
  const CMP_MOD = 'module github.com/google/go-cmp\n\ngo 1.13\n';
  const CMP_MOD_LINE = 'github.com/google/go-cmp v0.6.0/go.mod h1:17dUlkBOakJ0+DkrSSNjCkIjxS6bF9zb3elmeNGIjoY=';
  const DEP = { 'go.mod': 'module example.com/dep\n\ngo 1.24\n', 'dep.go': 'package dep\n\nfunc Dep() int { return 1 }\n' };
  const depHash = hash1(Object.entries(DEP).map(([name, text]) => ({ name: `example.com/dep@v1.0.0/${name}`, bytes: Buffer.from(text) })));
  const SUM = `${CMP_MOD_LINE}\nexample.com/dep v1.0.0 h1:${depHash.replace(/^h1:/u, '')}\n`;
  const written = GO_INSTALLER.written;
  if (written === null) throw new Error('the Go installer declares no check after its step');

  async function work(files: Readonly<Record<string, string>>, mod = MOD): Promise<string> {
    return repo({
      'go.mod': mod,
      'go.sum': SUM,
      '.gomodcache/cache/download/github.com/google/go-cmp/@v/v0.6.0.mod': CMP_MOD,
      '.gomodcache/cache/download/github.com/google/go-cmp/@v/v0.6.0.info': '{"Version":"v0.6.0"}',
      '.gomodcache/cache/download/example.com/dep/@v/v1.0.0.zip': 'zip',
      '.gomodcache/cache/download/example.com/dep/@v/v1.0.0.ziphash': depHash,
      ...Object.fromEntries(Object.entries(DEP).map(([name, text]) => [`.gomodcache/example.com/dep@v1.0.0/${name}`, text])),
      ...files,
    });
  }

  test('hash1 is the toolchain\'s: it gives go.sum\'s own line for a go.mod the proxy served', () => {
    expect(`github.com/google/go-cmp v0.6.0/go.mod ${hash1([{ name: 'go.mod', bytes: Buffer.from(CMP_MOD) }])}`).toBe(CMP_MOD_LINE);
  });

  test('an install of exactly what go.sum holds passes', async () => {
    expect(await written(await work({}), SUM)).toBeNull();
  });

  // The cache writes a capital letter in a version as '!' and the lower case, as it does in a path (R51 review, gemini-9).
  test('a version with capitals, as the cache escapes it, is held to its go.sum line', async () => {
    const rcMod = 'module example.com/rc\n\ngo 1.24\n';
    const line = `example.com/rc v1.0.0-RC1/go.mod ${hash1([{ name: 'go.mod', bytes: Buffer.from(rcMod) }])}`;
    const tree = await work({ '.gomodcache/cache/download/example.com/rc/@v/v1.0.0-!r!c1.mod': rcMod });
    expect(await written(tree, `${SUM}${line}\n`)).toBeNull();
    expect(await written(tree, SUM)).toMatch(/example\.com\/rc@v1\.0\.0-RC1's go\.mod, and go\.sum holds no/u);
  });

  test('a module go.sum holds no line for is refused, by name (run 9)', async () => {
    const reason = await written(await work({}), `${CMP_MOD_LINE}\n`);
    expect(reason).toMatch(/example\.com\/dep@v1\.0\.0, which go\.sum holds no hash for/u);
    expect(await written(await work({}), '')).toMatch(/holds no/u);
  });

  test('a module whose bytes are not the ones go.sum hashes is refused, with both hashes (run 11)', async () => {
    const reason = await written(await work({ '.gomodcache/example.com/dep@v1.0.0/dep.go': 'package dep\n\nfunc Dep() int { return 2 }\n' }), SUM);
    expect(reason).toMatch(/hash to h1:.*go\.sum records h1:/u);
    expect(await written(await work({ '.gomodcache/cache/download/github.com/google/go-cmp/@v/v0.6.0.mod': `${CMP_MOD}// changed\n` }), SUM)).toMatch(/go-cmp@v0\.6\.0's go\.mod, and go\.sum records/u);
  });

  test('a file of no module, and a zip with nothing extracted, are refused', async () => {
    expect(await written(await work({ '.gomodcache/stray.go': 'package stray\n' }), SUM)).toMatch(/in no module's directory/u);
    expect(await written(await work({ '.gomodcache/cache/download/example.com/other/@v/v1.0.0.zip': 'zip' }), SUM)).toMatch(/downloaded example\.com\/other@v1\.0\.0 and extracted none of it/u);
  });

  test('a downloaded module that requires a path the tree replaces is refused (run 21)', async () => {
    const mod = `${MOD}\nreplace example.com/local => ./local\n`;
    const requiring = 'module github.com/google/go-cmp\n\ngo 1.13\n\nrequire example.com/local v1.0.0\n';
    const sum = SUM.replace(CMP_MOD_LINE, `github.com/google/go-cmp v0.6.0/go.mod ${hash1([{ name: 'go.mod', bytes: Buffer.from(requiring) }])}`);
    const tree = await work({ '.gomodcache/cache/download/github.com/google/go-cmp/@v/v0.6.0.mod': requiring }, mod);
    expect(await written(tree, sum)).toMatch(/requires example\.com\/local, and go\.mod replaces example\.com\/local with a directory of the tree/u);
    expect(await written(await work({}, mod), SUM)).toBeNull();
  });

  test('go.sum is installed from, and named as a lockfile no audit covers', async () => {
    const root = await repo({ 'go.mod': MOD, 'go.sum': '' });
    const plan = await planInstall(root, INSTALLERS, ['proxy.golang.org']);
    expect(plan.kind === 'install' ? plan.installer.stack : plan.kind).toBe('go');
    expect(UNSUPPORTED_LOCKFILES).toContain('go.sum');
    await write(root, { 'package-lock.json': '{}' });
    expect((await planInstall(root, INSTALLERS, ['proxy.golang.org'])).kind).toBe('refused');
  });

  test('a go.mod with no go.sum is refused, not installed from nothing', async () => {
    const root = await repo({ 'go.mod': MOD });
    const plan = await planInstall(root, INSTALLERS, ['proxy.golang.org']);
    expect(plan.kind === 'refused' ? plan.reason : plan.kind).toMatch(/go\.mod and no lockfile/u);
    await writeFile(join(root, 'go.sum'), '');
    expect((await planInstall(root, INSTALLERS, ['proxy.golang.org'])).kind).toBe('install');
  });
});

describe('changed-line coverage from a set-mode profile (run 7)', () => {
  const ADD = 'package m\n\nfunc Add(a, b int) int {\n\treturn a + b\n}\n';
  async function trees(profile: string): Promise<{ base: string; head: string; report: string }> {
    const base = await repo({ 'go.mod': MOD, 'add.go': 'package m\n' });
    const head = await repo({ 'go.mod': MOD, 'add.go': ADD, 'add_test.go': 'package m\n' });
    const out = await repo({ 'cover.out': profile });
    return { base, head, report: join(out, 'cover.out') };
  }

  test('a changed line a block with a count covers is executed, and one with none is not', async () => {
    const run = await trees('mode: set\nexample.com/m/add.go:3.25,5.2 1 1\n');
    expect(await new GoCoverageAdapter({ report: run.report }).changedLineCoverage(run.base, run.head)).toBe(1);
    const missed = await trees('mode: set\nexample.com/m/add.go:3.25,5.2 1 0\n');
    expect(await new GoCoverageAdapter({ report: missed.report }).changedLineCoverage(missed.base, missed.head)).toBe(0);
  });

  test.each([
    ['a profile of another mode', 'mode: count\nexample.com/m/add.go:3.25,5.2 1 1\n', /set-mode/u],
    ['a profile of another module', 'mode: set\nexample.com/other/add.go:3.25,5.2 1 1\n', /names no file of module/u],
    ['a line that is not a block', 'mode: set\nnot a block\n', /not a block/u],
  ])('%s is refused', async (_label, profile, reason) => {
    const run = await trees(profile);
    await expect(new GoCoverageAdapter({ report: run.report }).changedLineCoverage(run.base, run.head)).rejects.toThrow(reason);
  });
});

describe('the reporter', () => {
  test('runs the adapter\'s own invocation, its events teed to the named file, under pipefail', () => {
    const reporter = testReporter(new GoTestAdapter(PLATFORM));
    expect(reporter?.invocation(['a/a_test.go'], '/tmp/r.jsonl', ['a/a_test.go'])).toEqual([
      'sh', '-c', 'set -o pipefail; report="$1"; shift; "$@" | tee "$report"', 'sh', '/tmp/r.jsonl', 'go', 'test', '-json', '-count=1', '-vet=off', './a',
    ]);
    expect(reporter?.read('/tmp/r.jsonl')).toEqual(['cat', '/tmp/r.jsonl']);
  });

  test('reads the named file\'s top-level tests from the tree, and the module from go.mod', async () => {
    const root = await repo({ 'go.mod': MOD, 'a/a_test.go': PASSING });
    const reporter = testReporter(new GoTestAdapter(PLATFORM));
    const report = [{ Action: 'pass', Test: 'TestA' }, { Action: 'pass' }].map((e) => JSON.stringify({ Package: 'example.com/m/a', ...e })).join('\n');
    expect(await reporter?.outcomes(report, ['a/a_test.go'], root)).toEqual([{ path: 'a/a_test.go', outcome: 'passed' }]);
  });
});

describe('an install the toolchain refused (run 11)', () => {
  test('a hash that did not match names the module and both hashes', () => {
    const output = 'go: downloading github.com/google/go-cmp v0.6.0\nverifying github.com/google/go-cmp@v0.6.0: checksum mismatch\n\tdownloaded: h1:ofyhxvXcZhMsU5ulbFiLKl/XBFqE1GSq7atu8tAmTRI=\n\tgo.sum:     h1:AAAAxvXcZhMsU5ulbFiLKl/XBFqE1GSq7atu8tAmTRI=\n\nSECURITY ERROR\nThis download does NOT match an earlier download recorded in go.sum.\n';
    expect(GO_INSTALLER.failure(output)).toBe('github.com/google/go-cmp@v0.6.0 downloaded with hash h1:ofyhxvXcZhMsU5ulbFiLKl/XBFqE1GSq7atu8tAmTRI=, and go.sum records h1:AAAAxvXcZhMsU5ulbFiLKl/XBFqE1GSq7atu8tAmTRI=');
    expect(GO_INSTALLER.failure('SECURITY ERROR\n')).toBe('a module failed the hash go.sum records');
  });
});
