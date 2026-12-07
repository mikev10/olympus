/**
 * One security check's run over one tree (R17), apart from the line so the
 * conformance suite can run it over a real daemon with the real scanners.
 * The line runs every security check through it, at the base and at
 * `verify`, and records the egress it returns.
 */
import { cp, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative, sep } from 'node:path';
import { stackSource, type ScannedSecret, type SecurityScanner } from '@olympus-ai/adapters';
import type { CheckResult, Finding, SecurityCheckSpec } from '@olympus-ai/integrity';
import type { EgressLog, SandboxHandle, SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import { renderFindings } from './security.js';

/** Where a security check's rules are mounted in its sandbox, beside the tree at `/workspace` and outside it. */
export const SCAN_CONFIG = '/scanner-rules';

export interface ScanOptions {
  readonly sandbox: SandboxProvider;
  /** The tree the check judges. It is copied, never mounted. */
  readonly tree: string;
  /** A directory the runtime owns and nothing else uses: the copy and the rules are written under it, and it is removed when the scan ends. */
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
  /**
   * A tree whose manifests name the stack a static-analysis scan must have
   * read source of, beside the scanned tree's own: the run's base for the
   * line, which no task writes, and the scanned tree itself where nothing
   * but the runtime wrote it. Never the tree a change wrote alone, or
   * removing a manifest there would turn the check off (R80 review, codex-2
   * and gemini-4). The scanned tree's manifests count too, so a change can
   * add a stack and never remove one (R83).
   */
  readonly stack: string;
}

/**
 * `at: 'exec'` is a scan whose sandbox existed and that produced nothing to
 * judge: it could not be run, or it ran to a report that shows it could find
 * nothing (R80). Either way it names why, and carries the sandbox's egress.
 */
export type ScanOutcome =
  | { readonly ok: true; readonly result: CheckResult; readonly egress: EgressLog }
  | { readonly ok: false; readonly at: 'provision'; readonly reason: string }
  | { readonly ok: false; readonly at: 'exec'; readonly reason: string; readonly egress: EgressLog };

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'unknown error';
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
        await rename(path, `${path}${SET_ASIDE_SUFFIX}`);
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

/**
 * Every regular file and link under `root` whose extension is one of `extensions`
 * whatever its case, as `/`-separated paths relative to it, sorted. A file
 * named `UP.TS` is source as `up.ts` is (R83). A link is never followed, and
 * one named as source is source: the copy holds it as a link, a runtime can
 * load it by that name, and a scanner that follows no link never lists it,
 * so a tree that holds one is refused (R83 review, gemini-4).
 */
async function filesWith(root: string, extensions: readonly string[]): Promise<string[]> {
  const wanted = new Set(extensions);
  const found: string[] = [];
  const visit = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if ((entry.isFile() || entry.isSymbolicLink()) && wanted.has(extname(entry.name).toLowerCase())) found.push(relative(root, path).split(sep).join('/'));
    }
  };
  if (wanted.size > 0) await visit(root);
  return found.sort();
}

type Proof = NonNullable<SecurityScanner['proof']>;

/** The entry at the root of `tree` that one of the proof's files would be written at or under, by lower case, or undefined where the tree holds none. */
async function proofClash(tree: string, proof: Proof): Promise<string | undefined> {
  const held = new Set((await readdir(tree)).map((name) => name.toLowerCase()));
  return [...new Set(proof.files.map((file) => file.split('/')[0] ?? file))].find((name) => held.has(name.toLowerCase()));
}

/** Writes the proof's secret at each of its files under `tree`, none of which the tree holds. */
async function seedProof(tree: string, proof: Proof): Promise<void> {
  for (const file of proof.files) {
    const path = join(tree, ...file.split('/'));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, proof.text, { flag: 'wx' });
  }
}

/** A scanner as a refusal names it: its kind, and its image's name without the digest. */
function named(scanner: SecurityScanner): string {
  return `the ${scanner.kind} scanner ${scanner.image.split('@')[0] ?? scanner.image}`;
}

/**
 * Why a completed scan shows its scanner could have found nothing in some
 * part of the tree, or undefined where it does not (R80, R83, I5). A secret
 * scanner whose report lacks the seeded secret at any one of the files the
 * runtime seeded ran rules that cannot find, there, what its default rules
 * report: at the root, none at all; under the seeded directory, none in a
 * subdirectory or in a file of that extension. A static-analysis scanner
 * whose report does not say what it scanned, or leaves out a source file
 * the copy holds, did not read that code. Each is read from the scanner's
 * own report, never from its exit code, and neither judges what a rule
 * matches.
 *
 * A seeded file is described and not named: the reason is stored, and no
 * seeded path is in anything stored (R80).
 */
export function unableToFind(scanner: SecurityScanner, stdout: string, findings: readonly Finding[], source: readonly string[]): string | undefined {
  const { proof } = scanner;
  if (proof !== null) {
    const unreported = proof.files.find((file) => !findings.some((f) => f.location.path === file && f.fingerprint === proof.fingerprint));
    if (unreported !== undefined && !unreported.includes('/')) {
      return `${named(scanner)} did not report the secret the runtime seeded in the copy it scanned; rules that cannot find it cannot show the tree holds none`;
    }
    if (unreported !== undefined) {
      return `${named(scanner)} did not report the secret the runtime seeded in a ${extname(unreported)} file under a directory of the copy it scanned; a path its rules allow hides such a file, and a scan that read part of the tree cannot show the rest holds none`;
    }
  }
  if (scanner.scanned === null) return undefined;
  const scanned = scanner.scanned(stdout);
  if (scanned === undefined) return `${named(scanner)} wrote a report that does not say which files it scanned`;
  const read = new Set(scanned);
  const unread = source.filter((file) => !read.has(file));
  if (unread.length > 0 && unread.length === source.length) {
    return `${named(scanner)} scanned none of the ${String(source.length)} source files the tree holds, ${source[0] ?? ''} among them; its rules cover no source of this stack, and a scan that read no source finds nothing`;
  }
  if (unread.length > 0) {
    return `${named(scanner)} did not scan ${String(unread.length)} of the ${String(source.length)} source files the tree holds, ${unread[0] ?? ''} among them; its rules leave that source unread, and a scan that read part of the tree cannot show the rest holds nothing`;
  }
  return undefined;
}

/**
 * Runs the check's scanner over a copy of `tree` with every file the scanner
 * reads from a tree whatever it is told set aside under another name, its
 * bytes still scanned (D-R17-03, D-R17-07), with the locked
 * rules on a second read-only mount, in the image the check pins, with no
 * egress. The arguments are the scanner declaration's, never the
 * manifest's. Its stdout carries what it found, a secret's value included,
 * so the result keeps the runtime's rendering of the findings in its place
 * and the scanner's own output is never returned (D-R17-02). An exit outside
 * the scanner's completed codes, or a report it cannot parse, is findings
 * `null`: never an empty list (I5).
 *
 * A scan that could find nothing is refused, never read as clean (R80). The
 * copy holds the scanner's own files in place of the tree's, so it skips
 * nothing it was not told to, and the scanner's proof, a secret its default
 * rules report. A completed report is held to `unableToFind`, and every
 * finding at one of the proof's files is the runtime's own and is removed,
 * so the seeded secret is in no result.
 *
 * Nor is a scan that read part of the tree (R83). Every source file the copy
 * holds must be in a static-analysis report's account of what it scanned,
 * where source is named by the manifests of `stack` and of the copy, at any
 * depth; and the proof is seeded under a directory once for every source
 * extension, so a path allowlist that hides source hides a seed.
 */
export async function scanTree(options: ScanOptions): Promise<ScanOutcome> {
  const { sandbox, scratch, check, scanner } = options;
  const rules = check.config ?? scanner.defaultConfig;
  // Admission refuses a check with no rules for a scanner that has none of its own.
  if (rules === null) throw new Error(`scan: ${check.kind} check ${check.id} pins no rules, and its scanner has none of its own`);
  await rm(scratch.dir, { recursive: true, force: true });
  await mkdir(scratch.config, { recursive: true });
  try {
    await copyScanned(options.tree, scratch.tree, options.installed);
    const clash = await setAsideNamed(scratch.tree, scanner.inTreeConfig);
    if (clash !== undefined) {
      const name = relative(scratch.tree, clash).replace(/\\/g, '/');
      return { ok: false, at: 'provision', reason: `its copy of the tree could not set ${name} aside: the tree already holds ${name}${SET_ASIDE_SUFFIX}` };
    }
    const { proof } = scanner;
    const held = proof === null ? undefined : await proofClash(scratch.tree, proof);
    if (held !== undefined) {
      return { ok: false, at: 'provision', reason: `its copy of the tree could not hold the runtime's ${held}: the tree already holds one` };
    }
    // After the tree's own were set aside, so each is the only file of its name the scanner reads.
    for (const own of scanner.ownInTree) await writeFile(join(scratch.tree, own.name), own.text, { flag: 'wx' });
    // Before the proof is written, which is the runtime's and no source of the tree.
    const source = scanner.scanned === null ? [] : await filesWith(scratch.tree, await stackSource([options.stack, scratch.tree], options.installed));
    if (proof !== null) await seedProof(scratch.tree, proof);
    await writeFile(join(scratch.config, scanner.configFile), rules);
    const spec: SandboxSpec = {
      // The image is the check's pin, never the host's profile; a sandbox that runs no image ignores it.
      image: check.image,
      mounts: { workspace: { source: scratch.tree, target: '/workspace', mode: 'ro' }, others: [{ source: scratch.config, target: SCAN_CONFIG, mode: 'ro' }] },
      egress: { mode: 'deny-all', allow: [] },
      limits: options.limits === null ? { cpus: 0, memoryMb: 0, pids: 0, wallClockMs: check.timeoutMs } : { ...options.limits, wallClockMs: check.timeoutMs },
      user: { ...options.user },
    };
    let handle: SandboxHandle;
    try {
      handle = await sandbox.provision(spec);
    } catch (error) {
      return { ok: false, at: 'provision', reason: `its sandbox could not be provisioned: ${describe(error)}` };
    }
    let outcome: { ok: true; result: CheckResult } | { ok: false; reason: string };
    let egress: EgressLog;
    try {
      const startedAt = new Date().toISOString();
      try {
        // A scanner writes caches under its home; the container's own is not the runtime's to assume writable.
        const exec = await sandbox.exec(handle, [...scanner.invocation(`${SCAN_CONFIG}/${scanner.configFile}`)], { env: { HOME: '/tmp' } });
        const reported = scanner.completed.includes(exec.exitCode) ? scanner.parse(exec.stdout) ?? null : null;
        const unable = reported === null ? undefined : unableToFind(scanner, exec.stdout, reported, source);
        const findings = reported === null || proof === null ? reported : reported.filter((f) => !proof.files.includes(f.location.path));
        outcome = unable !== undefined ? { ok: false, reason: unable } : {
          ok: true,
          result: {
            checkId: check.id,
            exitCode: exec.exitCode,
            stdout: renderFindings(findings),
            stderr: exec.stderr,
            suiteCount: null,
            expectation: null,
            findings,
            property: null,
            tests: null,
            durationMs: exec.durationMs,
            startedAt,
          },
        };
      } catch (error) {
        outcome = { ok: false, reason: describe(error) };
      }
    } finally {
      // Read after the scan whatever it did, so the caller records it (D-P14-04).
      ({ egress } = await sandbox.destroy(handle));
    }
    return outcome.ok ? { ok: true, result: outcome.result, egress } : { ok: false, at: 'exec', reason: outcome.reason, egress };
  } finally {
    await rm(scratch.dir, { recursive: true, force: true });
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
 * It is held to what `scanTree` is (R80, R83): the tree holds the scanner's
 * own files and its proof at every file, and a report that does not find
 * the proof at each is a scan that could find nothing there, refused and never read as clean names. The
 * proof's own secret is the runtime's and is not returned. A scanner that
 * does not report what it matched, an exit outside its completed codes, and
 * a report it cannot read are each a scan that did not run (I5).
 */
export async function scanNames(options: Omit<ScanOptions, 'tree' | 'installed' | 'stack'> & { readonly paths: readonly string[] }): Promise<NameScanOutcome> {
  const { sandbox, scratch, check, scanner } = options;
  const read = scanner.secrets === undefined ? undefined : (stdout: string) => scanner.secrets?.(stdout);
  if (read === undefined) {
    return { ok: false, at: 'provision', reason: `the scanner of ${check.kind} check ${check.id} does not report what it matched, so a path that names a secret could not be redacted` };
  }
  const rules = check.config ?? scanner.defaultConfig;
  // Admission refuses a check with no rules for a scanner that has none of its own.
  if (rules === null) throw new Error(`scan: ${check.kind} check ${check.id} pins no rules, and its scanner has none of its own`);
  await rm(scratch.dir, { recursive: true, force: true });
  await mkdir(scratch.config, { recursive: true });
  try {
    await mkdir(scratch.tree, { recursive: true });
    await writeFile(join(scratch.tree, NAMES_FILE), `${options.paths.join('\n')}\n`, { flag: 'wx' });
    for (const own of scanner.ownInTree) await writeFile(join(scratch.tree, own.name), own.text, { flag: 'wx' });
    const { proof } = scanner;
    // Each file the tree scan seeds, so one configuration is refused by both or by neither (D-R83-02).
    if (proof !== null) await seedProof(scratch.tree, proof);
    await writeFile(join(scratch.config, scanner.configFile), rules);
    const spec: SandboxSpec = {
      image: check.image,
      mounts: { workspace: { source: scratch.tree, target: '/workspace', mode: 'ro' }, others: [{ source: scratch.config, target: SCAN_CONFIG, mode: 'ro' }] },
      egress: { mode: 'deny-all', allow: [] },
      limits: options.limits === null ? { cpus: 0, memoryMb: 0, pids: 0, wallClockMs: check.timeoutMs } : { ...options.limits, wallClockMs: check.timeoutMs },
      user: { ...options.user },
    };
    let handle: SandboxHandle;
    try {
      handle = await sandbox.provision(spec);
    } catch (error) {
      return { ok: false, at: 'provision', reason: `its sandbox could not be provisioned: ${describe(error)}` };
    }
    let outcome: { ok: true; secrets: readonly ScannedSecret[] } | { ok: false; reason: string };
    let egress: EgressLog;
    try {
      try {
        const exec = await sandbox.exec(handle, [...scanner.invocation(`${SCAN_CONFIG}/${scanner.configFile}`)], { env: { HOME: '/tmp' } });
        const completed = scanner.completed.includes(exec.exitCode);
        const reported = completed ? scanner.parse(exec.stdout) : undefined;
        const secrets = completed ? read(exec.stdout) : undefined;
        if (reported === undefined || secrets === undefined) {
          outcome = { ok: false, reason: 'the scanner wrote no report of the changed paths the runtime could read' };
        } else {
          // The names file is no source of any stack, so only the proof is asked of the report.
          const unable = unableToFind({ ...scanner, scanned: null }, exec.stdout, reported, []);
          outcome = unable !== undefined ? { ok: false, reason: unable } : { ok: true, secrets: proof === null ? secrets : secrets.filter((s) => s.fingerprint !== proof.fingerprint) };
        }
      } catch (error) {
        outcome = { ok: false, reason: describe(error) };
      }
    } finally {
      // Read after the scan whatever it did, so the caller records it (D-P14-04).
      ({ egress } = await sandbox.destroy(handle));
    }
    return outcome.ok ? { ok: true, secrets: outcome.secrets, egress } : { ok: false, at: 'exec', reason: outcome.reason, egress };
  } finally {
    await rm(scratch.dir, { recursive: true, force: true });
  }
}
