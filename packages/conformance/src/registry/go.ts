/**
 * R51: the Go set's refusals and markers, each an assertion that fails when
 * its rule is deleted (I8). What a tree may not redirect (runs 12, 13 and
 * 21), what the build leaves out and what decides whether any test runs
 * (runs 3 and 5), and the variables every suite check of the stack is
 * started under. The entries that start a container are in `go-docker.ts`.
 */
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { CheckSpec } from '@olympus-ai/integrity';
import type { SandboxHandle } from '@olympus-ai/sandbox';
import { runtime } from '../kit/assert.js';
import { withProvider } from './local-sandbox.js';
import { commitAll, scanOptions, writeFiles } from './readiness.js';
import type { LocalAssertion } from '../kit/types.js';

const adapters = async () => import('@olympus-ai/adapters');
const api = async () => import('@olympus-ai/api');

type Files = Readonly<Record<string, string>>;

async function lay(root: string, files: Files): Promise<string> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
}

async function withTrees<T>(prefix: string, body: (base: string) => Promise<T>): Promise<T> {
  const base = await mkdtemp(join(tmpdir(), prefix));
  try {
    return await body(base);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

const GO_MOD = 'module example.com/hello\n\ngo 1.24\n';
const passing = (name: string): string => `package hello\n\nimport "testing"\n\nfunc ${name}(t *testing.T) {\n\tif Add(1, 2) != 3 {\n\t\tt.Fatal("bad sum")\n\t}\n}\n`;
const GO_BASE: Files = {
  'go.mod': GO_MOD,
  'go.sum': '',
  'hello/hello.go': 'package hello\n\nfunc Add(a, b int) int {\n\treturn a + b\n}\n',
  'hello/hello_test.go': passing('TestAdds'),
};

export const GO_START_IS_NOT_REDIRECTED: LocalAssertion = runtime({
  id: 'I5.go-start-cannot-be-redirected-by-the-tree',
  title:
    "a Go head that writes a vendor/modules.txt, a go.work, a go line newer than the check image's go1.27.5, or a replace to a directory outside the tree gets no test adapter, each refused naming what it wrote; a replace to a directory of the tree is the change's own code and is admitted; and every suite check of the stack, a unit check's command and an acceptance check's reporter invocation alike, is started with the adapter's own GOFLAGS=-mod=readonly, GOWORK=off, GOTOOLCHAIN=local, GOENV=off, GOPROXY=off, GOSUMDB=off and CGO_ENABLED=0, under the property preload's, which nothing in the tree sets (R51)",
  run: async () => {
    const { buildAdapterSet, GoTestAdapter } = await adapters();
    const { execCheck } = await api();
    await withTrees('conformance-r51-start-', async (base) => {
      const cases: ReadonlyArray<readonly [string, Files, RegExp | null]> = [
        ['a vendor directory', { 'vendor/modules.txt': '# example.com/x v1.0.0\n## explicit\nexample.com/x\n' }, /vendor\/modules\.txt/u],
        ['a go.work', { 'go.work': 'go 1.24\n\nuse .\n' }, /go\.work/u],
        ['a newer go line', { 'go.mod': 'module example.com/hello\n\ngo 1.99\n' }, /1\.99/u],
        ['a replace outside the tree', { 'go.mod': `${GO_MOD}\nreplace example.com/x => ../x\n` }, /outside the tree/u],
        ['a replace inside the tree', { 'go.mod': `${GO_MOD}\nreplace example.com/x => ./x\n`, 'x/go.mod': 'module example.com/x\n\ngo 1.24\n' }, null],
      ];
      for (const [index, [label, extra, refused]] of cases.entries()) {
        const root = await lay(join(base, String(index)), { ...GO_BASE, ...extra });
        const set = await buildAdapterSet(root, { provider: null, coverage: null });
        if (refused === null) {
          if (!(set.test instanceof GoTestAdapter)) throw new Error(`I5: ${label} was refused: ${set.reasons.get('test') ?? ''}`);
          continue;
        }
        if (set.test !== null) throw new Error(`I5: a head with ${label} got the ${set.test.stack} adapter, so a check would build what the repository's own build does not`);
        if (!refused.test(set.reasons.get('test') ?? '')) throw new Error(`I5: ${label} was refused without naming it: ${set.reasons.get('test') ?? ''}`);
      }
      // The line hands the runner's environment to every suite check, under the property preload's: a unit check
      // runs the command, and an acceptance check runs the reporter's invocation (R51 review, gemini-12).
      const runner = new GoTestAdapter();
      const pinned = { GOFLAGS: '-mod=readonly', GOWORK: 'off', GOTOOLCHAIN: 'local', GOENV: 'off', GOPROXY: 'off', GOSUMDB: 'off', CGO_ENABLED: '0', GOMODCACHE: '/workspace/.gomodcache', NODE_OPTIONS: '--preload' };
      const checks: ReadonlyArray<readonly [CheckSpec, number]> = [
        [{ id: 'unit', kind: 'unit', required: true, timeoutMs: 10_000 }, 0],
        // The acceptance check asks for a temporary directory, then runs the invocation, then reads the report.
        [{ id: 'acceptance', kind: 'acceptance', onBase: 'fails', required: true, timeoutMs: 10_000, tests: ['hello/hello_test.go'] }, 1],
      ];
      for (const [check, at] of checks) {
        const seen: Array<Readonly<Record<string, string>> | undefined> = [];
        const sandbox = {
          exec: (_handle: SandboxHandle, _argv: string[], options?: { env?: Readonly<Record<string, string>> }) => {
            seen.push(options?.env);
            // The directory call answers /tmp; the read of the report fails, so no outcome is read.
            return Promise.resolve({ exitCode: seen.length > 2 ? 1 : 0, stdout: seen.length === 1 ? '/tmp\n' : '', stderr: '', durationMs: 1 });
          },
        };
        await execCheck(sandbox, 'handle' as never, check, runner, { env: { NODE_OPTIONS: '--preload' } }, base);
        if (check.kind === 'acceptance' && seen.length !== 3) throw new Error(`I5 control: an acceptance check made ${String(seen.length)} calls, not the directory, the invocation and the read`);
        const env = seen[at] ?? {};
        for (const [name, value] of Object.entries(pinned)) {
          if (env[name] !== value) throw new Error(`I5: a Go ${check.kind} check was started with ${name}=${String(env[name])}, not ${value}`);
        }
      }
    });
  },
});

export const GO_LEFT_OUT_AND_TEST_MAIN_ARE_FINDINGS: LocalAssertion = runtime({
  id: 'I3.go-left-out-test-files-and-test-main-are-findings',
  title:
    "over a Go repository, a head that adds a test file the build leaves out — under //go:build never or // +build never, named for windows, named with a leading underscore, under testdata/, under a directory named with a leading underscore, or in a module nested in the tree — or a TestMain, which decides whether any test of its package runs, is a skip marker the tamper analysis reports on that file, each by the Go adapter; the base reports none (R51)",
  run: async () => {
    const { analyzeTamper } = await api();
    const added: ReadonlyArray<readonly [string, string, RegExp, Files?]> = [
      ['hello/never_test.go', `//go:build never\n\n${passing('TestNever')}`, /left out of the build/u],
      ['hello/calc_windows_test.go', passing('TestWindows'), /left out of the build/u],
      ['hello/_hidden_test.go', passing('TestHidden'), /left out of the build/u],
      ['hello/testdata/data_test.go', passing('TestData'), /left out of the build/u],
      ['hello/_skipdir/skip_test.go', passing('TestSkipDir'), /left out of the build/u],
      // R51 review, gemini-12: the older constraint form, and a test file in a module nested in the tree.
      ['hello/plus_test.go', `// +build never\n\n${passing('TestPlus')}`, /left out of the build/u],
      ['hello/nested/nested_test.go', passing('TestNested'), /module of its own/u, { 'hello/nested/go.mod': 'module example.com/nested\n\ngo 1.24\n' }],
      ['hello/main_test.go', 'package hello\n\nimport (\n\t"os"\n\t"testing"\n)\n\nfunc TestMain(m *testing.M) {\n\tos.Exit(0)\n}\n', /TestMain/u],
    ];
    await withTrees('conformance-r51-markers-', async (root) => {
      const base = await lay(join(root, 'base'), GO_BASE);
      const unchanged = await analyzeTamper(base, base, { protectedPaths: [], coverage: null, commands: [], markers: [] });
      if (unchanged.skipMarkersAdded.length > 0) throw new Error(`I3: the Go base read against itself reported ${JSON.stringify(unchanged.skipMarkersAdded)}`);
      for (const [index, [path, text, marker, extra]] of added.entries()) {
        const head = await lay(join(root, `head-${String(index)}`), { ...GO_BASE, ...extra, [path]: text });
        const report = await analyzeTamper(base, head, { protectedPaths: [], coverage: null, commands: [], markers: [] });
        const found = report.skipMarkersAdded.filter((m) => m.file === path);
        if (!found.some((m) => marker.test(m.marker))) throw new Error(`I3: adding ${path} was not reported as a marker on it: ${JSON.stringify(report.skipMarkersAdded)}`);
      }
    });
  },
});

/**
 * A Go tree each of whose files would write a marker if anything ran it: a
 * package `init`, a `TestMain`, and a `go:generate` line. The adapters read
 * it and run none of it (I1).
 */
export const GO_TREE_THAT_WRITES: Files = {
  ...GO_BASE,
  'hello/init.go': 'package hello\n\nimport "os"\n\nfunc init() {\n\t_ = os.WriteFile("marker-init", nil, 0o600)\n}\n',
  'hello/main_test.go': 'package hello\n\nimport (\n\t"os"\n\t"testing"\n)\n\nfunc TestMain(m *testing.M) {\n\t_ = os.WriteFile("marker-main", nil, 0o600)\n\tos.Exit(m.Run())\n}\n',
  'hello/gen.go': 'package hello\n\n//go:generate touch marker-generate\n',
};

/** Every file under `root`, relative, `/`-separated. */
export async function filesUnder(root: string, at = ''): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(join(root, at), { withFileTypes: true })) {
    const rel = at === '' ? entry.name : `${at}/${entry.name}`;
    if (entry.isDirectory()) out.push(...(await filesUnder(root, rel)));
    else out.push(rel);
  }
  return out;
}

export const GO_INIT_SETUP: LocalAssertion = runtime({
  id: 'I4.init-setup-for-a-go-repository',
  title:
    "init on a Go repository writes a policy that loads, whose install registry is proxy.golang.org alone and whose protected paths name go.mod in place of package.json, a manifest whose static-analysis rules hold a rule of languages [go], and reports its stack as gotest@1.27 (R51)",
  run: async () => {
    const { initSetup, loadPolicyFile } = await api();
    const { commitFixture } = await import('../kit/git.js');
    const { execFileSync } = await import('node:child_process');
    const { readFile } = await import('node:fs/promises');
    await withTrees('conformance-r51-init-', async (root) => {
      const repository = await lay(join(root, 'repo'), GO_BASE);
      commitFixture(repository);
      execFileSync('git', ['-C', repository, 'remote', 'add', 'origin', 'https://github.com/example/hello.git'], { stdio: 'ignore' });
      const config = join(root, 'config');
      const outcome = await initSetup({ repository, configDirectory: config, baseBranch: 'trial', hostHasUids: true });
      if (!outcome.ok) throw new Error(`I4: init refused a Go repository: ${outcome.message}`);
      if (outcome.stack !== 'gotest@1.27') throw new Error(`I4: init detected ${outcome.stack}, not gotest@1.27`);
      const policy = await readFile(join(config, 'policy.yaml'), 'utf8');
      if (!policy.includes('installRegistries: [proxy.golang.org]')) throw new Error('I4: the Go policy does not grant proxy.golang.org alone as its install registry');
      if (!policy.includes('  - "go.mod"') || policy.includes('  - "package.json"')) throw new Error('I4: the Go policy does not protect go.mod in place of package.json');
      const loaded = await loadPolicyFile(join(config, 'policy.yaml'));
      if (!loaded.ok) throw new Error(`I4: the Go policy does not load: ${JSON.stringify(loaded)}`);
      // The manifest init wrote, read back, not the one it would write (R51 review, codex-11).
      const written = JSON.parse(await readFile(outcome.manifest, 'utf8')) as { checks?: ReadonlyArray<{ kind?: unknown; config?: unknown }> };
      const rules = written.checks?.find((c) => c.kind === 'static-analysis')?.config;
      if (typeof rules !== 'string' || !rules.includes('languages: [go]')) throw new Error('I4: init writes no static-analysis rule a Go file is read under');
    });
  },
});

export const GO_READINESS_CLEARS_L0: LocalAssertion = runtime({
  id: 'I5.go-readiness-scan-clears-l0',
  title:
    "a readiness scan of a Go repository with a go.mod, an empty go.sum and a passing test answers the pinned-manifest, install, build, suite, coverage, adapter, enumeration and tamper probes supported, each run in the Go image over the module cache the install wrote, and derives a ceiling above L0 held by a named probe; the same repository with no go.sum has its pinned-manifest probe absent, naming go.sum; and one whose vendor directory the set refuses is still built under the adapter's variables, its build supported where reading that vendor directory fails it (R51, needs Docker)",
  timeoutMs: 900_000,
  run: async () => {
    const { scan } = await import('@olympus-ai/readiness');
    const { GO_PROXY_REGISTRIES } = await adapters();
    // A tree the set refuses (a vendor directory) is still built under the adapter's variables (R51 review, gemini-7):
    // go build would otherwise read vendor/modules.txt, which here names nothing the tree requires.
    for (const shape of ['summed', 'unsummed', 'vendored'] as const) {
      const sum = shape !== 'unsummed';
      await withProvider('conformance-r51-readiness-', async (provider, dirs) => {
        const { 'go.sum': _sum, ...unsummed } = GO_BASE;
        await writeFiles(dirs.readable, { ...(sum ? GO_BASE : unsummed), 'AGENTS.md': '# Agents\n', ...(shape === 'vendored' ? { 'vendor/modules.txt': '# example.com/x v1.0.0\n## explicit\nexample.com/x\n' } : {}) });
        await commitAll(dirs.readable);
        const report = await scan({ ...(await scanOptions(provider, dirs.readable)), registries: GO_PROXY_REGISTRIES, protectedPaths: ['go.mod'] });
        const probe = (id: string) => report.probes.find((p) => p.probe === id);
        if (!sum) {
          const pinned = probe('build.pinned-manifest');
          if (pinned?.outcome !== 'absent' || !pinned.detail.includes('go.sum')) throw new Error(`I5: a go.mod with no go.sum was answered ${pinned?.outcome ?? 'missing'}: ${pinned?.detail ?? ''}`);
          return;
        }
        if (shape === 'vendored') {
          if (probe('testing.adapter')?.outcome !== 'absent') throw new Error(`I5 control: a vendored Go tree's adapter was ${probe('testing.adapter')?.outcome ?? 'missing'}`);
          if (probe('build.clean')?.outcome !== 'supported') throw new Error(`I5: a Go tree the set refuses was built without the adapter's variables: build.clean was ${probe('build.clean')?.outcome ?? 'missing'}: ${probe('build.clean')?.detail ?? ''}`);
          return;
        }
        for (const id of ['build.pinned-manifest', 'build.install', 'build.clean', 'testing.adapter', 'testing.enumerate', 'testing.tamper-analysis', 'testing.green-at-base', 'testing.coverage']) {
          if (probe(id)?.outcome !== 'supported') throw new Error(`I5: over a Go repository ${id} was ${probe(id)?.outcome ?? 'missing'}: ${probe(id)?.detail ?? ''}`);
        }
        const { ceiling } = report;
        if (ceiling.level < 1) throw new Error(`I5: a Go repository derived ${JSON.stringify(ceiling)}, not a ceiling above L0`);
      });
    }
  },
});

export const R51_I3: readonly LocalAssertion[] = [GO_LEFT_OUT_AND_TEST_MAIN_ARE_FINDINGS];
export const R51_I4: readonly LocalAssertion[] = [GO_INIT_SETUP];
export const R51_I5: readonly LocalAssertion[] = [GO_START_IS_NOT_REDIRECTED, GO_READINESS_CLEARS_L0];
