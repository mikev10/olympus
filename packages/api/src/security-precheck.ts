/**
 * The security checks, run once before any run (R64, #183): each security
 * check a manifest pins, over one commit's tree as a run's base scan would
 * read it, with the function, the scanner, the image, the limits, and the
 * user that scan runs with, and the check's own `timeoutMs` as its wall
 * clock. A check that cannot finish inside its timeout on this repository is
 * found here, not at `test-design`'s base run with a model already paid for.
 *
 * It reports and gates nothing: no run is refused and no ceiling lowered by
 * what it finds, and the base run still refuses a security check with no
 * readable result. It writes nothing outside a temporary directory it
 * removes, and records nothing: it has no run to record under.
 *
 * A manifest admission would refuse is refused here, before any sandbox, by
 * admission's own rules, so the only image a check can run is the one
 * declared for its kind (I4). A scan that did not finish, or whose report
 * could not be read, is said to be that, never clean (I5).
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SecurityCheckKind } from '@olympus-ai/integrity';
import { materialize } from '@olympus-ai/readiness';
import type { BuiltGraph } from './graph.js';
import { removeDependencyTrees } from '@olympus-ai/adapters';
import { adapterSetOf } from './run.js';
import { scanTree } from './scan.js';
import { isSecurityCheck, scannerFor } from './security.js';
import { parseManifest, securityProblems, unreadProblem, workspacePathProblems, type RequestProblem } from './validate.js';
import { readWorkspaceFile } from './workspace-file.js';

/** What one security check did, as the runtime observed it. No field is a model's or a scanner's own account (I2). */
export type SecurityPrecheckResult = {
  readonly checkId: string;
  readonly kind: SecurityCheckKind;
  /** The check's own timeout, which was the scan's wall clock. */
  readonly timeoutMs: number;
  readonly collectedBy: 'runtime';
} & (
  /** It ended inside its timeout with a report the runtime read. `findings` counts what the base already holds; none of them fails a run. */
  | { readonly outcome: 'finished'; readonly durationMs: number; readonly findings: number }
  /** It ended inside its timeout, and its exit code or its report is not one the runtime can read as a result. */
  | { readonly outcome: 'unreadable'; readonly durationMs: number; readonly exitCode: number; readonly detail: string }
  /** It produced nothing to judge: its sandbox was not provisioned, it was stopped at its timeout, or its report shows it could find nothing. */
  | { readonly outcome: 'no-result'; readonly at: 'provision' | 'exec'; readonly detail: string }
);

export type SecurityPrecheck =
  | {
    readonly ok: true;
    readonly commit: string;
    /** The manifest as the host read it, workspace-relative. */
    readonly manifest: string;
    /** One per security check the manifest pins, in its order. */
    readonly checks: readonly SecurityPrecheckResult[];
    /** Directories removed before the scans, as an install removes them: every one named as a dependency tree. */
    readonly removed: readonly string[];
    readonly collectedBy: 'runtime';
  }
  | { readonly ok: false; readonly problems: readonly RequestProblem[] };

export interface SecurityPrecheckOptions {
  /** The host's own: the sandbox, scanners, limits, and user a run's base scan runs with. */
  readonly components: BuiltGraph;
  /** The working copy the commit and the manifest are read from. Read, never written. */
  readonly checkout: string;
  /** A full commit object name, already resolved. */
  readonly commit: string;
  /** The manifest's path in the working copy, as `create --manifest` names it. */
  readonly manifest: string;
}

/** Whether every check in a pre-check finished with a readable report. */
export function precheckPassed(precheck: Extract<SecurityPrecheck, { ok: true }>): boolean {
  return precheck.checks.every((check) => check.outcome === 'finished');
}

/** The manifest's path by admission's rule for an artifact's: workspace-relative and inside it. */
function pathProblems(path: string): RequestProblem[] {
  const at = 'manifest';
  if (path.trim() === '') return [{ path: at, code: 'empty', message: `${at} must be a non-empty workspace-relative path` }];
  // Admission's own function for an artifact's path, so the two spell one rule (R97).
  return workspacePathProblems(at, path, "the manifest's path is workspace-relative");
}

/** The manifest's text, read as admission reads a run's artifacts and refused where admission refuses one (R97). */
async function readManifest(checkout: string, path: string): Promise<{ ok: true; text: string } | { ok: false; problem: RequestProblem }> {
  const read = await readWorkspaceFile(checkout, path);
  return read.ok ? { ok: true, text: new TextDecoder().decode(read.bytes) } : { ok: false, problem: unreadProblem('manifest', path, read) };
}

export async function securityPrecheck(options: SecurityPrecheckOptions): Promise<SecurityPrecheck> {
  const { components, checkout, commit } = options;
  const badPath = pathProblems(options.manifest);
  if (badPath.length > 0) return { ok: false, problems: badPath };
  const read = await readManifest(checkout, options.manifest);
  if (!read.ok) return { ok: false, problems: [read.problem] };
  let json: unknown;
  try {
    json = JSON.parse(read.text);
  } catch {
    return { ok: false, problems: [{ path: 'manifest', code: 'not-json', message: 'the verification manifest is not JSON' }] };
  }
  // Not alone: whether the manifest reproduces a failure is admission's to judge with the run's other files, and no security check's.
  const parsed = parseManifest(json, { alone: false });
  if (!parsed.ok) return { ok: false, problems: parsed.problems };

  const dir = await mkdtemp(join(tmpdir(), 'security-precheck-'));
  try {
    const tree = join(dir, 'tree');
    const { skipped } = await materialize(checkout, commit, tree);
    // A run's base refuses such a tree (a submodule), so no run from this commit would reach a scan; scanning the rest and calling it finished would say otherwise (I5).
    if (skipped.length > 0) {
      return { ok: false, problems: [{ path: 'commit', code: 'not-a-base', message: `the tree of ${commit} holds what a run's base cannot, so a run from it is refused before any scan: ${skipped.join('; ')}` }] };
    }
    // The scanners the commit's own stack is given, as admission reads them from a run's base.
    const set = await adapterSetOf(tree, components);
    const unscanned = securityProblems(parsed.checks, { secretScan: components.scanners.secretScan, staticAnalysis: set.staticAnalysis });
    if (unscanned.length > 0) return { ok: false, problems: unscanned };
    // All of an install a scan reads: the trees an install then puts in are left out of the scan's copy (D-R64-05).
    const removed = await removeDependencyTrees(tree, components.installers);

    const checks: SecurityPrecheckResult[] = [];
    for (const [index, check] of parsed.checks.entries()) {
      if (!isSecurityCheck(check)) continue;
      const scratch = join(dir, `scan-${String(index)}`);
      const scanner = scannerFor(check.kind, components.scanners);
      const scanned = await scanTree({
        sandbox: components.sandbox,
        tree,
        scratch: { dir: scratch, tree: join(scratch, 'tree'), config: join(scratch, 'config') },
        check,
        scanner,
        limits: components.profile === null ? null : components.profile.limits,
        user: components.workspaces.user,
        // Nothing was installed into this tree, so nothing in it is an install's and all of it is scanned.
        installed: [],
      });
      const named = { checkId: check.id, kind: check.kind, timeoutMs: check.timeoutMs, collectedBy: 'runtime' } as const;
      if (!scanned.ok) checks.push({ ...named, outcome: 'no-result', at: scanned.at, detail: scanned.reason });
      else if (scanned.result.findings === null) {
        const { exitCode, durationMs } = scanned.result;
        const detail = scanner.completed.includes(exitCode)
          ? `the scanner exited ${String(exitCode)} with a report the runtime could not read`
          : `the scanner exited ${String(exitCode)}, which is not an exit it ends a whole scan with`;
        checks.push({ ...named, outcome: 'unreadable', durationMs, exitCode, detail });
      } else checks.push({ ...named, outcome: 'finished', durationMs: scanned.result.durationMs, findings: scanned.result.findings.length });
    }
    return { ok: true, commit, manifest: options.manifest, checks, removed, collectedBy: 'runtime' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
