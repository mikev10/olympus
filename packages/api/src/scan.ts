/**
 * One security check's run over one tree (R17), apart from the line so the
 * conformance suite can run it over a real daemon with the real scanners.
 * The line runs every security check through it, at the base and at
 * `verify`, and records the egress it returns.
 */
import { constants } from 'node:fs';
import { chmod, cp, lstat, mkdir, open, readdir, readFile, readlink, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import { namesSourceInterpreter, SCAN_SET_ASIDE_DIR, SOURCE_EXTENSIONS, type ReportedMatch, type ScannedSecret, type SecurityScanner } from '@olympus-ai/adapters';
import type { CheckResult, Finding, SecurityCheckSpec } from '@olympus-ai/integrity';
import type { EgressLog, ExecResult, SandboxHandle, SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import { placesOf, scannedBytes, type Place, type Scanned } from './positions.js';
import { redact } from './redaction.js';
import { renderFindings } from './security.js';

/** Where a security check's rules are mounted in its sandbox, beside the tree at `/workspace` and outside it. */
export const SCAN_CONFIG = '/scanner-rules';

export interface ScanOptions {
  readonly sandbox: SandboxProvider;
  /** The tree the check judges. It is copied, never mounted. */
  readonly tree: string;
  /** A directory the runtime owns and nothing else uses: the copy, the rules and the proof are written under it, and it is removed when the scan ends. */
  readonly scratch: { readonly dir: string; readonly tree: string; readonly config: string };
  readonly check: SecurityCheckSpec;
  readonly scanner: SecurityScanner;
  /** The host profile's limits, or `null` on a graph with no profile: a sandbox that runs no image, which applies none. */
  readonly limits: Readonly<Omit<SandboxSpec['limits'], 'wallClockMs'>> | null;
  readonly user: SandboxSpec['user'];
  /**
   * The dependency trees the runtime's install put in `tree`, as `/`-separated
   * paths relative to it: left out of the copy, and nothing else is. A name is
   * not provenance, so a file or directory the install did not make is
   * scanned whatever it is called (R36b review, codex-1 and gemini-1).
   */
  readonly installed: readonly string[];
}

/**
 * `at: 'exec'` is a scan one of whose sandboxes existed and that produced
 * nothing to judge: it could not be run, or it ran to a report that shows it
 * could find nothing (R80). Either way it names why, and carries the egress
 * of every sandbox the scan had.
 */
export type ScanOutcome =
  | { readonly ok: true; readonly result: CheckResult; readonly egress: EgressLog }
  | { readonly ok: false; readonly at: 'provision'; readonly reason: string }
  | { readonly ok: false; readonly at: 'exec'; readonly reason: string; readonly egress: EgressLog };

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'unknown error';
}

/** An error's code where the file system gave one, which names no path of the host's, or else its message. */
function codeOf(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') return error.code;
  return describe(error);
}

/**
 * A change to the copy that the file system refused (R95, #376): the path
 * in the copy, from its root, and why. A scan returns it as a refusal and
 * never throws it: a copy that could not be changed was not scanned as it
 * must be (I5).
 */
class CopyRefused extends Error {
  readonly reason: string;
  constructor(tree: string, path: string, error: unknown) {
    const name = relative(tree, path).split(sep).join('/');
    const reason = `its copy of the tree could not be changed at ${name === '' ? '.' : name}: ${codeOf(error)}`;
    super(reason);
    this.reason = reason;
  }
}

/**
 * Why the copy of `tree` could not be made (R95 review, codex-1): the path
 * the file system refused, from the tree's root, where it named one inside
 * the tree, and its code. A file or directory the runtime cannot read stops
 * the copy, and the scan cannot show what it holds (I5).
 */
function notCopied(tree: string, error: unknown): string {
  const path = typeof error === 'object' && error !== null && 'path' in error && typeof error.path === 'string' ? relative(tree, error.path) : undefined;
  const inside = path !== undefined && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
  const name = inside ? path.split(sep).join('/') : undefined;
  return `its copy of the tree could not be made${name === undefined ? '' : ` at ${name === '' ? '.' : name}`}: ${codeOf(error)}`;
}

/** Makes one change to the copy at `tree`, at `path`, or throws `CopyRefused` naming it. */
async function changing<T>(tree: string, path: string, change: () => Promise<T>): Promise<T> {
  try {
    return await change();
  } catch (error) {
    throw new CopyRefused(tree, path, error);
  }
}

/** The owner's read, write and search bits, which a rename, a write and an unlink in a directory need. */
const OWNED = 0o700;

/**
 * Gives the owner read, write and search on every directory under `root`,
 * itself included, never following a link (R95, D-R95-02). `fs.cp` gives
 * a directory of the copy the mode of the tree's own, so a directory the
 * tree holds read-only is read-only in the copy, and the runtime could not
 * set aside, move, or write anything in it, nor remove it after. A file's
 * mode is left: a rename or an unlink is governed by its directory's. The
 * scanner reads the copy through a read-only mount, so the bit changes
 * nothing it sees. With `strict`, a directory whose mode cannot be set is
 * `CopyRefused`; without it, it is passed over, for a removal to report.
 */
async function ownDirectories(root: string, strict: boolean): Promise<void> {
  const visit = async (dir: string): Promise<void> => {
    const { mode } = await lstat(dir);
    if ((mode & OWNED) !== OWNED) {
      try {
        await changing(root, dir, () => chmod(dir, (mode & 0o7777) | OWNED));
      } catch (error) {
        if (strict) throw error;
        return;
      }
    }
    for (const entry of await readdir(dir, { withFileTypes: true })) if (entry.isDirectory()) await visit(join(dir, entry.name));
  };
  await visit(root);
}

/**
 * Removes a scan's scratch directory whatever the modes inside it (R95): a
 * removal refused is tried again once every directory under it is the
 * runtime's to change. One still refused is thrown, naming the directory: a
 * removal that fails is not silent, and the scan has no outcome to return
 * in its place.
 */
async function removeScratch(dir: string): Promise<void> {
  try {
    await rm(dir, { recursive: true, force: true });
    return;
  } catch {
    // A directory under it the runtime cannot change, such as one an earlier scan copied read-only: made the runtime's below.
  }
  try {
    await ownDirectories(dir, false);
    await rm(dir, { recursive: true, force: true });
  } catch (error) {
    throw new Error(`scan: the scratch directory ${dir} could not be removed: ${codeOf(error)}`, { cause: error });
  }
}

/** What an entry the scanner would read as its own configuration is renamed to in the copy. */
export const SET_ASIDE_SUFFIX = '.scan-set-aside';

/**
 * Renames every entry under `root` whose base name is one of `names`, at any
 * depth, to that name with `SET_ASIDE_SUFFIX`, so the scanner never reads it
 * as configuration and still scans its bytes (codex-1). A link is renamed,
 * never followed. Returns the first entry whose new name the tree already
 * holds, which the caller refuses: there is no safe name to guess (I5).
 */
async function setAsideNamed(root: string, names: readonly string[]): Promise<string | undefined> {
  if (names.length === 0) return undefined;
  // By lower case: on a host whose filesystem folds case, a scanner in a container reads `.GITLEAKSIGNORE` as its own (gemini-5).
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const visit = async (dir: string): Promise<string | undefined> => {
    const entries = await readdir(dir, { withFileTypes: true });
    const present = new Set(entries.map((e) => e.name.toLowerCase()));
    for (const entry of entries) {
      let path = join(dir, entry.name);
      if (wanted.has(entry.name.toLowerCase())) {
        if (present.has(`${entry.name}${SET_ASIDE_SUFFIX}`.toLowerCase())) return path;
        const from = path;
        await changing(root, from, () => rename(from, `${from}${SET_ASIDE_SUFFIX}`));
        path = `${path}${SET_ASIDE_SUFFIX}`;
      }
      if (entry.isDirectory()) {
        const clash = await visit(path);
        if (clash !== undefined) return clash;
      }
    }
    return undefined;
  };
  return visit(root);
}

/**
 * A copy of `tree` without the dependency trees the runtime's install put
 * there (D-R36b-10). The install first removes every tree of those names the
 * base or a task left, at any depth, then puts its own in (`installInto`), and
 * a task's writes to one are escalated and never carried into the tree the
 * checks judge (D-R15-05); so what `installed` names is the install's, never
 * the change's. Scanning it scanned tens of thousands of files no change wrote,
 * past the check's wall clock. Only the paths named are left out: a file or
 * directory the install did not make is copied whatever it is called. A link
 * is copied as a link.
 */
async function copyScanned(source: string, target: string, installed: readonly string[]): Promise<void> {
  const skip = new Set(installed);
  await rm(target, { recursive: true, force: true });
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  await cp(source, target, {
    recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true,
    filter: (path) => path === source || !skip.has(relative(source, path).split(sep).join('/')),
  });
}

/** One entry under a tree: its `/`-separated path from the root, and whether it is a link. */
interface Entry {
  readonly path: string;
  readonly link: boolean;
}

/** Every regular file and link under `root`, sorted by path. A link is listed and never followed. */
async function entriesOf(root: string): Promise<Entry[]> {
  const found: Entry[] = [];
  const visit = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile() || entry.isSymbolicLink()) found.push({ path: relative(root, path).split(sep).join('/'), link: entry.isSymbolicLink() });
    }
  };
  await visit(root);
  return found.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The first line of the file at `path`, or of as much of it as the first 256 bytes hold. */
async function firstLine(path: string): Promise<string> {
  const file = await open(path, 'r');
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(256), 0, 256, 0);
    return buffer.subarray(0, bytesRead).toString('latin1').split(/\r?\n/)[0] ?? '';
  } finally {
    await file.close();
  }
}

/**
 * The source under `root`, as sorted `/`-separated paths: every file and
 * link whose extension is one the runtime knows, whatever its case, and
 * every other file whose first line names an interpreter of one, with no
 * extension or with one the runtime does not know (R85, D-R85-05, D-R85-17). No manifest is read: a `.py` script in a repository with
 * only a `package.json` is source, and so is `bin/cli` with `#!/usr/bin/env
 * node`. A file named `UP.TS` is source as `up.ts` is (R83). A link named as
 * source is source: the copy holds it as a link, a runtime can load it by
 * that name, and a scanner that follows no link never lists it, so a tree
 * that holds one is refused (R83 review, gemini-4).
 */
async function sourceIn(root: string): Promise<string[]> {
  const known = new Set(SOURCE_EXTENSIONS);
  const source: string[] = [];
  for (const entry of await entriesOf(root)) {
    const extension = extname(entry.path).toLowerCase();
    if (known.has(extension)) source.push(entry.path);
    else if (!entry.link && namesSourceInterpreter(await firstLine(join(root, ...entry.path.split('/'))))) source.push(entry.path);
  }
  return source;
}

type Proof = NonNullable<SecurityScanner['proof']>;

/** The entry at the root of `tree` that one of `paths` would be written at or under, by lower case, or undefined where the tree holds none. */
async function rootClash(tree: string, paths: readonly string[]): Promise<string | undefined> {
  const held = new Set((await readdir(tree)).map((name) => name.toLowerCase()));
  return [...new Set(paths.map((path) => path.split('/')[0] ?? path))].find((name) => held.has(name.toLowerCase()));
}

/**
 * A tree of the runtime's own at `root`: at each of `seeds`, `text`; at each
 * path of `copies`, the bytes of the file it names, then a newline and
 * `text` twice (R94, D-R94-02). A scanner that stops reading the file
 * anywhere in its bytes stops before the secret, and of two copies a read
 * boundary can split only one. Each file is the runtime's own, written
 * whatever the mode of the file it copies.
 *
 * Returns the first line of each file at which the secret is the proof's: a
 * file's own bytes can hold the secret too, and are not the proof (R94).
 */
async function layProof(root: string, seeds: readonly string[], copies: ReadonlyArray<readonly [string, string]>, text: string): Promise<Map<string, number>> {
  await rm(root, { recursive: true, force: true });
  await mkdir(root, { recursive: true });
  const place = async (file: string): Promise<string> => {
    const path = join(root, ...file.split('/'));
    await mkdir(dirname(path), { recursive: true });
    return path;
  };
  const tails = new Map<string, number>();
  for (const file of seeds) {
    await writeFile(await place(file), text, { flag: 'wx' });
    tails.set(file, 1);
  }
  for (const [file, from] of copies) {
    const source = await open(from, 'r');
    const copy = await open(await place(file), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
    try {
      const buffer = Buffer.alloc(64 * 1024);
      let newlines = 0;
      for (;;) {
        const { bytesRead } = await source.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) break;
        const bytes = buffer.subarray(0, bytesRead);
        newlines += bytes.reduce((count, byte) => count + (byte === 0x0a ? 1 : 0), 0);
        await copy.write(bytes);
      }
      await copy.write(`\n${text}${text}`);
      // The file's own bytes end on line newlines + 1, which the newline before the proof closes.
      tails.set(file, newlines + 2);
    } finally {
      await Promise.all([source.close(), copy.close()]);
    }
  }
  return tails;
}

/**
 * Where a file the copy holds under a name of the runtime's came from: its
 * own path, the lines to add to a finding's line in it, whether it is a
 * window of the file, whose first line is the runtime's newline, and whether
 * it is a piece of the file's second reading, which is laid as a window is
 * (R112). `cut` is, for a window or a piece, the name in the copy of the file
 * it was cut from and the offset there of its first byte past the newline
 * (R119); null for a file read from its first byte.
 */
interface Placed {
  readonly path: string;
  readonly lines: number;
  readonly window: boolean;
  readonly second: boolean;
  readonly cut: { readonly from: string; readonly start: number } | null;
}

/** A file the copy holds as the tree's own, read from its first byte. */
const readWhole = (path: string): Placed => ({ path, lines: 0, window: false, second: false, cut: null });

/** A window or a piece of a file: its name in the copy, the newlines of the file before it, and the file's offset of its first byte. */
interface Cut {
  readonly name: string;
  readonly newlines: number;
  readonly start: number;
}

/** `index` as the six digits a name the runtime gives in `SCAN_SET_ASIDE_DIR` carries. */
const numbered = (index: number): string => String(index).padStart(6, '0');

/**
 * Cuts the file at `name` in the copy at `tree` into windows of `read`
 * bytes, each a newline and the next `read - 1` bytes of the file, named
 * after it and laid beside it (R94, D-R94-03). A window is one read of the
 * scanner, and its first byte is no type's. The file stays, so what the
 * scanner's own reads of it find is not lost at a window's edge. An empty
 * file is one window.
 */
async function windowsOf(tree: string, name: string, read: number): Promise<Cut[]> {
  const from = join(tree, ...name.split('/'));
  const windows: Cut[] = [];
  const file = await open(from, 'r');
  try {
    const buffer = Buffer.alloc(read - 1);
    let newlines = 0;
    for (;;) {
      let filled = 0;
      for (;;) {
        const { bytesRead } = await file.read(buffer, filled, buffer.length - filled, null);
        if (bytesRead === 0) break;
        filled += bytesRead;
        if (filled === buffer.length) break;
      }
      if (filled === 0 && windows.length > 0) break;
      const window = `${name}.${numbered(windows.length)}`;
      const bytes = buffer.subarray(0, filled);
      const to = join(tree, ...window.split('/'));
      await changing(tree, to, () => writeFile(to, Buffer.concat([Buffer.from('\n'), bytes]), { flag: 'wx' }));
      windows.push({ name: window, newlines, start: windows.length * buffer.length });
      newlines += bytes.reduce((count, byte) => count + (byte === 0x0a ? 1 : 0), 0);
      if (filled < buffer.length) break;
    }
  } finally {
    await file.close();
  }
  return windows;
}

/** How many newlines `bytes` holds. */
const newlinesIn = (bytes: Buffer): number => bytes.reduce((count, byte) => count + (byte === 0x0a ? 1 : 0), 0);

/**
 * The second reading of the file at `name` in the copy at `tree` (R112,
 * D-R112-02). The scanner matches each of its reads on its own, so a secret
 * across the end of one is whole in neither. For each boundary of the file's
 * first reading, every `step` bytes, a piece of one read is laid under
 * `SCAN_SET_ASIDE_DIR` at the name `next` gives: a newline, the
 * `(read - 1) / 2` bytes before the boundary, rounded down, and the bytes
 * after it to one read. A match of up to that many bytes and one that
 * crosses a boundary is whole in the piece across it. A file of one read or
 * less has no boundary and no piece.
 */
async function piecesOf(tree: string, name: string, step: number, read: number, next: () => string): Promise<Cut[]> {
  const file = await open(join(tree, ...name.split('/')), 'r');
  try {
    const { size } = await file.stat();
    const bytesAt = async (position: number, length: number): Promise<Buffer> => {
      const buffer = Buffer.alloc(length);
      let filled = 0;
      while (filled < length) {
        const { bytesRead } = await file.read(buffer, filled, length - filled, position + filled);
        if (bytesRead === 0) break;
        filled += bytesRead;
      }
      return buffer.subarray(0, filled);
    };
    const before = Math.floor((read - 1) / 2);
    const pieces: Cut[] = [];
    let newlines = 0;
    let counted = 0;
    for (let boundary = step; boundary < size; boundary += step) {
      const start = boundary - before;
      // Pieces follow one another, so the newlines before each are counted once.
      while (counted < start) {
        const bytes = await bytesAt(counted, Math.min(64 * 1024, start - counted));
        if (bytes.length === 0) break;
        newlines += newlinesIn(bytes);
        counted += bytes.length;
      }
      const piece = next();
      const to = join(tree, ...piece.split('/'));
      const bytes = await bytesAt(start, Math.min(size, start + read - 1) - start);
      await changing(tree, dirname(to), () => mkdir(dirname(to), { recursive: true }));
      await changing(tree, to, () => writeFile(to, Buffer.concat([Buffer.from('\n'), bytes]), { flag: 'wx' }));
      pieces.push({ name: piece, newlines, start });
    }
    return pieces;
  } finally {
    await file.close();
  }
}

/** A scanner as a refusal names it: its kind, and its image's name without the digest. */
function named(scanner: SecurityScanner): string {
  return `the ${scanner.kind} scanner ${scanner.image.split('@')[0] ?? scanner.image}`;
}

/**
 * Why a report over the runtime's proof shows its scanner could find nothing
 * at one of the files the runtime always seeds, or undefined where it found
 * the secret at each (R80, R83, I5): at the root, no rule finds what the
 * default rules report; under the seeded directory, none in a subdirectory
 * or in a file of that extension. Another finding at a seeded file proves
 * nothing (codex-3).
 *
 * A seeded file is described and not named: the reason is stored, and no
 * seeded path is in anything stored (R80).
 */
export function unableToFind(scanner: SecurityScanner, findings: readonly Finding[]): string | undefined {
  const { proof } = scanner;
  if (proof === null) return undefined;
  const unreported = proof.files.find((file) => !findings.some((f) => f.location.path === file && f.fingerprint === proof.fingerprint));
  if (unreported === undefined) return undefined;
  if (!unreported.includes('/')) {
    return `${named(scanner)} did not report the secret the runtime seeded in the copy it scanned; rules that cannot find it cannot show the tree holds none`;
  }
  return `${named(scanner)} did not report the secret the runtime seeded in a ${extname(unreported)} file under a directory of the copy it scanned; a path its rules allow hides such a file, and a scan that read part of the tree cannot show the rest holds none`;
}

/** The logs of every sandbox one scan had, as one. */
function joined(logs: readonly EgressLog[]): EgressLog {
  const proxied = logs.flatMap((log) => (log.kind === 'proxied' ? [log] : []));
  return proxied.length === 0 ? { kind: 'none' } : { kind: 'proxied', connections: proxied.flatMap((log) => log.connections) };
}

type Ran = { readonly ok: true; readonly exec: ExecResult; readonly startedAt: string } | { readonly ok: false; readonly reason: string };
type Refused = { readonly ok: false; readonly at: 'provision'; readonly reason: string } | { readonly ok: false; readonly at: 'exec'; readonly reason: string; readonly egress: EgressLog };

/**
 * The scanner's runs for one scan. Each is a sandbox of its own with one
 * tree at `/workspace` and one rule set beside it, in the image the check
 * pins, with no egress, run with the scanner declaration's arguments and
 * never the manifest's. A path allowlist matches a path from the root a
 * scanner is run in, and `exec` takes no working directory, so a second tree
 * is a second sandbox (D-R85-01). Every rule set is written under the same
 * name, since a scanner may name a rule by the file that holds it.
 */
class Runs {
  readonly #logs: EgressLog[] = [];
  #count = 0;
  constructor(private readonly options: Pick<ScanOptions, 'sandbox' | 'scratch' | 'check' | 'scanner' | 'limits' | 'user'>) {}

  async run(tree: string, rules: string): Promise<Ran> {
    const { sandbox, scratch, check, scanner, limits, user } = this.options;
    // Every run is given the runtime's own rules beside the ones pinned, the proof's included (R118).
    const given = scanner.ownRules === null ? rules : scanner.ownRules(rules);
    if (given === undefined) return { ok: false, reason: "its rules are not a rule set the runtime's own rules can be added to" };
    const config = join(scratch.config, String(this.#count));
    this.#count += 1;
    await mkdir(config, { recursive: true });
    await writeFile(join(config, scanner.configFile), given);
    const spec: SandboxSpec = {
      // The image is the check's pin, never the host's profile; a sandbox that runs no image ignores it.
      image: check.image,
      mounts: { workspace: { source: tree, target: '/workspace', mode: 'ro' }, others: [{ source: config, target: SCAN_CONFIG, mode: 'ro' }] },
      egress: { mode: 'deny-all', allow: [] },
      limits: limits === null ? { cpus: 0, memoryMb: 0, pids: 0, wallClockMs: check.timeoutMs } : { ...limits, wallClockMs: check.timeoutMs },
      user: { ...user },
    };
    let handle: SandboxHandle;
    try {
      handle = await sandbox.provision(spec);
    } catch (error) {
      return { ok: false, reason: `its sandbox could not be provisioned: ${describe(error)}` };
    }
    try {
      const startedAt = new Date().toISOString();
      // A scanner writes caches under its home; the container's own is not the runtime's to assume writable.
      const exec = await sandbox.exec(handle, [...scanner.invocation(`${SCAN_CONFIG}/${scanner.configFile}`)], { env: { HOME: '/tmp' } });
      return { ok: true, exec, startedAt };
    } catch (error) {
      return { ok: false, reason: describe(error) };
    } finally {
      // Read after the scan whatever it did, so the caller records it (D-P14-04).
      this.#logs.push((await sandbox.destroy(handle)).egress);
    }
  }

  get egress(): EgressLog {
    return joined(this.#logs);
  }

  /** A refusal: with the egress of the sandboxes there were, or before any was. */
  refuse(reason: string): Refused {
    return this.#logs.length === 0 ? { ok: false, at: 'provision', reason } : { ok: false, at: 'exec', reason, egress: this.egress };
  }
}

/** The findings a completed run reports, or null where it did not run to a whole report: never an empty list (I5). */
function reported(scanner: SecurityScanner, exec: ExecResult): Finding[] | null {
  return scanner.completed.includes(exec.exitCode) ? scanner.parse(exec.stdout) ?? null : null;
}

/** A secret scan's findings where each is in the tree's own files, or why the runtime could not say. */
type Located = { readonly findings: Finding[] } | { readonly refused: string };

/** A report of one match, and how many times the scanner gave it: the same text at the same line and column, in as many of its reads. */
interface Reported {
  readonly match: ReportedMatch;
  readonly own: Placed;
  readonly order: number;
  times: number;
}

/**
 * `findings`, which `stdout` reports over the copy at `tree`, each at the
 * path and line of the file it came from (`placed`) and at its place on that
 * line (R119, A-R119-01). A window's finding on its first line, the runtime's
 * newline, is on the file's first line in the window.
 *
 * A file is read three ways: by its own reads, in R94's windows, and in the
 * pieces of its second reading (R112). What the scanner matched is found in
 * the bytes it read and carried to its offset in the file, whichever reading
 * found it. Two findings of one secret that start at one offset of one file
 * are one, reported at the line the first of those readings gave; two that
 * start at different offsets are two, on one line or not (D-R119-03).
 *
 * A scan is refused where the bytes do not settle what a report is of, since
 * a guess either way makes a count the base comparison cannot use (I5,
 * D-R119-08): where the text is in none of the scanner's reads; where it is
 * in more of them at that column than the scanner reported, so one holds text
 * the rule did not match; and where a match holds the secret's text more than
 * once and another reading reports one of those, so the two may be one copy
 * or two.
 */
async function ownFindings(
  scanner: SecurityScanner, stdout: string, findings: readonly Finding[], tree: string, placed: ReadonlyMap<string, Placed>,
): Promise<Located> {
  if (scanner.matches === null) return { findings: [...findings] };
  const matches = scanner.matches(stdout) ?? [];
  // A file can be named after a secret it holds, and a window or a piece is mapped back to that name.
  const secrets = matches.map((m) => ({ rule: m.finding.rule, secret: m.secret, fingerprint: m.finding.fingerprint }));
  const key = (f: Finding): string => JSON.stringify([f.location.path, f.location.line, f.fingerprint]);
  const unfound = new Set(findings.map(key));
  const refused = (path: string, line: number, why: string): Located => ({
    refused: `${named(scanner)} reported a secret at line ${String(line)} of ${redact(path, secrets)} ${why}, so nothing shows where it is or whether another finding is the same one`,
  });
  const NOT_HELD = 'that the runtime could not find in the bytes it scanned';
  // By the file in the copy each match's bytes are the tree's in, so a file's bytes are held while its own matches are placed and no longer.
  const byFile = new Map<string, Map<string, Reported>>();
  for (const [order, match] of matches.entries()) {
    if (!unfound.has(key(match.finding))) continue;
    const own = placed.get(match.file) ?? readWhole(match.finding.location.path);
    const name = own.cut?.from ?? match.file;
    const held = byFile.get(name) ?? new Map<string, Reported>();
    byFile.set(name, held);
    const report = JSON.stringify([match.file, match.finding.location.line, match.fromRead, match.finding.fingerprint, match.text]);
    const before = held.get(report);
    if (before === undefined) held.set(report, { match, own, order, times: 1 });
    else before.times += 1;
  }
  const bytesOf = async (name: string): Promise<Scanned> => scannedBytes(await readFile(join(tree, ...name.split('/'))));
  const reading = (own: Placed): number => (own.second ? 2 : own.window ? 1 : 0);
  const located: Array<{ readonly finding: Finding; readonly order: number }> = [];
  for (const [name, held] of byFile) {
    const file = await bytesOf(name);
    const read = scanner.proof?.read ?? file.bytes.length + 1;
    /** What is already reported at each offset a secret of a fingerprint may start at. */
    const seen = new Map<string, { readonly place: Place; readonly text: string }>();
    for (const { match, own, order, times } of [...held.values()].sort((a, b) => reading(a.own) - reading(b.own) || a.order - b.order)) {
      const { finding } = match;
      const { cut } = own;
      // Past the runtime's newline, which a cut's first byte is.
      const inFile = (at: number): number => (cut === null ? at : cut.start + Math.max(at, 1) - 1);
      const places = placesOf(cut === null ? file : await bytesOf(match.file), read, finding.location.line, match);
      const line = own.lines + (own.window ? Math.max(finding.location.line, 2) : finding.location.line);
      const lineStart = file.lines[line - 1];
      if (places.length === 0 || lineStart === undefined) return refused(own.path, line, NOT_HELD);
      if (places.length !== times) return refused(own.path, line, 'whose text more of its reads hold there than it reported');
      unfound.delete(key(finding));
      for (const { match: from, secret } of places) {
        const place: Place = { match: inFile(from), secret: secret.map(inFile) };
        const at = (start: number): string => `${finding.fingerprint}@${String(start)}`;
        const others = place.secret.flatMap((start) => seen.get(at(start)) ?? []);
        const same = (other: { readonly place: Place; readonly text: string }): boolean =>
          (place.secret.length === 1 && other.place.secret.length === 1) || (other.place.match === place.match && other.text === match.text);
        if (!others.every(same)) return refused(own.path, line, 'in a match that holds its text more than once, one of which it reported by itself');
        const start = place.secret.at(-1);
        if (others.length > 0 || start === undefined) continue;
        for (const one of place.secret) seen.set(at(one), { place, text: match.text });
        located.push({ finding: { ...finding, location: { path: redact(own.path, secrets), line, column: start - lineStart + 1 } }, order });
      }
    }
  }
  // Each finding is one of the report's matches, so one left over is a finding whose place nothing gives.
  const [left] = findings.filter((f) => unfound.has(key(f)));
  if (left !== undefined) return refused(placed.get(left.location.path)?.path ?? left.location.path, left.location.line, NOT_HELD);
  return { findings: located.sort((a, b) => a.order - b.order).map(({ finding }) => finding) };
}

/** The paths at which `findings` hold the proof's own finding, at or past the line `tails` gives the runtime's secret in each. */
function provedAt(findings: readonly Finding[], proof: Proof, tails: ReadonlyMap<string, number>): Set<string> {
  return new Set(findings.filter((f) => f.fingerprint === proof.fingerprint && f.location.line >= (tails.get(f.location.path) ?? Infinity)).map((f) => f.location.path));
}

/**
 * Proves a secret scanner at every path the copy holds, before the copy is
 * scanned (R85, D-R85-03, D-R85-04). The proof is a tree of the runtime's
 * own: the secret at the path of every file in the copy, beside the files
 * R80 and R83 seed. It is scanned first under the scanner's default rules.
 * A path that does not report the secret there is one those rules' own
 * allowlist hides, such as `go.sum`, a lockfile, or anything under
 * `node_modules/`, and the file is moved in the copy to a numbered name
 * under `SCAN_SET_ASIDE_DIR`, so its bytes are scanned. The proof is then
 * laid for the copy as it stands and scanned under the pinned rules. A path
 * that does not report the secret now is one the rules hide, a set-aside
 * name included, and the scan is refused naming the file: a scan that read
 * part of the tree cannot show the rest holds no secret (I5).
 *
 * The proof at each path is the file's own bytes with the secret after
 * them, so a file the scanner stops reading for its bytes does not report
 * it (R94, D-R94-02). The scanner's type check does not read the rules, so
 * each such file is among those the default rules' proof moved aside; one
 * the pinned rules' proof does not reach is cut into windows the scanner
 * reads (`windowsOf`) and proved again, and a window still not read is
 * refused naming the file. A link's target text, which git stores as its
 * content and the scanner never reads, is written first as a file of the
 * runtime's naming, and proved and scanned as any file is.
 *
 * Once every file is read whole or in windows, each boundary between two
 * of those reads gets a piece of one read across it (`piecesOf`), proved in
 * a probe of its own, so a secret the scanner's reads split is whole in a
 * read it makes (R112). A piece not read is refused naming its file.
 *
 * Returns the refusal, or every file the runtime named, by the name each
 * now has, with where it came from.
 */
async function proveEveryPath(runs: Runs, options: Pick<ScanOptions, 'scratch' | 'scanner'>, proof: Proof, rules: string): Promise<{ readonly refused: string } | { readonly placed: ReadonlyMap<string, Placed> }> {
  const { scratch, scanner } = options;
  const at = (path: string): string => join(scratch.tree, ...path.split('/'));
  const probe = async (name: string, paths: readonly string[], under: string): Promise<{ readonly refused: string } | { readonly findings: Finding[]; readonly proved: Set<string> }> => {
    const root = join(scratch.dir, name);
    const tails = await layProof(root, proof.files, paths.map((path) => [path, at(path)] as const), proof.text);
    const ran = await runs.run(root, under);
    if (!ran.ok) return { refused: ran.reason };
    const findings = reported(scanner, ran.exec);
    return findings === null ? { refused: `${named(scanner)} wrote no whole report over the runtime's proof (exit ${String(ran.exec.exitCode)}), so nothing shows what it can find` } : { findings, proved: provedAt(findings, proof, tails) };
  };
  const placed = new Map<string, Placed>();
  // The copy holds a link as a link, which the scanner does not read; its target text is written beside it (R94).
  const links = (await entriesOf(scratch.tree)).filter((entry) => entry.link);
  for (const [index, link] of links.entries()) {
    const name = `${SCAN_SET_ASIDE_DIR}/link-${numbered(index)}`;
    await changing(scratch.tree, at(SCAN_SET_ASIDE_DIR), () => mkdir(at(SCAN_SET_ASIDE_DIR), { recursive: true }));
    const text = await readlink(at(link.path), { encoding: 'buffer' });
    await changing(scratch.tree, at(name), () => writeFile(at(name), text, { flag: 'wx' }));
    placed.set(name, readWhole(link.path));
  }
  let held = (await entriesOf(scratch.tree)).filter((entry) => !entry.link).map((entry) => entry.path);
  const first = scanner.defaultConfig ?? rules;
  let last = await probe('proof-default', held, first);
  if ('refused' in last) return last;
  const proved = last.proved;
  const hidden = held.filter((path) => !proved.has(path));
  const moved: string[] = [];
  for (const [index, path] of hidden.entries()) {
    const name = `${SCAN_SET_ASIDE_DIR}/${numbered(index)}`;
    await changing(scratch.tree, at(SCAN_SET_ASIDE_DIR), () => mkdir(at(SCAN_SET_ASIDE_DIR), { recursive: true }));
    await changing(scratch.tree, at(path), () => rename(at(path), at(name)));
    placed.set(name, placed.get(path) ?? readWhole(path));
    placed.delete(path);
    moved.push(name);
  }
  const windowed: string[] = [];
  if (hidden.length > 0 || rules !== first) {
    const gone = new Set(hidden);
    held = [...held.filter((path) => !gone.has(path)), ...moved];
    last = await probe('proof-pinned', held, rules);
    if ('refused' in last) return last;
    // A moved file this proof did not reach is hidden by the pinned rules or not read for its bytes; in windows the second ends (D-R94-03).
    const reached = last.proved;
    const unread = moved.filter((name) => !reached.has(name));
    if (unread.length > 0) {
      const cut = new Set(unread);
      held = held.filter((path) => !cut.has(path));
      windowed.push(...unread);
      for (const name of unread) {
        // The file stays and is scanned as the scanner reads it; its windows are proved in its place.
        const own = placed.get(name) ?? readWhole(name);
        for (const window of await windowsOf(scratch.tree, name, proof.read)) {
          // A window's first line is the runtime's newline, so its line n is the file's line n - 1 past the newlines before it.
          placed.set(window.name, { path: own.path, lines: own.lines + window.newlines - 1, window: true, second: false, cut: { from: name, start: window.start } });
          held.push(window.name);
        }
      }
      last = await probe('proof-windows', held, rules);
      if ('refused' in last) return last;
    }
  }
  const own = (path: string): string => placed.get(path)?.path ?? path;
  const unprovedIn = (paths: readonly string[], shown: ReadonlySet<string>, findings: readonly Finding[]): { readonly refused: string } | undefined => {
    const unable = unableToFind(scanner, findings);
    if (unable !== undefined) return { refused: unable };
    const unproved = [...new Set(paths.filter((path) => !shown.has(path)).map(own))].sort();
    if (unproved.length === 0) return undefined;
    const count = new Set(held.map(own)).size;
    return { refused: `${named(scanner)} did not report the secret the runtime put at ${String(unproved.length)} of the ${String(count)} paths the tree holds, ${unproved[0] ?? ''} among them; a path its rules allow hides each, or the scanner does not read its bytes, and a scan that read part of the tree cannot show the rest holds none` };
  };
  const unproved = unprovedIn(held, last.proved, last.findings);
  if (unproved !== undefined) return unproved;

  // The second reading, once the first is settled: a piece across each boundary of every file's reads, or of its windows (R112, D-R112-04).
  const pieces: string[] = [];
  let laid = 0;
  const next = (): string => `${SCAN_SET_ASIDE_DIR}/piece-${numbered(laid++)}`;
  const firstReadings: ReadonlyArray<readonly [string, number]> = [
    ...held.filter((path) => placed.get(path)?.window !== true).map((path) => [path, proof.read] as const),
    // A window is a newline and `read - 1` of the file's bytes, so its boundaries are that far apart.
    ...windowed.map((name) => [name, proof.read - 1] as const),
  ];
  for (const [name, step] of firstReadings) {
    const from = placed.get(name) ?? readWhole(name);
    for (const piece of await piecesOf(scratch.tree, name, step, proof.read, next)) {
      // A piece's first line is the runtime's newline, as a window's is.
      placed.set(piece.name, { path: from.path, lines: from.lines + piece.newlines - 1, window: true, second: true, cut: { from: name, start: piece.start } });
      pieces.push(piece.name);
    }
  }
  if (pieces.length > 0) {
    const second = await probe('proof-pieces', pieces, rules);
    if ('refused' in second) return second;
    const unread = unprovedIn(pieces, second.proved, second.findings);
    if (unread !== undefined) return unread;
  }
  return { placed };
}

/** A check's result from the runs that made it: the first run's start, the last run's exit, and every run's time and stderr. */
function resultOf(check: SecurityCheckSpec, ran: ReadonlyArray<Extract<Ran, { ok: true }>>, findings: Finding[] | null): CheckResult {
  const last = ran.at(-1);
  return {
    checkId: check.id,
    exitCode: last?.exec.exitCode ?? 0,
    stdout: renderFindings(findings),
    stderr: ran.map((r) => r.exec.stderr).filter((text) => text !== '').join('\n'),
    suiteCount: null,
    expectation: null,
    findings,
    property: null,
    tests: null,
    durationMs: ran.reduce((total, r) => total + r.exec.durationMs, 0),
    startedAt: ran[0]?.startedAt ?? new Date().toISOString(),
  };
}

/**
 * Why static-analysis reports leave source of the tree uncovered, or
 * undefined where a language rule read every source file (R80, R83, R85,
 * R93, I5). `language` is what the language rules scanned, by each file's
 * own path, and `text` what the text rules did. A file the text rules alone
 * read is refused: each source file is given a name a language rule parses
 * before the language rules run (`nameForLanguage`), so none is left that
 * only a text rule can read (D-R93-05).
 */
function uncovered(scanner: SecurityScanner, source: readonly string[], language: ReadonlySet<string>, text: ReadonlySet<string>): string | undefined {
  const unparsed = source.filter((file) => !language.has(file));
  const unread = unparsed.filter((file) => !text.has(file));
  if (unread.length > 0 && unread.length === source.length) {
    return `${named(scanner)} scanned none of the ${String(source.length)} source files the tree holds, ${source[0] ?? ''} among them; its rules cover no source of this stack, and a scan that read no source finds nothing`;
  }
  if (unread.length > 0) {
    return `${named(scanner)} did not scan ${String(unread.length)} of the ${String(source.length)} source files the tree holds, ${unread[0] ?? ''} among them; its rules leave that source unread, and a scan that read part of the tree cannot show the rest holds nothing`;
  }
  if (unparsed.length === 0) return undefined;
  return `${named(scanner)} ran no rule of its own language over ${String(unparsed.length)} of the ${String(source.length)} source files the tree holds, ${unparsed[0] ?? ''} among them; a rule that reads every file as text read each, which does not stand in for a rule that parses it, and a scan that read part of the tree cannot show the rest holds nothing`;
}

/** The names `nameForLanguage` gave, each keyed by the name the file has in the copy now and holding its own. */
type Given = ReadonlyMap<string, string>;

/**
 * Gives each file of `source` whose own name the scanner's language rules
 * do not parse the name `parsedAs` says they do, in the copy at `tree`
 * (R93, D-R93-02 to D-R93-04). A name the file's directory already holds,
 * by lower case, or one two files would both be given, is refused naming
 * the file before anything is renamed: there is no safe name to guess, and
 * a container over a host that folds case reads two such names as one
 * (gemini-5). A rename the file system refuses is refused naming the file,
 * never thrown: a copy that could not be changed was not scanned as it
 * must be (I5).
 *
 * `parsedAs` is asked with each file's first line, whatever its name: run
 * directly, a file runs as that line says (R93 review, codex-2, gemini-3). A
 * link is asked with none, since the line would be its target's. A file it
 * can give no name, and a name outside the file's own directory, which the
 * clash check does not see, are refused naming the file (R93 review,
 * gemini-7).
 */
async function nameForLanguage(scanner: SecurityScanner, tree: string, source: readonly string[], parsedAs: (path: string, firstLine: string) => string | null | undefined): Promise<{ readonly refused: string } | { readonly given: Given }> {
  const given = new Map<string, string>();
  // Each directory's names by lower case: the name, and the file given it where the runtime gave it.
  const held = new Map<string, Map<string, { readonly name: string; readonly to?: string }>>();
  const heldIn = async (dir: string): Promise<Map<string, { readonly name: string; readonly to?: string }>> => {
    const names = held.get(dir) ?? new Map((await readdir(join(tree, ...dir.split('/')))).map((name) => [name.toLowerCase(), { name }] as const));
    held.set(dir, names);
    return names;
  };
  for (const path of source) {
    const at = join(tree, ...path.split('/'));
    let line: string;
    try {
      line = (await lstat(at)).isSymbolicLink() ? '' : await firstLine(at);
    } catch (error) {
      return { refused: `${named(scanner)}'s copy of the tree could not read the first line of ${path}: ${describe(error)}` };
    }
    const name = parsedAs(path, line);
    if (name === undefined) continue;
    if (name === null) {
      return { refused: `${named(scanner)} could not give ${path} a name its language rules parse as the language it runs as: its name and its first line name different languages, or its first line names interpreters of more than one` };
    }
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    if ((name.includes('/') ? name.slice(0, name.lastIndexOf('/')) : '') !== dir) {
      return { refused: `${named(scanner)}'s copy of the tree could not give ${path} the name ${name}: it is not in the directory that holds the file` };
    }
    const base = name.slice(name.lastIndexOf('/') + 1);
    const names = await heldIn(dir);
    const clash = names.get(base.toLowerCase());
    if (clash !== undefined) {
      const where = dir === '' ? clash.name : `${dir}/${clash.name}`;
      const why = clash.to === undefined ? `the tree already holds ${where}` : `${clash.to} would be given ${where} too`;
      return { refused: `${named(scanner)}'s copy of the tree could not give ${path} the name ${name} its language rules parse: ${why}` };
    }
    names.set(base.toLowerCase(), { name: base, to: path });
    given.set(name, path);
  }
  return (await renamed(scanner, tree, [...given].map(([name, own]) => [own, name] as const))) ?? { given };
}

/** Renames each `[from, to]` in the copy at `tree`, or returns the refusal for the first the file system refused. */
async function renamed(scanner: SecurityScanner, tree: string, moves: ReadonlyArray<readonly [string, string]>): Promise<{ readonly refused: string } | undefined> {
  for (const [from, to] of moves) {
    try {
      await rename(join(tree, ...from.split('/')), join(tree, ...to.split('/')));
    } catch (error) {
      return { refused: `${named(scanner)}'s copy of the tree could not name ${from} ${to} for its language rules: ${describe(error)}` };
    }
  }
  return undefined;
}

/**
 * Runs the check's scanner over a copy of `tree` with every file the scanner
 * reads from a tree whatever it is told set aside under another name, its
 * bytes still scanned (D-R17-03, D-R17-07), with the locked rules on a
 * second read-only mount, in the image the check pins, with no egress. Its
 * stdout carries what it found, a secret's value included, so the result
 * keeps the runtime's rendering of the findings in its place and the
 * scanner's own output is never returned (D-R17-02). An exit outside the
 * scanner's completed codes, or a report it cannot parse, is findings
 * `null`: never an empty list (I5).
 *
 * A scan that could find nothing is refused, never read as clean (R80), and
 * so is one that read part of the tree (R83). Each is held to what the tree
 * holds (R85). A secret scanner is proved at the path, and over the bytes,
 * of every file before the copy is scanned (`proveEveryPath`), and a
 * finding at a file it moved aside, cut into windows, laid across a read's
 * end (R112), or wrote for a link
 * is reported at the file's or the link's own path and line (R94). A static-analysis scanner that
 * declares `coverage` runs its language rules and its text rules as two
 * scans, and every source file must be in the first one's account of what
 * it scanned. For that scan each source file whose own name the language
 * rules do not parse, such as `.mts`, is given one they do, and what they
 * report is read at the file's own path (R93). Source is named by the file
 * (`sourceIn`).
 */
export async function scanTree(options: ScanOptions): Promise<ScanOutcome> {
  const { scratch, check, scanner } = options;
  const rules = check.config ?? scanner.defaultConfig;
  // Admission refuses a check with no rules for a scanner that has none of its own.
  if (rules === null) throw new Error(`scan: ${check.kind} check ${check.id} pins no rules, and its scanner has none of its own`);
  await removeScratch(scratch.dir);
  await mkdir(scratch.config, { recursive: true });
  const runs = new Runs(options);
  try {
    try {
      await copyScanned(options.tree, scratch.tree, options.installed);
    } catch (error) {
      return runs.refuse(notCopied(options.tree, error));
    }
    // Before anything in the copy is moved: a directory the tree holds read-only is copied read-only (R95).
    await ownDirectories(scratch.tree, true);
    const clash = await setAsideNamed(scratch.tree, scanner.inTreeConfig);
    if (clash !== undefined) {
      const name = relative(scratch.tree, clash).replace(/\\/g, '/');
      return runs.refuse(`its copy of the tree could not set ${name} aside: the tree already holds ${name}${SET_ASIDE_SUFFIX}`);
    }
    const { proof } = scanner;
    const held = proof === null ? undefined : await rootClash(scratch.tree, [...proof.files, SCAN_SET_ASIDE_DIR]);
    if (held !== undefined) return runs.refuse(`its copy of the tree could not hold the runtime's ${held}: the tree already holds one`);
    // After the tree's own were set aside, so each is the only file of its name the scanner reads.
    for (const file of scanner.ownInTree) await changing(scratch.tree, join(scratch.tree, file.name), () => writeFile(join(scratch.tree, file.name), file.text, { flag: 'wx' }));
    // Before anything of the runtime's is moved in the copy: source is the tree's.
    const source = scanner.scanned === null ? [] : await sourceIn(scratch.tree);
    let placed: ReadonlyMap<string, Placed> = new Map();
    if (proof !== null) {
      const proved = await proveEveryPath(runs, options, proof, rules);
      if ('refused' in proved) return runs.refuse(proved.refused);
      ({ placed } = proved);
    }

    const parts = scanner.coverage === null ? { language: rules, text: null } : scanner.coverage.split(rules);
    if (parts === undefined) return runs.refuse(`${named(scanner)}'s rules could not be read as the rules that parse a language and the rules that read text`);
    const ran: Array<Extract<Ran, { ok: true }>> = [];
    const lists: Array<ReadonlySet<string>> = [];
    let findings: Finding[] | null = [];
    // Rules of neither kind go to the scanner as they are: what it does with none is its own to say (R47).
    const each = parts.language === null && parts.text === null ? [rules, null] : [parts.language, parts.text];
    for (const [index, part] of each.entries()) {
      if (part === null) {
        lists.push(new Set());
        continue;
      }
      // The language rules read each source file under a name they parse, and the text rules under its own (D-R93-02).
      let given: Given = new Map();
      if (index === 0 && scanner.coverage !== null && scanner.scanned !== null) {
        const naming = await nameForLanguage(scanner, scratch.tree, source, scanner.coverage.parsedAs);
        if ('refused' in naming) return runs.refuse(naming.refused);
        ({ given } = naming);
      }
      const pass = await runs.run(scratch.tree, part);
      if (!pass.ok) return runs.refuse(pass.reason);
      ran.push(pass);
      // After the language rules' scan the copy's names are the tree's again, for the text rules and for every report.
      if (given.size > 0) {
        const back = await renamed(scanner, scratch.tree, [...given]);
        if (back !== undefined) return runs.refuse(back.refused);
      }
      const mapped = (path: string): string => given.get(path) ?? path;
      const found = reported(scanner, pass.exec);
      // A part with no whole report leaves the scan with none.
      if (found === null) return { ok: true, result: resultOf(check, ran, null), egress: runs.egress };
      findings = [...findings, ...found.map((f) => (mapped(f.location.path) === f.location.path ? f : { ...f, location: { ...f.location, path: mapped(f.location.path) } }))];
      if (scanner.scanned === null) continue;
      const scanned = scanner.scanned(pass.exec.stdout);
      if (scanned === undefined) return runs.refuse(`${named(scanner)} wrote a report that does not say which files it scanned`);
      lists.push(new Set(scanned.map(mapped)));
    }
    if (scanner.scanned !== null) {
      const unable = uncovered(scanner, source, lists[0] ?? new Set(), lists[1] ?? new Set());
      if (unable !== undefined) return runs.refuse(unable);
    }
    // A secret scan is one run over the copy, whose windows and pieces are still in it.
    const located = await ownFindings(scanner, ran.at(-1)?.exec.stdout ?? '', findings, scratch.tree, placed);
    if ('refused' in located) return runs.refuse(located.refused);
    return { ok: true, result: resultOf(check, ran, located.findings), egress: runs.egress };
  } catch (error) {
    if (error instanceof CopyRefused) return runs.refuse(error.reason);
    throw error;
  } finally {
    await removeScratch(scratch.dir);
  }
}

/** The one file a name scan's tree holds beside the scanner's own: the paths it was given, one to a line. */
export const NAMES_FILE = 'changed-paths.txt';

export type NameScanOutcome =
  | { readonly ok: true; readonly secrets: readonly ScannedSecret[]; readonly egress: EgressLog }
  | { readonly ok: false; readonly at: 'provision'; readonly reason: string }
  | { readonly ok: false; readonly at: 'exec'; readonly reason: string; readonly egress: EgressLog };

/**
 * Runs the check's scanner over `paths` as the content of one file, with the
 * check's rules, image, and arguments (R41, A-R41-01). A scanner reads what
 * a file holds and not what it is called, so a credential used as a file's
 * name is found only this way. What comes back is each secret's value, for
 * the caller to replace in what it records, and nothing of it is stored
 * here.
 *
 * It is held to what `scanTree` is (R80, R83, R85): the scanner is proved at
 * the names file's own path and at every file the runtime seeds before the
 * names are scanned, and a report that does not find the proof at each is a
 * scan that could find nothing there, refused and never read as clean names.
 * The tree it scans holds no seed. A scanner that does not report what it
 * matched, an exit outside its completed codes, and a report it cannot read
 * are each a scan that did not run (I5).
 */
export async function scanNames(options: Omit<ScanOptions, 'tree' | 'installed'> & { readonly paths: readonly string[] }): Promise<NameScanOutcome> {
  const { scratch, check, scanner } = options;
  const read = scanner.secrets === undefined ? undefined : (stdout: string) => scanner.secrets?.(stdout);
  if (read === undefined) {
    return { ok: false, at: 'provision', reason: `the scanner of ${check.kind} check ${check.id} does not report what it matched, so a path that names a secret could not be redacted` };
  }
  const rules = check.config ?? scanner.defaultConfig;
  // Admission refuses a check with no rules for a scanner that has none of its own.
  if (rules === null) throw new Error(`scan: ${check.kind} check ${check.id} pins no rules, and its scanner has none of its own`);
  await removeScratch(scratch.dir);
  await mkdir(scratch.config, { recursive: true });
  const runs = new Runs(options);
  try {
    await mkdir(scratch.tree, { recursive: true });
    await writeFile(join(scratch.tree, NAMES_FILE), `${options.paths.join('\n')}\n`, { flag: 'wx' });
    for (const own of scanner.ownInTree) await writeFile(join(scratch.tree, own.name), own.text, { flag: 'wx' });
    const { proof } = scanner;
    // As the tree scan is proved, so one configuration is refused by both or by neither (D-R83-02).
    if (proof !== null) {
      const proved = await proveEveryPath(runs, options, proof, rules);
      if ('refused' in proved) return runs.refuse(proved.refused);
    }
    const pass = await runs.run(scratch.tree, rules);
    if (!pass.ok) return runs.refuse(pass.reason);
    const completed = scanner.completed.includes(pass.exec.exitCode);
    const secrets = completed && scanner.parse(pass.exec.stdout) !== undefined ? read(pass.exec.stdout) : undefined;
    if (secrets === undefined) return runs.refuse('the scanner wrote no report of the changed paths the runtime could read');
    return { ok: true, secrets, egress: runs.egress };
  } catch (error) {
    if (error instanceof CopyRefused) return runs.refuse(error.reason);
    throw error;
  } finally {
    await removeScratch(scratch.dir);
  }
}
