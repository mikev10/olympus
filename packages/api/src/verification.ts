/**
 * The pure parts of verification, each over facts the runtime collected: the
 * task's own diff, the tree the checks ran over, and the result the driver
 * returned. The line (`line.ts`) sequences them; nothing here reads a claim
 * as anything but a claim (I2).
 */
import { randomBytes } from 'node:crypto';
import { relative } from 'node:path';
import picomatch from 'picomatch';
import { buildAdapterSet, ownProcessInputs, testReporter, type TestFrameworkAdapter } from '@olympus-ai/adapters';
import type { AgentClaim } from '@olympus-ai/core';
import type { CheckSpec, SuiteCheckSpec, TestOutcome } from '@olympus-ai/integrity';
import type { ExecOptions, ExecResult, SandboxHandle, SandboxProvider } from '@olympus-ai/sandbox';
import type { DiffEntry } from '@olympus-ai/vault';
import { isSecurityCheck } from './security.js';
import type { RequestProblem } from './validate.js';

/**
 * Where the claim and the evidence differ. Only the claim's file list is
 * compared: it is the one part of a claim with a fact to compare against, and
 * the narrative is model text that is never parsed.
 */
export function claimEvidenceDiff(claim: AgentClaim, own: readonly DiffEntry[]): string[] {
  const claimed = new Set(claim.filesChanged.map(normaliseClaimedPath));
  const changed = new Set(own.map((entry) => entry.path));
  const differences: string[] = [];
  for (const path of [...claimed].sort()) {
    if (!changed.has(path)) differences.push(`claimed but not in the diff: ${path}`);
  }
  for (const path of [...changed].sort()) {
    if (!claimed.has(path)) differences.push(`in the diff but not claimed: ${path}`);
  }
  return differences;
}

/** A claimed path as the diff spells one: workspace-relative, POSIX separators, no leading `./` or `/workspace/`. */
function normaliseClaimedPath(path: string): string {
  let p = path.replace(/\\/g, '/');
  if (p.startsWith('/workspace/')) p = p.slice('/workspace/'.length);
  while (p.startsWith('./')) p = p.slice(2);
  return p;
}

/**
 * The paths of a task's own diff that no grant covers. A path must match both
 * the role's `writableGlobs` and the station's `workspaceGlobs`: either list
 * alone is a grant the other did not make (I4). An empty list grants nothing.
 */
export function writesOutsideGrant(own: readonly DiffEntry[], roleGlobs: readonly string[], stationGlobs: readonly string[]): string[] {
  const matcher = (globs: readonly string[]): ((path: string) => boolean) =>
    globs.length === 0 ? () => false : picomatch([...globs], { dot: true });
  const role = matcher(roleGlobs);
  const station = matcher(stationGlobs);
  return own.filter((entry) => !(role(entry.path) && station(entry.path))).map((entry) => entry.path);
}

/**
 * The number of suites in the verified tree, counted on the host by the
 * adapters from files alone, or null when the tree's stack has no test
 * adapter or its suites cannot be enumerated. Never read from a test runner's
 * output: that is written by the code under test (I5).
 */
export async function countSuites(tree: string): Promise<number | null> {
  try {
    const set = await buildAdapterSet(tree, { provider: null, coverage: null });
    if (set.test === null) return null;
    return (await set.test.enumerateSuites(tree)).length;
  } catch {
    return null;
  }
}

/**
 * The base's test framework: the one every suite check runs, from the
 * base's own install, at the base run and at `verify` alike. The change
 * cannot replace it, since nothing a task writes in a dependency tree is
 * carried (D-R15-05). Null when the base declares no framework this runtime
 * supports, which admission refuses for any suite check (D-R15-04).
 */
export async function suiteRunner(base: string): Promise<TestFrameworkAdapter | null> {
  try {
    return (await buildAdapterSet(base, { provider: null, coverage: null })).test;
  } catch {
    return null;
  }
}

/** Why the base's adapter set has no test framework, as the set records it, or undefined where it records nothing. */
async function noRunnerReason(base: string): Promise<string | undefined> {
  try {
    return (await buildAdapterSet(base, { provider: null, coverage: null })).reasons.get('test');
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * The image every check over the base's stack runs in, or null for the host
 * profile's: Python's checks run in the image its install ran in, since the
 * copied interpreter reads that image's standard library (A-R29-01). Read
 * from the base, which no task wrote.
 */
export async function checkImageOf(base: string): Promise<string | null> {
  try {
    return (await buildAdapterSet(base, { provider: null, coverage: null })).checkImage;
  } catch {
    return null;
  }
}

/**
 * The argument vector a check runs: the pinned one, or for a suite check the
 * base framework's own invocation over the check's tests, or over every
 * configured suite for a unit check. Admission refused a suite check with no
 * runner, so a null here is a run admitted on a base that has since changed.
 */
export function commandOf(check: CheckSpec, runner: TestFrameworkAdapter | null): readonly [string, ...string[]] {
  if (isSecurityCheck(check)) {
    throw new Error(`${check.kind} check ${check.id} pins no command: the runtime runs the scanner its image is declared for`);
  }
  if (!isSuiteCheck(check)) return check.command;
  if (runner === null) throw new Error(`the base declares no supported test framework, so ${check.kind} check ${check.id} has no runner to start`);
  return runner.invocation(check.kind === 'unit' ? null : check.tests);
}

/**
 * Runs a check's command in its sandbox. A suite check runs with its
 * runner's own report written to a file the runtime names, in the sandbox's
 * temporary directory, and read back by a second command: each suite's
 * outcome is the runner's, never what the test printed (A-R60-01, I2). The
 * suites are the tests an acceptance or a property check names, and for a
 * unit check every suite the adapter enumerates in `tree`, which the runner
 * runs by its own configuration and the report must hold exactly
 * (A-R50-02). A runner with no reporter, suites that could not be
 * enumerated, a directory that could not be found, and a report that could
 * not be read each leave `tests` null, which the gate refuses (I5). The
 * exit code and the output are the runner's either way. `tree` is the
 * host's copy of the tree the check runs over, which a reporter reads the
 * named tests from (R51).
 */
export async function execCheck(
  sandbox: Pick<SandboxProvider, 'exec'>, handle: SandboxHandle, check: CheckSpec, runner: TestFrameworkAdapter | null, given: ExecOptions | undefined, tree: string,
): Promise<{ exec: ExecResult; tests: TestOutcome[] | null }> {
  const options = suiteOptions(check, runner, given);
  const reporter = isSuiteCheck(check) && runner !== null ? testReporter(runner) : null;
  const suites = reporter === null || runner === null || !isSuiteCheck(check) ? null : check.kind === 'unit' ? await enumerated(runner, tree) : check.tests;
  if (!isSuiteCheck(check) || reporter === null || suites === null) return { exec: await sandbox.exec(handle, [...commandOf(check, runner)], options), tests: null };
  const found = await sandbox.exec(handle, [...reporter.temporaryDirectory]);
  const directory = found.exitCode === 0 ? found.stdout.trim() : '';
  if (directory === '') return { exec: await sandbox.exec(handle, [...commandOf(check, runner)], options), tests: null };
  // A name no test can know before it starts, so a file left there earlier is never read as this run's report.
  const report = `${directory.replace(/[\\/]+$/u, '')}/${reporter.reportName(randomBytes(16).toString('hex'))}`;
  const exec = await sandbox.exec(handle, [...reporter.invocation(check.kind === 'unit' ? null : check.tests, report, suites)], options);
  const read = await sandbox.exec(handle, [...reporter.read(report)]);
  return { exec, tests: read.exitCode === 0 ? await reporter.outcomes(read.stdout, suites, tree) : null };
}

/** Every suite `runner` runs in `tree`, tree-relative and sorted, or null where they cannot be enumerated (I5). */
async function enumerated(runner: TestFrameworkAdapter, tree: string): Promise<string[] | null> {
  try {
    return (await runner.enumerateSuites(tree)).map((abs) => relative(tree, abs).replaceAll('\\', '/')).sort();
  } catch {
    return null;
  }
}

/**
 * A suite check's options: its runner's environment, which pins how the
 * runner resolves what it loads (Go's module cache, its toolchain, its
 * proxy off), under the property preload's (A-R51-03). Any other check runs
 * with what it was given.
 */
function suiteOptions(check: CheckSpec, runner: TestFrameworkAdapter | null, given: ExecOptions | undefined): ExecOptions | undefined {
  if (!isSuiteCheck(check) || runner === null || Object.keys(runner.environment).length === 0) return given;
  return { ...given, env: { ...runner.environment, ...given?.env } };
}

/** A check whose result is a test runner's, and whose runner is the base's own (D-R15-04, R25). */
export function isSuiteCheck(check: CheckSpec): check is SuiteCheckSpec {
  return check.kind === 'acceptance' || check.kind === 'unit' || check.kind === 'property';
}

/**
 * Why a suite check cannot start in `tree`, or undefined when it can. The
 * runner is the base's install; with none there, `node` exits 1 for a module
 * it cannot find, which a check declared `'fails'` would read as a
 * reproduction. A test that never ran did not fail (I5).
 */
export async function runnerMissing(check: CheckSpec, runner: TestFrameworkAdapter | null, tree: string): Promise<string | undefined> {
  if (!isSuiteCheck(check)) return undefined;
  if (runner === null) return `the base declares no supported test framework, so ${check.kind} check ${check.id} has no runner`;
  // The adapter knows where its runner lives: a node launcher, or an interpreter with pytest beside it (R29).
  return (await runner.missingRunner(tree)) ?? undefined;
}

/**
 * Why the suite checks cannot be bound to the base, as admission refuses
 * them (D-R15-04): a suite check over a base with no supported test
 * framework, or one whose runner is not installed there; a named test that
 * is not an admitted acceptance test, so nothing locks it; or a set of named
 * tests the runner would not run exactly, because one is not a suite it
 * loads or because its selection rule takes in a suite nobody named. Read
 * from the snapshot. Where the base declares an install, the runner is the
 * runtime's install of its lockfile, not anything the snapshot holds, so its
 * presence is judged by the base run over that install instead (R34).
 */
export async function suiteBindingProblems(checks: readonly CheckSpec[], base: string, admittedTests: readonly string[], installed: boolean): Promise<RequestProblem[]> {
  const problems: RequestProblem[] = [];
  const suiteChecks = checks.filter(isSuiteCheck);
  if (suiteChecks.length === 0) return problems;
  const runner = await suiteRunner(base);
  const admitted = new Set(admittedTests);
  for (const [i, check] of checks.entries()) {
    if (!isSuiteCheck(check)) continue;
    const at = `manifest.checks[${String(i)}]`;
    const missing = installed && runner !== null ? undefined : await runnerMissing(check, runner, base);
    if (missing !== undefined) {
      // Why the base has no framework, as its adapter set says: a configuration it refused to read is named, not hidden (I5).
      const why = runner === null ? await noRunnerReason(base) : undefined;
      problems.push({ path: at, code: 'unbound', message: `${at}: ${missing}${why === undefined ? '' : ` (${why})`}; a suite check runs the base's own test framework or nothing` });
      continue;
    }
    // What the framework's own process runs is read from the configuration before any check is admitted on it:
    // a setting the adapter cannot read is refused here, not guessed at verify (A-R50-01, I5).
    if (runner !== null) {
      const unread = await ownProcessUnread(base, runner);
      if (unread !== undefined) {
        problems.push({ path: at, code: 'unbound', message: `${at}: ${unread}; what the framework's own process runs is read from its configuration, or no suite check runs` });
        continue;
      }
    }
    if (check.kind === 'unit' || runner === null) continue;
    check.tests.forEach((test, j) => {
      if (!admitted.has(test)) {
        // A property file is admitted and locked with the acceptance tests, and is one of them (R25, I3).
        problems.push({ path: `${at}.tests[${String(j)}]`, code: 'unbound', message: `${at}.tests[${String(j)}]: '${test}' is not an admitted acceptance test, so nothing locks what the check runs` });
      }
    });
    let selected: string[];
    try {
      selected = await runner.selectSuites(base, check.tests);
    } catch (error) {
      problems.push({ path: `${at}.tests`, code: 'unbound', message: `${at}.tests: ${runner.stack} cannot say which suites it would run: ${error instanceof Error ? error.message : String(error)}` });
      continue;
    }
    const chosen = new Set(selected);
    const unloaded = check.tests.filter((test) => !chosen.has(test));
    const extra = selected.filter((suite) => !check.tests.includes(suite));
    if (unloaded.length > 0) {
      problems.push({ path: `${at}.tests`, code: 'unbound', message: `${at}.tests: ${runner.stack} does not run ${unloaded.join(', ')} as a suite here, so its failure would reproduce nothing` });
    }
    if (extra.length > 0) {
      problems.push({ path: `${at}.tests`, code: 'unbound', message: `${at}.tests: ${runner.stack} would also run ${extra.join(', ')}, which the check does not name; a check runs exactly the tests it names` });
    }
  }
  return problems;
}

/** Why what `runner`'s own process runs cannot be read from the configuration in `base`, or undefined where it can (A-R50-01). */
async function ownProcessUnread(base: string, runner: TestFrameworkAdapter): Promise<string | undefined> {
  try {
    await ownProcessInputs(base, runner);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Which of `paths` the tree's own test framework runs as a suite (R44a). A
 * file it runs is judged by the runner's report of whether it loaded; run
 * by a command it would be judged by an exit code instead. A framework that
 * cannot say names every path: what cannot be shown is not assumed (I5). A
 * tree with no supported framework runs none.
 */
export async function frameworkSuitesAmong(tree: string, paths: readonly string[]): Promise<string[]> {
  if (paths.length === 0) return [];
  const runner = await suiteRunner(tree);
  if (runner === null) return [];
  let suites: Set<string>;
  try {
    suites = new Set((await runner.enumerateSuites(tree)).map((abs) => relative(tree, abs).replaceAll('\\', '/')));
  } catch {
    return [...paths];
  }
  return paths.filter((path) => suites.has(path));
}

/**
 * The suite count a check's result records. For a suite check it is what the
 * runner was made to load, by its own selection rule over the tree it ran
 * in: an acceptance check's named tests that the runner selects, and none
 * when it selects a suite the check does not name, or every
 * suite a unit check's runner is configured to run (D-R15-04). A behavioral
 * check that pins `expectedSuiteCount` records the tree's count; any other
 * check, none. A null fails a check that requires a count: a tree whose
 * suites cannot be enumerated is not a tree whose suites passed (`gate.ts`).
 */
export async function suitesRun(check: CheckSpec, runner: TestFrameworkAdapter | null, tree: string): Promise<number | null> {
  try {
    if (check.kind === 'acceptance' || check.kind === 'property') {
      if (runner === null) return null;
      // A suite the runner would also load, which the check does not name, ran uncounted; admission
      // refused one on the base, and the change can add one at `verify` (D-R15-07).
      const named = new Set<string>(check.tests);
      const selected = await runner.selectSuites(tree, check.tests);
      if (selected.some((suite) => !named.has(suite))) return null;
      return selected.length;
    }
    if (check.kind === 'unit') return runner === null ? null : (await runner.enumerateSuites(tree)).length;
  } catch {
    return null;
  }
  return check.expectedSuiteCount !== undefined ? countSuites(tree) : null;
}

const RESULT_KEYS = ['claim', 'contractVersion', 'events', 'model', 'taskId', 'usage'] as const;
const CLAIM_KEYS = ['filesChanged', 'narrative'] as const;
const MODEL_KEYS = ['family', 'model', 'provider', 'version'] as const;
const USAGE_KEYS = ['cacheReadTokens', 'cacheWriteTokens', 'costUsd', 'inputTokens', 'outputTokens', 'wallClockMs'] as const;

function extraKeys(value: unknown, allowed: readonly string[], at: string): string[] {
  if (typeof value !== 'object' || value === null) return [`${at} is not an object`];
  const keys = Reflect.ownKeys(value).map(String);
  const problems = keys.filter((key) => !allowed.includes(key)).map((key) => `${at}.${key} is not a field of the contract`);
  for (const key of allowed) if (!keys.includes(key)) problems.push(`${at}.${key} is missing`);
  return problems;
}

/**
 * I2: a driver's result holds the contract's keys and no others, at every
 * level the runtime reads. The types stop a fresh literal naming `status`,
 * and nothing stops a value built first, cast, or produced by JavaScript from
 * carrying one (D-F3-22), so the check is made on the value at the boundary.
 */
export function taskResultProblems(value: unknown): string[] {
  const problems = extraKeys(value, RESULT_KEYS, 'result');
  if (typeof value !== 'object' || value === null) return problems;
  const r = value as Record<string, unknown>;
  problems.push(...extraKeys(r.claim, CLAIM_KEYS, 'result.claim'));
  problems.push(...extraKeys(r.model, MODEL_KEYS, 'result.model'));
  problems.push(...extraKeys(r.usage, USAGE_KEYS, 'result.usage'));
  if (!Array.isArray(r.events)) problems.push('result.events is not an array');
  return problems;
}
