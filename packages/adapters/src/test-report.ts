/**
 * What a test runner reported of each suite a suite check ran: the tests an
 * acceptance or a property check names (A-R60-01), and every suite of a unit
 * check (A-R50-02). A check's exit code says that something failed and not what: a
 * test whose import does not resolve and a test whose assertion fails both
 * exit non-zero, and only the second reproduces anything. The runner knows
 * which happened, and says so in a report of its own.
 *
 * The report is the runner's built-in one, written to a file the runtime
 * names: vitest's and jest's JSON, pytest's JUnit XML, and `go test -json`,
 * which has no flag for a file and is copied to one as it prints (R51). It is
 * never read from the check's output, which the test under judgment writes. The file
 * is in the sandbox's own temporary directory, since a check's tree is
 * mounted read-only and nothing else is writable (D-R60-01), under a name
 * with 16 random bytes in it. The runtime reads it back with a second
 * command in the same sandbox.
 *
 * A test runs in the runner's process and so can reach that file, as it can
 * choose the process's exit code. Nothing here makes a hostile test honest;
 * it tells a test that cannot load from one that fails, which is the gap
 * (#210).
 *
 * The interface is declared here and not on `TestFrameworkAdapter`: R60
 * declares no change to that contract. A stack whose adapter has no
 * reporter reports nothing, and a check that needs an outcome is refused.
 */
import { join } from 'node:path';
import type { TestOutcome } from '@olympus-ai/integrity';
import { JestAdapter, VitestAdapter } from './framework.js';
import { GoTestAdapter } from './go/framework.js';
import { readGoMod } from './go/module.js';
import { PytestAdapter } from './python/framework.js';
import type { TestFrameworkAdapter } from './types.js';

type Argv = readonly [string, ...string[]];

export interface TestReporter {
  /** Prints the sandbox's temporary directory, and nothing else, to standard output. */
  readonly temporaryDirectory: Argv;
  /** The report's file name for a token the runtime chose. */
  reportName(token: string): string;
  /**
   * The adapter's invocation over exactly `tests`, or over every suite it is
   * configured to run where `tests` is null, with the runner's report written
   * to `reportPath`. `suites` are the suites the adapter enumerated in the
   * tree, which the report is read against for a null `tests`; a runner that
   * cannot be started over every suite without reporting what is not one is
   * given them in its place (Go, A-R50-02).
   */
  invocation(tests: readonly string[] | null, reportPath: string, suites: readonly string[]): Argv;
  /** Prints the report at `reportPath` to standard output. */
  read(reportPath: string): Argv;
  /**
   * Each named test's outcome, in the order named, or null where the report
   * cannot be read as one: it does not parse, it names a file the check did
   * not, or it holds a file that neither passed, failed a case, nor failed
   * to load. Null is never an outcome: a caller refuses on it (I5). `tree`
   * is the host's copy of the tree the check ran over, for a report that
   * names tests and not the files that declare them, as Go's does (R51).
   */
  outcomes(report: string, tests: readonly string[], tree: string): Promise<TestOutcome[] | null>;
}

/** The reporter for a base's test framework, or null where its adapter has none. */
export function testReporter(adapter: TestFrameworkAdapter): TestReporter | null {
  if (adapter instanceof VitestAdapter) return new NodeReporter(adapter, (path) => ['--reporter=default', '--reporter=json', `--outputFile.json=${path}`]);
  if (adapter instanceof JestAdapter) return new NodeReporter(adapter, (path) => ['--json', `--outputFile=${path}`]);
  if (adapter instanceof PytestAdapter) return new PytestReporter(adapter);
  if (adapter instanceof GoTestAdapter) return new GoReporter(adapter);
  return null;
}

/** Inserts `flags` after the runner's own leading arguments and before the tests, which are always last. */
function withFlags(invocation: Argv, tests: readonly string[], flags: readonly string[]): Argv {
  const head = invocation.slice(0, invocation.length - tests.length);
  const tail = invocation.slice(invocation.length - tests.length);
  const [first, ...rest] = [...head, ...flags, ...tail];
  // `head` holds at least the runner, so the vector is never empty.
  if (first === undefined) throw new Error('a test runner invocation is never empty');
  return [first, ...rest];
}

/** vitest and jest: both write jest's JSON result shape, a `testResults` entry per file with one `assertionResults` entry per case. */
class NodeReporter implements TestReporter {
  readonly temporaryDirectory: Argv = ['node', '-e', "process.stdout.write(require('node:os').tmpdir())"];
  readonly #adapter: TestFrameworkAdapter;
  readonly #flags: (path: string) => readonly string[];

  constructor(adapter: TestFrameworkAdapter, flags: (path: string) => readonly string[]) {
    this.#adapter = adapter;
    this.#flags = flags;
  }

  reportName(token: string): string {
    return `check-report-${token}.json`;
  }

  invocation(tests: readonly string[] | null, reportPath: string): Argv {
    return withFlags(this.#adapter.invocation(tests), tests ?? [], this.#flags(reportPath));
  }

  read(reportPath: string): Argv {
    return ['node', '-e', "process.stdout.write(require('node:fs').readFileSync(process.argv[1], 'utf8'))", reportPath];
  }

  outcomes(report: string, tests: readonly string[]): Promise<TestOutcome[] | null> {
    return Promise.resolve(jsonOutcomes(report, tests));
  }
}

class PytestReporter implements TestReporter {
  readonly temporaryDirectory: Argv;
  readonly #adapter: PytestAdapter;

  constructor(adapter: PytestAdapter) {
    this.#adapter = adapter;
    this.temporaryDirectory = [adapter.runner, '-I', '-c', 'import sys, tempfile; sys.stdout.write(tempfile.gettempdir())'];
  }

  reportName(token: string): string {
    return `check-report-${token}.xml`;
  }

  /**
   * `xunit1` is the family that carries each case's file. A collection
   * error would otherwise stop the session before any other named file ran,
   * and each file is judged on its own.
   */
  invocation(tests: readonly string[] | null, reportPath: string): Argv {
    return withFlags(this.#adapter.invocation(tests), tests ?? [], [`--junitxml=${reportPath}`, '-o', 'junit_family=xunit1', '--continue-on-collection-errors']);
  }

  read(reportPath: string): Argv {
    return [this.#adapter.runner, '-I', '-c', "import sys; sys.stdout.write(open(sys.argv[1], encoding='utf-8').read())", reportPath];
  }

  outcomes(report: string, tests: readonly string[]): Promise<TestOutcome[] | null> {
    return Promise.resolve(junitOutcomes(report, tests));
  }
}

/**
 * `go test -json`, which prints its report: the invocation runs under `sh`
 * with `pipefail` and copies what it prints to the report file with `tee`,
 * so the check's exit is the runner's and its output keeps the report. The
 * script is a constant; the report's path and the runner's arguments are
 * positional parameters, and nothing is interpolated (R51).
 */
class GoReporter implements TestReporter {
  readonly temporaryDirectory: Argv = ['sh', '-c', 'printf %s "${TMPDIR:-/tmp}"'];
  readonly #adapter: GoTestAdapter;

  constructor(adapter: GoTestAdapter) {
    this.#adapter = adapter;
  }

  reportName(token: string): string {
    return `check-report-${token}.jsonl`;
  }

  /**
   * `./...` also reports each package that holds no test file, which no
   * suite names and the reader refuses, so every suite is run as the
   * packages that hold the enumerated files (A-R50-02).
   */
  invocation(tests: readonly string[] | null, reportPath: string, suites: readonly string[]): Argv {
    return ['sh', '-c', 'set -o pipefail; report="$1"; shift; "$@" | tee "$report"', 'sh', reportPath, ...this.#adapter.invocation(tests ?? suites)];
  }

  read(reportPath: string): Argv {
    return ['cat', reportPath];
  }

  async outcomes(report: string, tests: readonly string[], tree: string): Promise<TestOutcome[] | null> {
    const module = await readGoMod(tree).catch(() => null);
    if (module === null) return null;
    const declared = new Map<string, string[]>();
    try {
      for (const test of tests) declared.set(test, await this.#adapter.topLevel(join(tree, ...test.split('/'))));
    } catch {
      return null;
    }
    return goOutcomes(report, tests, declared, module.path);
  }
}

/** What one file's cases showed, before it is an outcome. */
interface FileCases {
  failed: number;
  passed: number;
  /** Cases that reached no verdict: skipped, pending, or errored outside the test body. */
  other: number;
  /** The runner said the file itself failed to load or collect. */
  unloaded: boolean;
  /** The runner said the file failed, apart from any case. */
  fileFailed: boolean;
}

function emptyCases(): FileCases {
  return { failed: 0, passed: 0, other: 0, unloaded: false, fileFailed: false };
}

/**
 * The outcome of each named test from what the report held of it. A file
 * absent from the report was never loaded. One that loaded and neither
 * passed cleanly nor failed a case makes the whole report unreadable: every
 * case skipped, or a failure outside any case, is not one of the three
 * outcomes, and guessing one would be the runtime's verdict and not the
 * runner's.
 */
function outcomesOf(tests: readonly string[], files: ReadonlyMap<string, FileCases>): TestOutcome[] | null {
  for (const path of files.keys()) if (!tests.includes(path)) return null;
  const outcomes: TestOutcome[] = [];
  for (const path of tests) {
    const cases = files.get(path);
    if (cases === undefined) outcomes.push({ path, outcome: 'did-not-load' });
    else if (cases.failed > 0) outcomes.push({ path, outcome: 'assertion-failed' });
    else if (cases.unloaded || (cases.passed === 0 && cases.other === 0)) outcomes.push({ path, outcome: 'did-not-load' });
    else if (cases.passed > 0 && cases.other === 0 && !cases.fileFailed) outcomes.push({ path, outcome: 'passed' });
    else return null;
  }
  return outcomes;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * jest's JSON result, which vitest's `json` reporter also writes. A file's
 * `name` is absolute, so the named tests are found under one root that
 * every entry shares; an entry under no such root is a file nobody named.
 */
export function jsonOutcomes(report: string, tests: readonly string[]): TestOutcome[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(report);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.testResults)) return null;
  const entries: Array<{ name: string; cases: FileCases }> = [];
  for (const entry of parsed.testResults as unknown[]) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || !Array.isArray(entry.assertionResults) || typeof entry.status !== 'string') return null;
    const cases = emptyCases();
    for (const result of entry.assertionResults as unknown[]) {
      if (!isRecord(result) || typeof result.status !== 'string') return null;
      if (result.status === 'failed') cases.failed += 1;
      else if (result.status === 'passed') cases.passed += 1;
      else cases.other += 1;
    }
    cases.fileFailed = entry.status !== 'passed';
    entries.push({ name: entry.name.replaceAll('\\', '/'), cases });
  }
  const [first] = entries;
  if (first === undefined) return outcomesOf(tests, new Map());
  // Each named test the first entry could be gives a root; the report is read under the one every entry fits.
  for (const test of tests) {
    if (!first.name.endsWith(`/${test}`)) continue;
    const root = first.name.slice(0, first.name.length - test.length);
    const files = new Map<string, FileCases>();
    let fits = true;
    for (const { name, cases } of entries) {
      const path = name.startsWith(root) ? name.slice(root.length) : null;
      if (path === null || files.has(path)) {
        fits = false;
        break;
      }
      files.set(path, cases);
    }
    if (fits && [...files.keys()].every((path) => tests.includes(path))) return outcomesOf(tests, files);
  }
  return null;
}

const TAG = /<(\/?)([A-Za-z][\w.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>/gu;
const ATTRIBUTE = /([\w:.-]+)="([^"<]*)"/gu;
const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function unescapeXml(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/gu, (whole, name: string) => {
    if (name.startsWith('#x')) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    if (name.startsWith('#')) return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
    return ENTITIES[name] ?? whole;
  });
}

/**
 * pytest's JUnit XML in the `xunit1` family. A case is a `testcase` with its
 * `file`; a failed test body is a `failure` child, a skip a `skipped` child,
 * and an `error` child is either a file that could not be collected, which
 * pytest reports on a case with no class, or a fixture that raised. pytest
 * escapes every `<` in text and attributes, so a tag found is a tag it
 * wrote; tags that do not nest as elements make the report unreadable.
 */
export function junitOutcomes(report: string, tests: readonly string[]): TestOutcome[] | null {
  const files = new Map<string, FileCases>();
  const stack: string[] = [];
  let current: { file: string; classname: string; children: string[] } | null = null;
  let sawSuite = false;
  const close = (): boolean => {
    if (current === null) return false;
    const cases = files.get(current.file) ?? emptyCases();
    files.set(current.file, cases);
    if (current.children.includes('failure')) cases.failed += 1;
    else if (current.children.includes('error')) {
      if (current.classname === '') cases.unloaded = true;
      else cases.other += 1;
    } else if (current.children.includes('skipped')) cases.other += 1;
    else cases.passed += 1;
    current = null;
    return true;
  };
  for (const match of report.matchAll(TAG)) {
    const [, closing, name, attributes, selfClosing] = match;
    if (name === undefined) return null;
    if (closing === '/') {
      if (stack.pop() !== name) return null;
      if (name === 'testcase' && !close()) return null;
      continue;
    }
    if (name === 'testsuite') sawSuite = true;
    if (name === 'testcase') {
      if (current !== null) return null;
      const read = new Map<string, string>();
      for (const [, key, value] of (attributes ?? '').matchAll(ATTRIBUTE)) if (key !== undefined && value !== undefined) read.set(key, unescapeXml(value));
      const file = read.get('file');
      if (file === undefined) return null;
      current = { file: file.replaceAll('\\', '/'), classname: read.get('classname') ?? '', children: [] };
      if (selfClosing === '/') close();
      else stack.push(name);
      continue;
    }
    if (current !== null && stack.at(-1) === 'testcase') current.children.push(name);
    if (selfClosing !== '/') stack.push(name);
  }
  if (!sawSuite || stack.length > 0 || current !== null) return null;
  return outcomesOf(tests, files);
}

/** The one terminal event a test or a package reached in a Go report. */
interface Terminal { readonly action: 'pass' | 'fail' | 'skip'; readonly failedBuild: boolean }

/**
 * `go test -json`'s events, read against the top-level tests each named file
 * declares (`declared`), in packages named by import path under `module`. A
 * file passed where every test it declares passed and its package passed; it
 * failed where one of them failed; and a package the go command could not
 * build (`FailedBuild`) is every named file of it failing to load. A report
 * is no outcome (null) where a line is not an event, an event names a package
 * no named file is in or a top-level test no named file declares, a test or
 * a package reaches two terminal events, or a declared test reaches none: a
 * test process that prints a forged event, or exits before its tests run,
 * reads as nothing rather than as a verdict (R51, runs 2 and 4). A test
 * process that forges a whole run its own tests never made is the test
 * process's word, and is not caught here (run 3, #216).
 */
export function goOutcomes(report: string, tests: readonly string[], declared: ReadonlyMap<string, readonly string[]>, module: string): TestOutcome[] | null {
  const importPath = (test: string): string => {
    const dir = test.includes('/') ? test.slice(0, test.lastIndexOf('/')) : '';
    return dir === '' ? module : `${module}/${dir}`;
  };
  const packages = new Map<string, Map<string, string>>();
  for (const test of tests) {
    const owners = packages.get(importPath(test)) ?? new Map<string, string>();
    for (const name of declared.get(test) ?? []) owners.set(name, test);
    packages.set(importPath(test), owners);
  }
  const packageEnd = new Map<string, Terminal>();
  const testEnd = new Map<string, Terminal>();
  const subtestSkipped = new Set<string>();
  for (const line of report.split('\n')) {
    if (line.trim() === '') continue;
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      return null;
    }
    if (!isRecord(event) || typeof event.Action !== 'string') return null;
    if (event.Package === undefined && (event.Action === 'build-output' || event.Action === 'build-fail')) continue;
    if (typeof event.Package !== 'string') return null;
    const owners = packages.get(event.Package);
    if (owners === undefined) return null;
    if (event.Action !== 'pass' && event.Action !== 'fail' && event.Action !== 'skip') continue;
    const terminal: Terminal = { action: event.Action, failedBuild: typeof event.FailedBuild === 'string' };
    if (event.Test === undefined) {
      if (packageEnd.has(event.Package)) return null;
      packageEnd.set(event.Package, terminal);
      continue;
    }
    if (typeof event.Test !== 'string') return null;
    if (event.Test.includes('/')) {
      // A subtest's verdict is its parent's, and a skipped one leaves the parent short of a pass (R51 review, codex-2).
      const parent = event.Test.slice(0, event.Test.indexOf('/'));
      if (!owners.has(parent)) return null;
      if (event.Action === 'skip') subtestSkipped.add(`${event.Package}\u0000${parent}`);
      continue;
    }
    if (!owners.has(event.Test)) return null;
    const key = `${event.Package}\u0000${event.Test}`;
    if (testEnd.has(key)) return null;
    testEnd.set(key, terminal);
  }
  const files = new Map<string, FileCases>();
  for (const [pkg, owners] of packages) {
    const end = packageEnd.get(pkg);
    if (end === undefined) return null;
    const named = tests.filter((test) => importPath(test) === pkg);
    if (end.failedBuild) {
      if ([...testEnd.keys()].some((key) => key.startsWith(`${pkg}\u0000`))) return null;
      continue;
    }
    for (const test of named) files.set(test, { ...emptyCases(), fileFailed: end.action !== 'pass' });
    for (const [name, test] of owners) {
      const reached = testEnd.get(`${pkg}\u0000${name}`);
      const cases = files.get(test);
      if (reached === undefined || cases === undefined) return null;
      if (reached.action === 'fail') cases.failed += 1;
      else if (reached.action === 'pass' && !subtestSkipped.has(`${pkg}\u0000${name}`)) cases.passed += 1;
      else cases.other += 1;
    }
  }
  return outcomesOf(tests, files);
}
