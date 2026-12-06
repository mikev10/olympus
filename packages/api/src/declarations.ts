/**
 * What a test drafter declares of each test file it wrote, and the
 * acceptance manifest the runtime builds from it (R60, A-R60-01).
 *
 * A manifest is mostly facts: a check's id, its kind, that it is required,
 * its timeout, the tests it names, a property check's seed and case count.
 * A model that writes them gets them wrong, and three paid drafts failed on
 * manifest shape alone (#195). What is left takes judgment and stays the
 * drafter's: what a test does on the base, the authorization rule it
 * denies, whether it reproduces the defect, whether it is a property test,
 * and how a behavioral test runs the product.
 *
 * The built manifest is a file of the draft: the draft's hash covers it, the
 * critic reads it, and the lock writes it, exactly as it did one a drafter
 * wrote (I3). The declarations are read and not kept as a file: every field
 * of them is in the manifest, and a kept file would be locked as a test.
 */
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import type { DraftedChecksGrant } from '@olympus-ai/core';
import { DRAFT_DIR } from './spec-parts.js';
import { DECLARED_FAILURE_EXIT, type RequestProblem } from './validate.js';

/** Where a test drafter writes its declarations. */
export function declarationsDraftPath(runId: string): string {
  return `${DRAFT_DIR}/${runId}/declarations.json`;
}

/** One drafted test file, and the judgments its drafter made of it. */
export interface TestDeclaration {
  /** Tree-relative: a test file of the draft. */
  readonly path: string;
  readonly onBase: 'fails' | 'passes';
  readonly deniesRule?: string;
  readonly reproduces?: true;
  /** The file registers properties, so its check is a property check. */
  readonly property?: true;
  /** How the product is run: with one, the check is behavioral, and the vector names `path`. */
  readonly command?: readonly [string, ...string[]];
}

const KEYS = ['path', 'onBase', 'deniesRule', 'reproduces', 'property', 'command'];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isArgv(value: unknown): value is readonly [string, ...string[]] {
  return Array.isArray(value) && value.length > 0 && value.every(isText);
}

/**
 * The programs a drafted command may name, as the image's PATH finds them:
 * never a path, which would be a file of the tree. A closed list, because
 * each of these runs its first operand as a script file and hands the rest
 * to it as arguments. A program outside it may read an operand as something
 * else: `awk` and `sed` take their first as program text, so a file that
 * merely exists under that name would be code no lock holds (codex-1).
 */
const PROGRAM = /^(?:node|python|python3(?:\.\d+)?|sh|bash)$/u;

/**
 * Whether a drafted command is one of the programs above, then `test`, the
 * declared test's own path, then only files, each a path from the root in
 * its normal form (R44a, #67). The program runs the test file, which the
 * lock holds; it never runs another file with the test named after it. A
 * flag, inline code, or a shell string can run something other than the
 * files named, and a token of one can name a path nobody wrote yet, which
 * the builder could then write and be judged by (I3). Which files the later
 * operands may be is decided where the trees are known (`commandOperands`).
 */
export function isDraftedCommand(command: readonly [string, ...string[]], test: string): boolean {
  const [program, ...operands] = command;
  return PROGRAM.test(program) && operands[0] === test && operands.every((operand) => (
    !operand.startsWith('-') && !operand.startsWith('/') && !operand.includes('\\') && !/\s/u.test(operand)
    && posix.normalize(operand) === operand && operand !== '.' && operand !== '..' && !operand.startsWith('../')
  ));
}

/** The files a drafted command names: every element after the program. */
export function commandOperands(command: readonly [string, ...string[]]): string[] {
  return command.slice(1);
}

/** The declarations a drafter wrote, held to their shape and nothing else; anything wrong is a problem, by path. */
export function parseDeclarations(value: unknown, at: string): { ok: true; declarations: TestDeclaration[] } | { ok: false; problems: RequestProblem[] } {
  const problems: RequestProblem[] = [];
  const report = (path: string, message: string): void => {
    problems.push({ path, code: 'not-a-declaration', message });
  };
  const shape = 'the declarations are { "tests": [{ "path", "onBase", … }] }: one entry per test file written';
  if (!isRecord(value) || !Array.isArray(value.tests) || value.tests.length === 0) {
    report(at, shape);
    return { ok: false, problems };
  }
  for (const key of Object.keys(value)) if (key !== 'tests') report(`${at}.${key}`, `'${key}' is not a field of the declarations; ${shape}`);
  const declarations: TestDeclaration[] = [];
  const seen = new Set<string>();
  (value.tests as unknown[]).forEach((entry, i) => {
    const one = `${at}.tests[${String(i)}]`;
    if (!isRecord(entry)) {
      report(one, 'a declaration is an object with path and onBase');
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!KEYS.includes(key)) report(`${one}.${key}`, `'${key}' is not a field of a declaration; the runtime writes a check's id, kind, required, timeoutMs, tests, seed and numRuns`);
    }
    const { path, onBase, deniesRule, reproduces, property, command } = entry;
    if (!isText(path)) report(`${one}.path`, 'path is the test file this entry declares, from the root of the working directory');
    else if (seen.has(posix.normalize(path))) report(`${one}.path`, `'${path}' is declared twice; a test file has one entry`);
    if (onBase !== 'fails' && onBase !== 'passes') report(`${one}.onBase`, "onBase is 'fails' or 'passes': what the test does before the change is built");
    if (deniesRule !== undefined && !isText(deniesRule)) report(`${one}.deniesRule`, 'deniesRule is the id of the authorization rule the test shows refusing, as the security part names it');
    if (reproduces !== undefined && reproduces !== true) report(`${one}.reproduces`, 'reproduces is true or absent');
    if (property !== undefined && property !== true) report(`${one}.property`, 'property is true or absent');
    if (command !== undefined && !isArgv(command)) report(`${one}.command`, 'command is an argument vector: a non-empty list of non-empty strings');
    if (command !== undefined && property === true) report(`${one}.command`, 'a property test is run by the test framework and takes no command');
    if (isArgv(command) && !(isText(path) && isDraftedCommand(command, posix.normalize(path)))) {
      report(`${one}.command`, "command is node, python, python3, sh or bash, then the test's own path as you wrote it with no './', then only files: no other program, no flag, no inline code and no shell string");
    }
    if (!isText(path) || (onBase !== 'fails' && onBase !== 'passes')) return;
    const normal = posix.normalize(path);
    seen.add(normal);
    declarations.push({
      path: normal,
      onBase,
      ...(isText(deniesRule) ? { deniesRule } : {}),
      ...(reproduces === true ? { reproduces: true as const } : {}),
      ...(property === true ? { property: true as const } : {}),
      ...(isArgv(command) ? { command } : {}),
    });
  });
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, declarations };
}

/** A test's path under the test directory, without its file name's extensions: `checks/hello.check.cjs` is `hello`. */
function stemOf(path: string, testDirectory: string): string {
  const relative = path.startsWith(`${testDirectory}/`) ? path.slice(testDirectory.length + 1) : path;
  const slash = relative.lastIndexOf('/');
  const name = relative.slice(slash + 1);
  const dot = name.indexOf('.', 1);
  return `${relative.slice(0, slash + 1)}${dot === -1 ? name : name.slice(0, dot)}`;
}

/**
 * Each declared test's check id, in order: `drafted-` and the test's stem
 * where every stem is its own, or `drafted-` and the whole path where two
 * tests share one. Paths are distinct, so the ids are.
 */
export function draftedCheckIds(paths: readonly string[], testDirectory: string): string[] {
  const stems = paths.map((path) => stemOf(path, testDirectory));
  return new Set(stems).size === stems.length ? stems.map((stem) => `drafted-${stem}`) : paths.map((path) => `drafted-${path}`);
}

/** A property check's seed: the first four bytes of its test file's SHA-256, as a signed 32-bit integer, so the same file is always run on the same seed (I2). */
export function seedOf(bytes: Uint8Array): number {
  return createHash('sha256').update(bytes).digest().readInt32BE(0);
}

/**
 * The manifest for `declarations`, as the JSON the draft records: one
 * required check per test, of the kind its declaration makes it, with the
 * timeout and case count policy sets. `bytesOf` gives a declared test's
 * bytes, or undefined for a path the draft does not hold, which its caller
 * reports; such a check is built with seed 0 so the rest can still be read.
 */
export function buildManifest(
  declarations: readonly TestDeclaration[], testDirectory: string, grant: DraftedChecksGrant, bytesOf: (path: string) => Uint8Array | undefined,
): { checks: Array<Record<string, unknown>> } {
  const ids = draftedCheckIds(declarations.map((d) => d.path), testDirectory);
  const checks = declarations.map((d, i): Record<string, unknown> => {
    const common = { id: ids[i], onBase: d.onBase, required: true, timeoutMs: grant.timeoutMs };
    const judged = { ...(d.deniesRule === undefined ? {} : { deniesRule: d.deniesRule }), ...(d.reproduces === undefined ? {} : { reproduces: true }) };
    // The runtime writes the failure code, so a drafted behavioral check is never judged on a bare non-zero exit (R44a).
    if (d.command !== undefined) return { ...common, kind: 'behavioral', command: [...d.command], failsWith: DECLARED_FAILURE_EXIT, ...judged };
    if (d.property === true) {
      const bytes = bytesOf(d.path);
      return { ...common, kind: 'property', tests: [d.path], seed: bytes === undefined ? 0 : seedOf(bytes), numRuns: grant.propertyRuns, ...judged };
    }
    return { ...common, kind: 'acceptance', tests: [d.path], ...judged };
  });
  return { checks };
}

/** The bytes a built manifest is recorded as. */
export function manifestBytes(manifest: { checks: ReadonlyArray<Record<string, unknown>> }): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
}
