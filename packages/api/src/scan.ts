/**
 * One security check's run over one tree (R17), apart from the line so the
 * conformance suite can run it over a real daemon with the real scanners.
 * The line runs every security check through it, at the base and at
 * `verify`, and records the egress it returns.
 */
import { cp, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import type { ScannedSecret, SecurityScanner } from '@olympus-ai/adapters';
import type { CheckResult, SecurityCheckSpec } from '@olympus-ai/integrity';
import type { EgressLog, ExecResult, SandboxHandle, SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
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
}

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
  const wanted = new Set(names);
  const visit = async (dir: string): Promise<string | undefined> => {
    const entries = await readdir(dir, { withFileTypes: true });
    const present = new Set(entries.map((e) => e.name));
    for (const entry of entries) {
      let path = join(dir, entry.name);
      if (wanted.has(entry.name)) {
        if (present.has(`${entry.name}${SET_ASIDE_SUFFIX}`)) return path;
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
 */
export async function scanTree(options: ScanOptions): Promise<ScanOutcome> {
  const { check, scanner } = options;
  const ran = await runScanner(options, async (tree) => {
    await copyScanned(options.tree, tree, options.installed);
    const clash = await setAsideNamed(tree, scanner.inTreeConfig);
    if (clash === undefined) return undefined;
    const name = relative(tree, clash).replace(/\\/g, '/');
    return `its copy of the tree could not set ${name} aside: the tree already holds ${name}${SET_ASIDE_SUFFIX}`;
  });
  if (!ran.ok) return ran;
  const { exec } = ran;
  const findings = scanner.completed.includes(exec.exitCode) ? scanner.parse(exec.stdout) ?? null : null;
  return {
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
      startedAt: ran.startedAt,
    },
    egress: ran.egress,
  };
}

/** The one file a name scan's tree holds: the paths it was given, one to a line. */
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
 * here. A scanner that does not report what it matched, an exit outside its
 * completed codes, and a report it cannot read are each a scan that did not
 * run, never one that found nothing (I5).
 */
export async function scanNames(options: Omit<ScanOptions, 'tree' | 'installed'> & { readonly paths: readonly string[] }): Promise<NameScanOutcome> {
  const { scanner, check } = options;
  const read = scanner.secrets === undefined ? undefined : (stdout: string) => scanner.secrets?.(stdout);
  if (read === undefined) {
    return { ok: false, at: 'provision', reason: `the scanner of ${check.kind} check ${check.id} does not report what it matched, so a path that names a secret could not be redacted` };
  }
  const ran = await runScanner(options, async (tree) => {
    await mkdir(tree, { recursive: true });
    await writeFile(join(tree, NAMES_FILE), `${options.paths.join('\n')}\n`);
    return undefined;
  });
  if (!ran.ok) return ran;
  const secrets = scanner.completed.includes(ran.exec.exitCode) ? read(ran.exec.stdout) : undefined;
  if (secrets === undefined) return { ok: false, at: 'exec', reason: 'the scanner wrote no report of the changed paths the runtime could read', egress: ran.egress };
  return { ok: true, secrets, egress: ran.egress };
}

type ScannerRun =
  | { readonly ok: true; readonly exec: ExecResult; readonly startedAt: string; readonly egress: EgressLog }
  | { readonly ok: false; readonly at: 'provision'; readonly reason: string }
  | { readonly ok: false; readonly at: 'exec'; readonly reason: string; readonly egress: EgressLog };

/**
 * One run of the check's scanner over a tree `fill` writes under the
 * scratch directory, which is removed when the run ends. `fill` returns why
 * the tree could not be made, or undefined.
 */
async function runScanner(
  options: Pick<ScanOptions, 'sandbox' | 'scratch' | 'check' | 'scanner' | 'limits' | 'user'>,
  fill: (tree: string) => Promise<string | undefined>,
): Promise<ScannerRun> {
  const { sandbox, scratch, check, scanner } = options;
  const rules = check.config ?? scanner.defaultConfig;
  // Admission refuses a check with no rules for a scanner that has none of its own.
  if (rules === null) throw new Error(`scan: ${check.kind} check ${check.id} pins no rules, and its scanner has none of its own`);
  await rm(scratch.dir, { recursive: true, force: true });
  await mkdir(scratch.config, { recursive: true });
  try {
    const unfilled = await fill(scratch.tree);
    if (unfilled !== undefined) return { ok: false, at: 'provision', reason: unfilled };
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
    let outcome: { ok: true; exec: ExecResult; startedAt: string } | { ok: false; reason: string };
    let egress: EgressLog;
    try {
      const startedAt = new Date().toISOString();
      try {
        // A scanner writes caches under its home; the container's own is not the runtime's to assume writable.
        const exec = await sandbox.exec(handle, [...scanner.invocation(`${SCAN_CONFIG}/${scanner.configFile}`)], { env: { HOME: '/tmp' } });
        outcome = { ok: true, exec, startedAt };
      } catch (error) {
        outcome = { ok: false, reason: describe(error) };
      }
    } finally {
      // Read after the scan whatever it did, so the caller records it (D-P14-04).
      ({ egress } = await sandbox.destroy(handle));
    }
    return outcome.ok ? { ok: true, exec: outcome.exec, startedAt: outcome.startedAt, egress } : { ok: false, at: 'exec', reason: outcome.reason, egress };
  } finally {
    await rm(scratch.dir, { recursive: true, force: true });
  }
}
