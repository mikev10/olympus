/**
 * Runtime validation of what a caller hands the runtime. `readonly`,
 * `boolean`, and `string` in the types say nothing about what arrives at run
 * time through a cast or from JavaScript, and the line reads these fields, so
 * a value it cannot trust is refused before anything is admitted, locked,
 * provisioned, or committed (I5). Each problem is a field path and a code a
 * machine reads, with a message for a person beside them.
 *
 * Two of the artifacts are parsed, not only hashed: the verification manifest
 * and the task graph. They are validated here, at admission, from the same
 * bytes whose hash the admission record keeps, and the station that locks each
 * refuses a lock whose hash differs (A-P4-03). So the manifest `verify` runs and
 * the graph `build` schedules are the ones validated here.
 */
import { isAbsolute, posix, win32 } from 'node:path';
import type { WorkspaceFileRead } from './workspace-file.js';
import { isAutonomyLevel, isPanelSeatId, PANEL_SEAT_INFIX, panelSeatId, REVIEWING_ROLES, SEAT_TASK_IDS, SECURITY_SEAT_SUFFIX, securitySeatId } from '@olympus-ai/core';
import type { Policy, RoleId, RunId, Task, TaskGraph, TaskId } from '@olympus-ai/core';
import type { SecurityScanner } from '@olympus-ai/adapters';
import { isRoleId } from '@olympus-ai/compiler';
import type { CheckKind, CheckSpec, DeclaredFailureExit, SecurityCheckKind, SecurityCheckSpec } from '@olympus-ai/integrity';
import type { RequestedArtifacts } from './run.js';

export type RequestProblemCode =
  /** A required list has no entries. */
  | 'missing'
  /** A property check's file registers no property with the base's property framework (R25). */
  | 'no-property'
  /** An admitted artifact's bytes changed between being read and being written into the base (D-R36a-10). */
  | 'changed'
  /** An admitted artifact the base commit holds with other bytes than the workspace does (D-R36a-10, #154). */
  | 'differs-from-commit'
  /** A string that must have content is blank, or is not a string. */
  | 'empty'
  /** A task's objective is blank, is not text, or is over `OBJECTIVE_MAX_BYTES` (A-R5a-04). */
  | 'objective-empty'
  | 'objective-too-long'
  /** A run id that is not one directory name, so neither the Vault nor the workspace store can hold it (D-P14-14). */
  | 'unusable'
  /** An id or a path is listed twice, or two artifact paths name one file (R103). */
  | 'duplicate'
  /** A request names more artifacts than `ARTIFACTS_MAX_COUNT` (R103). */
  | 'too-many'
  /** A request's artifacts hold more bytes together than `ARTIFACTS_MAX_BYTES` (R103). */
  | 'too-large'
  /** `workspace` must be an absolute path. */
  | 'not-absolute'
  /** An artifact path must be workspace-relative, not absolute. */
  | 'absolute'
  /** An artifact path contains a `..` segment and could leave the workspace. */
  | 'escapes'
  /** `CheckSpec.required` must be a boolean. */
  | 'not-boolean'
  /** `CheckSpec.command` must be an argument vector: an array of strings whose first names a program (A-P6-01). */
  | 'not-argv'
  /** `CheckSpec.expectedSuiteCount` must be a non-negative integer when present. */
  | 'not-integer'
  /** No check is required, so no check could fail the gate. */
  | 'none-required'
  /** An acceptance check does not declare `onBase` as `'fails'` or `'passes'`; there is no default (D-A-BF-01). */
  | 'undeclared'
  /** A check of a kind that does not run over the base declares `onBase`, which nothing would act on. */
  | 'not-declarable'
  /** No required acceptance or behavioral check is declared `'fails'`, so the run has nothing to show the change did. */
  | 'none-fails-on-base'
  /** `CheckSpec.kind` is not one of the kinds a check can be. */
  | 'not-a-kind'
  /** A field the check's kind does not take: a command on a suite check, tests on any other, a count an acceptance check's tests already fix (D-R15-04). */
  /** A plan names an environment no enabled `deploy-status` subscription lists (R30). */
  | 'not-subscribed'
  | 'not-applicable'
  /** A named test the runner would not read as one file: a `:` vitest takes for a line filter. */
  | 'not-runnable'
  /** A named test the base's test framework does not run as one exact suite, or a suite check over a base with no test framework (D-R15-04). */
  | 'unbound'
  /** The base declares dependencies the runtime cannot install: no registry granted, or a lockfile that is missing, unhashed, unsupported, or one of several (R34). */
  | 'not-installable'
  /** The base holds a directory or link named as a dependency tree, which a run's install replaces before any check runs, so its content would never be judged (R67). */
  | 'dependency-tree'
  /** `requestedLevel` is not one of 0, 1, 2, 3. */
  | 'not-a-level'
  /** `approvedCostUsd` is neither a finite number nor null. */
  | 'not-a-cost'
  /** An artifact could not be read from the workspace. */
  | 'unreadable'
  /** A commit whose tree holds what a run's base cannot, such as a submodule: the security pre-check refuses it as a run's base would (R64). */
  | 'not-a-base'
  /** An artifact that must be JSON is not. */
  | 'not-json'
  /** A task names a station no task may be scheduled at. */
  | 'bad-station'
  /** A task depends on a task the graph does not hold, or on one it may not depend on. */
  | 'bad-dependency'
  /** The graph's dependencies form a cycle, so it cannot finish. */
  | 'cycle'
  /** A build task no review task covers, so its work would reach integrate unreviewed. */
  | 'unreviewed'
  /** The policy does not validate. */
  | 'invalid-policy'
  /** The run drafts its observation plan and the host names no check reader to hold it to (R44b, #103). */
  | 'no-check-reader'
  /** No intake candidate has the id a run was asked from (A-R22-04). */
  | 'unknown-candidate'
  /** The run already has state: it was admitted once, and is resumed, not started again. A candidate that admitted a run already, too. */
  | 'already-admitted'
  /** The workspace store and the workspace lie one inside the other. */
  | 'overlaps'
  /** A role's egress allowlist names a host the git remote is reached on (D-I1b-05). */
  | 'reaches-git-remote'
  /** An admitted artifact is in a sensitive class: it is every seat's context, so it cannot be withheld (D-R10-09). */
  | 'sensitive-artifact'
  /** A security check's image is not pinned by digest, or is not the image declared for its kind (R17). */
  | 'not-pinned'
  /** A security check's `config` is neither text nor null, or is null for a scanner with no rules of its own. */
  | 'not-config'
  /** A security check, or a check naming a rule it denies, is optional; a check nothing holds the gate to is not a control (I5). */
  | 'not-required'
  /** A security part that is not one: neither `none` with its reason nor every field the part requires (R17). */
  | 'not-a-security-part'
  /** A run-requirements or questions part that is not one (R19). */
  | 'not-a-spec-part'
  /** A test drafter's declarations that are not: one entry per test file, of the fields a drafter judges (R60). */
  | 'not-a-declaration'
  /** A graph task named as a drafting seat is, which run state counts the seat under (R19). */
  | 'reserved'
  /** A task id, or a dependency naming one, outside the task id rule: `isTaskId` (R106). */
  | 'not-an-id'
  /** A task's role a role file could not be named for, so no role it names could be defined (R106). */
  | 'not-a-role-id'
  /** A build task named a role a review seat runs under, so its author could be the identity that reviews it (R9). */
  | 'reviewing-role'
  /** A path a draft would be written to already exists in the base (R19), or the run already has a base (gemini-3). */
  | 'exists'
  /** A test drafter or critic granted egress beyond the model relay, which would let it see the repository (R19, I3). */
  | 'not-black-box'
  /** A drafted acceptance manifest names a check of a kind a test drafter does not write: only acceptance and behavioral checks (R19). */
  | 'not-draftable'
  /** A drafted test no drafted check runs, or a check naming a test that was not drafted (R19). */
  | 'unreferenced'
  /** A drafted path the drafting role's policy grant does not cover (R19, I4, A-R19-11). */
  | 'outside-grant'
  /** An authorization rule of the spec's security part that no drafted or admitted check denies (R17, R19). */
  | 'denial-check-missing'
  /** An intent that is not a person's text from the principal's channel (R19, I7). */
  | 'not-an-intent'
  /** The roles or rubrics the run needs, or the drivers that seat a drafter or a critic, are not given (R19). */
  | 'unseated'
  /** An observation plan that does not hold its shape: a check that is not an app slug and an exact name, an empty list, or a rollback condition that indexes nothing (R8b, D-A-OB-11). */
  | 'invalid-plan'
  /** A bug-fix run's spec or tests supplied rather than drafted (A-R16-02). */
  | 'supplied'
  /** A template that is not a run template, one the policy does not list for a person's run, or not the candidate's (A-R16-02, I4). */
  | 'not-a-template' | 'not-granted' | 'not-the-candidates'
  /** A candidate a person dismissed, which admits no run (A-R16-05). */
  | 'dismissed'
  /** A `reproduces` declaration that is not `true`, or not beside `onBase: 'fails'` (A-R16-04). */
  | 'not-true' | 'not-fails'
  /** A bug-fix test draft with no required check declaring that it reproduces the defect (A-R16-04). */
  | 'no-reproduction'
  /**
   * Why a spec cannot be carried from the earlier run a request names (R74):
   * `not-a-run` is a name that is not `{ from: <run id> }`; `same-run` names
   * this run; `unknown-run` one this Vault does not hold; `not-drafted` one
   * whose spec was supplied; `carried` one that carried its own; `bug-fix` a
   * bug-fix run; `not-locked` one with no approved spec; `not-a-person` a spec
   * the policy approved; `not-the-lock` a store that does not hold what the
   * lock names; `not-a-spec-draft` an approved draft that is not a spec's four
   * files, each parsing; `stack-moved` a base whose derived facts differ from
   * the carried run requirements, or that derives none of a fact the earlier
   * base derived (R138); `stack-unrecorded` an earlier draft record that does
   * not hold what its base derived, over a base that derives fewer than all
   * three facts (R138).
   */
  | 'not-a-run' | 'same-run' | 'unknown-run' | 'not-drafted' | 'carried' | 'bug-fix' | 'not-locked' | 'not-a-person' | 'not-the-lock' | 'not-a-spec-draft' | 'stack-moved' | 'stack-unrecorded';

export interface RequestProblem {
  /** The field, as a path into the request or an artifact: `graph.tasks[1].dependsOn[0]`. */
  readonly path: string;
  readonly code: RequestProblemCode;
  readonly message: string;
}

/**
 * The most files a request's artifacts may name, counted across the spec,
 * the acceptance tests, and every single file (R103, D-R103-02). Each is a
 * file opened, hashed, written into the base, and recorded; the most any
 * example or fixture names is under twenty.
 */
export const ARTIFACTS_MAX_COUNT = 256;

/**
 * The most bytes a request's artifacts may hold together: sixteen files at
 * the most one may hold (`WORKSPACE_FILE_MAX_BYTES`). Every admitted byte is
 * written into the base and every tree built from it (R103, D-R103-02).
 */
export const ARTIFACTS_MAX_BYTES = 16 * 1024 * 1024;

type Report = (path: string, code: RequestProblemCode, message: string) => void;

function collector(): { problems: RequestProblem[]; report: Report } {
  const problems: RequestProblem[] = [];
  return { problems, report: (path, code, message) => problems.push({ path, code, message }) };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

export interface RequestFields {
  readonly runId: unknown;
  readonly baseCommit: unknown;
  readonly requestedLevel: unknown;
  readonly workspace: unknown;
  readonly artifacts: unknown;
  readonly approvedCostUsd: unknown;
}

/**
 * A run id names a directory in the Vault and in the workspace store, so it is
 * one path segment and nothing that could leave either. The same rule as
 * `LocalVault`'s, held here so an id neither can name is refused before
 * anything is written, a decision included (D-P14-01, D-P14-14).
 */
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Every reason the request's own fields cannot be admitted; empty when they can. The artifacts' contents are checked separately, once read. */
export function requestProblems(req: RequestFields): RequestProblem[] {
  const { problems, report } = collector();
  if (!isNonEmptyString(req.runId)) report('runId', 'empty', 'runId must be a non-empty string');
  else if (!RUN_ID.test(req.runId)) {
    report('runId', 'unusable', `runId must match ${String(RUN_ID)}; it names a directory and may not leave one`);
  }
  if (!isNonEmptyString(req.baseCommit)) report('baseCommit', 'empty', 'baseCommit must be a non-empty string');
  if (!isAutonomyLevel(req.requestedLevel)) report('requestedLevel', 'not-a-level', 'requestedLevel must be one of 0, 1, 2, 3');
  // Checked here as well as at the HTTP layer: a cost-unapproved refusal records this value (External review of P14, codex-4).
  if (req.approvedCostUsd !== null && (typeof req.approvedCostUsd !== 'number' || !Number.isFinite(req.approvedCostUsd))) {
    report('approvedCostUsd', 'not-a-cost', 'approvedCostUsd must be a finite number or null');
  }
  if (!isNonEmptyString(req.workspace) || !isAbsolute(req.workspace)) {
    report('workspace', 'not-absolute', 'workspace must be an absolute path');
  }
  artifactProblems(req.artifacts, report);
  return problems;
}

/**
 * Artifact paths are workspace-relative and stay inside it. The Vault and
 * every station resolve them against the workspace; an absolute path or a
 * `..` segment would let the two name different files. A path listed under
 * two artifacts is a duplicate, since the second station's lock of it would
 * be refused.
 *
 * The spec and the acceptance tests are each a list of paths or `'draft'`
 * (R19). A drafted spec's parts are drafted with it, so it names none; drafted
 * tests need the spec's run-requirements part, admitted with a supplied spec,
 * and carry their own acceptance manifest, so a supplied one is not named.
 */
/**
 * Why a path is not one inside the workspace, as it is spelled: absolute,
 * relative to a drive's own directory (`C:name`), or holding a `..`
 * segment. One rule for a run's artifacts and the pre-check's manifest
 * (R97). What the file system makes of a path that passes is
 * `readWorkspaceFile`'s to hold.
 */
export function workspacePathProblems(at: string, path: string, rule: string): RequestProblem[] {
  const problems: RequestProblem[] = [];
  if (posix.isAbsolute(path) || win32.isAbsolute(path)) problems.push({ path: at, code: 'absolute', message: `${at}: '${path}' is absolute; ${rule}` });
  // `C:spec.md` resolves against that drive's current directory, never against the workspace.
  else if (/^[A-Za-z]:/u.test(path)) problems.push({ path: at, code: 'absolute', message: `${at}: '${path}' names a drive; ${rule}` });
  if (path.split(/[\\/]/).includes('..')) problems.push({ path: at, code: 'escapes', message: `${at}: '${path}' contains a '..' segment and could leave the workspace` });
  return problems;
}

/** A refusal to read a file of the workspace, in the words admission and the pre-check both give it (R97). */
export function unreadProblem(at: string, path: string, refused: Extract<WorkspaceFileRead, { ok: false }>): RequestProblem {
  const message = refused.code === 'escapes'
    ? `${at}: '${path}' is a link, or lies under one, that leads out of the workspace`
    : `${at}: '${path}' cannot be read from the workspace${refused.why === '' ? '' : `: ${refused.why}`}`;
  return { path: at, code: refused.code, message };
}

function artifactProblems(artifacts: unknown, report: Report): void {
  if (typeof artifacts !== 'object' || artifacts === null) {
    report('artifacts', 'missing', 'artifacts must name the spec, the acceptance tests, the verification manifest, and the task graph');
    return;
  }
  const a = artifacts as Partial<Record<keyof RequestedArtifacts, unknown>>;
  // Counted before any one is looked at: a request of thousands of names is answered once, not once a name (D-R103-04).
  const count = artifactCount(a);
  if (count > ARTIFACTS_MAX_COUNT) {
    report('artifacts', 'too-many', `artifacts name ${String(count)} files, and a request may name at most ${String(ARTIFACTS_MAX_COUNT)}`);
    return;
  }
  const seen = new Set<string>();
  const one = (at: string, path: unknown): void => {
    if (!isNonEmptyString(path)) {
      report(at, 'empty', `${at} must be a non-empty workspace-relative path`);
      return;
    }
    for (const problem of workspacePathProblems(at, path, 'artifact paths are workspace-relative')) report(problem.path, problem.code, problem.message);
    if (seen.has(path)) report(at, 'duplicate', `${at}: '${path}' is listed twice`);
    seen.add(path);
  };
  // A spec carried from an earlier run is named by that run alone: `{ from: <run id> }`, and nothing beside it (R74).
  const carried = typeof a.spec === 'object' && a.spec !== null && !Array.isArray(a.spec);
  if (carried) {
    const named = a.spec as Record<string, unknown>;
    const keys = Object.keys(named);
    if (keys.length !== 1 || keys[0] !== 'from' || typeof named.from !== 'string' || !RUN_ID.test(named.from)) {
      report('artifacts.spec', 'not-a-run', `artifacts.spec names an earlier run as { from: <run id> }, the id matching ${String(RUN_ID)}, and nothing else`);
    }
  }
  for (const list of ['spec', 'acceptanceTests'] as const) {
    const paths = a[list];
    if (paths === 'draft' || (list === 'spec' && carried)) continue;
    if (!Array.isArray(paths) || paths.length === 0) {
      report(`artifacts.${list}`, 'missing', `artifacts.${list} must name at least one file; nothing locked is not a lock`);
      continue;
    }
    const entries: readonly unknown[] = paths;
    // By index, not forEach: a hole is a name that is not a path, and forEach would skip it (review, codex-4).
    for (let i = 0; i < entries.length; i += 1) one(`artifacts.${list}[${String(i)}]`, entries[i]);
  }
  one('artifacts.verificationManifest', a.verificationManifest);
  one('artifacts.taskGraph', a.taskGraph);
  const testsDrafted = a.acceptanceTests === 'draft';
  if (a.acceptanceManifest !== undefined) {
    if (testsDrafted) report('artifacts.acceptanceManifest', 'not-applicable', 'drafted acceptance tests carry their own acceptance manifest; a supplied one is not named beside them');
    else one('artifacts.acceptanceManifest', a.acceptanceManifest);
  }
  // The plan is drafted exactly when the tests are, under one approval (R8b, D-A-OB-12).
  const plan = a.observationPlan;
  if (plan === 'draft') {
    if (!testsDrafted) report('artifacts.observationPlan', 'not-applicable', 'a plan is drafted with drafted acceptance tests; supplied tests come with a supplied plan');
  } else if (plan !== undefined) {
    if (testsDrafted) report('artifacts.observationPlan', 'not-applicable', "drafted acceptance tests draft their plan; it is 'draft', never a supplied file");
    else one('artifacts.observationPlan', plan);
  }
  const parts = a.specParts;
  const named = new Set<string>();
  if (parts !== undefined) {
    if (typeof parts !== 'object' || parts === null || Array.isArray(parts)) {
      report('artifacts.specParts', 'empty', 'artifacts.specParts must be an object naming each part\'s file');
    } else {
      const p = parts as Record<string, unknown>;
      for (const key of Object.keys(p)) {
        if (key !== 'security' && key !== 'runRequirements' && key !== 'questions') {
          report(`artifacts.specParts.${key}`, 'not-applicable', `artifacts.specParts.${key} is not a part a spec carries: security, runRequirements, and questions are`);
        } else if (a.spec === 'draft') {
          report(`artifacts.specParts.${key}`, 'not-applicable', `artifacts.specParts.${key} is named for a drafted spec, whose parts are drafted with it`);
        } else if (carried) {
          report(`artifacts.specParts.${key}`, 'not-applicable', `artifacts.specParts.${key} is named for a carried spec, whose parts come with it from the run that drafted it`);
        } else if (p[key] !== undefined) {
          one(`artifacts.specParts.${key}`, p[key]);
          named.add(key);
        }
      }
    }
  }
  if (testsDrafted && a.spec !== 'draft' && !carried && !named.has('runRequirements')) {
    report('artifacts.specParts.runRequirements', 'missing', 'drafted acceptance tests need the spec\'s run-requirements part: it is the test drafter\'s only view of the repository');
  }
}

/** Every file the artifacts name: each entry of the two lists, whatever it holds, and each single file. A drafted artifact names none. */
function artifactCount(a: Partial<Record<keyof RequestedArtifacts, unknown>>): number {
  const listed = (value: unknown): number => (Array.isArray(value) ? value.length : 0);
  const single = (value: unknown): number => (value === undefined ? 0 : 1);
  // Only the task graph and the observation plan are drafted; elsewhere 'draft' names a file (review, codex-3 and gemini-1).
  const draftable = (value: unknown): number => (value === 'draft' ? 0 : single(value));
  const parts = a.specParts;
  const partCount = typeof parts === 'object' && parts !== null && !Array.isArray(parts) ? Object.values(parts as Record<string, unknown>).filter((v) => v !== undefined).length : 0;
  return listed(a.spec) + listed(a.acceptanceTests) + single(a.verificationManifest) + draftable(a.taskGraph) + single(a.acceptanceManifest) + draftable(a.observationPlan) + partCount;
}

/**
 * The merged checks of the verification manifest and an acceptance manifest
 * (R19): ids distinct across both, and at least one required check that
 * reproduces the change, which either manifest may hold.
 */
export function mergedCheckProblems(verification: readonly CheckSpec[], acceptance: readonly CheckSpec[]): RequestProblem[] {
  const { problems, report } = collector();
  const ids = new Set(verification.map((c) => c.id));
  acceptance.forEach((check, i) => {
    if (ids.has(check.id)) report(`acceptanceManifest.checks[${String(i)}].id`, 'duplicate', `'${check.id}' is also a check of the verification manifest; a duplicate id lets one result stand in for another`);
  });
  const merged = [...verification, ...acceptance];
  if (!merged.some((c) => c.required && (c.kind === 'acceptance' || c.kind === 'behavioral') && c.onBase === 'fails')) {
    report('manifest.checks', 'none-fails-on-base', "at least one required acceptance or behavioral check must declare onBase 'fails'; a run with nothing failing before the change has nothing to show the change did");
  }
  return problems;
}

/**
 * The manifest's checks, or the problems that keep it from being one. A
 * manifest read beside an acceptance manifest is not held alone to having a
 * reproduction: the two are held to it together (`mergedCheckProblems`, R19).
 */
export function parseManifest(value: unknown, options: { readonly alone: boolean } = { alone: true }): { ok: true; checks: CheckSpec[] } | { ok: false; problems: RequestProblem[] } {
  const { problems, report } = collector();
  const checks = typeof value === 'object' && value !== null && 'checks' in value ? value.checks : undefined;
  checkProblems(checks, report, options.alone);
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    checks: (checks as CheckSpec[]).map((check): CheckSpec => {
      if (check.kind === 'acceptance' || check.kind === 'property') {
        const [first, ...rest] = check.tests;
        const tests: readonly [string, ...string[]] = [first, ...rest];
        return { ...check, tests };
      }
      if (check.kind === 'unit' || isSecuritySpec(check)) return { ...check };
      const [program, ...args] = check.command;
      return { ...check, command: [program, ...args] };
    }),
  };
}

const CHECK_KINDS: ReadonlySet<string> = new Set<CheckKind>(['compile', 'typecheck', 'lint', 'unit', 'acceptance', 'behavioral', 'coverage', 'mutation', 'property', 'secret-scan', 'static-analysis']);

/** The range of a property check's seed: a 32-bit signed integer, the generator's own. */
const SEED_MIN = -(2 ** 31);
const SEED_MAX = 2 ** 31 - 1;

/**
 * A property check's pin: the seed, a 32-bit signed integer, and the cases
 * every property must run, a positive integer (R25). Neither is defaulted:
 * a seed the runtime chose would not be the one a rerun reaches.
 */
function propertyPinProblems(c: { seed?: unknown; numRuns?: unknown }, at: string, report: Report): void {
  if (!(typeof c.seed === 'number' && Number.isInteger(c.seed) && c.seed >= SEED_MIN && c.seed <= SEED_MAX)) {
    report(`${at}.seed`, 'not-integer', `${at}.seed must be a 32-bit signed integer; a property check pins the seed its verdict is reproduced from`);
  }
  if (!(typeof c.numRuns === 'number' && Number.isInteger(c.numRuns) && c.numRuns > 0)) {
    report(`${at}.numRuns`, 'not-integer', `${at}.numRuns must be a positive integer; a property check pins the cases every property must run`);
  }
}

/** The kinds a scanner runs, whose invocation is the runtime's and whose image and rules the manifest pins (D-R17-01). */
const SECURITY_KINDS: ReadonlySet<string> = new Set<SecurityCheckKind>(['secret-scan', 'static-analysis']);

function isSecuritySpec(check: CheckSpec): check is SecurityCheckSpec {
  return SECURITY_KINDS.has(check.kind);
}

/** An image pinned by digest: a name, `@sha256:`, and 64 lowercase hex digits. A tag can be moved; a digest cannot. */
const PINNED_IMAGE = /^[^\s@]+@sha256:[0-9a-f]{64}$/;

/**
 * A security check's own fields: an image pinned by digest, rules as text or
 * null, required, and no command, since the scanner's arguments are the
 * runtime's (D-R17-01). Whether the image is the one declared for the kind
 * is admission's, which knows the stack's scanners.
 */
function securityFieldProblems(c: Partial<Record<keyof SecurityCheckSpec, unknown>>, at: string, report: Report): void {
  if (typeof c.image !== 'string' || !PINNED_IMAGE.test(c.image)) {
    report(`${at}.image`, 'not-pinned', `${at}.image must be an image pinned by digest, name@sha256:<64 hex>; a tag is not a pin`);
  }
  if (c.config !== null && typeof c.config !== 'string') {
    report(`${at}.config`, 'not-config', `${at}.config must be the scanner's rules as text, or null for the image's own`);
  }
  if (c.required === false) {
    report(`${at}.required`, 'not-required', `${at} is a ${String(c.kind)} check, and must be required: a scanner whose findings hold nothing is not a control`);
  }
}

/**
 * Every security check the manifest must pin and every image it may: a
 * `secret-scan` check of the secret scanner's image, and, where the stack
 * has a static-analysis scanner, a `static-analysis` check of its image,
 * each refused naming the kind (I5). A check pins no rules only where its
 * scanner has rules of its own, and rules it does pin hold at least one
 * rule, as its scanner counts them (R47).
 */
export function securityProblems(
  checks: readonly CheckSpec[],
  scanners: { readonly secretScan: SecurityScanner; readonly staticAnalysis: SecurityScanner | null },
): RequestProblem[] {
  const { problems, report } = collector();
  const declared: Readonly<Record<SecurityCheckKind, SecurityScanner | null>> = {
    'secret-scan': scanners.secretScan,
    'static-analysis': scanners.staticAnalysis,
  };
  const pinned = new Set<SecurityCheckKind>();
  checks.forEach((check, i) => {
    if (check.kind !== 'secret-scan' && check.kind !== 'static-analysis') return;
    const at = `manifest.checks[${String(i)}]`;
    pinned.add(check.kind);
    const scanner = declared[check.kind];
    if (scanner === null) {
      report(`${at}.kind`, 'unbound', `${at} is a static-analysis check, and the base's stack has no static-analysis scanner to run it`);
      return;
    }
    if (check.image !== scanner.image) {
      report(`${at}.image`, 'not-pinned', `${at}.image is ${check.image}; a ${check.kind} check runs ${scanner.image}, the image declared for its kind`);
    }
    if (check.config === null && scanner.defaultConfig === null) {
      report(`${at}.config`, 'not-config', `${at}.config is null, and the ${check.kind} scanner has no rules of its own; the check must pin them`);
    }
    // Rules that hold none: the scan would find nothing whatever the tree holds, and read as clean (I5, R47).
    const empty = typeof check.config === 'string' ? scanner.rulesProblem(check.config) : null;
    if (empty !== null) {
      report(`${at}.config`, 'not-config', `${at}.config pins the ${check.kind} scanner's rules, and its rules ${empty}; a scan that runs no rule finds nothing whatever the tree holds`);
    }
  });
  for (const kind of ['secret-scan', 'static-analysis'] as const) {
    if (declared[kind] !== null && !pinned.has(kind)) {
      report('manifest.checks', 'missing', `manifest.checks pins no ${kind} check; every run is scanned for it`);
    }
  }
  return problems;
}

/**
 * The files an acceptance check runs: workspace-relative, inside it, each
 * once, and each a single file to the runner. That each is an admitted
 * acceptance test the base's framework runs as one suite is admission's,
 * which reads the base (D-R15-04).
 */
function testsProblems(tests: unknown, at: string, report: Report): void {
  if (!Array.isArray(tests) || tests.length === 0) {
    report(at, 'missing', `${at} must name at least one locked acceptance test; a check that runs no test shows nothing`);
    return;
  }
  const list: readonly unknown[] = tests;
  const seen = new Set<string>();
  list.forEach((test, i) => {
    const one = `${at}[${String(i)}]`;
    if (!isNonEmptyString(test)) report(one, 'empty', `${one} must be a non-empty workspace-relative path`);
    else if (posix.isAbsolute(test) || win32.isAbsolute(test)) report(one, 'absolute', `${one}: '${test}' must be relative to the workspace`);
    else if (test.split(/[\\/]/).includes('..')) report(one, 'escapes', `${one}: '${test}' contains a '..' segment and could leave the workspace`);
    else if (test.includes('\\')) report(one, 'not-runnable', `${one}: '${test}' must use '/' separators, as the runner's sandbox does`);
    else if (test.includes(':')) report(one, 'not-runnable', `${one}: '${test}' contains ':', which vitest reads as a line filter rather than part of a file`);
    else if (seen.has(test)) report(one, 'duplicate', `${one}: '${test}' is listed twice`);
    else seen.add(test);
  });
}

/**
 * I5: a command is run exactly as pinned or not at all. A string would need a
 * grammar the runtime invents, and a vector with a non-string in it has no
 * exact form to run, so both are refused rather than approximated (A-P6-01).
 */
function commandProblems(command: unknown, at: string, report: Report): void {
  if (!Array.isArray(command)) {
    report(at, 'not-argv', `${at} must be an argument vector, an array of strings; a string would need a grammar the runtime would have to invent`);
    return;
  }
  const argv: readonly unknown[] = command;
  if (argv.length === 0) {
    report(at, 'empty', `${at} is an empty argument vector; there is no program to run`);
    return;
  }
  const bad = argv.findIndex((arg) => typeof arg !== 'string');
  if (bad !== -1) report(`${at}[${String(bad)}]`, 'not-argv', `${at}[${String(bad)}] is not a string; an argument vector has no other element`);
  else if (!isNonEmptyString(argv[0])) report(`${at}[0]`, 'empty', `${at}[0] must name the program to run`);
}

/**
 * The fields the verdict reads: id (unique), kind (a known one), command
 * (every kind but a suite kind), tests (an acceptance check's), required (a
 * boolean), expectedSuiteCount (an integer when present, never on an
 * acceptance check), and what each acceptance
 * check, and any behavioral check that declares one, does on the base
 * (D-A-BF-01, D-R15-02).
 */
function checkProblems(checks: unknown, report: Report, alone: boolean): void {
  if (!Array.isArray(checks) || checks.length === 0) {
    report('manifest.checks', 'missing', 'manifest.checks must name at least one check; no check is not a verification');
    return;
  }
  const list: readonly unknown[] = checks;
  const seen = new Set<string>();
  let required = 0;
  let reproduces = 0;
  list.forEach((check, i) => {
    const at = `manifest.checks[${String(i)}]`;
    if (typeof check !== 'object' || check === null) {
      report(at, 'empty', `${at} must be a CheckSpec`);
      return;
    }
    const c = check as Partial<Record<keyof CheckSpec, unknown>>;
    if (!isNonEmptyString(c.id)) report(`${at}.id`, 'empty', `${at}.id must be a non-empty string`);
    else if (seen.has(c.id)) {
      report(`${at}.id`, 'duplicate', `${at}.id '${c.id}' is listed twice; a duplicate id lets one result stand in for another`);
    } else seen.add(c.id);
    if (typeof c.kind !== 'string' || !CHECK_KINDS.has(c.kind)) {
      report(`${at}.kind`, 'not-a-kind', `${at}.kind must be one of ${[...CHECK_KINDS].join(', ')}`);
    }
    // A suite check's result is a test runner's, and the runner is the runtime's to start: a pinned
    // command could be anything, and the suites counted would then be an inventory of the tree (D-R15-04).
    const suite = c.kind === 'unit' || c.kind === 'acceptance' || c.kind === 'property';
    const security = typeof c.kind === 'string' && SECURITY_KINDS.has(c.kind);
    if (suite && c.command !== undefined) {
      report(`${at}.command`, 'not-applicable', `${at} is a ${String(c.kind)} check, which pins no command: the runtime runs the base's test framework itself`);
    } else if (security && c.command !== undefined) {
      report(`${at}.command`, 'not-applicable', `${at} is a ${String(c.kind)} check, which pins no command: the runtime runs the scanner its image is declared for`);
    } else if (!suite && !security) commandProblems(c.command, `${at}.command`, report);
    const s = check as Partial<Record<keyof SecurityCheckSpec, unknown>>;
    if (security) securityFieldProblems(s, at, report);
    else {
      for (const field of ['image', 'config'] as const) {
        if (s[field] !== undefined) report(`${at}.${field}`, 'not-applicable', `${at}.${field} is named on a check that is not a security check`);
      }
    }
    const denies = (check as { deniesRule?: unknown }).deniesRule;
    if (denies !== undefined) {
      if (c.kind !== 'acceptance' && c.kind !== 'behavioral' && c.kind !== 'property') {
        report(`${at}.deniesRule`, 'not-applicable', `${at}.deniesRule is named on a check that is not an acceptance, behavioral, or property check; a denial is exercised by a locked check`);
      } else if (!isNonEmptyString(denies)) report(`${at}.deniesRule`, 'empty', `${at}.deniesRule must name an authorization rule of the spec's security part`);
      // An optional denial check can fail every verify and stop nothing, yet still satisfy test-design (codex-2, gemini-1).
      else if (c.required === false) report(`${at}.required`, 'not-required', `${at} names a rule it denies, so it must be required; an optional check holds the gate to nothing`);
    }
    // A reproduction is a check the base run shows failing, so it declares that it fails there (A-R16-04, D-R16-05).
    const repro = (check as { reproduces?: unknown }).reproduces;
    if (repro !== undefined) {
      if (c.kind !== 'acceptance' && c.kind !== 'behavioral') {
        report(`${at}.reproduces`, 'not-applicable', `${at}.reproduces is declared on a check that is neither an acceptance nor a behavioral check; only a check that runs on the base can reproduce a defect`);
      } else if (repro !== true) report(`${at}.reproduces`, 'not-true', `${at}.reproduces is true or absent`);
      else if (c.onBase !== 'fails') report(`${at}.onBase`, 'not-fails', `${at} declares that it reproduces the defect, so it declares onBase 'fails'`);
    }
    // The failure code is one number, so a manifest cannot name an exit a file that never loaded also gives (R44a).
    const failsWith = (check as { failsWith?: unknown }).failsWith;
    if (failsWith !== undefined) {
      if (c.kind !== 'behavioral') report(`${at}.failsWith`, 'not-applicable', `${at}.failsWith is named on a check that is not a behavioral check; a runner reports what its tests did`);
      else if (failsWith !== DECLARED_FAILURE_EXIT) report(`${at}.failsWith`, 'not-integer', `${at}.failsWith is ${String(DECLARED_FAILURE_EXIT)} or absent: the one exit a check chooses and no load failure gives`);
    }
    if (c.kind === 'acceptance' || c.kind === 'property') testsProblems(c.tests, `${at}.tests`, report);
    else if (c.tests !== undefined) {
      report(`${at}.tests`, 'not-applicable', `${at}.tests is named on a check that is neither an acceptance nor a property check; no other kind runs named tests`);
    }
    const pin = check as { seed?: unknown; numRuns?: unknown };
    if (c.kind === 'property') propertyPinProblems(pin, at, report);
    else {
      for (const field of ['seed', 'numRuns'] as const) {
        if (pin[field] !== undefined) report(`${at}.${field}`, 'not-applicable', `${at}.${field} is named on a check that is not a property check`);
      }
    }
    if (typeof c.required !== 'boolean') {
      report(`${at}.required`, 'not-boolean', `${at}.required must be a boolean, not ${typeof c.required}`);
    } else if (c.required) required += 1;
    const count = c.expectedSuiteCount;
    if ((c.kind === 'acceptance' || c.kind === 'property') && count !== undefined) {
      report(`${at}.expectedSuiteCount`, 'not-applicable', `${at}.expectedSuiteCount restates its tests: a ${c.kind} check's runner must load every test it names`);
    } else if (count !== undefined && !(typeof count === 'number' && Number.isInteger(count) && count >= 0)) {
      report(`${at}.expectedSuiteCount`, 'not-integer', `${at}.expectedSuiteCount must be a non-negative integer when present`);
    }
    // I5: no default. A check that may pass on the base is a guard and says so; silence is not a declaration.
    const declarable = c.kind === 'acceptance' || c.kind === 'property' || c.kind === 'behavioral';
    if (!declarable && c.onBase !== undefined) {
      report(`${at}.onBase`, 'not-declarable', `${at}.onBase is declared on a check that is not an acceptance, property, or behavioral check; no other kind runs on the base`);
    } else if (c.kind === 'acceptance' || c.kind === 'property' || c.onBase !== undefined || denies !== undefined) {
      // A denial check gets the base run any acceptance check gets, so it declares what the base does (codex-2).
      if (c.onBase !== 'fails' && c.onBase !== 'passes') {
        report(`${at}.onBase`, 'undeclared', `${at} must declare onBase as 'fails' or 'passes'; there is no default`);
      } else if (c.onBase === 'fails' && c.required === true) reproduces += 1;
    }
    // The timeout is the wall clock of the sandbox the check runs in, so it must be one (codex-7).
    const timeout = c.timeoutMs;
    if (!(typeof timeout === 'number' && Number.isInteger(timeout) && timeout > 0)) {
      report(`${at}.timeoutMs`, 'not-integer', `${at}.timeoutMs must be a positive integer of milliseconds`);
    }
  });
  if (required === 0) {
    report('manifest.checks', 'none-required', 'manifest.checks: at least one check must be required; a gate no check can fail is not a gate');
  }
  // An optional check does not hold verify's gate, so it cannot show what the change did (D-R15-01).
  if (reproduces === 0 && alone) {
    report('manifest.checks', 'none-fails-on-base', "manifest.checks: at least one required acceptance or behavioral check must declare onBase 'fails'; a run with nothing failing before the change has nothing to show the change did");
  }
}

/**
 * What a run's template requires of its checks' `reproduces` declarations
 * (A-R16-04): a bug-fix run's drafted tests need a required check declaring
 * it; no other run, and no supplied check, may declare one, since a supplied
 * check is written by someone who could have read the report (D-A-BF-02).
 * `at` names the manifest the problems are reported at.
 */
export function reproductionProblems(checks: readonly CheckSpec[], bugFix: boolean, at: string, supplied: boolean): RequestProblem[] {
  const declaring = checks.filter((c) => (c.kind === 'acceptance' || c.kind === 'behavioral') && c.reproduces === true);
  if (!bugFix || supplied) {
    const why = bugFix ? "a bug-fix run's reproduction is drafted from the locked spec, and this check was supplied" : 'this run is not a bug fix';
    return declaring.map((c) => ({ path: `${at}#${c.id}.reproduces`, code: 'not-applicable', message: `'${c.id}' declares that it reproduces a defect, and ${why}` }));
  }
  if (declaring.some((c) => c.required)) return [];
  return [{ path: `${at}.checks`, code: 'no-reproduction', message: "a bug-fix run needs a required check that declares reproduces: true and onBase 'fails': the runtime running it over the unchanged tree is the reproduction" }];
}

/** The most bytes of UTF-8 a task's objective may hold: it reaches a builder in its context (A-R5a-04). */
export const OBJECTIVE_MAX_BYTES = 2048;

/** The exit a behavioral check carrying `failsWith` fails with (R44a): the type holds the number, and this is its one value. */
export const DECLARED_FAILURE_EXIT: DeclaredFailureExit = 40;

/**
 * A task id is ASCII letters, digits, `.`, `_` and `-`, beginning with a
 * letter or a digit: the run id's alphabet (R106, D-R106-02). It names the
 * directory a task's attempts run in and opens every prompt suffix a seat is
 * given, so it holds no separator, no line break and no control character,
 * and no id is made only of dots.
 */
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** The most characters a task id a graph names may hold. The security seat beside a review adds `.security` to its id. */
export const TASK_ID_MAX_LENGTH = 64;

/**
 * A name native Windows keeps for a device, as the part of a file name
 * before its first dot: a task's attempt directory `nul.1` is not one it
 * makes (D-R106-04).
 */
const DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/** The first character of `text` outside `allowed`, as a code point a person can read without it being printed, and its place. */
function firstOutside(text: string, allowed: RegExp): string {
  let place = 0;
  for (const char of text) {
    place += 1;
    if (!allowed.test(char)) {
      const point = char.codePointAt(0) ?? 0;
      return `U+${point.toString(16).toUpperCase().padStart(4, '0')} at character ${String(place)}`;
    }
  }
  return 'no character outside it';
}

/** Why `id` is not a task id a graph may name, in words that never quote it; `null` when it is one. */
function taskIdFault(id: string): string | null {
  if (!TASK_ID.test(id)) {
    const first = id.charAt(0);
    if (first === '.' || first === '_' || first === '-') return `begins with '${first}'; a task id begins with a letter or a digit`;
    return `holds ${firstOutside(id, /[A-Za-z0-9._-]/)}, outside the letters, digits, '.', '_' and '-' a task id is made of`;
  }
  if (id.length > TASK_ID_MAX_LENGTH) return `is ${String(id.length)} characters, over the ${String(TASK_ID_MAX_LENGTH)} a task id may hold`;
  if (DEVICE_NAME.test(id.split('.')[0] ?? '')) return 'begins, before its first dot, with a name native Windows keeps for a device, so the directory its attempts run in could not be made there';
  return null;
}

/** Whether `id` may name a task in a graph: letters, digits, `.`, `_` and `-`, beginning with a letter or a digit, at most `TASK_ID_MAX_LENGTH` characters, and no Windows device name (R106). */
export function isTaskId(id: string): boolean {
  return taskIdFault(id) === null;
}

/** Why `role` is not one a role file could be named for, in words that never quote it (R106, D-R106-05). */
function roleIdFault(role: string): string {
  const rule = 'a role is named as its role file is: lowercase words of letters and digits joined by single hyphens, at most 64 characters';
  return /^[a-z0-9-]*$/.test(role) ? `is not a role id; ${rule}` : `holds ${firstOutside(role, /[a-z0-9-]/)}; ${rule}`;
}

/** Ids compared as a file system that ignores case compares them, since an id names a directory (D-R106-03). */
function folded(id: string): string {
  return id.toLowerCase();
}

export interface GraphBinding {
  readonly runId: RunId;
  readonly baseCommit: string;
  readonly workspace: string;
  /**
   * How many seats `review` holds for each review task: the policy's panel,
   * or 1 where it names none (R31). Every caller says it, from the policy the
   * run was admitted with, so an admitted, a drafted and a resumed graph
   * derive the same seats (D-R31-01).
   */
  readonly reviewSeats: number;
}

/** The seats each review task holds under `policy`: its panel's, or one reviewer (R31). A policy resolved before R31 names none. */
export function reviewSeatsOf(policy: { readonly reviewPanel?: Policy['reviewPanel'] }): number {
  return policy.reviewPanel == null ? 1 : policy.reviewPanel.families.length;
}

/**
 * The task graph, bound to its run, or the problems that keep it from being
 * one. At M1 a graph schedules `build` and `review` tasks only. A build task
 * depends only on build tasks; a review task depends on at least one build
 * task and on nothing else; every build task is covered by a review task, so
 * no work reaches `integrate` unreviewed; and the dependencies are acyclic, so
 * the graph can finish. A build task may state its objective, in bounded
 * text; a review task states none, since no review seat is given one
 * (A-R5a-04).
 */
export function parseGraph(value: unknown, bind: GraphBinding): { ok: true; graph: TaskGraph } | { ok: false; problems: RequestProblem[] } {
  const { problems, report } = collector();
  const raw = typeof value === 'object' && value !== null && 'tasks' in value ? value.tasks : undefined;
  if (!Array.isArray(raw) || raw.length === 0) {
    report('graph.tasks', 'missing', 'graph.tasks must hold at least one task');
    return { ok: false, problems };
  }
  const entries: readonly unknown[] = raw;
  // Compared without case, as the directories they name are on a file system that ignores it (D-R106-03).
  const ids = new Set<string>();
  const seats = SEAT_TASK_IDS.map(folded);
  const stationOf = new Map<string, string>();
  entries.forEach((entry, i) => {
    const t = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
    const at = `graph.tasks[${String(i)}]`;
    // Every rule below that quotes an id or a role runs only on one the rule before it held (R106).
    const idFault = isNonEmptyString(t.id) ? taskIdFault(t.id) : null;
    if (!isNonEmptyString(t.id)) report(`${at}.id`, 'empty', `${at}.id must be a non-empty string`);
    else if (idFault !== null) report(`${at}.id`, 'not-an-id', `${at}.id ${idFault} (R106)`);
    else if (seats.includes(folded(t.id))) report(`${at}.id`, 'reserved', `${at}.id '${t.id}' is a drafting seat's id in run state; a graph task may not use it (R19)`);
    else if (folded(t.id).endsWith(SECURITY_SEAT_SUFFIX)) report(`${at}.id`, 'reserved', `${at}.id '${t.id}' ends '${SECURITY_SEAT_SUFFIX}', which names the security seat beside a review task; a graph task may not use it (R9)`);
    else if (isPanelSeatId(t.id)) report(`${at}.id`, 'reserved', `${at}.id '${t.id}' ends '${PANEL_SEAT_INFIX}' and a number, which names a review panel's seat beside a review task; a graph task may not use it (R31)`);
    else if (ids.has(folded(t.id))) report(`${at}.id`, 'duplicate', `${at}.id '${t.id}' is listed twice, as ids that differ only in case are the same id`);
    else {
      ids.add(folded(t.id));
      if (typeof t.station === 'string') stationOf.set(t.id, t.station);
    }
    if (t.station !== 'build' && t.station !== 'review') {
      report(`${at}.station`, 'bad-station', `${at}.station must be 'build' or 'review'; M1 schedules tasks at no other station`);
    }
    if (!isNonEmptyString(t.role)) report(`${at}.role`, 'empty', `${at}.role must be a non-empty string`);
    else if (!isRoleId(t.role)) report(`${at}.role`, 'not-a-role-id', `${at}.role ${roleIdFault(t.role)} (R106)`);
    // An author running as a reviewer would be the identity that reviews its own change (R9, D-R9-04).
    else if (t.station === 'build' && REVIEWING_ROLES.includes(t.role)) {
      report(`${at}.role`, 'reviewing-role', `${at}.role '${t.role}' is a role a review seat runs under; a build task may not author under it (R9)`);
    }
    if (!Array.isArray(t.dependsOn) || !t.dependsOn.every(isNonEmptyString)) {
      report(`${at}.dependsOn`, 'empty', `${at}.dependsOn must be a list of task ids`);
    } else {
      // A dependency names an id, and the message that says it names no task quotes it, so it is held first.
      t.dependsOn.forEach((dep, j) => {
        const fault = taskIdFault(dep);
        if (fault !== null) report(`${at}.dependsOn[${String(j)}]`, 'not-an-id', `${at}.dependsOn[${String(j)}] ${fault} (R106)`);
      });
    }
    if (!Array.isArray(t.dependencySet) || t.dependencySet.length === 0 || !t.dependencySet.every(isNonEmptyString)) {
      report(`${at}.dependencySet`, 'missing', `${at}.dependencySet must name at least one glob`);
    }
    if (t.objective !== undefined && t.objective !== null) {
      if (t.station === 'review') report(`${at}.objective`, 'not-applicable', `${at}.objective: a review task states no objective; a review seat is never given one`);
      else if (typeof t.objective !== 'string' || t.objective.trim() === '') report(`${at}.objective`, 'objective-empty', `${at}.objective must be text saying what the task delivers`);
      else if (Buffer.byteLength(t.objective, 'utf8') > OBJECTIVE_MAX_BYTES) {
        report(`${at}.objective`, 'objective-too-long', `${at}.objective is ${String(Buffer.byteLength(t.objective, 'utf8'))} bytes, over the ${String(OBJECTIVE_MAX_BYTES)} an objective may hold`);
      }
    }
  });
  if (problems.length > 0) return { ok: false, problems };

  const tasks = entries as ReadonlyArray<{ id: string; station: 'build' | 'review'; role: string; dependsOn: string[]; dependencySet: string[]; objective?: string | null }>;
  const reviewed = new Set<string>();
  tasks.forEach((t, i) => {
    const at = `graph.tasks[${String(i)}].dependsOn`;
    t.dependsOn.forEach((dep, j) => {
      const depStation = stationOf.get(dep);
      if (depStation === undefined) report(`${at}[${String(j)}]`, 'bad-dependency', `${at}[${String(j)}]: '${dep}' is not a task in the graph`);
      else if (depStation !== 'build') {
        report(`${at}[${String(j)}]`, 'bad-dependency', `${at}[${String(j)}]: '${dep}' is a ${depStation} task; tasks depend only on build tasks`);
      } else if (t.station === 'review') reviewed.add(dep);
    });
    if (t.station === 'review' && t.dependsOn.length === 0) {
      report(at, 'bad-dependency', `${at}: a review task must depend on the build task it reviews`);
    }
  });
  tasks.forEach((t, i) => {
    if (t.station === 'build' && !reviewed.has(t.id)) {
      report(`graph.tasks[${String(i)}]`, 'unreviewed', `graph.tasks[${String(i)}]: build task '${t.id}' is covered by no review task`);
    }
  });
  if (!tasks.some((t) => t.station === 'build')) report('graph.tasks', 'missing', 'graph.tasks must hold at least one build task');
  const cycle = findCycle(tasks);
  if (cycle !== undefined) report('graph.tasks', 'cycle', `graph.tasks: the dependencies cycle through ${cycle.join(' -> ')}`);
  if (problems.length > 0) return { ok: false, problems };

  const bound: Task[] = tasks.map((t) => ({
    id: t.id as TaskId,
    runId: bind.runId,
    station: t.station,
    role: t.role as RoleId,
    dependsOn: t.dependsOn.map((dep) => dep as TaskId),
    baseCommit: bind.baseCommit,
    dependencySet: [...t.dependencySet],
    worktreePath: bind.workspace,
    attempt: 1,
    objective: t.objective ?? null,
  }));
  // Beside every review task, the security seat: the same task's grants, dependencies, and role, so
  // no graph can leave it out and every counter the line keeps counts it as a task (R9, D-R9-03).
  // And beside it each later seat of the policy's review panel, under the same grants, dependencies and role, so
  // every counter counts each seat as a task and the worst case prices it (R31, D-R31-01). Seat one is the task.
  if (!Number.isSafeInteger(bind.reviewSeats) || bind.reviewSeats < 1) throw new Error(`parseGraph: ${String(bind.reviewSeats)} is not a count of review seats`);
  const later = (task: Task): Task[] => Array.from({ length: bind.reviewSeats - 1 }, (_, i) => ({ ...task, id: panelSeatId(task.id, i + 2), dependsOn: [...task.dependsOn], dependencySet: [...task.dependencySet] }));
  const seated: Task[] = bound.flatMap((task) => (task.station === 'review' ? [task, { ...task, id: securitySeatId(task.id), dependsOn: [...task.dependsOn], dependencySet: [...task.dependencySet] }, ...later(task)] : [task]));
  const edges = seated.flatMap((task) => task.dependsOn.map((dep) => ({ from: dep, to: task.id })));
  return { ok: true, graph: { tasks: seated, edges } };
}

function findCycle(tasks: ReadonlyArray<{ id: string; dependsOn: readonly string[] }>): string[] | undefined {
  const deps = new Map(tasks.map((t) => [t.id, t.dependsOn]));
  const state = new Map<string, 'visiting' | 'done'>();
  const path: string[] = [];
  const visit = (id: string): string[] | undefined => {
    const mark = state.get(id);
    if (mark === 'done') return undefined;
    if (mark === 'visiting') return [...path.slice(path.indexOf(id)), id];
    state.set(id, 'visiting');
    path.push(id);
    for (const dep of deps.get(id) ?? []) {
      const found = visit(dep);
      if (found !== undefined) return found;
    }
    path.pop();
    state.set(id, 'done');
    return undefined;
  };
  for (const t of tasks) {
    const found = visit(t.id);
    if (found !== undefined) return found;
  }
  return undefined;
}
