/**
 * What a checkout can prove before CI does (D-TOOLING-13, #197), in two sizes:
 *
 *     node scripts/local-check.ts preflight [--base <ref>] [--reached] [<registry id> ...]
 *     node scripts/local-check.ts full
 *
 * `preflight` is minutes: typecheck, lint, the tests of every package the
 * branch changed, the named registry entries, and the entries whose own file
 * names a changed package (#289), stopping at the first failure. Run it after
 * every change, and before `full`. It also counts the entries that reach the
 * change through another file or another package, and says how many it did
 * not run; `--reached` runs those too, which for most packages is nearly the
 * whole registry (#364).
 *
 * `full` is the acceptance run: every package's tests, each run on its own so
 * one failing package cannot keep another from running, then the conformance
 * package last, as CI orders it (D-R6-08). Run it once, on code `preflight`
 * passed.
 *
 * The registry is two runs (R78): its entry files under `test/registry/`,
 * which write a shard report, and then `test/registry.test.ts`, under its
 * own configuration that loads no application code (R81), which
 * evaluates the registry against that report. Both sizes run them in that
 * order and judge the two together.
 *
 * Some registry entries cannot pass in a checkout: they reconcile against a
 * report only CI's paid suites write (D-A-CI-07). This script names those as
 * NOT RUN HERE and never as passed. Its exit status says that nothing else
 * failed; whether those entries hold is CI's answer alone. It reads the
 * registry's own output and changes nothing the registry decides.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The registry's id for the check that reconciles an external entry against its package's report. */
export const RECONCILIATION_ID = 'I8.external-assertion-execution-reconciled';

/** The static scan every preflight runs: it reads the whole tree, so any change can fail it. */
export const ALWAYS_IDS: readonly string[] = ['I10.no-greek-names-in-code'];

const CONFORMANCE = '@olympus-ai/conformance';
const CONFORMANCE_DIR = 'packages/conformance';
const API = '@olympus-ai/api';

/**
 * The drivers whose full suites call a model. Locally each runs only the
 * files CI runs without the paid label (`.github/workflows/ci.yml`).
 */
export const PAID_DRIVERS: Readonly<Record<string, readonly string[]>> = {
  '@olympus-ai/driver-claude-code': ['test/driver.test.ts'],
  '@olympus-ai/driver-codex': ['test/driver.test.ts', 'test/claims.test.ts'],
};

/** Whether an external entry's report is written only by a paid suite. */
export function isPaid(pkg: string, file: string): boolean {
  return pkg in PAID_DRIVERS || (pkg === API && file.startsWith('test/paid/'));
}

export interface TestOutcome {
  /** The test file, as the reporter names it. */
  readonly file: string;
  /** The test's own title, without its describe blocks. */
  readonly title: string;
  readonly status: string;
  /** What a failed test threw, as the reporter recorded it; absent for a test that did not fail. */
  readonly message?: string | undefined;
}

export interface Verdict {
  /** Failures that are defects here: anything not explained by a missing paid report. */
  readonly failed: string[];
  /** Entries only CI can run, by id. Not passes. */
  readonly notRunHere: string[];
  /** The registry's two aggregate tests, failed for the entries above and nothing else. */
  readonly aggregates: string[];
}

const EXTERNAL_TITLE = /^\[([^\]\s]+)\] [\s\S]* \(external: (\S+) (\S+)\)$/u;
const META_TITLES = ['no entry is missing, no record is malformed, and no pending count exceeds its baseline'];
const META_ENTRY = 'I8.registry-complete';
const META_ID = `[${META_ENTRY}]`;

/** The vitest configuration the registry's entry files run under, relative to the conformance package. */
export const ENTRIES_CONFIG = 'vitest.config.entries.ts';
/**
 * The reporter that configuration names to write the shard report. Reporters
 * given on the command line replace a configuration's, and this script gives
 * two, so an entries run names this one again or it would write no report.
 */
const SHARD_REPORTER = './src/kit/shard-reporter.ts';
/** The variable that reporter reads a shard's name from. */
const SHARD_ENV = 'CONFORMANCE_SHARD';
/** The arguments of a run of the registry's entry files. */
const ENTRIES_RUN: readonly string[] = ['--config', ENTRIES_CONFIG, `--reporter=${SHARD_REPORTER}`];
/** The file that evaluates the registry, and the file the aggregate entry runs in. */
const REGISTRY_FILE = 'test/registry.test.ts';
/** The registry's evaluation runs under its own configuration, which loads no application code (R81). */
export const REGISTRY_CONFIG = 'vitest.config.registry.ts';
const REGISTRY_RUN: readonly string[] = ['--config', REGISTRY_CONFIG];
const META_ENTRY_FILE = 'test/registry/I8.test.ts';
/** How the registry ends the problem line of an entry whose shard reported it failed. */
const SHARD_FAILED = '(registry shard report: test-failed)';

/** What the registry-complete entry throws when the registry it evaluated has a problem or a missing entry. */
const META_INCOMPLETE = 'I8: the registry is incomplete';

/**
 * The tests that fail whenever any entry is unreconciled: the registry's own
 * aggregate, and the registry-complete entry, which fails in the entry file
 * that runs it and again where the registry reads that file's shard report.
 *
 * The entry is one only when it failed the way that cause makes it fail:
 * with its own "incomplete" error where it ran, and as a shard-reported
 * failure where the registry read the report. Anything else it threw is a
 * failure of its own, whatever else is not run here.
 */
function isAggregate(outcome: TestOutcome): boolean {
  const file = outcome.file.replaceAll('\\', '/');
  if (outcome.title.startsWith(`${META_ID} `)) {
    const message = outcome.message ?? '';
    if (file.endsWith(META_ENTRY_FILE)) return message.includes(META_INCOMPLETE);
    return file.endsWith(REGISTRY_FILE) && message.includes(SHARD_FAILED);
  }
  return file.endsWith(REGISTRY_FILE) && META_TITLES.includes(outcome.title);
}

/**
 * The registry report's problem lines, read from what the run printed. An
 * absent section is an empty list, which `classify` treats as unexplained.
 */
export function problemLines(output: string): string[] {
  // eslint-disable-next-line no-control-regex -- the escape character is what a colour code starts with
  const lines = output.replace(/\u001b\[[0-9;]*m/gu, '').split(/\r?\n/u);
  const start = lines.lastIndexOf('Problems');
  if (start === -1) return [];
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith('  ')) break;
    out.push(line.slice(2));
  }
  return out;
}

/**
 * Sorts a conformance run's failures. A failure is NOT RUN HERE only when it
 * is an external entry whose report a paid suite writes. An aggregate test is
 * excused only when every problem line the registry printed is about such an
 * entry, or is a claim left `missing` by one. Everything else is a failure,
 * and so is anything this cannot read.
 */
export function classify(outcomes: readonly TestOutcome[], problems: readonly string[]): Verdict {
  const paidIds = new Set<string>();
  for (const outcome of outcomes) {
    const m = EXTERNAL_TITLE.exec(outcome.title);
    if (m?.[1] !== undefined && m[2] !== undefined && m[3] !== undefined && isPaid(m[2], m[3])) paidIds.add(m[1]);
  }
  const idOf = (line: string): string => line.slice(0, Math.max(0, line.indexOf(': ')));
  const reconciled = (line: string): boolean => paidIds.has(idOf(line)) && line.includes(`(${RECONCILIATION_ID}`);
  const excusedClaims = new Set(problems.filter(reconciled).map(idOf));
  const missing = (line: string): boolean => {
    const m = /^(\S+): missing \(no assertion and no pending owner\)$/u.exec(line);
    const claim = m?.[1];
    return claim !== undefined && [...excusedClaims].some((id) => id === claim || id.startsWith(`${claim}.`));
  };
  // The registry-complete entry's own shard line says only that the entry failed where it ran; why is in the other lines.
  const aggregateShard = (line: string): boolean => idOf(line) === META_ENTRY && line.endsWith(SHARD_FAILED);
  const unexplained = problems.filter((line) => !reconciled(line) && !missing(line) && !aggregateShard(line));

  const verdict: Verdict = { failed: [], notRunHere: [], aggregates: [] };
  const excused: TestOutcome[] = [];
  for (const outcome of outcomes) {
    if (outcome.status !== 'failed') continue;
    const m = EXTERNAL_TITLE.exec(outcome.title);
    if (m?.[1] !== undefined && paidIds.has(m[1])) verdict.notRunHere.push(m[1]);
    else if (isAggregate(outcome) && problems.length > 0 && unexplained.length === 0) excused.push(outcome);
    else verdict.failed.push(`${outcome.file}: ${outcome.title}`);
  }
  // A problem line with no excuse is a failure even if no test carried it.
  for (const line of unexplained) verdict.failed.push(`registry problem: ${line}`);
  // An aggregate can only be excused by entries that were in fact not run.
  if (verdict.notRunHere.length === 0) verdict.failed.push(...excused.map((outcome) => `${outcome.file}: ${outcome.title}`));
  else verdict.aggregates.push(...excused.map((outcome) => outcome.title));
  return verdict;
}

/** The outcomes in a vitest JSON report. Anything not shaped like one throws: an unreadable report is not a pass. */
export function outcomesOf(report: unknown): TestOutcome[] {
  const files = (report as { testResults?: unknown } | null)?.testResults;
  if (!Array.isArray(files)) throw new Error('local-check: the test report has no testResults list');
  const out: TestOutcome[] = [];
  for (const entry of files as unknown[]) {
    const { name, status, assertionResults } = entry as { name?: unknown; status?: unknown; assertionResults?: unknown };
    if (typeof name !== 'string' || !Array.isArray(assertionResults)) throw new Error('local-check: a test file in the report is malformed');
    let failedTests = 0;
    for (const result of assertionResults as unknown[]) {
      const { title, status: testStatus, failureMessages } = result as { title?: unknown; status?: unknown; failureMessages?: unknown };
      if (typeof title !== 'string' || typeof testStatus !== 'string') throw new Error(`local-check: a test in ${name} is malformed`);
      if (testStatus === 'failed') failedTests += 1;
      const messages = Array.isArray(failureMessages) ? (failureMessages as unknown[]).filter((m): m is string => typeof m === 'string') : [];
      out.push(testStatus === 'failed' ? { file: name, title, status: testStatus, message: messages.join('\n') } : { file: name, title, status: testStatus });
    }
    // A file that failed with no failed test failed outside one: a broken import, a thrown hook.
    if (status === 'failed' && failedTests === 0) out.push({ file: name, title: '(the file failed outside any test)', status: 'failed' });
  }
  return out;
}

/**
 * What a conformance run's exit status and printed output say that its
 * report's tests do not (#249). A runner that exits non-zero with no failed
 * test in its report failed outside one. So did a runner that printed an
 * unhandled error, whatever else failed beside it: a stale paid report is an
 * excuse for the entries it names and for nothing else. An exit of zero
 * beside a failed test is a report this cannot trust either.
 */
export function runnerProblems(status: number, output: string, outcomes: readonly TestOutcome[]): string[] {
  // eslint-disable-next-line no-control-regex -- the escape character is what a colour code starts with
  const lines = output.replace(/\u001b\[[0-9;]*m/gu, '').split(/\r?\n/u);
  const problems: string[] = [];
  // The headings vitest prints over an error no test owns, alone on their line between rules.
  if (lines.some((line) => /^[\s\u23AF]*Unhandled (Errors?|Rejection)[\s\u23AF]*$/u.test(line))) problems.push('runner: vitest reported an error outside any test');
  const failed = outcomes.some((o) => o.status === 'failed');
  if (status !== 0 && !failed) problems.push(`runner: vitest exited ${String(status)} with no failed test in its report`);
  if (status === 0 && failed) problems.push('runner: vitest exited 0 with a failed test in its report');
  return problems;
}

/**
 * Why a whole-suite run proves nothing, or an empty list (#249). The
 * acceptance run is every test: one that ran none, or left any unexecuted,
 * has not shown what `full` says it shows.
 */
export function unexecuted(outcomes: readonly TestOutcome[]): string[] {
  if (!outcomes.some((o) => o.status === 'passed')) return ['runner: no test passed, so the suite did not run'];
  return outcomes.filter((o) => o.status !== 'passed' && o.status !== 'failed').map((o) => `not executed (${o.status}): ${o.file}: ${o.title}`);
}

/** A registry id as this script accepts one: what the registry uses, and nothing a pattern could misread. */
export function isRegistryId(id: string): boolean {
  return /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9-]+)+$/u.test(id);
}

/** The `-t` pattern that selects exactly the named entries, each by its bracketed id. */
export function idPattern(ids: readonly string[]): string {
  return `\\[(${ids.map((id) => id.replaceAll('.', '\\.')).join('|')})\\]`;
}

/** The named ids no passed test carried: an id that selected nothing must not read as checked. */
export function unproven(ids: readonly string[], outcomes: readonly TestOutcome[]): string[] {
  return ids.filter((id) => !outcomes.some((o) => o.status === 'passed' && o.title.startsWith(`[${id}] `)));
}

/**
 * The local entry ids a `vitest list --json` of the registry's entry files
 * printed, from each test's bracketed id. A list not shaped like one, or one
 * with no id, throws: preflight cannot choose from a list it cannot read. So
 * does a test that carries no id and is not the placeholder of an invariant
 * with no local entry: an entry that lost its id would be left out of every
 * choice, and nothing later could miss it (#364).
 */
export function listedIds(list: unknown): string[] {
  if (!Array.isArray(list)) throw new Error('local-check: the registry list is not a list');
  const ids = new Set<string>();
  for (const item of list as unknown[]) {
    const name = (item as { name?: unknown } | null)?.name;
    if (typeof name !== 'string') throw new Error('local-check: a test in the registry list has no name');
    const id = /\[([^\]\s]+)\] /u.exec(name)?.[1];
    if (id !== undefined && isRegistryId(id)) ids.add(id);
    else if (!name.endsWith(NO_LOCAL_ENTRY)) throw new Error(`local-check: a test in the registry list carries no entry id: ${name}`);
  }
  if (ids.size === 0) throw new Error('local-check: the registry list names no entry');
  return [...ids];
}

/** The title `packages/conformance/test/registry/entries.ts` gives an invariant whose entries are all external. */
const NO_LOCAL_ENTRY = ': no local entry; its external entries run in their own packages';

const QUOTES = ["'", '"', '`'] as const;

/** Whether a source file names a package in quotes: an import line, a dynamic import, or a subpath of either. */
function mentions(text: string, pkg: string): boolean {
  return QUOTES.some((q) => text.includes(`${q}${pkg}${q}`) || text.includes(`${q}${pkg}/`));
}

/** Whether a source file holds an id as a quoted literal, which is how an entry's id is written. */
function holds(text: string, id: string): boolean {
  return QUOTES.some((q) => text.includes(`${q}${id}${q}`));
}

/** A source file of the conformance package, as preflight reads it. */
export interface RegistrySource {
  readonly text: string;
  /** This file and every file it imports by a relative path, itself or through another, as keys of the same map. */
  readonly reaches: readonly string[];
}

const RELATIVE_IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*(['"`])(\.{1,2}\/[^'"`]+)\1/gu;

/**
 * Each file with what it reaches through relative imports (#364). `files`
 * maps a path under the conformance package's `src`, with forward slashes,
 * to its text. An import is read as a quoted relative path after `from` or
 * `import`, which is how every one in the package is written; a path that
 * names no file in the map reaches nothing.
 */
export function withReach(files: Readonly<Record<string, string>>): Record<string, RegistrySource> {
  const direct = (path: string): string[] => {
    const out: string[] = [];
    for (const match of (files[path] ?? '').matchAll(RELATIVE_IMPORT)) {
      const spec = match[2];
      if (spec === undefined) continue;
      const target = posix.normalize(posix.join(posix.dirname(path), spec));
      const found = [target.replace(/\.js$/u, '.ts'), `${target}.ts`, `${target}/index.ts`].find((candidate) => candidate in files);
      if (found !== undefined) out.push(found);
    }
    return out;
  };
  const out: Record<string, RegistrySource> = {};
  for (const [path, text] of Object.entries(files)) {
    const seen = new Set<string>([path]);
    const queue = [path];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      for (const reached of direct(next)) if (!seen.has(reached)) { seen.add(reached); queue.push(reached); }
    }
    out[path] = { text, reaches: [...seen] };
  }
  return out;
}

/** The same files, each reaching only itself: what a file names in its own text. */
export function ownText(sources: Readonly<Record<string, RegistrySource>>): Record<string, RegistrySource> {
  return Object.fromEntries(Object.entries(sources).map(([path, source]) => [path, { text: source.text, reaches: [path] }]));
}

/**
 * The local entries a change can affect (#289, #364): every id held by a
 * source file that reaches, through its relative imports, a file that names
 * one of the packages or a file that itself changed. The caller gives the
 * changed packages with every package that depends on one (`dependents`), so
 * an entry that reaches a package through another is chosen. The script reads
 * file names and quoted strings, never an entry (D-TOOLING-14): which ids
 * exist comes from the registry's own list, and which file holds each is a
 * text search. An id no file holds cannot be placed, so it is always chosen.
 * The registry-complete entry judges the whole registry, which a run of some
 * entries can never satisfy, so it is never chosen here.
 */
export function affectedIds(ids: readonly string[], sources: Readonly<Record<string, RegistrySource>>, packages: readonly string[], changed: readonly string[] = []): string[] {
  const all = Object.values(sources);
  const hit = new Set(Object.entries(sources).filter(([path, source]) => changed.includes(path) || packages.some((pkg) => mentions(source.text, pkg))).map(([path]) => path));
  const affected = all.filter((source) => source.reaches.some((path) => hit.has(path)));
  return ids.filter((id) => id !== META_ENTRY && (affected.some((source) => holds(source.text, id)) || !all.some((source) => holds(source.text, id))));
}

/**
 * The changed files of the conformance package that no entry is known to
 * reach: anything outside `src` (a test, a config, the baseline), and a
 * source file that no file holding an id imports. Preflight cannot choose
 * entries for these, so it refuses to pass unless ids were named (#364).
 * Paths are relative to the package, with forward slashes.
 */
export function unplacedChanges(paths: readonly string[], ids: readonly string[], sources: Readonly<Record<string, RegistrySource>>): string[] {
  const holders = Object.values(sources).filter((source) => ids.some((id) => id !== META_ENTRY && holds(source.text, id)));
  return paths.filter((path) => !path.startsWith('src/') || !holders.some((source) => source.reaches.includes(path.slice('src/'.length))));
}

/** What the step that chooses entries knows when it passes. */
export interface Choice {
  /** Entries chosen and run, of `listed`. */
  readonly chosen: number;
  readonly listed: number;
  /** Entries that reach the change through another file or package, and were not run. */
  readonly left: number;
  /** The changed packages, the conformance package left out. */
  readonly named: readonly string[];
  /** Those of `named` for which no entry was chosen (#399). */
  readonly unchosen: readonly string[];
  /** The changed files of the conformance package no entry is known to reach (`unplacedChanges`). */
  readonly unplaced: readonly string[];
  /**
   * How many files of the conformance package changed (#426). Required, so a
   * caller cannot leave it out and have the note say that package changed
   * when it did not (review of #426, gemini-4).
   */
  readonly own: number;
  /** The changed files no workspace package holds (`outsidePackages`), #426. Required, so none is left out of the note by omission. */
  readonly outside: readonly string[];
}

/**
 * A changed file's path as a note shows it: each control or bidirectional
 * character as a `\uXXXX` escape. Paths are read under `-z`, which leaves
 * them unquoted, and a name holding ESC, CR, LF or U+202E could otherwise
 * erase, reorder or forge the lines it is printed among (review of #426).
 */
function shown(path: string): string {
  return path.replace(/[\p{Cc}\p{Bidi_Control}]/gu, (c) => `\\u${(c.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`);
}

/** How many of the files outside every workspace package a note names before it counts the rest. */
const NAMED_OUTSIDE = 5;

/**
 * The note of the step that chooses entries, when it passes (#364, #385).
 * It says what the pass does not cover: each changed package for which no
 * entry was chosen while another package chose some (#399), the entries
 * left to a full run, each changed file of the conformance package that
 * no entry is known to reach, for which the step passes because ids were
 * named and not because one of them was found to reach it, and the changed
 * files outside every workspace package, for which no entry is chosen (#426).
 */
export function choiceNote(choice: Choice): string {
  const { outside } = choice;
  const more = outside.length > NAMED_OUTSIDE ? ` and ${String(outside.length - NAMED_OUTSIDE)} more` : '';
  const stray = outside.length === 0 ? '' : `; ${String(outside.length)} changed file(s) outside every workspace package chose no entry: ${outside.slice(0, NAMED_OUTSIDE).map(shown).join(', ')}${more}`;
  const rest = choice.left === 0 ? '' : `; ${String(choice.left)} more reach the change through another file or package and were NOT RUN HERE (--reached runs them, and full always does)`;
  const unreached = choice.unplaced.length === 0 ? '' : `; no entry is known to reach ${choice.unplaced.map(shown).join(', ')}, and the step passes for ${choice.unplaced.length === 1 ? 'it' : 'them'} only because ids were named`;
  const none = choice.unchosen.length === 0 ? '' : `; NONE CHOSEN for ${choice.unchosen.join(', ')}`;
  if (choice.chosen > 0) return `${String(choice.chosen)} of ${String(choice.listed)} chosen${none}${rest}${unreached}${stray}`;
  // Nothing chosen means only what `runIds` adds besides the chosen is run.
  const ran = 'only the ids named and those always run are run';
  // With no workspace package changed there is no package to name: the conformance package changed, or nothing in any package did (#426).
  const unnamed = choice.own === 0
    ? `no workspace package changed, so no entry was chosen for this change here; ${ran}`
    : `no workspace package but ${CONFORMANCE} changed, and no entry was chosen for it here; ${ran}`;
  const why = choice.named.length === 0
    ? unnamed
    : `no entry's own file names ${choice.named.join(', ')}, so no entry was chosen for this change here; ${ran}`;
  return `NONE CHOSEN: ${why}${rest}${unreached}${stray}`;
}

/** The ids preflight runs: those always run, those named, and those chosen. */
export function runIds(chosen: readonly string[], named: readonly string[]): string[] {
  return [...new Set([...ALWAYS_IDS, ...named, ...chosen])];
}

/**
 * The entries that reach the change and that this run leaves out (#385): a
 * reached entry that was named, or is always run, is run, so it is never
 * counted as not run here.
 */
export function notRunHere(all: readonly string[], chosen: readonly string[], named: readonly string[]): string[] {
  const run = runIds(chosen, named);
  return all.filter((id) => !run.includes(id));
}

/** What the step that chooses entries is given. */
export interface ChoiceInputs {
  /** Every local entry id, as the registry lists them. */
  readonly listed: readonly string[];
  readonly sources: Readonly<Record<string, RegistrySource>>;
  /** The changed packages, the conformance package left out. */
  readonly named: readonly string[];
  /** Each of `named` with every package built on it (`dependents`), the conformance package left out; a package of `named` with no key here is refused. */
  readonly reachOf: Readonly<Record<string, readonly string[]>>;
  /** The changed files of the conformance package, relative to it, with forward slashes. */
  readonly own: readonly string[];
  /** The registry ids named on the command line. */
  readonly ids: readonly string[];
  /** Whether the entries that reach the change through another file or package are run too (`--reached`). */
  readonly reached: boolean;
  /** The changed files no workspace package holds (`outsidePackages`), #426. Required, so none is left out of the note by omission. */
  readonly outside: readonly string[];
}

/**
 * The step that chooses entries, as a decision over what it is given, so
 * its refusal and its note are held by tests and not by `preflight` alone
 * (#399). Run: the entries whose own file names a changed package, and
 * those that reach a changed file of the registry's own. Counted, and run
 * only when asked: those that reach a changed package through another file
 * or another package. A changed file of the conformance package that no
 * entry is known to reach refuses the step unless ids were named (#364).
 */
export function chooseEntries(inputs: ChoiceInputs): { ok: boolean; affected: string[]; note: string } {
  const { listed, sources, named, reachOf, own, ids, reached, outside } = inputs;
  const ownSources = own.filter((p) => p.startsWith('src/')).map((p) => p.slice('src/'.length));
  const unplaced = unplacedChanges(own, listed, sources);
  if (unplaced.length > 0 && ids.length === 0) {
    return { ok: false, affected: [], note: `no entry is known to reach ${unplaced.map(shown).join(', ')}, and no registry id was named; name the entries the change touches` };
  }
  // A changed package with no list of what is built on it is refused, not read as reaching itself alone (fail closed).
  const unknown = named.filter((pkg) => !Object.hasOwn(reachOf, pkg));
  if (unknown.length > 0) {
    return { ok: false, affected: [], note: `the packages built on ${unknown.join(', ')} were not given, so what the change reaches is not known` };
  }
  const reachFrom = (pkg: string): string[] => [...new Set([pkg, ...(reachOf[pkg] ?? [])])];
  const reach = [...new Set(named.flatMap(reachFrom))];
  const all = affectedIds(listed, sources, reach, ownSources);
  const direct = [...new Set([...affectedIds(listed, ownText(sources), named), ...affectedIds(listed, sources, [], ownSources)])];
  const affected = reached ? all : direct;
  // Per package, over the ids some file holds: an id no file holds is chosen for every change, and so for no package.
  const held = listed.filter((id) => Object.values(sources).some((source) => holds(source.text, id)));
  const unchosen = named.filter((pkg) => (reached ? affectedIds(held, sources, reachFrom(pkg)) : affectedIds(held, ownText(sources), [pkg])).length === 0);
  const left = notRunHere(all, affected, ids).length;
  return { ok: true, affected, note: choiceNote({ chosen: affected.length, listed: listed.length, left, named, unchosen, unplaced, own: own.length, outside }) };
}

/** What a branch changed, as the step that chooses entries reads it. */
export interface Changed {
  /** The changed packages, the conformance package left out. */
  readonly named: readonly string[];
  /** Whether the conformance package changed. */
  readonly gate: boolean;
  /** How many files of the conformance package changed. */
  readonly own: number;
  /** The changed files no workspace package holds (`outsidePackages`). */
  readonly outside: readonly string[];
}

/**
 * What the step that chooses entries names as changed, or null where
 * nothing changed and the step does not run. A change outside every
 * workspace package runs it too, so its note can say no entry was chosen
 * for those files (#426).
 */
export function choosingFor(changed: Changed): string | null {
  const { named, gate, own, outside } = changed;
  if (named.length === 0 && !gate && outside.length === 0) return null;
  return [
    ...named,
    ...(gate ? [`${String(own)} changed file(s) of ${CONFORMANCE}`] : []),
    ...(outside.length > 0 ? [`${String(outside.length)} changed file(s) outside every workspace package`] : []),
  ].join(', ');
}

/**
 * The named packages and every workspace package that depends on one,
 * directly or through another (#364): an entry that imports the API is
 * affected by a change to a package the API is built on.
 */
export function dependents(changed: readonly string[], packages: readonly WorkspacePackage[]): string[] {
  const out = new Set(changed);
  for (let grew = true; grew; ) {
    grew = false;
    for (const pkg of packages) {
      if (!out.has(pkg.name) && pkg.dependsOn.some((name) => out.has(name))) { out.add(pkg.name); grew = true; }
    }
  }
  return packages.map((pkg) => pkg.name).filter((name) => out.has(name));
}

export interface WorkspacePackage {
  readonly name: string;
  /** Relative to the repository root, with forward slashes. */
  readonly dir: string;
  /** The workspace packages its `package.json` depends on, of any kind. */
  readonly dependsOn: readonly string[];
  /** Whether it has a `test` script. */
  readonly tested: boolean;
}

const DEPENDENCY_KINDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;

/** Every workspace package with a `test` script. */
export function testedPackages(root: string = ROOT): WorkspacePackage[] {
  return workspacePackages(root).filter((pkg) => pkg.tested);
}

/** Every workspace package, with the workspace packages it depends on. */
export function workspacePackages(root: string = ROOT): WorkspacePackage[] {
  const out: WorkspacePackage[] = [];
  for (const parent of ['packages', 'packages/drivers']) {
    for (const entry of readdirSync(join(root, parent), { withFileTypes: true })) {
      const file = join(root, parent, entry.name, 'package.json');
      if (!entry.isDirectory() || !existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as { name?: unknown; scripts?: Record<string, unknown> } & Partial<Record<(typeof DEPENDENCY_KINDS)[number], Record<string, unknown>>>;
      if (typeof pkg.name !== 'string') continue;
      const dependsOn = DEPENDENCY_KINDS.flatMap((kind) => Object.entries(pkg[kind] ?? {}).filter(([, range]) => typeof range === 'string' && range.startsWith('workspace:')).map(([name]) => name));
      out.push({ name: pkg.name, dir: `${parent}/${entry.name}`, dependsOn: [...new Set(dependsOn)], tested: typeof pkg.scripts?.test === 'string' });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The packages a list of changed paths touches, longest directory first so a driver is not read as `packages/drivers`. */
export function changedPackages<P extends Pick<WorkspacePackage, 'name' | 'dir'>>(paths: readonly string[], packages: readonly P[]): P[] {
  const byDepth = [...packages].sort((a, b) => b.dir.length - a.dir.length);
  const hit = new Set<string>();
  for (const path of paths) {
    const owner = byDepth.find((pkg) => path.replaceAll('\\', '/').startsWith(`${pkg.dir}/`));
    if (owner !== undefined) hit.add(owner.name);
  }
  return packages.filter((pkg) => hit.has(pkg.name));
}

/**
 * The changed paths no workspace package's directory holds (#426): a root
 * manifest or configuration, a script, a document. No registry file names
 * one, so no entry is chosen for it. With forward slashes.
 */
export function outsidePackages(paths: readonly string[], packages: ReadonlyArray<Pick<WorkspacePackage, 'dir'>>): string[] {
  return paths.map((path) => path.replaceAll('\\', '/')).filter((path) => !packages.some((pkg) => path.startsWith(`${pkg.dir}/`)));
}

interface Ran {
  readonly status: number;
  readonly output: string;
  /** Standard output alone, as bytes, joined once whole: a reader decodes it, so a character split across two chunks is read as one. */
  readonly stdout: Buffer;
}

/**
 * The environment every command here runs in: the caller's, without a shard
 * name. A run under this script is a whole run. With a shard named, the
 * registry's reporter keeps the reports of earlier runs, and an entry that
 * did not run now could be read as passed from one of them (#364).
 */
export function wholeRunEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(env).filter(([name]) => name !== SHARD_ENV));
}

/** Characters cmd.exe gives a meaning; an argument holding one is refused, as `local-release.ts` refuses it. */
const CMD_META = /["%^&|<>!\r\n]/u;

/**
 * Runs a command with its output shown as it arrives and kept. `pnpm` is a
 * .cmd shim on Windows, which only a shell starts; `node` and `git` are
 * started directly everywhere, so their arguments are never interpreted.
 */
function run(command: 'pnpm' | 'node' | 'git', args: readonly string[], cwd: string = ROOT, quiet = false): Promise<Ran> {
  const env = wholeRunEnv(process.env);
  return new Promise((done, fail) => {
    const viaShell = command === 'pnpm' && process.platform === 'win32';
    if (viaShell) {
      const bad = args.find((a) => CMD_META.test(a));
      if (bad !== undefined) { fail(new Error(`local-check: ${JSON.stringify(bad)} holds a character the Windows shell interprets`)); return; }
    }
    const child = viaShell
      ? spawn([command, ...args.map((a) => `"${a}"`)].join(' '), { cwd, shell: true, env })
      : spawn(command === 'node' ? process.execPath : command, [...args], { cwd, env });
    let output = '';
    const out: Buffer[] = [];
    const take = (chunk: Buffer): void => {
      output += chunk.toString('utf8');
      if (!quiet) process.stdout.write(chunk);
    };
    child.stdout.on('data', (chunk: Buffer) => { out.push(chunk); take(chunk); });
    child.stderr.on('data', take);
    child.on('error', fail);
    child.on('close', (code) => { done({ status: code ?? 1, output, stdout: Buffer.concat(out) }); });
  });
}

interface StepResult {
  readonly ok: boolean;
  readonly note?: string | undefined;
}

interface Step {
  readonly name: string;
  readonly ok: boolean;
  readonly seconds: number;
  readonly note?: string | undefined;
}

async function step(steps: Step[], name: string, work: () => Promise<StepResult>): Promise<boolean> {
  process.stdout.write(`\n=== ${name} ===\n`);
  const started = Date.now();
  let result: StepResult;
  try {
    result = await work();
  } catch (error) {
    result = { ok: false, note: error instanceof Error ? error.message : String(error) };
  }
  steps.push({ name, seconds: Math.round((Date.now() - started) / 1000), ...result });
  return result.ok;
}

const command = (args: readonly string[]) => async (): Promise<StepResult> => ({ ok: (await run('pnpm', args)).status === 0 });

/** One package's tests: the whole suite, or for a paid driver the files that call no model. */
function packageTests(pkg: WorkspacePackage): () => Promise<StepResult> {
  const files = PAID_DRIVERS[pkg.name];
  if (files === undefined) return command(['--filter', pkg.name, 'test']);
  return async () => ({
    ok: (await run('pnpm', ['--filter', pkg.name, 'exec', 'vitest', 'run', ...files])).status === 0,
    note: 'only the files that call no model; the paid suite runs in CI',
  });
}

/** Runs vitest in the conformance package directly, so a `-t` pattern reaches it as written, and reads its JSON report. */
async function conformance(args: readonly string[]): Promise<{ outcomes: TestOutcome[]; problems: string[]; runner: string[] }> {
  const cwd = join(ROOT, 'packages', 'conformance');
  const scratch = mkdtempSync(join(tmpdir(), 'local-check-'));
  try {
    const report = join(scratch, 'report.json');
    const ran = await run('node', [join(cwd, 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...args, '--reporter=default', '--reporter=json', `--outputFile.json=${report}`], cwd);
    if (!existsSync(report)) throw new Error(`local-check: the conformance run wrote no report (exit ${String(ran.status)})`);
    const outcomes = outcomesOf(JSON.parse(readFileSync(report, 'utf8')));
    return { outcomes, problems: problemLines(ran.output), runner: runnerProblems(ran.status, ran.output, outcomes) };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Every local entry id, as the registry's entry files list them. */
async function registryIds(): Promise<string[]> {
  const cwd = join(ROOT, 'packages', 'conformance');
  const scratch = mkdtempSync(join(tmpdir(), 'local-check-'));
  try {
    const list = join(scratch, 'list.json');
    const ran = await run('node', [join(cwd, 'node_modules', 'vitest', 'vitest.mjs'), 'list', '--config', ENTRIES_CONFIG, `--json=${list}`], cwd, true);
    if (ran.status !== 0 || !existsSync(list)) throw new Error(`local-check: listing the registry's entries exited ${String(ran.status)}\n${ran.output}`);
    return listedIds(JSON.parse(readFileSync(list, 'utf8')));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Every TypeScript file under the conformance package's `src`, at any depth, with what each reaches. */
function conformanceSources(): Record<string, RegistrySource> {
  const src = join(ROOT, CONFORMANCE_DIR, 'src');
  const files: Record<string, string> = {};
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name), `${prefix}${entry.name}/`);
      else if (entry.name.endsWith('.ts')) files[`${prefix}${entry.name}`] = readFileSync(join(dir, entry.name), 'utf8');
    }
  };
  walk(src, '');
  return withReach(files);
}

function describeVerdict(verdict: Verdict): string | undefined {
  if (verdict.failed.length > 0) return `${String(verdict.failed.length)} failure(s):\n${verdict.failed.map((f) => `      ${f}`).join('\n')}`;
  if (verdict.notRunHere.length === 0) return undefined;
  return `NOT RUN HERE, and not passed: ${String(verdict.notRunHere.length)} entries that need CI's paid suites${verdict.aggregates.length === 0 ? '' : `, and ${String(verdict.aggregates.length)} aggregate test(s) failing for them alone`}.
      ${verdict.notRunHere.join(' ')}`;
}

async function git(args: readonly string[]): Promise<string[]> {
  const ran = await run('git', args, ROOT, true);
  if (ran.status !== 0) throw new Error(`local-check: git ${args.join(' ')} exited ${String(ran.status)}\n${ran.output}`);
  return ran.output.split(/\r?\n/u).filter((line) => line !== '');
}

/**
 * The paths a git command prints under `-z`, each as git holds it and ended
 * by a NUL (#426). Without `-z` git prints a path outside plain ASCII in
 * double quotes with octal escapes, which is the path of no file. Standard
 * output alone is read: a warning git writes beside the paths is not one.
 */
async function gitPaths(args: readonly string[], cwd: string): Promise<string[]> {
  const ran = await run('git', [...args, '-z'], cwd, true);
  if (ran.status !== 0) throw new Error(`local-check: git ${args.join(' ')} -z exited ${String(ran.status)}\n${ran.output}`);
  return nulPaths(ran.stdout);
}

/**
 * The paths in git's `-z` output, decoded whole. Output that is not UTF-8 is
 * refused: a name git holds as other bytes would decode to U+FFFD, the path
 * of no file, and be read as some other file or none (review of #426).
 */
export function nulPaths(bytes: Buffer): string[] {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error('local-check: git printed a changed path that is not UTF-8, so which file it names is not known');
  }
  return text.split('\0').filter((path) => path !== '');
}

/**
 * The paths a branch changed since `mergeBase`: what git tracks, and what it
 * neither tracks nor ignores, each once. `--no-renames`, because a file git
 * pairs as moved is printed under its new path alone, and the package it left
 * would read as unchanged. Each once, because a file taken out of the index
 * and kept on disk is printed by both calls.
 */
export async function changedPaths(mergeBase: string, cwd: string = ROOT): Promise<string[]> {
  return [...new Set([...(await gitPaths(['diff', '--no-renames', '--name-only', mergeBase], cwd)), ...(await gitPaths(['ls-files', '--others', '--exclude-standard'], cwd))])];
}

async function staticSteps(steps: Step[], tooling: boolean): Promise<boolean> {
  if (!(await step(steps, 'nothing under .plan/ is tracked', async () => ({ ok: (await git(['ls-files', '--', '.plan/'])).length === 0 })))) return false;
  if (!(await step(steps, 'typecheck', command(['typecheck'])))) return false;
  if (!(await step(steps, 'lint', command(['lint'])))) return false;
  if (!tooling) return true;
  if (!(await step(steps, 'typecheck tooling', command(['typecheck:tooling'])))) return false;
  return step(steps, 'test tooling', command(['test:tooling']));
}

async function preflight(base: string, ids: readonly string[], reached: boolean, steps: Step[]): Promise<void> {
  const mergeBase = (await git(['merge-base', 'HEAD', base]))[0];
  if (mergeBase === undefined) throw new Error(`local-check: no merge base with ${base}`);
  const paths = await changedPaths(mergeBase);
  const workspace = workspacePackages();
  const changed = changedPackages(paths, workspace);
  const touched = changed.filter((pkg) => pkg.tested);
  const gate = changed.some((pkg) => pkg.name === CONFORMANCE);
  if (!(await staticSteps(steps, paths.some((p) => p.startsWith('scripts/'))))) return;
  for (const pkg of touched) {
    if (pkg.name === CONFORMANCE) continue;
    if (!(await step(steps, `tests: ${pkg.name}`, packageTests(pkg)))) return;
  }
  // The entries the change can affect, so it is checked against them without naming them (#289, #364).
  // Run: those whose own file names a changed package, and those that reach a changed file of the registry's own.
  // Counted, and run only when asked: those that reach a changed package through another file or another package.
  const affected: string[] = [];
  const named = changed.filter((pkg) => pkg.name !== CONFORMANCE).map((pkg) => pkg.name);
  const reachOf = Object.fromEntries(named.map((pkg) => [pkg, dependents([pkg], workspace).filter((name) => name !== CONFORMANCE)]));
  const own = paths.map((p) => p.replaceAll('\\', '/')).filter((p) => p.startsWith(`${CONFORMANCE_DIR}/`)).map((p) => p.slice(CONFORMANCE_DIR.length + 1));
  // The changed files no package holds: no entry is chosen for one, and the step's note says so (#426).
  const outside = outsidePackages(paths, workspace);
  const what = choosingFor({ named, gate, own: own.length, outside });
  if (what !== null) {
    const chosen = await step(steps, `registry entries a change to ${what} can affect`, async () => {
      const decided = chooseEntries({ listed: await registryIds(), sources: conformanceSources(), named, reachOf, own, ids, reached, outside });
      affected.push(...decided.affected);
      return { ok: decided.ok, note: decided.note };
    });
    if (!chosen) return;
  }
  const wanted = runIds(affected, ids);
  const label = wanted.length > 6 ? `${wanted.slice(0, 6).join(', ')} and ${String(wanted.length - 6)} more` : wanted.join(', ');
  await step(steps, `registry: ${label}`, async () => {
    // The named entries run, then the registry reads the report that run wrote: a
    // local entry passes in both, and an external one appears only in the second.
    const entries = await conformance([...ENTRIES_RUN, '-t', idPattern(wanted)]);
    const registry = await conformance([...REGISTRY_RUN, '-t', idPattern(wanted)]);
    const ran = { outcomes: [...entries.outcomes, ...registry.outcomes], runner: [...entries.runner, ...registry.runner] };
    // Only the named entries are judged: the registry's problem list covers packages this run did not test.
    const verdict = classify(ran.outcomes, []);
    verdict.failed.push(...ran.runner);
    const absent = unproven(wanted, registry.outcomes).filter((id) => !verdict.notRunHere.includes(id));
    if (absent.length > 0) return { ok: false, note: `no passed test carried: ${absent.join(', ')}` };
    return { ok: verdict.failed.length === 0, note: describeVerdict(verdict) };
  });
}

async function full(steps: Step[]): Promise<void> {
  if (!(await staticSteps(steps, true))) return;
  // No early return from here on: one failing package must not keep another from running.
  for (const pkg of testedPackages()) {
    if (pkg.name !== CONFORMANCE) await step(steps, `tests: ${pkg.name}`, packageTests(pkg));
  }
  // Last, as in CI: its registry reads the reports the runs above wrote (D-R6-08).
  await step(steps, `tests: ${CONFORMANCE}`, async () => {
    // The entry files first: the evaluation in the third run reads the shard report they write (R78).
    const entries = await conformance(ENTRIES_RUN);
    const rest = await conformance([]);
    // And last, the evaluation, under the configuration that loads no application code (R81).
    const registry = await conformance(REGISTRY_RUN);
    const outcomes = [...entries.outcomes, ...rest.outcomes, ...registry.outcomes];
    const verdict = classify(outcomes, [...rest.problems, ...registry.problems]);
    verdict.failed.push(...entries.runner, ...rest.runner, ...registry.runner, ...unexecuted(entries.outcomes), ...unexecuted(rest.outcomes), ...unexecuted(registry.outcomes));
    return { ok: verdict.failed.length === 0, note: describeVerdict(verdict) };
  });
}

function summary(mode: string, steps: readonly Step[]): boolean {
  const ok = steps.length > 0 && steps.every((s) => s.ok);
  process.stdout.write(`\n=== local-check ${mode}: ${ok ? 'nothing failed here' : 'FAILED'} ===\n`);
  for (const s of steps) {
    process.stdout.write(`  ${s.ok ? 'ok  ' : 'FAIL'} ${s.name} (${String(s.seconds)}s)\n`);
    if (s.note !== undefined) process.stdout.write(`      ${s.note}\n`);
  }
  if (ok && mode === 'preflight') process.stdout.write('\nThis is not the acceptance run: `node scripts/local-check.ts full` is.\n');
  return ok;
}

const USAGE = 'usage: node scripts/local-check.ts preflight [--base <ref>] [--reached] [<registry id> ...]\n       node scripts/local-check.ts full\n';

async function main(argv: readonly string[]): Promise<number> {
  const [mode, ...rest] = argv;
  const steps: Step[] = [];
  if (mode === 'full' && rest.length === 0) {
    await full(steps);
  } else if (mode === 'preflight') {
    let base = 'origin/v2';
    const ids: string[] = [];
    let reached = false;
    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i] ?? '';
      if (arg === '--base') {
        const next = rest[i + 1];
        if (next === undefined || next.startsWith('-')) { process.stderr.write(USAGE); return 2; }
        base = next;
        i += 1;
      } else if (arg === '--reached') reached = true;
      else if (isRegistryId(arg)) ids.push(arg);
      else { process.stderr.write(`local-check: ${JSON.stringify(arg)} is not a registry id\n${USAGE}`); return 2; }
    }
    await preflight(base, ids, reached, steps);
  } else {
    process.stderr.write(USAGE);
    return 2;
  }
  return summary(mode, steps) ? 0 : 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (error: unknown) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
