/**
 * The conformance run report: what a package's own test suite recorded about
 * the assertions it ran, so the registry can count an assertion that lives in
 * another package (`ExternalAssertion`) instead of refusing it.
 *
 * Why a report at all. The registry cannot import a sibling's tests — that is
 * the workspace cycle D-F3-04 exists to prevent — and it cannot re-run them
 * either: P5's capability assertions call a real model, so a second run is a
 * second bill for an answer the first run already has. The package writes
 * down what it ran; the registry reads it and decides whether to believe it.
 *
 * Why a tree hash and not a timestamp. A report is only evidence about the
 * code it was produced from. An mtime comparison is not that: a checkout, a
 * `touch`, a clock skew between a container and its host, and a file restored
 * from a cache all move mtimes without moving content, in both directions. The
 * hash is over the bytes of every input file in the package, so a report
 * either belongs to the tree being evaluated or it does not, and the answer is
 * the same on every machine.
 *
 * The report is a build artifact and is never committed. A tracked report
 * would be a claim about a run nobody can see, which is exactly the shape I2
 * rejects everywhere else.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { toPosix, walkFiles, workspacePackages, workspaceRoot } from './workspace.js';
import { producedByOf, type ProducedBy } from './job-records.js';

/** Directory, relative to a package root, holding the report. Gitignored. */
export const RUN_REPORT_DIR = '.conformance';

/** File name inside `RUN_REPORT_DIR`. */
export const RUN_REPORT_NAME = 'run.json';

/** `.conformance/run.json`, POSIX, for messages and for .gitignore. */
export const RUN_REPORT_PATH = `${RUN_REPORT_DIR}/${RUN_REPORT_NAME}`;

/**
 * Bumped when the shape changes. A report written by an older kit is refused
 * rather than read optimistically: a field this kit expects and that kit never
 * wrote would otherwise read as absent, and absent means "did not run".
 */
export const RUN_REPORT_VERSION = 2;

/**
 * The four states vitest reports. `pending` means collected but never
 * finished — a run that was cut short. Only `passed` is evidence; the other
 * three are each their own refusal at the registry.
 */
export type ReportedTestState = 'passed' | 'failed' | 'skipped' | 'pending';

export interface ReportedTest {
  /** The assertion id the test name carries, e.g. `driver.hooks`. */
  readonly id: string;
  /** The full test name as vitest reported it, suites included. */
  readonly name: string;
  readonly state: ReportedTestState;
  /** The test file, relative to the package root, POSIX separators. */
  readonly module: string;
}

export interface ConformanceRunReport {
  readonly version: number;
  /** package.json `name` of the package that ran. */
  readonly package: string;
  /**
   * The hash taken before the run started. Equal to `treeHash` on a run whose
   * inputs did not move underneath it; different when they did, which is a
   * report about two trees and evidence about neither.
   */
  readonly startedFromHash: string;
  /** Hash over every input file in the package at the moment the run ended. */
  readonly treeHash: string;
  readonly generatedAt: string;
  /** Every test whose name carried an assertion id, in the order vitest reported them. */
  readonly tests: readonly ReportedTest[];
  /**
   * The CI run that wrote the report (R108): absent off CI. A report kept
   * from an earlier run is counted only on that run's records of the job
   * that produced it (`provenance.ts`).
   */
  readonly producedBy?: ProducedBy;
}

/**
 * Directories never hashed: dependencies and build output are not inputs, and
 * the report directory cannot be an input to the hash the report carries.
 */
const NOT_INPUT = ['node_modules', 'dist', 'coverage', '.git', RUN_REPORT_DIR];

/**
 * Extensions that are inputs to a run. An allow-list rather than a deny-list:
 * a directory holds whatever a tool left in it -- an editor's scratch file, a
 * log, a coverage fragment written after the run started -- and hashing those
 * makes the report mismatch for reasons that have nothing to do with the code.
 * The failure is closed, so it costs a re-run rather than a false pass, but a
 * check that refuses at random teaches people to re-run until it passes.
 */
const INPUT_EXTENSIONS = ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.yaml', '.yml', '.md', ''];

/** Files never hashed: incremental-build state, which changes without the source changing. */
function isInput(path: string): boolean {
  if (path.endsWith('.tsbuildinfo')) return false;
  const base = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  const dot = base.lastIndexOf('.');
  const extension = dot <= 0 ? '' : base.slice(dot);
  return INPUT_EXTENSIONS.includes(extension);
}

/**
 * A hash over the bytes of every input file in `dir`, keyed by path.
 *
 * Path and content both, and a length prefix on each: hashing contents alone
 * would not notice a file renamed, and concatenating without a delimiter lets
 * two different trees produce one byte stream (the `ab` + `c` / `a` + `bc`
 * collision). Sorted, so directory-read order never changes the answer.
 */
export function packageTreeHash(dir: string, root: string = workspaceRoot()): string {
  return hashRoots([...executionInputs(dir, root), lockfileRoot(root)]);
}

/** The lockfile that pins every versioned dependency of a workspace. */
export const LOCKFILE = 'pnpm-lock.yaml';

/**
 * The workspace's lockfile, as a root input of every package's hash (R81,
 * D-R81-06). A versioned dependency is not in any package directory, and the
 * lockfile is what decides which version runs, so a report survives a
 * dependency change only if this is hashed. The whole file, not the package's
 * share of it: a change to another package's dependencies moves the hash too,
 * which costs a re-run and never accepts a report about other bytes. A
 * workspace with no lockfile hashes that absence under the same name.
 */
function lockfileRoot(root: string): HashRoot {
  const file = join(root, LOCKFILE);
  return { name: `root:${LOCKFILE}`, dir: root, files: existsSync(file) ? [file] : [] };
}

/**
 * The same hash over every package in the workspace, for a report about the
 * registry's own entries (R78).
 *
 * Those entries reach their subjects through the conformance tsconfig's
 * `paths`, not through a package.json dependency (D-F3-04), so
 * `packageTreeHash` of the conformance package would cover the kit and none of
 * the packages its entries are about. Every package is hashed instead: an
 * entry may import any of them, and a report that survived a change to one
 * would be evidence about other bytes.
 *
 * And what stands beside the packages, because entries read it: the files at
 * the repository root (the shared compiler configuration a type-level entry
 * compiles under, the lockfile, the manifests), every directory there that
 * is not a tool's (`scripts`, `examples`, the documents), and `.github`. A
 * directory at the root whose name starts with a dot is a tool's own state
 * and is left out, `.github` excepted: a maintainer's checkout holds whole
 * worktrees under one.
 */
export function workspaceTreeHash(root: string = workspaceRoot()): string {
  const packages = workspacePackages(root);
  const roots: HashRoot[] = packages.map((pkg) => ({ name: pkg.name, dir: pkg.dir }));
  roots.sort((a, b) => a.name.localeCompare(b.name));
  const packageDirs = new Set(packages.map((pkg) => toPosix(resolve(pkg.dir))));
  const beside: HashRoot[] = [];
  const rootFiles: string[] = [];
  for (const name of readdirSync(root).sort()) {
    const full = join(root, name);
    if (!statSync(full).isDirectory()) rootFiles.push(full);
    else if (!NOT_INPUT.includes(name) && (!name.startsWith('.') || name === '.github')) {
      // A package is hashed under its own name; what holds packages is walked for the rest.
      beside.push({ name: `root:${name}`, dir: full, skip: packageDirs });
    }
  }
  return hashRoots([...roots, { name: 'root:', dir: root, files: rootFiles }, ...beside]);
}

interface HashRoot {
  readonly name: string;
  readonly dir: string;
  /** The files to hash, where they are not every file under `dir`. */
  readonly files?: readonly string[];
  /** Directories under `dir`, as resolved POSIX paths, whose files another root hashes. */
  readonly skip?: ReadonlySet<string>;
}

function hashRoots(roots: readonly HashRoot[]): string {
  const hash = createHash('sha256');
  for (const root of roots) {
    const within = (file: string): boolean => {
      if (root.skip === undefined) return true;
      const path = toPosix(resolve(file));
      for (const dir of root.skip) if (path.startsWith(`${dir}/`)) return false;
      return true;
    };
    const files = (root.files ?? walkFiles(root.dir, { extensions: [''], skipDirs: NOT_INPUT })).filter(isInput).filter(within);
    hash.update(`package:${root.name}:`);
    for (const file of files.sort()) {
      const rel = toPosix(relative(root.dir, file));
      const content = readFileSync(file);
      hash.update(`${String(rel.length)}:${rel}:${String(content.length)}:`);
      hash.update(content);
    }
  }
  return hash.digest('hex');
}

/**
 * Every package whose source the run executes: the owning package and each
 * workspace package it depends on, transitively, in a stable order.
 *
 * One directory is not the tree being evaluated. The driver's assertions run
 * the sandbox provider and the contracts, so a report that hashed only the
 * driver stayed valid across a change to `@olympus-ai/sandbox` -- and
 * `I1.driver-executes-inside-the-sandbox` is an assertion *about* that
 * provider. The registry would have accepted yesterday's evidence for today's
 * mount layer.
 *
 * A workspace dependency is one resolved through the workspace rather than the
 * registry; a versioned dependency is pinned by the lockfile, which
 * `packageTreeHash` hashes beside these as a root input (`lockfileRoot`).
 */
function executionInputs(dir: string, root: string): Array<{ name: string; dir: string }> {
  const packages = workspacePackages(root);
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  const owner = packages.find((pkg) => toPosix(resolve(pkg.dir)) === toPosix(resolve(dir)));
  const roots: Array<{ name: string; dir: string }> = [];
  const seen = new Set<string>();

  const visit = (name: string, packageDir: string): void => {
    if (seen.has(name)) return;
    seen.add(name);
    roots.push({ name, dir: packageDir });
    for (const dependency of workspaceDependenciesOf(packageDir)) {
      const resolved = byName.get(dependency);
      if (resolved !== undefined) visit(resolved.name, resolved.dir);
    }
  };

  visit(owner?.name ?? toPosix(resolve(dir)), dir);
  roots.sort((a, b) => a.name.localeCompare(b.name));
  return roots;
}

/** Dependency names in a package manifest that resolve through the workspace. */
function workspaceDependenciesOf(dir: string): string[] {
  const manifest = join(dir, 'package.json');
  if (!existsSync(manifest)) return [];
  const parsed: unknown = JSON.parse(readFileSync(manifest, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null) return [];
  const names: string[] = [];
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    const block: unknown = (parsed as Record<string, unknown>)[field];
    if (typeof block !== 'object' || block === null) continue;
    for (const [name, range] of Object.entries(block as Record<string, unknown>)) {
      if (typeof range === 'string' && range.startsWith('workspace:')) names.push(name);
    }
  }
  return names;
}

/** `[I1.some-assertion] a title` -> `I1.some-assertion`; undefined when the name carries no id. */
export function assertionIdInName(name: string): string | undefined {
  const match = /\[([A-Za-z0-9.-]+)\]/.exec(name);
  return match?.[1];
}

/** Absolute path of a package's report. */
export function runReportFile(packageDir: string): string {
  return join(packageDir, RUN_REPORT_DIR, RUN_REPORT_NAME);
}

export function writeRunReport(packageDir: string, report: ConformanceRunReport): void {
  const file = runReportFile(packageDir);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

/**
 * The report a package wrote, or undefined when it has none. A file that
 * exists but is not a report of this shape throws: a half-written or
 * hand-edited report is a defect to see, not an absence to route around.
 */
export function readRunReport(packageDir: string): ConformanceRunReport | undefined {
  const file = runReportFile(packageDir);
  if (!existsSync(file)) return undefined;
  return parseRunReport(file);
}

function parseRunReport(file: string): ConformanceRunReport {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`conformance: ${toPosix(file)} is not a run report`);
  }
  const record: Record<string, unknown> = { ...parsed };
  const { version, package: name, startedFromHash, treeHash, generatedAt, tests } = record;
  if (
    typeof version !== 'number'
    || typeof name !== 'string'
    || typeof startedFromHash !== 'string'
    || typeof treeHash !== 'string'
    || typeof generatedAt !== 'string'
    || !Array.isArray(tests)
  ) {
    throw new Error(`conformance: ${toPosix(file)} is missing fields a run report must have`);
  }
  const report: ConformanceRunReport = { version, package: name, startedFromHash, treeHash, generatedAt, tests: tests.map(toReportedTest(file)) };
  if (record.producedBy === undefined) return report;
  // Named, it must be well formed: a malformed one is not read as absent.
  const producedBy = producedByOf(record.producedBy);
  if (producedBy === undefined) throw new Error(`conformance: ${toPosix(file)} names the run that produced it in a form this kit cannot read`);
  return { ...report, producedBy };
}

function toReportedTest(file: string): (value: unknown) => ReportedTest {
  const states: readonly string[] = ['passed', 'failed', 'skipped', 'pending'];
  return (value: unknown): ReportedTest => {
    if (typeof value !== 'object' || value === null) {
      throw new Error(`conformance: ${toPosix(file)} holds a test entry that is not an object`);
    }
    const entry: Record<string, unknown> = { ...value };
    const { id, name, state, module } = entry;
    if (typeof id !== 'string' || typeof name !== 'string' || typeof state !== 'string' || typeof module !== 'string') {
      throw new Error(`conformance: ${toPosix(file)} holds a test entry with missing or mistyped fields`);
    }
    if (!states.includes(state)) {
      throw new Error(`conformance: ${toPosix(file)} holds test '${name}' in unknown state '${state}'`);
    }
    return { id, name, state: state as ReportedTestState, module };
  };
}

/**
 * Where the registry's own entries leave their reports (R78): one file per
 * run of some of them, named for the shard that ran. The registry's entries
 * run as several files so several runners can share them, and the one
 * evaluation reads every report here to decide whether each entry ran and
 * passed (`reconcile.ts`). Beside the package's `run.json`, which is a
 * different claim: what a package's suite ran for the registry.
 */
export const SHARD_REPORT_DIR = `${RUN_REPORT_DIR}/registry`;

/** The name a run with no shard name writes under: every entry file, on one machine. */
export const WHOLE_RUN_SHARD = 'local';

/** One shard's report, with the name of the file it was read from. */
export interface ShardReport {
  readonly name: string;
  readonly report: ConformanceRunReport;
  /** The file it was read from; absent for a report built in memory. */
  readonly file?: string;
}

/** Lower-case letters, digits, and hyphens: a name is a file name and must not be a path. */
export function isShardName(name: string): boolean {
  return /^[a-z0-9][a-z0-9-]*$/u.test(name);
}

/** Absolute path of one shard's report under the conformance package. */
export function shardReportFile(conformanceDir: string, name: string): string {
  if (!isShardName(name)) {
    throw new Error(`conformance: ${JSON.stringify(name)} is not a shard name (lower-case letters, digits, and hyphens)`);
  }
  return join(conformanceDir, SHARD_REPORT_DIR, `${name}.json`);
}

export function writeShardReport(conformanceDir: string, name: string, report: ConformanceRunReport): void {
  const file = shardReportFile(conformanceDir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

/** The name CI gives the artifact that carries one shard's report. */
export const SHARD_ARTIFACT_PREFIX = 'registry-shard-';

/**
 * Every shard report under the conformance package, in name order. No
 * directory is no reports. A file that is not a report throws, as it does for
 * a package's own: nothing here is skipped for being unreadable.
 *
 * Two layouts. A run on one machine writes `<name>.json` here. CI downloads
 * each shard's artifact into a directory of its own, `registry-shard-<name>/`,
 * and that directory must hold exactly `<name>.json`, a regular file (R81,
 * gemini-2): an artifact is whatever its job uploaded, so one that carried
 * another shard's report, or several, would otherwise stand in for that
 * shard's own. A directory under any other name throws.
 */
export function readShardReports(conformanceDir: string): ShardReport[] {
  const dir = join(conformanceDir, SHARD_REPORT_DIR);
  if (!existsSync(dir)) return [];
  const out: ShardReport[] = [];
  for (const entry of readdirSync(dir).sort()) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      out.push(artifactShard(path, entry));
      continue;
    }
    if (!entry.endsWith('.json')) throw new Error(`conformance: ${toPosix(path)} is not a shard report`);
    out.push({ name: entry.slice(0, -'.json'.length), report: parseRunReport(path), file: path });
  }
  return out;
}

/** The one report a shard's downloaded artifact may hold. */
function artifactShard(path: string, entry: string): ShardReport {
  const name = entry.startsWith(SHARD_ARTIFACT_PREFIX) ? entry.slice(SHARD_ARTIFACT_PREFIX.length) : '';
  if (!isShardName(name)) throw new Error(`conformance: ${toPosix(path)} is a directory and not a shard's artifact (${SHARD_ARTIFACT_PREFIX}<name>)`);
  const held = readdirSync(path);
  const file = join(path, `${name}.json`);
  if (held.length !== 1 || held[0] !== `${name}.json` || !statSync(file).isFile()) {
    throw new Error(`conformance: the artifact of shard ${name} holds ${held.length === 0 ? 'nothing' : held.join(', ')}, where it may hold only ${name}.json`);
  }
  return { name, report: parseRunReport(file), file };
}
