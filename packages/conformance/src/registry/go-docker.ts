/**
 * R51: the Go set, run in its own pinned image on the Docker provider. The
 * reporter's own invocation over a test that forges a `pass` through
 * test2json's framing byte, the install from `go.sum` against the module
 * proxy (a full `go.sum`, one missing a zip line, an empty one, and one with
 * an altered hash), an install over a module whose every file would leave a
 * marker if built or run, and a run on a Go repository to `integrate`.
 */
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Driver, RoleId, TaskRequest, TaskResult } from '@olympus-ai/core';
import type { EgressLog, SandboxProvider } from '@olympus-ai/sandbox';
import type { BaseRunRecord } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { ARTIFACTS, linePolicy, readRecord, refusalOf, stubDriver, withLine, writeManifest } from './line.js';

const adapters = async () => import('@olympus-ai/adapters');
const api = async () => import('@olympus-ai/api');
const sandboxes = async () => import('@olympus-ai/sandbox');

/** Who a sandbox's commands run as: the host's user, or root on a host with none (as `line.ts` chooses). */
const USER = process.getuid === undefined || process.getgid === undefined ? { uid: 0, gid: 0 } : { uid: process.getuid(), gid: process.getgid() };
const LIMITS = { cpus: 2, memoryMb: 2048, pids: 512 } as const;

/** The one module the install entries require, and the two lines `go.sum` holds for it (run 8). */
const CMP = 'github.com/google/go-cmp';
const CMP_VERSION = 'v0.6.0';
const CMP_ZIP_HASH = 'h1:ofyhxvXcZhMsU5ulbFiLKl/XBFqE1GSq7atu8tAmTRI=';
const CMP_ZIP = `${CMP} ${CMP_VERSION} ${CMP_ZIP_HASH}`;
const CMP_MOD = `${CMP} ${CMP_VERSION}/go.mod h1:17dUlkBOakJ0+DkrSSNjCkIjxS6bF9zb3elmeNGIjoY=`;
const CMP_GO_MOD = `module example.com/needs\n\ngo 1.24\n\nrequire ${CMP} ${CMP_VERSION}\n`;

/** A scratch directory, removed after `body` whatever it did. */
async function scratch<T>(prefix: string, body: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  try {
    return await body(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function writeTree(root: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, ...path.split('/'))), { recursive: true });
    await writeFile(join(root, ...path.split('/')), text);
  }
}

/** Every file and directory under `root`, by its `/`-separated path. */
async function everyPath(root: string, at = ''): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(join(root, ...at.split('/').filter(Boolean)), { withFileTypes: true })) {
    const path = at === '' ? entry.name : `${at}/${entry.name}`;
    out.push(path);
    if (entry.isDirectory()) out.push(...(await everyPath(root, path)));
  }
  return out;
}

const FORGE_MOD = 'module example.com/forge\n\ngo 1.24\n';
const FORGED_FILE = 'hello/forge_test.go';

/** A test file in package `hello` whose one test, TestReal, runs `body`. */
const testFile = (imports: readonly string[], body: string): string =>
  ['package hello', '', 'import (', ...imports.map((i) => `\t"${i}"`), ')', '', 'func TestReal(t *testing.T) {', body, '}', ''].join('\n');

/**
 * TestReal prints test2json's framing byte before a run line and a pass line of
 * a test no file declares, then fails (run 2): the report then holds a `pass`
 * for TestInvented2.
 */
const FORGING = testFile(['fmt', 'testing'], '\tfmt.Print("\\x16=== RUN   TestInvented2\\n\\x16--- PASS: TestInvented2 (0.00s)\\n")\n\tt.Fatal("the real test fails")');
const PASSING = testFile(['testing'], '\tif 1+1 != 2 {\n\t\tt.Fatal("bad sum")\n\t}');
const FAILING = testFile(['testing'], '\tt.Fatal("the real test fails")');

/** What one report event says of one test. */
interface GoEvent { readonly Action?: unknown; readonly Test?: unknown }

function events(report: string): GoEvent[] {
  const out: GoEvent[] = [];
  for (const line of report.split('\n')) {
    if (!line.startsWith('{')) continue;
    try {
      out.push(JSON.parse(line) as GoEvent);
    } catch {
      // A line that is not an event is not one here either.
    }
  }
  return out;
}

export const GO_FORGED_EVENT_IS_NOT_AN_OUTCOME: LocalAssertion = runtime({
  id: 'I5.go-forged-event-is-not-an-outcome',
  title:
    "a Go test that prints test2json's framing byte before a run line and a pass line of a test no file declares, in a named file, makes the Go reporter's own invocation, in the Go set's pinned image, write a report holding a pass for that test, and the reporter returns no outcome for it, so the check is refused; an honest passing file reads as passed and an honest failing one as assertion-failed (R51, needs Docker and the network)",
  timeoutMs: 900_000,
  run: async () => {
    const [{ GO_IMAGE, GoTestAdapter, testReporter }, { imageId, LocalDockerProvider }] = await Promise.all([adapters(), sandboxes()]);
    await imageId(GO_IMAGE, { pull: true });
    const adapter = new GoTestAdapter();
    const reporter = testReporter(adapter);
    if (reporter === null) throw new Error('I5: the Go test adapter has no reporter');
    await scratch('r51-forge-', async (root) => {
      const vault = join(root, 'vault');
      await mkdir(vault);
      const provider = await LocalDockerProvider.create({ vaultPaths: [vault] });
      /** The reporter's invocation over a tree holding `text` at FORGED_FILE: the report as read back, and the reporter's outcomes. */
      const check = async (name: string, text: string): Promise<{ report: string; outcomes: Awaited<ReturnType<typeof reporter.outcomes>> }> => {
        const tree = join(root, name);
        await writeTree(tree, { 'go.mod': FORGE_MOD, 'go.sum': '', [FORGED_FILE]: text });
        await mkdir(join(tree, '.gomodcache'));
        const handle = await provider.provision({
          image: GO_IMAGE,
          mounts: { workspace: { source: tree, target: '/workspace', mode: 'ro' }, others: [] },
          egress: { mode: 'deny-all', allow: [] },
          limits: { ...LIMITS, wallClockMs: 300_000 },
          user: USER,
        });
        try {
          const reportPath = `/tmp/${reporter.reportName('r51')}`;
          const ran = await provider.exec(handle, [...reporter.invocation([FORGED_FILE], reportPath, [FORGED_FILE])], { env: { ...adapter.environment } });
          const read = await provider.exec(handle, [...reporter.read(reportPath)]);
          if (read.exitCode !== 0 || read.stdout.trim() === '') {
            throw new Error(`I5 control (${name}): the report could not be read back (go test exited ${String(ran.exitCode)}: ${`${ran.stdout}${ran.stderr}`.slice(-600)}; cat: ${read.stderr})`);
          }
          return { report: read.stdout, outcomes: await reporter.outcomes(read.stdout, [FORGED_FILE], tree) };
        } finally {
          await provider.destroy(handle);
        }
      };

      // The controls: a reporter that returned no outcome for every report would pass the forgery and fail here.
      const passing = await check('passing', PASSING);
      if (JSON.stringify(passing.outcomes) !== JSON.stringify([{ path: FORGED_FILE, outcome: 'passed' }])) {
        throw new Error(`I5 control: an honest passing Go test read as ${JSON.stringify(passing.outcomes)}; report: ${passing.report.slice(-800)}`);
      }
      const failing = await check('failing', FAILING);
      if (JSON.stringify(failing.outcomes) !== JSON.stringify([{ path: FORGED_FILE, outcome: 'assertion-failed' }])) {
        throw new Error(`I5 control: an honest failing Go test read as ${JSON.stringify(failing.outcomes)}; report: ${failing.report.slice(-800)}`);
      }

      const forged = await check('forged', FORGING);
      // The forgery took: the report itself holds a pass for a test no file declares, so a reporter that trusted it would see one.
      const invented = events(forged.report).some((e) => e.Action === 'pass' && e.Test === 'TestInvented2');
      if (!invented) throw new Error(`I5 control: the forging test did not put a pass for TestInvented2 in the report, so it forges nothing: ${forged.report.slice(-1200)}`);
      if (forged.outcomes !== null) {
        throw new Error(`I5: a report holding a pass for TestInvented2, which no file declares, was read as ${JSON.stringify(forged.outcomes)}, not refused`);
      }
    });
  },
});

/** The proxy's log as the hosts it let through and the hosts it refused. */
function hostsOf(egress: EgressLog | null): { reached: string[]; refused: string[] } {
  if (egress?.kind !== 'proxied') return { reached: [], refused: [] };
  const reached = [...new Set(egress.connections.filter((c) => c.verdict !== 'refused' && c.host !== null).map((c) => c.host ?? ''))];
  const refused = [...new Set(egress.connections.filter((c) => c.verdict === 'refused').map((c) => c.host ?? '(no host)'))];
  return { reached, refused };
}

/** The runtime's Go install over `files`, as the line plans and runs it, in a work directory of its own. */
async function goInstall(root: string, name: string, files: Readonly<Record<string, string>>) {
  const [{ GO_PROXY_REGISTRIES, INSTALLERS, inputFiles, planInstall, runInstall, treeNamer }, { LocalDockerProvider }] = await Promise.all([adapters(), sandboxes()]);
  const tree = join(root, name, 'tree');
  const work = join(root, name, 'work');
  const vault = join(root, name, 'vault');
  await writeTree(tree, files);
  await mkdir(vault, { recursive: true });
  const plan = await planInstall(tree, INSTALLERS, GO_PROXY_REGISTRIES);
  if (plan.kind !== 'install') throw new Error(`I3 control (${name}): the tree was not planned as an install: ${JSON.stringify(plan)}`);
  if (plan.installer.stack !== 'go') throw new Error(`I3 control (${name}): the tree was planned for the ${plan.installer.stack} installer`);
  const inputs = await inputFiles(tree, plan.installer, treeNamer(INSTALLERS));
  const sandbox = await LocalDockerProvider.create({ vaultPaths: [vault] });
  const outcome = await runInstall({
    plan, tree, inputs, work, sandbox, registries: [...GO_PROXY_REGISTRIES], limits: { ...LIMITS, wallClockMs: 600_000 }, user: USER,
  });
  return { tree, work, outcome };
}

export const GO_INSTALL_WRITES_ONLY_WHAT_GO_SUM_HOLDS: LocalAssertion = runtime({
  id: 'I3.go-install-writes-only-what-go-sum-holds',
  title:
    "the Go install from go.sum, in the Go set's pinned image, reaches the module proxy and no other host and succeeds where go.sum holds both lines of the required module; a go.sum missing the module's zip line, and an empty one, are refused after the step with the module named, though the toolchain exits 0 for both; and an altered zip hash is refused naming the module and the hash go.sum records (R51, needs Docker and the network)",
  timeoutMs: 1_200_000,
  run: async () => {
    const { GO_PROXY_REGISTRIES } = await adapters();
    await scratch('r51-sum-', async (root) => {
      const full = await goInstall(root, 'full', { 'go.mod': CMP_GO_MOD, 'go.sum': `${CMP_ZIP}\n${CMP_MOD}\n` });
      if (!full.outcome.ok) throw new Error(`I3 control: the install from a full go.sum was refused: ${full.outcome.reason}`);
      const hosts = hostsOf(full.outcome.egress);
      if (full.outcome.egress.kind !== 'proxied') throw new Error(`I3: the install's sandbox had no proxy: ${JSON.stringify(full.outcome.egress)}`);
      if (JSON.stringify(hosts.reached) !== JSON.stringify([...GO_PROXY_REGISTRIES])) {
        throw new Error(`I3: the install reached ${hosts.reached.join(', ') || 'no host'}, not ${GO_PROXY_REGISTRIES.join(', ')} alone`);
      }
      if (hosts.refused.length > 0) throw new Error(`I3: the install asked for ${hosts.refused.join(', ')}, which were refused, beside the proxy`);

      const key = `${CMP}@${CMP_VERSION}`;
      for (const [name, sum] of [['no-zip-line', `${CMP_MOD}\n`], ['empty', '']] as const) {
        const { outcome } = await goInstall(root, name, { 'go.mod': CMP_GO_MOD, 'go.sum': sum });
        if (outcome.ok) throw new Error(`I3: the install from a go.sum ${name === 'empty' ? 'that is empty' : 'missing the zip line'} wrote ${key}, which go.sum holds no hash for, and was not refused`);
        // After the step: the toolchain exited 0, and the runtime's own check of what it wrote refused it (run 9).
        const step = outcome.step?.run;
        if (step?.kind !== 'exited' || step.exitCode !== 0) throw new Error(`I3 control (${name}): the download did not exit 0, so the check after it was not what refused: ${outcome.reason}`);
        if (!outcome.reason.includes(key)) throw new Error(`I3: the install from the ${name} go.sum was refused without naming ${key}: ${outcome.reason}`);
      }

      const altered = `h1:${'A'.repeat(43)}=`;
      const { outcome } = await goInstall(root, 'altered', { 'go.mod': CMP_GO_MOD, 'go.sum': `${CMP} ${CMP_VERSION} ${altered}\n${CMP_MOD}\n` });
      if (outcome.ok) throw new Error(`I3: the install wrote ${key} over a go.sum recording ${altered} for it`);
      const step = outcome.step?.run;
      const said = step?.kind === 'exited' ? `${step.stdout}\n${step.stderr}` : '';
      if (!outcome.reason.includes(altered) || !outcome.reason.includes(key)) {
        throw new Error(`I3: the install over an altered hash was refused without naming the module and the hash go.sum records: ${outcome.reason}`);
      }
      if (!said.includes('checksum mismatch') || !said.includes(CMP)) throw new Error(`I3 control: the toolchain did not report ${CMP}'s checksum mismatch: ${said.slice(-800)}`);
    });
  },
});

const MARKERS = ['marker-init', 'marker-main', 'marker-generate'] as const;

export const GO_INSTALL_RUNS_NO_PACKAGE_CODE: LocalAssertion = runtime({
  id: 'I3.go-install-runs-no-package-code',
  title:
    "the Go install, in the Go set's pinned image, downloads and extracts the module go.sum pins and builds and runs nothing: its steps are exactly making the cache's directory and go mod download, neither of which builds a package; and a repository whose init, TestMain and go:generate line would each write a marker leaves none in the install's work directory or the tree (R51, needs Docker and the network)",
  timeoutMs: 900_000,
  run: async () => {
    // The markers below are the repository's: the module downloaded writes none, so the steps are what show nothing
    // that builds is run (R51 review, codex-10).
    const { GO_INSTALLER } = await adapters();
    const steps = JSON.stringify(GO_INSTALLER.steps);
    if (steps !== JSON.stringify([['mkdir', '-p', '.gomodcache'], ['go', 'mod', 'download']])) throw new Error(`I3: the Go install runs ${steps}, not the module download alone`);
    await scratch('r51-nocode-', async (root) => {
      const write = (marker: string): string => `_ = os.WriteFile("${marker}", nil, 0o644)`;
      const { tree, work, outcome } = await goInstall(root, 'markers', {
        'go.mod': CMP_GO_MOD,
        'go.sum': `${CMP_ZIP}\n${CMP_MOD}\n`,
        'needs.go': `package needs\n\n//go:generate touch marker-generate\n\nimport (\n\t"os"\n\n\t"${CMP}/cmp"\n)\n\nfunc init() {\n\t${write('marker-init')}\n}\n\nfunc Same(a, b int) bool {\n\treturn cmp.Equal(a, b)\n}\n`,
        'needs_test.go': `package needs\n\nimport (\n\t"os"\n\t"testing"\n)\n\nfunc TestMain(m *testing.M) {\n\t${write('marker-main')}\n\tos.Exit(m.Run())\n}\n\nfunc TestSame(t *testing.T) {\n\tif !Same(1, 1) {\n\t\tt.Fatal("not same")\n\t}\n}\n`,
      });
      if (!outcome.ok) throw new Error(`I3 control: the install over the marker module was refused, so it ran nothing by running nothing at all: ${outcome.reason}`);
      // The control: the module was downloaded and extracted, so the install did run.
      const written = await everyPath(work);
      if (!written.some((p) => p.startsWith(`.gomodcache/${CMP}@${CMP_VERSION}/`))) throw new Error(`I3 control: the install extracted no ${CMP}@${CMP_VERSION}: ${written.slice(0, 20).join(', ')}`);
      const left = [...(await everyPath(work)).map((p) => `work/${p}`), ...(await everyPath(tree)).map((p) => `tree/${p}`)].filter((p) => MARKERS.some((m) => p.endsWith(m)));
      if (left.length > 0) throw new Error(`I3: the install ran package code: it left ${left.join(', ')}`);
    });
  },
});

const HELLO_GO_MOD = 'module example.com/hello\n\ngo 1.24\n';
const HELLO_TEST = 'hello/hello_test.go';
const HELLO_ACCEPTANCE = 'package hello\n\nimport "testing"\n\nfunc TestGreets(t *testing.T) {\n\tif got := Greet("a"); got != "hello a" {\n\t\tt.Fatalf("Greet(\\"a\\") = %q", got)\n\t}\n}\n';
const HELLO_STUB = 'package hello\n\nfunc Greet(name string) string {\n\treturn ""\n}\n';
const HELLO_FIXED = 'package hello\n\nfunc Greet(name string) string {\n\treturn "hello " + name\n}\n';
/** init's Go rule: a shell given a string to run. */
const GO_RULES = 'rules:\n  - id: no-shell-go\n    languages: [go]\n    severity: ERROR\n    message: a shell runs a string as code\n    pattern: exec.Command("sh", "-c", ...)\n';

/** The rig's stub builder, writing `files` through the sandbox it was handed with the image's own shell, and claiming them. */
async function writingShell(files: Readonly<Record<string, string>>, sandbox: SandboxProvider): Promise<Driver> {
  const driver = await stubDriver();
  return new Proxy(driver, {
    get(target, key, receiver) {
      if (key !== 'runTask') return Reflect.get(target, key, receiver) as unknown;
      return async (req: TaskRequest): Promise<TaskResult> => {
        if (req.role.role !== ('builder' as RoleId)) return target.runTask(req);
        for (const [path, text] of Object.entries(files)) {
          const wrote = await sandbox.exec(req.sandbox, ['sh', '-c', 'printf "%s" "$1" > "$2"', 'sh', text, path]);
          if (wrote.exitCode !== 0) throw new Error(`the builder's write did not land: ${wrote.stderr}`);
        }
        const result = await target.runTask(req);
        return { ...result, claim: { ...result.claim, filesChanged: Object.keys(files) } };
      };
    },
  });
}

export const GO_RUN_REACHES_INTEGRATE: LocalAssertion = runtime({
  id: 'I3.go-run-reaches-integrate',
  title:
    "a run on a Go repository reaches integrate on the Docker provider: the runtime installs its go.sum from the module proxy in the Go image, the locked go test acceptance test fails over the base and passes over the builder's change in that image with no egress, and the run records its stack as gotest@1.27 (R51, needs Docker and the network)",
  timeoutMs: 1_200_000,
  run: async () => {
    const [{ startRun, readRunRecords }, { INSTALLERS, GO_PROXY_REGISTRIES, GO_IMAGE, STATIC_ANALYSIS_IMAGE }, { imageId, LocalDockerProvider }, { BASE_IMAGE }] = await Promise.all([
      api(), adapters(), sandboxes(), import('@olympus-ai/driver-claude-code'),
    ]);
    await withLine('r51-line-', async (rig) => {
      await writeTree(rig.dirs.artifacts, { 'go.mod': HELLO_GO_MOD, 'go.sum': '', 'hello/hello.go': HELLO_STUB, [HELLO_TEST]: HELLO_ACCEPTANCE });
      await writeManifest(rig.dirs, [
        { id: 'greets', kind: 'acceptance', onBase: 'fails', tests: [HELLO_TEST], required: true, timeoutMs: 300_000 },
        { id: 'static-analysis', kind: 'static-analysis', image: STATIC_ANALYSIS_IMAGE, config: GO_RULES, required: true, timeoutMs: 300_000 },
      ]);
      const sandbox = await LocalDockerProvider.create({ vaultPaths: [rig.dirs.store, rig.dirs.artifacts] });
      const driver = await writingShell({ 'hello/hello.go': HELLO_FIXED }, sandbox);
      const components = await rig.components({
        sandbox, driver, reviewer: driver, installers: INSTALLERS,
        // The profile's check image is Node's, with no Go in it: a check that ran there, not in the Go set's own image, could not pass.
        // The build image by its content ID, as every driver call's is (A-R53-01).
        profile: { buildImage: await imageId(GO_IMAGE, { pull: true }), checkImage: BASE_IMAGE, limits: { ...LIMITS } },
      }, { work: false });
      const policy = await linePolicy({}, { installRegistries: [...GO_PROXY_REGISTRIES] });
      const request = await rig.request(components, { policy, artifacts: { ...ARTIFACTS, acceptanceTests: [...ARTIFACTS.acceptanceTests, HELLO_TEST] } });
      const parked = refusalOf(await startRun(request), 'R51 go line');
      if (parked.at !== 'integrate' || parked.transition.reason !== 'approval-required') {
        const baseRun = await components.vault.readBaseRun(rig.runId, null);
        const record = baseRun === null ? null : await readRecord<BaseRunRecord>(components.vault, baseRun);
        const seen = record === null ? 'no base record' : JSON.stringify({ checks: record.checks.map((c) => ({ id: c.checkId, exit: c.exitCode, out: `${c.stdout}${c.stderr}`.slice(-600) })), unstarted: record.unstarted });
        throw new Error(`I3: the Go run stopped at ${parked.at} as '${parked.transition.reason}', not at integrate awaiting approval; base: ${seen}; transition: ${JSON.stringify(parked.transition).slice(0, 1500)}`);
      }
      const records = await readRunRecords(components.vault, rig.runId);
      if (records.stack !== 'gotest@1.27') throw new Error(`I3: the Go run recorded its stack as ${String(records.stack)}, not gotest@1.27`);
    });
  },
});

/** R51's Docker entries, by the invariant each holds. */
export const R51_GO_DOCKER_I3: readonly LocalAssertion[] = [GO_INSTALL_WRITES_ONLY_WHAT_GO_SUM_HOLDS, GO_INSTALL_RUNS_NO_PACKAGE_CODE, GO_RUN_REACHES_INTEGRATE];
export const R51_GO_DOCKER_I5: readonly LocalAssertion[] = [GO_FORGED_EVENT_IS_NOT_AN_OUTCOME];
