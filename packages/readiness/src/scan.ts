/**
 * One scan: one repository, one commit, every probe, one ceiling.
 *
 * The commit's tree is copied to a directory the scan owns (`tree.ts`), and
 * every executed probe runs in a fresh sandbox over that copy and nothing
 * else: no other mount, so no Vault (I1), and no network. The install is the
 * one the line performs (R34, R43): every dependency tree the commit holds is
 * removed, and the installer runs in a sandbox of its own over a copy of the
 * files it declares, with no lifecycle script, reaching the hosts policy
 * grants and no other. The target repository is read through git and never
 * written (R1 §5).
 *
 * A probe the sandbox stopped — a timeout, an output overrun, a provisioning
 * failure — is `indeterminate`, and derives as `absent` (I5).
 */
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildAdapterSet, GO_IMAGE, GO_INSTALLER, GoTestAdapter, inputFiles, JestAdapter, PIP_INSTALLER, placeDependencyTrees, planInstall, PytestAdapter, PYTHON_IMAGE, refusedHosts, removeDependencyTrees, runInstall, treeNamer,
  UV_INSTALLER, VitestAdapter, type AdapterSet, type DependencyInstaller,
} from '@olympus-ai/adapters';
import type { EgressPolicy, SandboxHandle, SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import picomatch from 'picomatch';
import { deriveCeiling } from './derive.js';
import { PROBES } from './probes.js';
import { materialize, resolveCommit } from './tree.js';
import type { ProbeEvidence, ProbeId, ProbeOutcome, ProbeResult, ReadinessCeiling, ReadinessReport } from './types.js';

/** gitleaks, pinned by digest and declared once beside the scanner `verify` runs, so a scan's secret probe is the one its report names (R17). */
export { SECRET_SCAN_IMAGE } from '@olympus-ai/adapters';

/** The public npm registry: what a policy grants an npm or pnpm repository's install. A scan reaches it only where its caller names it. */
export const NPM_REGISTRY: readonly string[] = ['registry.npmjs.org'];

/** PyPI's index and the host its files are served from: what a policy grants a Python repository's install (R29). */
export { PYPI_REGISTRIES } from '@olympus-ai/adapters';

/** The readiness term for a repository no scan has run on: explicit, never `undefined` (I4). */
export const NOT_SCANNED: ReadinessCeiling = { kind: 'not-scanned' };

/**
 * Whether the integration branch is protected. A fact that lives with the
 * host, not in the repository, so the caller supplies the port that asks it;
 * a scan given none records the probe `indeterminate` and stops below L2.
 */
export interface BranchProtectionChecker {
  /** Names the checker in the report, e.g. `github:owner/repo@main`. */
  readonly name: string;
  check(): Promise<{ readonly protected: boolean; readonly detail: string }>;
}

/**
 * Every field is required: a scan that defaulted its image, its limits, or
 * its registries would be a scan whose report could not say what it ran.
 */
export interface ScanOptions {
  /** A git repository on the host. Read, never written. */
  readonly checkout: string;
  /** The revision scanned, resolved to a commit before anything runs. */
  readonly revision: string;
  readonly provider: SandboxProvider;
  /** The build image: node with npm and corepack. The host's build profile, as the line's own sandboxes take it. */
  readonly image: string;
  readonly secretScanImage: string;
  readonly limits: { readonly cpus: number; readonly memoryMb: number; readonly pids: number };
  /**
   * The uid the sandboxes run as: the runtime's own, as the line's sandboxes take it (D-P6-10). The scan directory is
   * the runtime's, and what a probe writes into it must stay removable by the runtime once the scan ends.
   */
  readonly user: { readonly uid: number; readonly gid: number };
  readonly timeouts: {
    /** The install's wall clock. */
    readonly installMs: number;
    /** Every other executed probe's wall clock. */
    readonly probeMs: number;
    /** How long a cold container may take to provision and answer before the dev-environment probe fails. */
    readonly coldProvisionMs: number;
  };
  /**
   * The hosts the install may reach: the policy's `installRegistries`, as the line's own install reads it (A-R34-01).
   * Every other host is refused by the sandbox's egress proxy, and none granted installs nothing (I4).
   */
  readonly registries: readonly string[];
  /** The installers the host's line runs, one of which the lockfile selects. Each declares its own pinned image. */
  readonly installers: readonly DependencyInstaller[];
  /** The policy's protected-path globs. */
  readonly protectedPaths: readonly string[];
  readonly branchProtection: BranchProtectionChecker | null;
}

const MOUNT = '/scan';
const TREE = `${MOUNT}/tree`;
const ENV: Readonly<Record<string, string>> = {
  HOME: `${MOUNT}/home`,
  npm_config_cache: `${MOUNT}/home/.npm`,
  npm_config_update_notifier: 'false',
  COREPACK_HOME: `${MOUNT}/home/corepack`,
  COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
  CI: 'true',
};
const DENY_ALL: EgressPolicy = { mode: 'deny-all', allow: [] };
const AGENT_INSTRUCTIONS = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md', '.cursorrules'];
const SOURCE = /\.(?:[cm]?[jt]sx?)$/u;
const LOCKFILES = { 'pnpm-lock.yaml': 'pnpm', 'package-lock.json': 'npm', 'npm-shrinkwrap.json': 'npm', 'yarn.lock': 'yarn' } as const;

/** Runs `argv` with the copied tree as its working directory. The wrapper is part of the argv the report records. */
function inTree(argv: readonly string[]): string[] {
  return ['sh', '-c', `cd ${TREE} && "$@"`, 'readiness', ...argv];
}

interface Context {
  readonly options: ScanOptions;
  /** The scan's own directory, above everything a probe mounts. */
  readonly base: string;
  readonly scanDir: string;
  readonly tree: string;
  readonly files: readonly string[];
  /** What the copy's dependency trees must hold when a probe starts. Set as the scan goes: it is the one thing here that changes. */
  readonly trees: Trees;
}

/**
 * The dependency trees a probe runs over. Until the commit's own are removed
 * the copy is the commit's, and is left alone. After that every probe starts
 * over what the install wrote and nothing else: a probe runs the repository's
 * code in a copy it can write, so what one left under a dependency tree's
 * name is removed before the next (external review of R43, codex-1, gemini-1).
 */
interface Trees {
  state: 'the-commits' | 'none' | 'installed';
  /** Where the install wrote, outside everything a probe mounts. */
  work: string;
  paths: readonly string[];
}

/** Puts the copy's dependency trees back to what `ctx.trees` says they hold. */
async function restoreTrees(ctx: Context): Promise<void> {
  if (ctx.trees.state === 'the-commits') return;
  await removeDependencyTrees(ctx.tree, ctx.options.installers);
  if (ctx.trees.state === 'installed') await placeDependencyTrees(ctx.trees.work, ctx.trees.paths, ctx.tree);
}

interface Observation {
  readonly outcome: ProbeOutcome;
  readonly detail: string;
  readonly evidence: ProbeEvidence;
}

export async function scan(options: ScanOptions): Promise<ReadinessReport> {
  const commit = await resolveCommit(options.checkout, options.revision);
  const base = await mkdtemp(join(tmpdir(), 'readiness-'));
  try {
    const scanDir = join(base, 'scan');
    const tree = join(scanDir, 'tree');
    const { files, skipped } = await materialize(options.checkout, commit, tree);
    await mkdir(join(scanDir, 'home'), { recursive: true });
    await mkdir(join(scanDir, 'out'), { recursive: true });
    const ctx: Context = { options, base, scanDir, tree, files, trees: { state: 'the-commits', work: join(base, 'install'), paths: [] } };
    const seen = new Map<ProbeId, Observation>();
    const record = (id: ProbeId, o: Observation) => { seen.set(id, o); return o; };

    // Static reads first, and the secret scan, while the copy is exactly the commit's tree.
    const manifest = await readManifest(tree, files);
    const adapters = await adapterSet(tree);
    const python = isPython(adapters, files);
    const go = !python && isGo(adapters, files);
    const pinned = record('build.pinned-manifest', python ? await pythonPinned(tree, files) : go ? await goPinned(tree, files) : pinnedManifest(manifest, files)).outcome === 'supported';
    record('testing.adapter', adapterProbe(adapters));
    record('testing.enumerate', await enumerate(adapters, tree));
    record('testing.tamper-analysis', tamperAnalysis(adapters));
    record('integrate.protected-paths', protectedPaths(options.protectedPaths, files));
    record('docs.agent-instructions', agentInstructions(files));
    record('quality.file-size', await fileSizes(tree, files));
    record('integrate.secret-scan', await secretScan(ctx));
    record('integrate.branch-protection', await branchProtection(options.branchProtection));

    // Then the executed probes over an installed tree, each in its own fresh container. Whatever the commit holds under
    // a dependency tree's name goes first, lockfile or none: only the install's own trees are what a probe loads (D-R34-04).
    ctx.trees.state = 'none';
    await restoreTrees(ctx);
    record('dev.cold-provision', await coldProvision(ctx));
    const framework = adapters.set?.test ?? null;
    const installed = record('build.install', await install(ctx, pinned, python ? 'Python lockfile' : go ? 'go.mod and go.sum' : null));
    if (go) {
      // Go's own toolchain, in the image every Go check runs in, with the module cache the install wrote and no proxy (R51).
      record('build.clean', installed.outcome === 'supported'
        ? judged(await execute(ctx, inTree(['go', 'build', './...']), goSpec(framework)), 'every package built in a fresh container')
        : { outcome: 'absent', detail: 'nothing was installed, so no module cache is there to build from', evidence: { via: 'not-run', because: 'build.install' } });
      record('testing.green-at-base', await goSuite(ctx, framework, 'green'));
      record('testing.coverage', await goSuite(ctx, framework, 'coverage'));
    } else if (python) {
      record('build.clean', installed.outcome === 'supported'
        ? judged(await execute(ctx, inTree(['.venv/bin/python', '-I', '-m', 'compileall', '-q', '-x', '/\\.venv/', '.']), { image: PYTHON_IMAGE }), 'every module compiled in a fresh container')
        : { outcome: 'absent', detail: 'nothing was installed, so no interpreter is there to compile with', evidence: { via: 'not-run', because: 'build.install' } });
      record('testing.green-at-base', await pythonSuite(ctx, framework, 'green'));
      record('testing.coverage', await pythonSuite(ctx, framework, 'coverage'));
    } else {
      // `npm run` whatever wrote the lockfile: it runs the script with the installed commands on its path and fetches nothing (D-R43-02).
      record('build.clean', await build(ctx, manifest, ['npm']));
      record('testing.green-at-base', await suite(ctx, framework, 'green'));
      record('testing.coverage', await suite(ctx, framework, 'coverage'));
    }
    record('style.lint', await tool(ctx, ['node_modules/.bin/eslint', '.'], 'a linter'));
    record('style.format', await tool(ctx, ['node_modules/.bin/prettier', '--check', '.'], 'a formatter'));
    record('style.typecheck', files.includes('tsconfig.json')
      ? await tool(ctx, ['node_modules/.bin/tsc', '--noEmit'], 'a type checker')
      : { outcome: 'absent', detail: 'there is no tsconfig.json at the root, so there is nothing to typecheck against', evidence: { via: 'static', read: 'the tree listing' } });

    const probes: ProbeResult[] = PROBES.map((p) => {
      const o = seen.get(p.id);
      if (o === undefined) throw new Error(`readiness: probe ${p.id} was declared and never observed`);
      return { probe: p.id, pillar: p.pillar, ceilingBearing: p.ceilingBearing, ...o, collectedBy: 'runtime' };
    });
    const derived = deriveCeiling(probes);
    return { commit, ceiling: { kind: 'scanned', ...derived, commit }, probes, skipped, collectedBy: 'runtime' };
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

/** The ceiling a report derived. A report always carries one; only `NOT_SCANNED` stands for none. */
export function ceilingOf(report: ReadinessReport): ReadinessCeiling {
  return report.ceiling;
}

// ---- static probes ---------------------------------------------------------

type Manifest =
  | { readonly kind: 'none' }
  | { readonly kind: 'unreadable'; readonly why: string }
  | { readonly kind: 'read'; readonly scripts: Readonly<Record<string, unknown>> };

async function readManifest(tree: string, files: readonly string[]): Promise<Manifest> {
  if (!files.includes('package.json')) return { kind: 'none' };
  try {
    const parsed: unknown = JSON.parse(await readFile(join(tree, 'package.json'), 'utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { kind: 'unreadable', why: 'package.json is not an object' };
    const scripts: unknown = (parsed as Record<string, unknown>).scripts;
    return { kind: 'read', scripts: typeof scripts === 'object' && scripts !== null ? (scripts as Record<string, unknown>) : {} };
  } catch (error) {
    return { kind: 'unreadable', why: `package.json is not valid JSON: ${message(error)}` };
  }
}

function lockfilesIn(files: readonly string[]): Array<keyof typeof LOCKFILES> {
  return (Object.keys(LOCKFILES) as Array<keyof typeof LOCKFILES>).filter((name) => files.includes(name));
}

function pinnedManifest(manifest: Manifest, files: readonly string[]): Observation {
  const evidence: ProbeEvidence = { via: 'static', read: 'the tree listing and package.json' };
  if (manifest.kind === 'none') return { outcome: 'absent', detail: 'the repository has no package.json at its root', evidence };
  if (manifest.kind === 'unreadable') return { outcome: 'absent', detail: manifest.why, evidence };
  const locks = lockfilesIn(files);
  if (locks.length === 0) return { outcome: 'absent', detail: 'no lockfile is committed, so a clean install cannot reproduce the dependencies', evidence };
  if (locks.length > 1) {
    return { outcome: 'absent', detail: `several lockfiles are committed (${locks.join(', ')}), and which is authoritative is not something to guess`, evidence };
  }
  return { outcome: 'supported', detail: `dependencies are pinned by ${locks.join('')}`, evidence };
}

type Adapters = { readonly set: AdapterSet; readonly reason: string | null } | { readonly set: null; readonly reason: string };

/**
 * Whether the tree is probed as a Python repository: its set is pytest's, or
 * it has no package.json and holds a pyproject.toml or a requirements file
 * (D-R29-09). Every other tree is probed as a Node.js one, as before R29.
 */
function isPython(adapters: Adapters, files: readonly string[]): boolean {
  if (adapters.set?.test instanceof PytestAdapter) return true;
  if (adapters.set?.test !== null && adapters.set?.test !== undefined) return false;
  if (files.includes('package.json')) return false;
  return files.some((f) => f === 'pyproject.toml' || /^requirements[\w.-]*\.txt$/u.test(f));
}

/**
 * Whether the tree is probed as a Go repository: its set is go test's, or it
 * has no package.json and holds a go.mod or a go.sum at its root (R51).
 */
function isGo(adapters: Adapters, files: readonly string[]): boolean {
  if (adapters.set?.test instanceof GoTestAdapter) return true;
  if (adapters.set?.test !== null && adapters.set?.test !== undefined) return false;
  if (files.includes('package.json')) return false;
  return files.includes('go.mod') || files.includes('go.sum');
}

/**
 * A go.mod and a go.sum at the root, every module of which go.sum holds by a
 * hash an install can verify. Either half alone is named: a module with no
 * requirement must still commit an empty go.sum, which is what the install
 * is held to (R51).
 */
async function goPinned(tree: string, files: readonly string[]): Promise<Observation> {
  const evidence: ProbeEvidence = { via: 'static', read: 'the tree listing and go.sum' };
  const mod = files.includes('go.mod');
  const sum = files.includes('go.sum');
  if (!mod) return { outcome: 'absent', detail: 'go.sum is committed with no go.mod at the root, so there is no module to install for', evidence };
  if (!sum) return { outcome: 'absent', detail: 'go.mod is committed with no go.sum, so a clean install cannot reproduce the dependencies; a module with no requirement commits an empty go.sum', evidence };
  const read = GO_INSTALLER.packages(await readFile(join(tree, 'go.sum'), 'utf8'));
  if (!read.ok) return { outcome: 'absent', detail: read.reason, evidence };
  const unverifiable = read.packages.filter((p) => p.unverifiable !== null);
  if (unverifiable.length > 0) {
    return { outcome: 'absent', detail: `go.sum does not pin every module by a hash an install can verify: ${unverifiable.slice(0, 3).map((p) => `${p.key} (${p.unverifiable ?? ''})`).join('; ')}`, evidence };
  }
  return { outcome: 'supported', detail: 'dependencies are pinned by go.sum', evidence };
}

/** Python's lockfiles, the supported two and the ones refused, by name at the root. */
const PYTHON_LOCKFILES = ['uv.lock', 'requirements.txt', 'poetry.lock', 'Pipfile.lock', 'pdm.lock'];

/**
 * One supported Python lockfile at the root, whose every package the
 * installer can verify by hash, as the line's own install requires (R34,
 * D-R29-05).
 */
async function pythonPinned(tree: string, files: readonly string[]): Promise<Observation> {
  const evidence: ProbeEvidence = { via: 'static', read: 'the tree listing and the Python lockfile' };
  const locks = PYTHON_LOCKFILES.filter((name) => files.includes(name));
  if (locks.length === 0) return { outcome: 'absent', detail: 'no uv.lock or hashed requirements.txt is committed, so a clean install cannot reproduce the dependencies', evidence };
  if (locks.length > 1) return { outcome: 'absent', detail: `several lockfiles are committed (${locks.join(', ')}), and which is authoritative is not something to guess`, evidence };
  const installer = [UV_INSTALLER, PIP_INSTALLER].find((i) => i.lockfile === locks[0]);
  if (installer === undefined) return { outcome: 'absent', detail: `${locks.join('')} is a lockfile no installer reads`, evidence };
  const read = installer.packages(await readFile(join(tree, installer.lockfile), 'utf8'));
  if (!read.ok) return { outcome: 'absent', detail: read.reason, evidence };
  const unverifiable = read.packages.filter((p) => p.unverifiable !== null);
  if (unverifiable.length > 0) {
    return { outcome: 'absent', detail: `${installer.lockfile} does not pin every package by a hash an install can verify: ${unverifiable.slice(0, 3).map((p) => `${p.key} (${p.unverifiable ?? ''})`).join('; ')}`, evidence };
  }
  return { outcome: 'supported', detail: `dependencies are pinned by ${installer.lockfile}`, evidence };
}

async function adapterSet(tree: string): Promise<Adapters> {
  try {
    const set = await buildAdapterSet(tree, { provider: null, coverage: null });
    return { set, reason: set.reasons.get('test') ?? null };
  } catch (error) {
    return { set: null, reason: `the adapter set could not be built: ${message(error)}` };
  }
}

function adapterProbe(adapters: Adapters): Observation {
  const evidence: ProbeEvidence = { via: 'static', read: 'buildAdapterSet over the tree (@olympus-ai/adapters)' };
  if (adapters.set === null) return { outcome: 'indeterminate', detail: adapters.reason, evidence };
  if (adapters.set.test === null) return { outcome: 'absent', detail: `no test adapter for this stack: ${adapters.reason ?? 'no reason recorded'}`, evidence };
  return { outcome: 'supported', detail: `test adapter for ${adapters.set.test.stack}`, evidence };
}

async function enumerate(adapters: Adapters, tree: string): Promise<Observation> {
  const test = adapters.set?.test ?? null;
  if (test === null) return { outcome: 'indeterminate', detail: 'no test adapter, so no suite can be enumerated', evidence: { via: 'not-run', because: 'testing.adapter' } };
  const evidence: ProbeEvidence = { via: 'static', read: `${test.stack} enumerateSuites over the tree` };
  try {
    const suites = await test.enumerateSuites(tree);
    if (suites.length === 0) return { outcome: 'absent', detail: `the ${test.stack} adapter enumerated no test files`, evidence };
    return { outcome: 'supported', detail: `${String(suites.length)} test file(s) enumerated`, evidence };
  } catch (error) {
    return { outcome: 'indeterminate', detail: `enumeration refused: ${message(error)}`, evidence };
  }
}

function tamperAnalysis(adapters: Adapters): Observation {
  const evidence: ProbeEvidence = { via: 'static', read: 'the adapter set\'s test and manifest slots' };
  if (adapters.set === null) return { outcome: 'indeterminate', detail: adapters.reason, evidence };
  const missing = [adapters.set.test === null ? 'test' : null, adapters.set.manifest === null ? 'manifest' : null].filter((m) => m !== null);
  if (missing.length > 0) {
    return { outcome: 'absent', detail: `tamper analysis compares assertions and config through the test and manifest adapters, and this stack lacks ${missing.join(' and ')}`, evidence };
  }
  return { outcome: 'supported', detail: 'test and manifest adapters are present', evidence };
}

function protectedPaths(globs: readonly string[], files: readonly string[]): Observation {
  const evidence: ProbeEvidence = { via: 'static', read: 'the policy\'s protectedPaths over the tree listing' };
  if (globs.length === 0) return { outcome: 'absent', detail: 'the policy declares no protected paths', evidence };
  const matches = picomatch([...globs], { dot: true });
  const hit = files.filter((f) => matches(f));
  if (hit.length === 0) return { outcome: 'absent', detail: `no tracked file matches the protected paths ${globs.join(', ')}`, evidence };
  return { outcome: 'supported', detail: `${String(hit.length)} tracked file(s) fall under the protected paths`, evidence };
}

function agentInstructions(files: readonly string[]): Observation {
  const evidence: ProbeEvidence = { via: 'static', read: 'the tree listing' };
  const found = files.filter((f) => AGENT_INSTRUCTIONS.includes(f) || f.startsWith('.cursor/rules/'));
  if (found.length === 0) return { outcome: 'absent', detail: `none of ${AGENT_INSTRUCTIONS.join(', ')} or .cursor/rules/ is present`, evidence };
  return { outcome: 'supported', detail: `agent instructions at ${found.join(', ')}`, evidence };
}

/** Recorded, never ceiling-bearing: the distribution, with no threshold to argue with. */
async function fileSizes(tree: string, files: readonly string[]): Promise<Observation> {
  const evidence: ProbeEvidence = { via: 'static', read: 'line counts of tracked source files' };
  const sizes: Array<{ file: string; lines: number }> = [];
  for (const file of files.filter((f) => SOURCE.test(f))) {
    try {
      const text = await readFile(join(tree, ...file.split('/')), 'utf8');
      sizes.push({ file, lines: text.split('\n').length });
    } catch {
      // A symlink to nowhere has no lines; it is not a source file to measure.
    }
  }
  if (sizes.length === 0) return { outcome: 'absent', detail: 'no tracked source files to measure', evidence };
  sizes.sort((a, b) => a.lines - b.lines);
  const at = (q: number) => sizes[Math.min(sizes.length - 1, Math.floor(q * sizes.length))]?.lines ?? 0;
  const largest = sizes[sizes.length - 1];
  return {
    outcome: 'supported',
    detail: `${String(sizes.length)} source files; median ${String(at(0.5))} lines, p90 ${String(at(0.9))}, largest ${largest?.file ?? ''} at ${String(largest?.lines ?? 0)}`,
    evidence,
  };
}

async function branchProtection(checker: BranchProtectionChecker | null): Promise<Observation> {
  if (checker === null) {
    return { outcome: 'indeterminate', detail: 'no branch-protection checker was given, so protection on the integration branch is not established', evidence: { via: 'checker', checker: 'none' } };
  }
  const evidence: ProbeEvidence = { via: 'checker', checker: checker.name };
  try {
    const answer = await checker.check();
    return { outcome: answer.protected ? 'supported' : 'absent', detail: answer.detail, evidence };
  } catch (error) {
    return { outcome: 'indeterminate', detail: `the checker failed: ${message(error)}`, evidence };
  }
}

// ---- executed probes -------------------------------------------------------

interface Ran {
  readonly evidence: Extract<ProbeEvidence, { via: 'executed' }>;
  /** Combined output, kept only to explain a failure in the detail. */
  readonly output: string;
}

/** One command in one fresh sandbox over the scan directory, destroyed after. */
async function execute(
  ctx: Context, argv: readonly string[], spec: { image?: string; mode?: 'rw' | 'ro'; egress?: EgressPolicy; wallClockMs?: number; env?: Readonly<Record<string, string>> } = {},
): Promise<Ran> {
  const { options } = ctx;
  const image = spec.image ?? options.image;
  const sandbox: SandboxSpec = {
    image,
    mounts: { workspace: { source: ctx.scanDir, target: MOUNT, mode: spec.mode ?? 'rw' }, others: [] },
    egress: spec.egress ?? DENY_ALL,
    limits: { ...options.limits, wallClockMs: spec.wallClockMs ?? options.timeouts.probeMs },
    user: { ...options.user },
  };
  const evidence = (run: Ran['evidence']['run'], refused: readonly string[]): Ran['evidence'] => ({ via: 'executed', argv: [...argv], image, run, refusedHosts: refused });
  const started = performance.now();
  try {
    await restoreTrees(ctx);
  } catch (error) {
    return { evidence: evidence({ kind: 'stopped', reason: `the copy's dependency trees could not be put back to what the install wrote: ${message(error)}`, durationMs: elapsed(started) }, []), output: '' };
  }
  let handle: SandboxHandle;
  try {
    handle = await options.provider.provision(sandbox);
  } catch (error) {
    return { evidence: evidence({ kind: 'stopped', reason: `the sandbox could not be provisioned: ${message(error)}`, durationMs: elapsed(started) }, []), output: '' };
  }
  let run: Ran['evidence']['run'];
  let output = '';
  try {
    const result = await options.provider.exec(handle, [...argv], { env: { ...ENV, ...spec.env } });
    run = { kind: 'exited', exitCode: result.exitCode, durationMs: result.durationMs, outputSha256: outputSha256(result.stdout, result.stderr) };
    output = `${result.stdout}\n${result.stderr}`.trim();
  } catch (error) {
    run = { kind: 'stopped', reason: message(error), durationMs: elapsed(started) };
  }
  try {
    // What the sandbox's proxy refused is the proxy's own log, read once it has stopped: never the command's account of it (I2).
    return { evidence: evidence(run, refusedHosts((await options.provider.destroy(handle)).egress)), output };
  } catch (error) {
    // A teardown that failed read no log, so what the command reached is not known, and its exit does not stand without it (I5; codex-6).
    const reason = `the sandbox's teardown failed, so what it reached was never read: ${message(error)}`;
    return { evidence: evidence({ kind: 'stopped', reason: run.kind === 'stopped' ? `${run.reason}; ${reason}` : reason, durationMs: elapsed(started) }, []), output: '' };
  }
}

function outputSha256(stdout: string, stderr: string): string {
  return createHash('sha256').update(stdout).update('\0').update(stderr).digest('hex');
}

/** What a failed probe's detail says of the hosts its sandbox's proxy refused, or nothing where it refused none. */
function refusal(hosts: readonly string[], grant: string): string {
  return hosts.length === 0 ? '' : `; the sandbox's proxy refused ${hosts.join(', ')}, which ${grant}`;
}

/** Exit 0 is supported; any other exit is absent; a stopped run is indeterminate. */
function judged(ran: Ran, what: string): Observation {
  const { run } = ran.evidence;
  const refused = refusal(ran.evidence.refusedHosts, 'no step of a scan but the install is granted');
  if (run.kind === 'stopped') return { outcome: 'indeterminate', detail: `${what} did not finish: ${run.reason}${refused}`, evidence: ran.evidence };
  if (run.exitCode === 0) return { outcome: 'supported', detail: `${what} exited 0`, evidence: ran.evidence };
  const missing = run.exitCode === 127 ? ' (command not found)' : '';
  return { outcome: 'absent', detail: `${what} exited ${String(run.exitCode)}${missing}: ${tail(ran.output)}${refused}`, evidence: ran.evidence };
}

async function secretScan(ctx: Context): Promise<Observation> {
  // --exit-code 2 separates "leaks found" from gitleaks' own failure, which exits 1.
  const ran = await execute(ctx, ['gitleaks', 'dir', 'tree', '--no-banner', '--redact', '--exit-code', '2'], { image: ctx.options.secretScanImage, mode: 'ro' });
  const { run } = ran.evidence;
  if (run.kind === 'exited' && run.exitCode === 2) return { outcome: 'absent', detail: `the secret scan found leaks: ${tail(ran.output)}`, evidence: ran.evidence };
  if (run.kind === 'exited' && run.exitCode !== 0) {
    return { outcome: 'indeterminate', detail: `the secret scan failed with exit ${String(run.exitCode)}: ${tail(ran.output)}`, evidence: ran.evidence };
  }
  return judged(ran, 'the secret scan');
}

async function coldProvision(ctx: Context): Promise<Observation> {
  const budget = ctx.options.timeouts.coldProvisionMs;
  const started = performance.now();
  const ran = await execute(ctx, ['node', '--version'], { wallClockMs: budget });
  const took = elapsed(started);
  const { run } = ran.evidence;
  if (run.kind === 'exited' && run.exitCode === 0 && took > budget) {
    return { outcome: 'absent', detail: `a cold container took ${String(took)}ms to provision and answer, over ${String(budget)}ms`, evidence: ran.evidence };
  }
  const judgedRun = judged(ran, 'a cold container');
  return judgedRun.outcome === 'supported' ? { ...judgedRun, detail: `a cold container provisioned and answered in ${String(took)}ms` } : judgedRun;
}

/**
 * The install the line performs, over the scan's copy (R34, R43): the
 * installer the root's lockfile selects, in its own pinned image, over a copy
 * of the files it declares and nothing else of the tree, with no lifecycle
 * script, reaching the hosts policy grants. What it wrote is checked as the
 * line checks it, then placed in the copy for the probes that follow. A plan
 * that is refused provisions nothing.
 */
async function install(ctx: Context, pinned: boolean, lockfile: string | null): Promise<Observation> {
  const { options } = ctx;
  if (!pinned) {
    const what = `there is no single pinned ${lockfile ?? 'manifest'} to install from`;
    return { outcome: 'absent', detail: what, evidence: { via: 'not-run', because: 'build.pinned-manifest' } };
  }
  const read: ProbeEvidence = { via: 'static', read: 'the lockfile at the root, and the hosts the policy grants an install' };
  const plan = await planInstall(ctx.tree, options.installers, options.registries);
  if (plan.kind === 'none') return { outcome: 'absent', detail: 'the root holds no lockfile and no manifest an installer reads, so nothing was installed', evidence: read };
  if (plan.kind === 'refused') return { outcome: 'absent', detail: `nothing was installed: ${plan.reason}`, evidence: read };
  const { installer } = plan;
  const { work } = ctx.trees;
  const inputs = await inputFiles(ctx.tree, installer, treeNamer(options.installers));
  const started = performance.now();
  const what = `${installer.stack} install from ${installer.lockfile}, over a copy of the ${String(inputs.length)} file(s) it declares`;
  let ran: Awaited<ReturnType<typeof runInstall>>;
  try {
    ran = await runInstall({
      plan, tree: ctx.tree, inputs, work, sandbox: options.provider,
      registries: options.registries,
      limits: { ...options.limits, wallClockMs: options.timeouts.installMs },
      user: options.user,
    });
  } catch (error) {
    // The install's sandbox could not be torn down, or its files could not be copied: nothing is known of what it wrote (I5; gemini-6).
    return { outcome: 'indeterminate', detail: `${what} did not finish: ${message(error)}`, evidence: read };
  }
  const refused = refusedHosts(ran.egress);
  const argv = [...(ran.step?.argv ?? installer.steps.at(0) ?? [])];
  const run: Ran['evidence']['run'] = ran.step?.run.kind === 'exited'
    ? { kind: 'exited', exitCode: ran.step.run.exitCode, durationMs: ran.step.run.durationMs, outputSha256: outputSha256(ran.step.run.stdout, ran.step.run.stderr) }
    : { kind: 'stopped', reason: ran.step?.run.reason ?? (ran.ok ? 'the installer declares no step' : ran.reason), durationMs: elapsed(started) };
  // A copy that was refused before any sandbox was asked for ran nothing, and its evidence says what was read.
  const evidence: ProbeEvidence = !ran.ok && ran.at === 'install' && ran.step === null ? read : { via: 'executed', argv, image: installer.image, run, refusedHosts: refused };
  if (ran.ok) {
    if (ran.step === null) return { outcome: 'absent', detail: `${what}: the installer declares no step`, evidence: read };
    try {
      await placeDependencyTrees(work, ran.trees, ctx.tree);
    } catch (error) {
      // What the commit holds under a tree's name and is not one, a regular file, is not removed, and is not installed over (gemini-5).
      return { outcome: 'absent', detail: `${what}, exited 0, and what it wrote could not be placed in the copy: ${message(error)}`, evidence };
    }
    ctx.trees.paths = ran.trees;
    ctx.trees.state = 'installed';
    return { outcome: 'supported', detail: `${what}, exited 0`, evidence };
  }
  const stopped = ran.at === 'provision' || ran.step?.run.kind === 'stopped';
  return { outcome: stopped ? 'indeterminate' : 'absent', detail: `${what}: ${ran.reason}${refusal(refused, "the policy's installRegistries does not grant")}`, evidence };
}

/**
 * pytest at the base, judged by the JUnit report it writes, or coverage.py
 * over the same run, judged by its JSON report: an exit 0 says nothing failed,
 * and the report says whether anything ran (I5).
 */
async function pythonSuite(ctx: Context, test: AdapterSet['test'], kind: 'green' | 'coverage'): Promise<Observation> {
  if (!(test instanceof PytestAdapter)) return { outcome: 'indeterminate', detail: 'no pytest adapter, so no suite can run', evidence: { via: 'not-run', because: 'testing.adapter' } };
  const name = `${kind}-${randomUUID()}`;
  await mkdir(join(ctx.scanDir, 'out', name));
  const out = `${MOUNT}/out/${name}`;
  // The runner's own start, under `-I`, so no file in the tree stands in for pytest or coverage.py (codex-1).
  const runner = test.invocation(null);
  const pytest = runner.slice(4);
  const python = { image: PYTHON_IMAGE, env: { PYTHONDONTWRITEBYTECODE: '1' } };
  if (kind === 'green') {
    const what = 'the suite at base';
    const ran = judged(await execute(ctx, inTree([...runner, `--junitxml=${out}/results.xml`]), python), what);
    if (ran.outcome !== 'supported') return ran;
    const counts = await junitCounts(join(ctx.scanDir, 'out', name, 'results.xml'));
    if (counts === null) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and wrote no readable report` };
    if (counts.failed > 0) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and its report counts ${String(counts.failed)} failed` };
    if (counts.passed < 1) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and no test passed: every test was skipped or deselected` };
    return { ...ran, detail: `${what} exited 0 with ${String(counts.passed)} test(s) passed` };
  }
  const what = 'the suite under coverage.py, writing a JSON report';
  const data = `--data-file=${out}/.coverage`;
  // coverage.py's `run -m` under `-I` leaves the tree off the path altogether, so it starts the way the runner does:
  // coverage and pytest imported from the install, then the tree appended behind them.
  const measure = `import os, sys; sys.path.append(os.getcwd()); import coverage; c = coverage.Coverage(data_file=${JSON.stringify(`${out}/.coverage`)}); c.start(); import pytest; r = pytest.console_main(); c.stop(); c.save(); raise SystemExit(r)`;
  const ran = judged(await execute(ctx, inTree(['.venv/bin/python', '-I', '-c', measure, ...pytest]), python), what);
  if (ran.outcome !== 'supported') return ran;
  const wrote = judged(await execute(ctx, inTree(['.venv/bin/python', '-I', '-m', 'coverage', 'json', data, '-o', `${out}/coverage.json`]), python), 'the coverage.py JSON report');
  if (wrote.outcome !== 'supported') return wrote;
  const report = await readReport(join(ctx.scanDir, 'out', name, 'coverage.json'));
  const files = report?.files;
  const measured = typeof files === 'object' && files !== null ? Object.keys(files).length : 0;
  if (measured === 0) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and measured no file` };
  return { ...ran, detail: `${what} exited 0 and measured ${String(measured)} file(s)` };
}

/**
 * The sandbox a Go probe runs in: the Go image, under the test adapter's own
 * environment, with the module cache at the install's tree in the copy and
 * the build cache outside it (R51).
 */
function goSpec(test: AdapterSet['test']): { image: string; env: Readonly<Record<string, string>> } {
  // The adapter's variables, whether or not the set took the tree: a build of a tree it refused is still started
  // under them, so a vendor directory or a go.work is not read (R51 review, gemini-7).
  const environment = (test instanceof GoTestAdapter ? test : new GoTestAdapter()).environment;
  return { image: GO_IMAGE, env: { ...environment, HOME: `${MOUNT}/home`, GOMODCACHE: `${TREE}/${GO_INSTALLER.trees[0] ?? '.gomodcache'}`, GOCACHE: '/tmp/go-build', GOTMPDIR: '/tmp' } };
}

/**
 * go test at the base, judged by the events `-json` writes, or under
 * `-coverprofile`, judged by the profile: an exit 0 says nothing failed,
 * and the report says whether anything ran (I5, R51).
 */
async function goSuite(ctx: Context, test: AdapterSet['test'], kind: 'green' | 'coverage'): Promise<Observation> {
  if (!(test instanceof GoTestAdapter)) return { outcome: 'indeterminate', detail: 'no go test adapter, so no suite can run', evidence: { via: 'not-run', because: 'testing.adapter' } };
  const name = `${kind}-${randomUUID()}`;
  await mkdir(join(ctx.scanDir, 'out', name));
  const out = `${MOUNT}/out/${name}`;
  const spec = goSpec(test);
  if (kind === 'green') {
    const what = 'the suite at base';
    // The adapter's own invocation, its events written to a file the scan names: `pipefail` keeps go test's exit.
    const ran = judged(await execute(ctx, inTree(['sh', '-c', 'set -o pipefail; report="$1"; shift; "$@" > "$report"', 'sh', `${out}/results.jsonl`, ...test.invocation(null)]), spec), what);
    if (ran.outcome !== 'supported') return ran;
    const counts = await goCounts(join(ctx.scanDir, 'out', name, 'results.jsonl'));
    if (counts === null) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and wrote no readable report` };
    if (counts.failed > 0) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and its report counts ${String(counts.failed)} failed` };
    if (counts.passed < 1) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and no test passed: every test was skipped or none was found` };
    return { ...ran, detail: `${what} exited 0 with ${String(counts.passed)} test(s) passed` };
  }
  const what = 'the suite under -coverprofile, writing a set-mode profile';
  const ran = judged(await execute(ctx, inTree(['go', 'test', '-count=1', '-vet=off', '-covermode=set', `-coverprofile=${out}/cover.out`, './...']), spec), what);
  if (ran.outcome !== 'supported') return ran;
  const measured = await profiledFiles(join(ctx.scanDir, 'out', name, 'cover.out'));
  if (measured === null) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and wrote no readable profile` };
  if (measured === 0) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and measured no file` };
  return { ...ran, detail: `${what} exited 0 and measured ${String(measured)} file(s)` };
}

/** The tests `go test -json` reports passed and failed, by their own terminal events, or null for anything that is not such a report. */
async function goCounts(path: string): Promise<{ readonly passed: number; readonly failed: number } | null> {
  const text = await regularText(path);
  if (text === null) return null;
  let passed = 0;
  let failed = 0;
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      return null;
    }
    if (typeof event !== 'object' || event === null) return null;
    const { Action: action, Test: test } = event as Record<string, unknown>;
    if (typeof test !== 'string') continue;
    if (action === 'pass') passed += 1;
    else if (action === 'fail') failed += 1;
  }
  return { passed, failed };
}

/** The files a `set`-mode cover profile measures, or null for anything that is not one. */
async function profiledFiles(path: string): Promise<number | null> {
  const text = await regularText(path);
  if (text === null) return null;
  const [mode, ...blocks] = text.split('\n').filter((line) => line.trim() !== '');
  if (mode !== 'mode: set') return null;
  const files = new Set<string>();
  for (const block of blocks) {
    const at = /^(.+):\d+\.\d+,\d+\.\d+ \d+ \d+$/u.exec(block);
    if (at?.[1] === undefined) return null;
    files.add(at[1]);
  }
  return files.size;
}

/** A regular file's text, or null for anything else. */
async function regularText(path: string): Promise<string | null> {
  try {
    if (!(await lstat(path)).isFile()) return null;
    return await readFile(path, 'utf8');
  } catch {
    return null;
  }
}

/** The counts on a JUnit report's `testsuite` elements, summed, or null for anything that is not one. */
async function junitCounts(path: string): Promise<{ readonly passed: number; readonly failed: number } | null> {
  let text: string;
  try {
    if (!(await lstat(path)).isFile()) return null;
    text = await readFile(path, 'utf8');
  } catch {
    return null;
  }
  const suites = [...text.matchAll(/<testsuite\b([^>]*)>/gu)];
  if (suites.length === 0) return null;
  let tests = 0;
  let failed = 0;
  let skipped = 0;
  for (const [, attributes = ''] of suites) {
    const count = (name: string): number | null => {
      const m = new RegExp(`\\b${name}="(\\d+)"`, 'u').exec(attributes);
      return m?.[1] === undefined ? null : Number(m[1]);
    };
    const t = count('tests');
    if (t === null) return null;
    tests += t;
    failed += (count('failures') ?? 0) + (count('errors') ?? 0);
    skipped += count('skipped') ?? 0;
  }
  return { passed: tests - failed - skipped, failed };
}

async function build(ctx: Context, manifest: Manifest, runner: readonly string[]): Promise<Observation> {
  const scripts = manifest.kind === 'read' ? manifest.scripts : {};
  if (typeof scripts.build === 'string') return judged(await execute(ctx, inTree([...runner, 'run', 'build'])), 'the build script in a fresh container');
  if (ctx.files.includes('tsconfig.json')) return judged(await execute(ctx, inTree(['node_modules/.bin/tsc', '--noEmit'])), 'a clean typecheck build in a fresh container');
  return { outcome: 'absent', detail: 'there is no build script and no tsconfig.json, so a clean build has nothing to run', evidence: { via: 'static', read: 'package.json scripts and the tree listing' } };
}

async function suite(ctx: Context, test: AdapterSet['test'], kind: 'green' | 'coverage'): Promise<Observation> {
  if (test === null) return { outcome: 'indeterminate', detail: 'no test adapter, so no suite can run', evidence: { via: 'not-run', because: 'testing.adapter' } };
  // A directory made empty for this run alone, so no earlier probe's file can stand in for this run's report.
  const name = `${kind}-${randomUUID()}`;
  await mkdir(join(ctx.scanDir, 'out', name));
  const out = `${MOUNT}/out/${name}`;
  let argv: string[];
  if (test instanceof VitestAdapter) {
    argv = kind === 'green'
      ? ['node_modules/.bin/vitest', 'run', '--reporter=json', `--outputFile=${out}/results.json`]
      : ['node_modules/.bin/vitest', 'run', '--coverage.enabled=true', '--coverage.reporter=json', `--coverage.reportsDirectory=${out}`];
  } else if (test instanceof JestAdapter) {
    argv = kind === 'green'
      ? ['node_modules/.bin/jest', '--ci', '--json', `--outputFile=${out}/results.json`]
      : ['node_modules/.bin/jest', '--ci', '--coverage', '--coverageReporters=json', `--coverageDirectory=${out}`];
  } else {
    return { outcome: 'indeterminate', detail: `no command is known for the ${test.stack} adapter`, evidence: { via: 'static', read: 'the adapter set' } };
  }
  const what = kind === 'green' ? 'the suite at base' : 'the suite with coverage, writing an Istanbul report';
  const ran = judged(await execute(ctx, inTree(argv)), what);
  if (ran.outcome !== 'supported') return ran;
  // An exit 0 says the runner found nothing to fail; the report says whether anything ran (I5).
  const report = await readReport(join(ctx.scanDir, 'out', name, kind === 'green' ? 'results.json' : 'coverage-final.json'));
  if (report === null) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and wrote no readable report` };
  if (kind === 'green') {
    const passed = report.numPassedTests;
    const failed = report.numFailedTests;
    if (typeof passed !== 'number' || typeof failed !== 'number') return { ...ran, outcome: 'absent', detail: `${what} exited 0 and its report carries no test counts` };
    if (failed > 0) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and its report counts ${String(failed)} failed` };
    if (passed < 1) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and no test passed: every test was skipped, todo, or filtered out` };
    return { ...ran, detail: `${what} exited 0 with ${String(passed)} test(s) passed` };
  }
  const measured = Object.values(report).filter((entry) => typeof entry === 'object' && entry !== null && 's' in entry).length;
  if (measured === 0) return { ...ran, outcome: 'absent', detail: `${what} exited 0 and measured no file` };
  return { ...ran, detail: `${what} exited 0 and measured ${String(measured)} file(s)` };
}

/** A JSON object the sandbox wrote as a regular file, or null for anything else. */
async function readReport(path: string): Promise<Readonly<Record<string, unknown>> | null> {
  try {
    if (!(await lstat(path)).isFile()) return null;
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function tool(ctx: Context, argv: readonly string[], what: string): Promise<Observation> {
  return judged(await execute(ctx, inTree(argv)), what);
}

// ---- helpers ---------------------------------------------------------------

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function elapsed(started: number): number {
  return Math.round(performance.now() - started);
}

function tail(output: string): string {
  const flat = output.replace(/\s+/gu, ' ').trim();
  return flat.length > 400 ? `…${flat.slice(-400)}` : flat || '(no output)';
}

