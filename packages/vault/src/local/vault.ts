/**
 * LocalVault: the Vault contract over the local filesystem.
 *
 * Files, not a database. An evidence bundle, a lock manifest, and a violation
 * are written once and never edited, and the claim this runtime makes is that
 * an auditor can verify one *without trusting the tool that produced it*: the
 * bytes on disk are exactly the bytes that were hashed, so `sha256sum` over an
 * object file reproduces the hash in its name with no Olympus and no schema in
 * the way. A row inside an opaque database would put the tool back in the
 * trust path.
 *
 * Nothing here compares-then-writes. Every record that must not be silently
 * overwritten is created with the `wx` flag, so the filesystem arbitrates and
 * the loser gets `EEXIST`. Hand-rolled concurrency is this file's real risk:
 * the exclusive create is the only reason the race is safe, and any change
 * that reads a version, decides, and then writes reintroduces the lost update
 * that `I5.stale-commit-is-refused-under-contention` exists to catch.
 *
 * Two roots, never one. `store` is what the Vault owns; `artifacts` is the
 * tree a locked path resolves against. Collapsing them would place the Vault
 * beside files it does not own, which is the arrangement I1 exists to
 * prevent, so a nested pair is refused: by the constructor where the root is
 * one path, and at each resolution where it is named per run (R63).
 *
 * Every cross-file import below is type-only. That is load-bearing, not
 * incidental: it keeps the module free of run-time coupling to any sibling
 * package, which is what lets a child process load this file directly and
 * contend on the real `commitRunState` rather than on a re-implementation of
 * it (`I5.stale-commit-is-refused-under-contention`).
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { dirname, join, posix, relative, resolve, win32 } from 'node:path';
import type { CandidateId, RunId, RunState, StationId, TaskId, TaskResult, VaultRef, VaultRefKind } from '@olympus-ai/core';
import type { IntegrityViolation } from '@olympus-ai/integrity';
import type {
  AdmissionRecord, BaseRunRecord, CandidateRecord, CountedRefusalCause, CriticRecord, DecisionCause, DraftLockRecord, DraftRecord, EnforcementDecision, EvidenceBundle, IntakeEntry, IntegrationRecord, IntentRecord, NightlyEntry, NightlyRecord, RefusedDeliveryCount, StoredObject, TriggerDecision,
  LockEntry, LockManifest, LockVerdict, NoRunState, ObservationEntry, ObservationRecord, RubricRecord, UsageRecord, Vault, DismissalCause, CriticFinding, FindingOutcomeEntry, FindingOutcomeRecord, FindingRef, ReviewFindingsRecord, ReviewPanelRecord,
  ProposalDismissalEntry, ProposalDismissalRecord,
} from '../types.js';

/** Repeated from `DISMISSAL_CAUSES` in the contract: this module carries no value import (header). */
const LOCAL_DISMISSAL_CAUSES: ReadonlySet<string> = new Set(['not-a-defect', 'duplicate', 'insufficient-detail', 'not-reproducible']);

/** Reported as `actual` for a locked path that no longer exists: a deleted artifact is a mismatch, not an empty file (D-S1-02). */
const MISSING = 'missing';

/**
 * Reported as `actual` for a locked path that now resolves outside the
 * artifact root. Replacing a locked file with a symlink to somewhere else is a
 * tamper, and reporting it as one keeps it on the path that records a
 * violation and refuses, rather than throwing past it.
 */
const ESCAPED = 'escaped';

/**
 * Reported as `actual` for a locked path that is present but cannot be read
 * as bytes: replaced by a directory (EISDIR), a symlink loop (ELOOP), or a
 * file whose permissions were removed (EACCES).
 *
 * A sentinel rather than a thrown error, because D-S1-15 records exactly this
 * shape: an exception that happens to stop a run is not a control. It holds
 * only until someone adds a catch, and it ends the run with no violation
 * recorded and the state left mid-flight. An artifact that cannot be read is
 * not the artifact that was locked, so it is a mismatch like any other, and
 * the line records it and refuses.
 */
const UNREADABLE = 'unreadable';

/** A run state version, and the name of the file that holds it. Zero means "nothing committed yet" and is never a file. */
const VERSION = /^(0|[1-9][0-9]*)$/;

const NUMBERED_JSON = /^(0|[1-9][0-9]*)\.json$/;

/**
 * A run id becomes a directory name. Anything that could climb out of the
 * store (`..`, a separator, a drive letter) is refused rather than sanitised:
 * a caller that can steer a write out of the store is the write path I1 denies.
 */
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const KINDS: readonly VaultRefKind[] = [
  'spec', 'acceptance-tests', 'task-graph', 'lock-manifest', 'policy',
  'verification-manifest', 'evidence', 'violation', 'run-state', 'rubric', 'learning',
  'admission', 'task-result', 'usage', 'decision', 'integration', 'base-run',
  'intent', 'draft', 'critic-result', 'draft-lock', 'review-findings',
];

/** The one admission record a run may have. Named, not hash-addressed, so its exclusive create is what makes it once-only. */
const ADMISSION_FILE = 'admission.json';

/**
 * The one base record a run's admitted checks may have (D-A-BF-01), named for
 * the same reason as the admission record. A test draft's is named for its
 * hash beside it, once per draft (R19).
 */
const BASE_RUN_FILE = 'base-run.json';

function baseRunFile(draft: string | null): string {
  return draft === null ? BASE_RUN_FILE : `base-run.${draft}.json`;
}

/** Once per run and station: an approved draft is locked once, as an admission is admitted once (R19). */
function draftLockFile(station: string): string {
  return `draft-lock.${station}.json`;
}

/** Repeated from core's `DRAFT_STATIONS`; `plan` since R5a (A-R5a-06). */
const DRAFT_STATIONS = new Set(['spec', 'test-design', 'plan']);

/** The job output schemas a scheduled candidate may name, repeated from core's `JOB_FIELD_SCHEMAS` (A-R13a-07, A-R13b-01). */
const NIGHTLY_JOB_SCHEMAS: ReadonlySet<string> = new Set(['nightly-finding', 'nightly-tree-finding', 'nightly-record-finding']);

/** Where nightly records are kept: beside the runs, under none (A-R13a-02). */
const NIGHTLY_DIR = 'nightly';

/**
 * Where finding outcomes are kept, beside the runs (R28): each named once by
 * its finding under `by-finding/`, which is the write-once mark, and once by
 * its hash.
 */
const FINDING_OUTCOMES_DIR = 'finding-outcomes';

/** Where proposal dismissals are kept, beside the runs (R11): named once by the proposal under `by-proposal/`, the write-once mark, and once by hash. */
const PROPOSAL_DISMISSALS_DIR = 'proposal-dismissals';

/** Where observations are kept: `runs/<id>/observations/` for a run's, and this directory beside the runs for the rest (D-R8a-03). */
const OBSERVATIONS_DIR = 'observations';

const OBSERVATION_SIGNALS: ReadonlySet<string> = new Set(['rollback', 'partial-reversal', 'check-failure', 'pushed', 'deploy', 'plan-signal', 'rollback-condition-met', 'window-closed']);
/** A signal only a run's plan yields, so it is never kept beside the runs (R8b). */
const PLAN_SIGNALS: ReadonlySet<string> = new Set(['plan-signal', 'rollback-condition-met']);
const TIME_SOURCES: ReadonlySet<string> = new Set(['provider-reported', 'committer-claimed', 'runtime']);

function isSourcedTime(value: unknown): boolean {
  return isRecord(value) && isTime(value.at) && typeof value.source === 'string' && TIME_SOURCES.has(value.source);
}

const COMMIT = /^[0-9a-f]{40,64}$/;

function isCount(value: unknown, min: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
}

const DEPLOY_STATES: ReadonlySet<unknown> = new Set(['success', 'failure', 'error']);
const DEPLOYMENT_ID = /^[1-9][0-9]{0,18}$/;
/**
 * An environment's name as the kind's schema admits one: the store holds no other (R30; gemini-6). Core's `ENVIRONMENT_CLASS`,
 * written out: this file imports types alone, so a process can load it from source, and a test holds the two equal.
 */
export const STORED_ENVIRONMENT = /^[A-Za-z0-9._:/-]{1,100}$/u;
const isEnvironment = (value: unknown): boolean => typeof value === 'string' && STORED_ENVIRONMENT.test(value);
/** Who posted a deployment status, as the kind's schema admits one (R111): core's `PRODUCER_CLASS`, written out, and held equal by a test. */
export const STORED_PRODUCER = /^(?:app|user):[A-Za-z0-9](?:[A-Za-z0-9-]{0,98}[A-Za-z0-9])?$/u;

/** A plan's environment entry: `{ deploy }` and nothing else. */
function isDeployRef(value: unknown): boolean {
  return isRecord(value) && typeof value.deploy === 'string' && value.deploy !== '' && Object.keys(value).length === 1;
}

function isCheckRef(value: unknown): boolean {
  return isRecord(value) && typeof value.app === 'string' && value.app !== '' && typeof value.name === 'string' && value.name !== '';
}

/** Each kind's own fields, whole: a record missing one is refused, never read as the kind it names (codex-7). */
function signalProblem(signal: Record<string, unknown>): string | undefined {
  if (!isSourcedTime(signal.at)) return 'its time does not say where it came from, or is not a time';
  if (signal.kind !== 'window-closed' && (typeof signal.commit !== 'string' || !COMMIT.test(signal.commit))) return 'it names no commit';
  switch (signal.kind) {
    case 'rollback':
      return isTime(signal.committedAt) && (signal.match === 'patch-id' || signal.match === 'all-hunks') ? undefined : 'a rollback carries its commit date and how it matched';
    case 'partial-reversal':
      return isCount(signal.of, 2) && isCount(signal.hunks, 1) && (signal.hunks as number) < (signal.of as number) ? undefined : 'a partial reversal names some, not all, of its hunks';
    case 'check-failure':
      return hasString(signal, 'checkRun') && hasString(signal, 'conclusion') ? undefined : 'a check failure names its check run and conclusion';
    case 'pushed':
      return undefined;
    case 'deploy':
      return typeof signal.deployment === 'string' && DEPLOYMENT_ID.test(signal.deployment) && DEPLOY_STATES.has(signal.state) && isEnvironment(signal.environment)
        && typeof signal.producer === 'string' && STORED_PRODUCER.test(signal.producer)
        ? undefined : 'a deploy signal names its deployment, its state, its environment and its producer';
    case 'plan-signal': {
      const status = signal.status;
      if ((signal.role !== 'works' && signal.role !== 'regressed') || (status !== 'working' && status !== 'regressed' && status !== 'missing')) return 'a plan signal names its role and status';
      // One form or the other: a check with the run that decided it, or an environment with the deployment that did (R30).
      const ofCheck = Object.hasOwn(signal, 'check');
      const ofDeploy = Object.hasOwn(signal, 'environment');
      if (ofCheck === ofDeploy) return "a plan signal names the plan's check or its environment, and not both";
      if (ofCheck && !isCheckRef(signal.check)) return "a plan signal names the plan's check";
      if (ofDeploy && !isEnvironment(signal.environment)) return "a plan signal names the plan's environment";
      const coverage = signal.coverage;
      if (!isRecord(coverage) || !isCount(coverage.commits, 1) || !isCount(coverage.decided, 0) || (coverage.decided as number) > (coverage.commits as number)) {
        return 'a plan signal carries how many commits it was read and decided on';
      }
      // A check that was seen carries the run that decided it; a missing one carries none (D-A-OB-11).
      const seen = ofCheck
        ? typeof signal.checkRun === 'string' && signal.checkRun !== '' && typeof signal.conclusion === 'string' && signal.conclusion !== ''
        : typeof signal.deployment === 'string' && DEPLOYMENT_ID.test(signal.deployment) && DEPLOY_STATES.has(signal.state);
      const unseen = ofCheck ? signal.checkRun === null && signal.conclusion === null : signal.deployment === null && signal.state === null;
      // An environment's verdict is its deployment's state and nothing else: working is a success, regressed is not one.
      if (ofDeploy && seen && status !== 'missing' && (status === 'working') !== (signal.state === 'success')) return "a plan signal's verdict on an environment is its deployment's state";
      return (status === 'missing' ? unseen : seen) ? undefined : 'a plan signal carries the run that decided it, or none when the check is missing';
    }
    case 'rollback-condition-met': {
      const checks = signal.checks;
      const commits = signal.commits;
      if (!Array.isArray(checks) || checks.length === 0 || !checks.every((c) => isCheckRef(c) || isDeployRef(c))) return 'a met rollback condition names its checks';
      if (!Array.isArray(commits) || commits.length === 0 || !commits.every((c) => typeof c === 'string' && COMMIT.test(c))) return 'a met rollback condition names its commits';
      return undefined;
    }
    case 'window-closed': {
      if (!isCount(signal.windowMs, 1) || !isCount(signal.graceMs, 0)) return 'a closed window carries its window and grace';
      if (!isSourcedTime(signal.opened) || !isTime(signal.committedAt)) return 'a closed window carries when it opened and its change\'s commit date';
      const lead = signal.leadTime;
      const leadOk = lead === null || (isRecord(lead) && ((lead.kind === 'measured' && typeof lead.ms === 'number' && Number.isFinite(lead.ms)) || lead.kind === 'not-measurable'));
      return leadOk ? undefined : 'a closed window carries a lead time, or null';
    }
    default:
      return 'its signal is not a known kind';
  }
}

/** Why an observation is refused, or undefined: the runtime's, naming its change, a known signal, and its own fields whole. */
function observationProblem(r: unknown): string | undefined {
  if (!isRecord(r) || r.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (r.runId !== null && typeof r.runId !== 'string') return 'its run is neither a run id nor null';
  if (typeof r.change !== 'string' || !COMMIT.test(r.change) || !isTime(r.recordedAt)) return 'it names no change commit or carries no time';
  const signal = r.signal;
  if (!isRecord(signal) || typeof signal.kind !== 'string' || !OBSERVATION_SIGNALS.has(signal.kind)) return 'its signal is not a known kind';
  if (PLAN_SIGNALS.has(signal.kind) && r.runId === null) return "a plan's signal names the run whose plan it is";
  return signalProblem(signal);
}

const CONTENT_NAME = /^([0-9a-f]{64})\.json$/;

/** `runs/<id>/objects/<kind>/<sha256>.json` and `nightly/<sha256>.json` are named by their hash. */
function contentNamed(parts: readonly string[]): boolean {
  const name = parts.at(-1) ?? '';
  if (!CONTENT_NAME.test(name)) return false;
  if (parts.length === 2 && (parts[0] === NIGHTLY_DIR || parts[0] === OBSERVATIONS_DIR || parts[0] === FINDING_OUTCOMES_DIR || parts[0] === PROPOSAL_DISMISSALS_DIR)) return true;
  if (parts.length === 4 && parts[0] === 'runs' && parts[2] === OBSERVATIONS_DIR) return true;
  return parts.length === 5 && parts[0] === 'runs' && parts[2] === 'objects' && KINDS.includes(parts[3] as VaultRefKind);
}

function runOf(parts: readonly string[]): RunId | null {
  return parts[0] === 'runs' && parts.length > 2 && parts[1] !== undefined ? (parts[1] as RunId) : null;
}

export interface VaultRoots {
  /** What the Vault owns. Never inside `artifacts`, and never the same directory. */
  readonly store: string;
  /**
   * What a locked path resolves against: the tree holding the artifacts. One
   * path for every run, or the path of each run's own tree, which is how a
   * host keeps a run's locked artifacts in a copy it owns and out of the
   * checkout a person works in (R63).
   */
  readonly artifacts: string | ((runId: RunId) => string);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function hasCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

async function pathExists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch (error) {
    if (isAbsent(error)) return false;
    throw error;
  }
}

function isAbsent(error: unknown): boolean {
  return hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR');
}

/** True when `child` is `parent` or sits beneath it. */
function contains(parent: string, child: string): boolean {
  const step = relative(parent, child);
  return step === '' || (!step.startsWith('..') && !posix.isAbsolute(step) && !win32.isAbsolute(step));
}

function requireRunId(runId: string): string {
  if (!RUN_ID.test(runId) || runId === '.' || runId === '..') {
    throw new Error(`LocalVault: '${runId}' is not a usable run id; a run id names a directory and must match ${String(RUN_ID)}`);
  }
  return runId;
}

function runDir(store: string, runId: string): string {
  return join(store, 'runs', requireRunId(runId));
}

/**
 * Creates `file` only if it does not exist. Returns false when it already
 * does. The `wx` flag is the concurrency control for every record in this
 * store: it is one filesystem operation, so two writers cannot both succeed.
 */
async function createExclusive(file: string, bytes: Uint8Array): Promise<boolean> {
  await mkdir(dirname(file), { recursive: true });
  try {
    await writeFile(file, bytes, { flag: 'wx' });
    return true;
  } catch (error) {
    if (hasCode(error, 'EEXIST')) return false;
    throw error;
  }
}

/** The numbers of the `<n>.json` files in `dir`, ascending. An absent directory has none. */
async function numbersIn(dir: string): Promise<number[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error) {
    if (isAbsent(error)) return [];
    throw error;
  }
  const numbers: number[] = [];
  for (const name of names) {
    const digits = NUMBERED_JSON.exec(name)?.[1];
    if (digits !== undefined) numbers.push(Number(digits));
  }
  return numbers.sort((a, b) => a - b);
}

/**
 * The highest `<n>.json` in `dir`, or null when there is none. Derived by
 * scanning rather than read from a pointer file: a pointer written after the
 * record it points at is a second, non-atomic step, and a writer that dies
 * between the two would leave a record no reader can see and a version no
 * writer can take.
 */
async function highestIn(dir: string): Promise<number | null> {
  const numbers = await numbersIn(dir);
  return numbers.at(-1) ?? null;
}

async function readJson(file: string): Promise<unknown> {
  const text = await readFile(file, 'utf8');
  const parsed: unknown = JSON.parse(text);
  return parsed;
}

function encode(record: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(record));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasString(value: Record<string, unknown>, key: string): boolean {
  return typeof value[key] === 'string';
}

/**
 * Every field a consumer reads without checking, checked here. A record that
 * satisfies part of the shape is refused rather than returned: a state whose
 * `evidenceRefs` is absent survives this function and then throws `is not
 * iterable` in whichever caller spreads it, which turns a corrupt store into
 * a crash somewhere else entirely. Found by the P1 external review, finding 2.
 */
function isMap(value: unknown): boolean {
  return isRecord(value) && !Array.isArray(value);
}

function isRef(value: unknown): boolean {
  return isRecord(value) && hasString(value, 'runId') && hasString(value, 'kind') && hasString(value, 'hash');
}

/** A list of station entries, each a station and a time with a zone (A-R12-02). */
function isStationHistory(value: unknown): value is RunState['stations'] {
  return Array.isArray(value) && (value as unknown[]).every((e) => isRecord(e) && hasString(e, 'station') && e.station !== '' && isTime(e.enteredAt));
}

/**
 * Why `next` may not replace the state holding `previous`, or undefined: a
 * new state carries a station history, and it begins with every entry of the
 * one it replaces, so an entry once recorded is never dropped or rewritten
 * (codex-5).
 */
function stationsProblem(previous: RunState['stations'], next: unknown): string | undefined {
  if (!isStationHistory(next)) return 'its station entries are not a list of stations, each with a time with a zone (A-R12-02)';
  if (next.length < previous.length) return `it holds ${String(next.length)} station entries where the state it replaces holds ${String(previous.length)}`;
  const pair = (e: RunState['stations'][number]): string => JSON.stringify([e.station, e.enteredAt]);
  const kept = next.slice(0, previous.length).map(pair);
  const changed = previous.findIndex((e, i) => kept[i] !== pair(e));
  return changed === -1 ? undefined : `it rewrites station entry ${String(changed)} of the state it replaces`;
}

/**
 * A review seat committed before R9 holds model identities and no kind: read
 * as a `review` seat whose every identity has its role and driver not
 * recorded, never as recorded and empty. A seat written since is returned as
 * it is.
 */
export function seatBeforeR9(seat: unknown): unknown {
  if (typeof seat !== 'object' || seat === null || Array.isArray(seat)) return seat;
  const record = seat as Record<string, unknown>;
  if (record.kind !== undefined) return seat;
  const identity = (model: unknown): unknown => ({ role: null, driver: null, model });
  return {
    ...record,
    kind: 'review',
    authors: Array.isArray(record.authors) ? (record.authors as unknown[]).map(identity) : record.authors,
    reviewer: identity(record.reviewer),
  };
}

function requireRunState(value: unknown, file: string): RunState {
  const ok =
    isRecord(value) &&
    hasString(value, 'runId') && hasString(value, 'station') && hasString(value, 'version') &&
    (value.phase === 'working' || value.phase === 'exiting') && isRef(value.admission) &&
    isMap(value.tasks) && isMap(value.attempts) && isMap(value.results) &&
    Array.isArray(value.evidenceRefs) && Array.isArray(value.violations) &&
    Array.isArray(value.approvals) && Array.isArray(value.reviews) && Array.isArray(value.usage) &&
    (value.cancelled === null || (isRecord(value.cancelled) && hasString(value.cancelled, 'by') && hasString(value.cancelled, 'at'))) &&
    (value.halted === null || (isRecord(value.halted) && hasString(value.halted, 'at') && hasString(value.halted, 'message')));
  if (!ok) throw new Error(`LocalVault: ${file} does not hold a run state; refusing to return a partial record`);
  // A state committed before R19 holds no drafts and grants that name no draft: read as none (R19).
  const drafts = value.drafts === undefined ? {} : value.drafts;
  if (!isMap(drafts)) throw new Error(`LocalVault: ${file} holds drafts that are not a map; refusing to return a partial record`);
  const approvals = (value.approvals as unknown[]).map((grant) => (isRecord(grant) && grant.draft === undefined ? { ...grant, draft: null } : grant));
  // A state committed before R12 records no station entries: read as none, which says they were not recorded (A-R12-02).
  const stations = value.stations === undefined ? [] : value.stations;
  if (!isStationHistory(stations)) {
    throw new Error(`LocalVault: ${file} holds station entries that are not a station and a time each; refusing to return a partial record`);
  }
  // A state committed before R10 was never narrowed (A-R10-02).
  const narrowed = value.narrowed === undefined ? null : value.narrowed;
  // Every later exit reads its level from here, so a level outside 0-3 or a cause not one of the three is refused (A-R10-02).
  const narrowedOk = narrowed === null || (
    isRecord(narrowed) && hasString(narrowed, 'at') && isRecord(narrowed.cause) &&
    (narrowed.cause.kind === 'author-trust' || narrowed.cause.kind === 'sensitive-grant' || narrowed.cause.kind === 'input') &&
    (narrowed.level === 0 || narrowed.level === 1 || narrowed.level === 2 || narrowed.level === 3)
  );
  if (!narrowedOk) {
    throw new Error(`LocalVault: ${file} holds a narrowing that is not a cause, a time, and a level; refusing to return a partial record`);
  }
  return { ...value, drafts, approvals, stations, narrowed, reviews: (value.reviews as unknown[]).map(seatBeforeR9) } as unknown as RunState;
}


const READING_COUNTS = ['calls', 'inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'costUsd', 'refused'] as const;
const EXHAUSTED = new Set(['none', 'tokens', 'cost', 'unreadable']);

/** Why a usage record is not one the runtime collected, or `undefined` when it is. */
const SHA256_HEX = /^[0-9a-f]{64}$/;

/**
 * Why `roles` is not the compiled role set an admission pins, or undefined.
 * Each role's hash is checked against its instructions, which the compiler
 * keeps byte for byte, so a record cannot pin one version and carry another's
 * text (D-A-RC-01).
 */
function rolesProblem(roles: unknown): string | undefined {
  if (!Array.isArray(roles)) return 'it carries no compiled roles';
  const seen = new Set<string>();
  for (const role of roles as unknown[]) {
    if (!isRecord(role) || !hasString(role, 'role') || role.role === '' || !hasString(role, 'instructions') || typeof role.sha256 !== 'string') {
      return 'a role carries no id, instructions, and hash';
    }
    const { role: id, instructions, sha256 } = role as { role: string; instructions: string; sha256: string };
    if (seen.has(id)) return `role ${id} is listed twice`;
    seen.add(id);
    if (createHash('sha256').update(instructions, 'utf8').digest('hex') !== sha256) {
      return `role ${id}'s hash is not the hash of its instructions`;
    }
  }
  return undefined;
}

/** An ISO 8601 time the runtime stamped: a string `Date` parses. */
/**
 * An ISO 8601 date and time with a zone, which every host reads as the same
 * instant: the form the runtime writes. A time with no zone is read in each
 * host's own zone, so it is refused rather than read (codex-6).
 */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function isTime(value: unknown): boolean {
  return typeof value === 'string' && ISO_TIME.test(value) && !Number.isNaN(Date.parse(value));
}

function usageProblem(r: unknown): string | undefined {
  if (!isRecord(r) || !hasString(r, 'runId') || !hasString(r, 'taskId') || !hasString(r, 'station')) return 'it names no run, task, and station';
  if (r.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (typeof r.attempt !== 'number' || !Number.isInteger(r.attempt) || r.attempt < 1) return 'attempt is not a positive whole number';
  const model = r.model;
  if (!isRecord(model) || !hasString(model, 'provider') || !hasString(model, 'family') || !hasString(model, 'model') || model.family === '' || model.model === '') {
    return 'it names no model the call ran on (A-I1a-01)';
  }
  const role = r.role;
  if (!isRecord(role) || !hasString(role, 'id') || role.id === '' || typeof role.sha256 !== 'string' || !SHA256_HEX.test(role.sha256)) {
    return 'it names no role and version the call ran under (D-A-RC-04)';
  }
  if (typeof r.driver !== 'string' || r.driver === '') return 'it names no driver the call was made through (A-R9-01)';
  const reading = r.reading;
  if (!isRecord(reading)) return 'it carries no reading';
  const timing = r.timing;
  if (!isRecord(timing) || !isTime(timing.startedAt)) return 'it carries no time the call started (A-R12-01)';
  if (reading.kind === 'pending' ? timing.endedAt !== null : !isTime(timing.endedAt)) {
    return reading.kind === 'pending' ? 'a pending record carries a time the call ended' : 'it carries no time the call ended (A-R12-01)';
  }
  if (typeof timing.endedAt === 'string' && Date.parse(timing.endedAt) < Date.parse(timing.startedAt as string)) {
    return 'it records a call that ended before it started (codex-6)';
  }
  const image = harnessImageProblem(r.harnessImage);
  if (image !== undefined) return image;
  if (reading.kind === 'unmetered' || reading.kind === 'pending') return undefined;
  if (reading.kind === 'lost') return hasString(reading, 'detail') && reading.detail !== '' ? undefined : 'a lost reading does not say why it was lost';
  if (reading.kind !== 'metered') return `the reading's kind ${String(reading.kind)} is not metered, unmetered, pending, or lost`;
  const bad = READING_COUNTS.filter((k) => typeof reading[k] !== 'number' || !Number.isFinite(reading[k]) || reading[k] < 0);
  if (bad.length > 0) return `the reading's ${bad.join(', ')} are not non-negative finite numbers`;
  if (typeof reading.exhausted !== 'string' || !EXHAUSTED.has(reading.exhausted)) return "the reading's exhausted is not a known reason";
  return undefined;
}

/**
 * The component each cause may name. A decision attributed to a component
 * that does not make its cause is refused, so the record cannot say the
 * proxy refused an admission (D-P14-09).
 */
const DECIDERS: Readonly<Record<DecisionCause['cause'], readonly string[]>> = {
  'admission-refused': ['admission'],
  'resume-refused': ['admission'],
  'station-refused': ['station-machine', 'line'],
  'approval-granted': ['approval'],
  'approval-refused': ['approval'],
  'egress-connection': ['egress-proxy'],
  'egress-opened': ['line'],
  'egress-closed': ['egress-proxy'],
  'violation-recorded': ['line'],
  'relay-refused': ['model-relay'],
  'tier-escalated': ['line'],
  'review-classified': ['line'],
  'task-conflict': ['line'],
  'attempt-failed': ['line'],
  'capability-narrowed': ['admission', 'line'],
  'approval-rejected': ['approval'],
  'draft-sent-back': ['line'],
  'draft-floor-applied': ['line'],
  'record-drift': ['nightly'],
  'observation-closed': ['observe'],
  'preview-opened': ['preview'],
  'preview-closed': ['preview'],
  'preview-refused': ['preview'],
};

function isNullableString(r: Record<string, unknown>, key: string): boolean {
  return r[key] === null || typeof r[key] === 'string';
}

function decisionProblem(d: unknown): string | undefined {
  if (!isRecord(d) || !hasString(d, 'runId')) return 'it names no run';
  if (d.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (!isNullableString(d, 'taskId') || !isNullableString(d, 'station')) return 'its task and station are neither strings nor null';
  if (!hasString(d, 'decidedAt')) return 'it carries no time';
  if (!hasString(d, 'occurrence')) return 'it carries no occurrence id, so it could be one entry with a decision alike in every other field';
  const decision = d.decision;
  if (!isRecord(decision) || typeof decision.cause !== 'string' || !Object.hasOwn(DECIDERS, decision.cause)) return 'its cause is not a known cause';
  const deciders = DECIDERS[decision.cause as DecisionCause['cause']];
  if (typeof decision.decidedBy !== 'string' || !deciders.includes(decision.decidedBy)) {
    return `a ${decision.cause} decision is not made by ${String(decision.decidedBy)}`;
  }
  return undefined;
}

/**
 * One result of the base run, whole. The suite count is required, a count or
 * null: an absent one reads as neither, and the suite-count rule would pass it
 * (codex-obs). An exit code is an integer: NaN is written as null and read
 * back as a failure, which a check declared `'fails'` would count as a
 * reproduction.
 */
/** A security check's finding as the runtime fingerprinted it: the base set every later finding is judged against, so a malformed one is refused (R17). */
function isFinding(f: unknown): boolean {
  return isRecord(f) && hasString(f, 'rule') && hasString(f, 'fingerprint') && /^[0-9a-f]{64}$/.test(f.fingerprint as string) &&
    isRecord(f.location) && hasString(f.location, 'path') && Number.isInteger(f.location.line) && (f.location.line as number) >= 0 &&
    // A-R119-01: where it starts on its line, from 1; null for one in a path itself, at line 0, and for no other. Only a record written before the field holds none, and none is written now.
    (f.location.line === 0 ? f.location.column === null : Number.isInteger(f.location.column) && (f.location.column as number) >= 1);
}

function isBaseResult(c: unknown): boolean {
  return isRecord(c) && hasString(c, 'checkId') && Number.isInteger(c.exitCode) &&
    (c.suiteCount === null || (Number.isInteger(c.suiteCount) && (c.suiteCount as number) >= 0)) &&
    (c.findings === null || (Array.isArray(c.findings) && c.findings.every(isFinding))) &&
    // A-R60-01: each named test's outcome, or null. Required: an absent one would read as a report nobody looked for.
    (c.tests === null || (Array.isArray(c.tests) && c.tests.every(isTestOutcome)));
}

const TEST_OUTCOMES: readonly unknown[] = ['passed', 'assertion-failed', 'did-not-load'];

function isTestOutcome(t: unknown): boolean {
  return isRecord(t) && hasString(t, 'path') && TEST_OUTCOMES.includes(t.outcome);
}

/** D-A-BF-01: the runtime's record of the acceptance checks over the base, whole, or refused. */
function baseRunProblem(r: unknown): string | undefined {
  if (!isRecord(r) || !hasString(r, 'runId')) return 'it names no run';
  if (r.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (!(r.draft === null || (typeof r.draft === 'string' && SHA256_HEX.test(r.draft)))) return 'it names neither a draft hash nor null (R19)';
  if (!hasString(r, 'baseTreeSha256') || !/^[0-9a-f]{64}$/.test(r.baseTreeSha256 as string)) return 'it names no base tree digest';
  if (!Array.isArray(r.checks) || !r.checks.every(isBaseResult)) {
    return 'its checks are not results';
  }
  if (!Array.isArray(r.unstarted) || !r.unstarted.every((u) => isRecord(u) && hasString(u, 'checkId') && hasString(u, 'reason'))) {
    return 'its unstarted checks do not each say why';
  }
  if (!(r.install === null || isInstallRecord(r.install))) return 'it names neither an install the runtime made nor null (R34)';
  return undefined;
}

function isStrings(value: unknown): boolean {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

/** A-R34-02: the runtime's install, whole: the lockfile's hashes, its diff by package, and the installed trees' digest. */
function isInstallRecord(i: unknown): boolean {
  return isRecord(i) && i.collectedBy === 'runtime' && hasString(i, 'stack') && hasString(i, 'lockfile') && hasString(i, 'image') &&
    // A-R29-02: every step the install ran, in order; none empty, and at least one.
    Array.isArray(i.steps) && i.steps.length > 0 && i.steps.every((s) => isStrings(s) && (s as unknown[]).length > 0) &&
    // A-R84-01: the environment the steps ran with, each variable a string.
    isRecord(i.env) && isStrings(Object.values(i.env)) &&
    typeof i.lockfileSha256 === 'string' && SHA256_HEX.test(i.lockfileSha256) &&
    (i.baseLockfileSha256 === null || (typeof i.baseLockfileSha256 === 'string' && SHA256_HEX.test(i.baseLockfileSha256))) &&
    isRecord(i.lockfileDiff) && isStrings(i.lockfileDiff.added) && isStrings(i.lockfileDiff.removed) && isStrings(i.lockfileDiff.changed) &&
    typeof i.installedTreeSha256 === 'string' && SHA256_HEX.test(i.installedTreeSha256) &&
    // A-R45-01: every link to a workspace member, each by its path and its target.
    Array.isArray(i.links) && i.links.every((l) => isRecord(l) && hasString(l, 'path') && l.path !== '' && hasString(l, 'target') && l.target !== '') &&
    // R62: the run whose sandbox made it, which is a run id and never absent.
    typeof i.madeInRun === 'string' && RUN_ID.test(i.madeInRun);
}

function isModel(m: unknown): boolean {
  return isRecord(m) && hasString(m, 'provider') && hasString(m, 'family') && hasString(m, 'model') && m.family !== '' && m.model !== '';
}

function isRoleVersion(r: unknown): boolean {
  return isRecord(r) && hasString(r, 'id') && r.id !== '' && typeof r.sha256 === 'string' && SHA256_HEX.test(r.sha256);
}

function isDraftRef(d: unknown): boolean {
  return isRecord(d) && typeof d.sha256 === 'string' && SHA256_HEX.test(d.sha256) && Number.isInteger(d.attempt) && (d.attempt as number) >= 1;
}

function isPathCodes(value: unknown): boolean {
  return Array.isArray(value) && value.every((p) => isRecord(p) && hasString(p, 'path') && hasString(p, 'code'));
}

/**
 * The hash a draft is named by: the SHA-256 of the canonical list of each
 * file's path and hash, sorted by path (R19). Exported for the runtime, which
 * computes it from the bytes it read, so the two cannot drift.
 */
export function draftDigest(files: ReadonlyArray<{ readonly path: string; readonly sha256: string }>): string {
  const canonical = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).map((f) => [f.path, f.sha256]);
  return sha256(new TextEncoder().encode(JSON.stringify(canonical)));
}

/** R19: a draft as the runtime read it, whole, with its hash the hash of its files and each file's the hash of its bytes. */
function draftProblem(r: unknown): string | undefined {
  if (!isRecord(r) || !hasString(r, 'runId')) return 'it names no run';
  if (r.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (typeof r.station !== 'string' || !DRAFT_STATIONS.has(r.station)) return 'it names no drafting station';
  if (!Number.isInteger(r.attempt) || (r.attempt as number) < 1) return 'attempt is not a positive whole number';
  if (!Array.isArray(r.files) || r.files.length === 0) return 'it holds no file';
  const seen = new Set<string>();
  for (const file of r.files as unknown[]) {
    if (!isRecord(file) || !hasString(file, 'path') || !hasString(file, 'sha256') || !hasString(file, 'base64')) return 'a file carries no path, hash, and bytes';
    const { path, sha256: hash, base64 } = file as { path: string; sha256: string; base64: string };
    if (seen.has(path)) return `${path} is listed twice`;
    seen.add(path);
    if (sha256(Buffer.from(base64, 'base64')) !== hash) return `${path}'s hash is not the hash of its bytes`;
  }
  if (r.sha256 !== draftDigest(r.files as Array<{ path: string; sha256: string }>)) return 'its hash is not the hash of its files';
  if (!Array.isArray(r.discarded) || !r.discarded.every((d) => typeof d === 'string')) return 'its discarded paths are not a list';
  if (!isPathCodes(r.problems)) return 'its problems are not paths and codes';
  if (!isModel(r.model)) return 'it names no model the drafter ran on';
  if (!isRoleVersion(r.role)) return 'it names no role and version the drafter ran under';
  if (r.stackFacts !== undefined) {
    if (r.station !== 'spec') return 'it holds stack facts, which only a spec draft derives';
    if (!isStackFacts(r.stackFacts)) return 'its stack facts are not a framework, a test command and a test directory, each derived or null';
  }
  return undefined;
}

/** R138: the three facts a spec draft's base gave, each a value of its kind or null, and nothing else. */
function isStackFacts(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value).sort();
  if (keys.length !== 3 || keys[0] !== 'framework' || keys[1] !== 'testCommand' || keys[2] !== 'testDirectory') return false;
  const text = (v: unknown): boolean => v === null || (typeof v === 'string' && v !== '');
  const command = value.testCommand;
  if (!text(value.framework) || !text(value.testDirectory)) return false;
  if (command === null) return true;
  if (!Array.isArray(command) || command.length === 0) return false;
  // Iterated, so a hole in the list is a part that is not text, as every() would skip it; the first part names the program, so it is not empty.
  for (const part of command as unknown[]) if (typeof part !== 'string') return false;
  return command[0] !== '';
}

/** R19: a critic's result, whole: a binding result is of another family, and an unreadable one carries a finding (I5). */
function criticProblem(r: unknown): string | undefined {
  if (!isRecord(r) || !hasString(r, 'runId')) return 'it names no run';
  if (r.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (typeof r.station !== 'string' || !DRAFT_STATIONS.has(r.station)) return 'it names no drafting station';
  if (!Number.isInteger(r.attempt) || (r.attempt as number) < 1) return 'attempt is not a positive whole number';
  if (typeof r.draft !== 'string' || !SHA256_HEX.test(r.draft)) return 'it names no draft hash';
  if (!isModel(r.drafter) || !isModel(r.critic)) return 'it names no drafter and critic model';
  if (r.grade !== 'different-family' && r.grade !== 'different-model' && r.grade !== 'same-model') return 'its grade is not a grade';
  if (r.binding !== (r.grade === 'different-family')) return 'only a critic of another family than the drafter is binding (D-A-DS-06)';
  if (typeof r.readable !== 'boolean') return 'it does not say whether the result was readable';
  if (!Array.isArray(r.findings) || !r.findings.every(isCriticFinding)) return 'its findings are not located or refused critic findings';
  if (!r.readable && !(r.findings.length === 1 && isRecord(r.findings[0]) && r.findings[0].cause === 'unreadable')) return 'an unreadable result is one refused finding (I5)';
  if (r.readable && r.findings.some((f) => isRecord(f) && f.cause === 'unreadable')) return 'only an unreadable result holds an unreadable finding';
  if (typeof r.rubric !== 'string' || !SHA256_HEX.test(r.rubric)) return 'it names no rubric hash';
  if (!isRoleVersion(r.role)) return 'it names no role and version the critic ran under';
  return undefined;
}

function isCriticFinding(f: unknown): boolean {
  if (!isRecord(f)) return false;
  if (f.kind === 'located') return hasString(f, 'path') && f.path !== '' && hasString(f, 'note') && (f.note as string).trim() !== '';
  // `recorded-before` is how a reader names a finding stored before R28; it is never written (D-R28-01).
  return f.kind === 'refused' && (f.cause === 'unlocated' || f.cause === 'unrecordable' || f.cause === 'unreadable');
}

/**
 * A critic record's findings as R28 reads them. A record stored before R28
 * holds strings, which cite nothing: each is a refused `recorded-before`,
 * never measured, and still a finding for send-back (D-R28-01).
 */
export function criticFindingsOf(findings: readonly unknown[]): CriticFinding[] {
  return findings.map((f): CriticFinding => (typeof f === 'string' ? { kind: 'refused', cause: 'recorded-before' } : (f as CriticFinding)));
}

const SEAT_FINDING_CAUSES: ReadonlySet<string> = new Set(['unlocated', 'unrecordable']);

function isFieldDefects(value: unknown): boolean {
  return Array.isArray(value) && value.every((d) => isRecord(d) && hasString(d, 'field') && hasString(d, 'problem'));
}

/** R28: a review seat's findings, whole. An unreadable result holds no finding, and is recorded as unreadable, never as none (I5). */
export function reviewFindingsProblem(r: unknown): string | undefined {
  if (!isRecord(r) || !hasString(r, 'runId') || !hasString(r, 'taskId')) return 'it names no run and task';
  if (r.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (r.seat !== 'review' && r.seat !== 'security') return 'its seat is neither review nor security';
  if (!isRef(r.result) || (r.result as VaultRef).kind !== 'task-result' || (r.result as VaultRef).runId !== r.runId) return "it names no task result of its run";
  if (!isModel(r.reviewer)) return 'it names no reviewer model';
  if (r.tree !== null && (typeof r.tree !== 'string' || !SHA256_HEX.test(r.tree))) return 'its tree is neither a digest nor null';
  if (typeof r.readable !== 'boolean') return 'it does not say whether the result was readable';
  if (!Array.isArray(r.findings)) return 'its findings are not a list';
  if (!r.readable && r.findings.length > 0) return 'an unreadable result holds no finding';
  for (const f of r.findings as unknown[]) {
    if (!isRecord(f)) return 'a finding is not an object';
    if (f.kind === 'located') {
      if (!hasString(f, 'category') || !hasString(f, 'path') || f.path === '' || !Number.isSafeInteger(f.line) || (f.line as number) < 1) return 'a located finding names no category, path, and line';
    } else if (f.kind !== 'refused' || typeof f.cause !== 'string' || !SEAT_FINDING_CAUSES.has(f.cause) || !isFieldDefects(f.defects)) {
      return 'a finding is neither located nor refused with its cause';
    }
  }
  return undefined;
}

/** A task id as a file name: the alphabet admission holds every task id to (R106), and no Windows device name. */
const PANEL_TASK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/iu;

/** Where review task `taskId`'s panel record is held: once per run and task (A-R31-04). */
function reviewPanelFile(store: string, runId: string, taskId: string): string {
  if (!PANEL_TASK_ID.test(taskId) || DEVICE_NAME.test(taskId) || /^\.+$/u.test(taskId)) {
    throw new Error(`LocalVault: '${taskId}' is not a task id a panel record can be held under`);
  }
  return join(runDir(store, runId), 'review-panel', `${taskId}.json`);
}

function sameRef(a: unknown, b: unknown): boolean {
  return isRef(a) && isRef(b) && (a as VaultRef).runId === (b as VaultRef).runId && (a as VaultRef).kind === (b as VaultRef).kind && (a as VaultRef).hash === (b as VaultRef).hash;
}

/**
 * A-R31-04: a panel record, held to its seats' findings records, which
 * `seatRecords` holds in seat order as read from the store. It adds nothing:
 * every entry's link names a located finding with the entry's category, path
 * and line. It drops nothing: every located finding is linked exactly once,
 * and every refused one is listed once with its cause (I2).
 */
export function reviewPanelProblem(r: unknown, seatRecords: readonly unknown[]): string | undefined {
  if (!isRecord(r) || !hasString(r, 'runId') || !hasString(r, 'taskId')) return 'it names no run and review task';
  if (r.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (!Array.isArray(r.seats) || r.seats.length < 2) return 'a panel names two seats or more';
  const seats = r.seats as unknown[];
  if (seatRecords.length !== seats.length) return 'not every seat\'s findings record was read';
  const tasks = new Set<string>();
  type Located = { category: string; path: string; line: number; linked: boolean };
  type Refused = { cause: string; listed: boolean };
  const located = new Map<string, Located>();
  const refused = new Map<string, Refused>();
  for (const [i, seat] of seats.entries()) {
    if (!isRecord(seat) || !hasString(seat, 'task') || typeof seat.readable !== 'boolean') return `seat ${String(i + 1)} names no task and readability`;
    if (i === 0 && seat.task !== r.taskId) return "seat one is not the review task's own";
    // Each later seat is its review task's seat of that number, `<review>.panel-<n>` as core's `panelSeatId` derives it,
    // so a record names its own seats in the policy's order and no other review task's (gemini-2).
    if (i > 0 && seat.task !== `${r.taskId as string}.panel-${String(i + 1)}`) return `seat ${String(i + 1)} is not its review task's seat ${String(i + 1)}`;
    if (tasks.has(seat.task as string)) return `seat ${String(i + 1)} repeats a task`;
    tasks.add(seat.task as string);
    const ref = seat.findings;
    if (!isRef(ref) || (ref as VaultRef).kind !== 'review-findings' || (ref as VaultRef).runId !== r.runId) return `seat ${String(i + 1)} names no findings record of its run`;
    const record = seatRecords[i];
    if (reviewFindingsProblem(record) !== undefined || !isRecord(record)) return `seat ${String(i + 1)}'s findings record is not one`;
    if (record.runId !== r.runId || record.taskId !== seat.task || record.seat !== 'review') return `seat ${String(i + 1)}'s findings record is not its task's review findings`;
    if (record.readable !== seat.readable) return `seat ${String(i + 1)} does not say what its findings record says of readability`;
    for (const [index, f] of (record.findings as Array<Record<string, unknown>>).entries()) {
      const key = `${String(i)}:${String(index)}`;
      if (f.kind === 'located') located.set(key, { category: f.category as string, path: f.path as string, line: f.line as number, linked: false });
      else refused.set(key, { cause: f.cause as string, listed: false });
    }
  }
  const seatOf = (link: unknown): number => {
    if (!isRecord(link) || !isRecord(link.source) || link.source.kind !== 'review') return -1;
    const record = link.source.record;
    return seats.findIndex((seat) => sameRef((seat as Record<string, unknown>).findings, record));
  };
  const keyOf = (link: unknown): string | undefined => {
    const seat = seatOf(link);
    const index = isRecord(link) ? link.index : undefined;
    return seat < 0 || !Number.isSafeInteger(index) ? undefined : `${String(seat)}:${String(index)}`;
  };
  if (!Array.isArray(r.entries)) return 'its entries are not a list';
  const places = new Set<string>();
  for (const entry of r.entries as unknown[]) {
    if (!isRecord(entry) || !hasString(entry, 'category') || !hasString(entry, 'path') || !isLine(entry.line)) return 'an entry names no category, path, and line';
    const place = JSON.stringify([entry.category, entry.path, entry.line]);
    if (places.has(place)) return 'two entries name one category, path, and line';
    places.add(place);
    if (!Array.isArray(entry.links) || entry.links.length === 0) return 'an entry links no seat finding, so no seat raised it';
    for (const link of entry.links as unknown[]) {
      const key = keyOf(link);
      const found = key === undefined ? undefined : located.get(key);
      if (found === undefined) return 'an entry links what is not a located finding of one of its seats';
      if (found.category !== entry.category || found.path !== entry.path || found.line !== entry.line) return 'an entry links a finding of another category, path, or line';
      if (found.linked) return 'a seat finding is linked twice';
      found.linked = true;
    }
  }
  if ([...located.values()].some((f) => !f.linked)) return 'a located seat finding is linked from no entry';
  if (!Array.isArray(r.refused)) return 'its refused findings are not a list';
  for (const item of r.refused as unknown[]) {
    const key = isRecord(item) ? keyOf(item.finding) : undefined;
    const found = key === undefined ? undefined : refused.get(key);
    if (found === undefined || !isRecord(item)) return 'a refused entry names what is not a refused finding of one of its seats';
    if (item.cause !== found.cause) return 'a refused finding is listed with another cause';
    if (found.listed) return 'a refused finding is listed twice';
    found.listed = true;
  }
  if ([...refused.values()].some((f) => !f.listed)) return 'a refused seat finding is not listed with its cause';
  return undefined;
}

/** A finding's key: the same finding always names the same file, so its outcome's exclusive create is what makes it once-only (R28). */
export function findingKeyOf(f: FindingRef): string {
  const source = f.source.kind === 'nightly' ? ['nightly', f.source.record] : [f.source.kind, f.source.record.runId, f.source.record.kind, f.source.record.hash];
  return createHash('sha256').update([...source, String(f.index)].join('\0'), 'utf8').digest('hex');
}

function isFindingRef(f: unknown): boolean {
  if (!isRecord(f) || !Number.isSafeInteger(f.index) || (f.index as number) < 0) return false;
  const source = f.source;
  if (!isRecord(source)) return false;
  if (source.kind === 'nightly') return typeof source.record === 'string' && SHA256_HEX.test(source.record);
  const kind = source.kind === 'review' ? 'review-findings' : source.kind === 'critic' ? 'critic-result' : null;
  return kind !== null && isRef(source.record) && (source.record as VaultRef).kind === kind && SHA256_HEX.test((source.record as VaultRef).hash);
}

const isLine = (n: unknown): boolean => Number.isSafeInteger(n) && (n as number) >= 1;

function resolutionProblem(r: unknown, source: unknown): string | undefined {
  if (!isRecord(r) || !isRecord(source)) return 'it carries no resolution';
  if (r.kind === 'covered-change') {
    if (source.kind === 'critic') return 'a critic finding is addressed by its draft, never by a change';
    if (!hasString(r, 'runId') || typeof r.mergeCommit !== 'string' || !COMMIT.test(r.mergeCommit)) return 'it names no resolving run and merge commit';
    if (!hasString(r, 'path') || r.path === '' || !isLine(r.line)) return 'it names no cited path and line';
    const h = r.hunk;
    if (!isRecord(h) || !isLine(h.oldStart) || !isLine(h.oldLines) || !isCount(h.newStart, 0) || !isLine(h.newLines)) return 'its hunk holds no base-side line and no head-side line';
    const line = r.line as number;
    if (line < (h.oldStart as number) || line >= (h.oldStart as number) + (h.oldLines as number)) return 'its hunk does not hold the cited line';
    const lo = h.newStart as number;
    const hi = lo + (h.newLines as number);
    if (!Array.isArray(r.executed) || r.executed.length === 0 || !r.executed.every((n) => isLine(n) && (n as number) >= lo && (n as number) < hi)) return 'it names no executed line of the hunk';
    if (!isRef(r.evidence) || (r.evidence as VaultRef).kind !== 'evidence' || (r.evidence as VaultRef).runId !== r.runId) return "it names no evidence of the resolving run";
    return undefined;
  }
  if (r.kind === 'draft-changed') {
    if (source.kind !== 'critic') return 'only a critic finding is addressed by its draft';
    if (!isRef(r.lock) || (r.lock as VaultRef).kind !== 'draft-lock') return 'it names no draft lock';
    if (typeof r.raised !== 'string' || !SHA256_HEX.test(r.raised) || typeof r.locked !== 'string' || !SHA256_HEX.test(r.locked)) return "it names no file hash at each end";
    if (r.raised === r.locked) return 'a file that did not change resolves nothing';
    return undefined;
  }
  return 'its resolution is of no known kind';
}

/** R28: an outcome, whole. `open` is never written; a dismissal carries a cause and no text (A-R16-05). */
export function findingOutcomeProblem(r: unknown): string | undefined {
  if (!isRecord(r) || r.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (!isFindingRef(r.finding)) return 'it names no finding by its source record and index';
  if (!isTime(r.at)) return 'it carries no time';
  const outcome = r.outcome;
  if (!isRecord(outcome)) return 'it carries no outcome';
  if (outcome.kind === 'dismissed') {
    if (Object.keys(outcome).some((k) => k !== 'kind' && k !== 'cause')) return 'a dismissal carries a cause and nothing else';
    return typeof outcome.cause === 'string' && LOCAL_DISMISSAL_CAUSES.has(outcome.cause) ? undefined : 'its cause is not a dismissal cause';
  }
  if (outcome.kind === 'addressed') return resolutionProblem(outcome.resolution, (r.finding as { source: unknown }).source);
  return 'an outcome is addressed or dismissed; open is never written';
}

/** Every station, repeated from core's vocabulary: what a learning target may name (R11). */
const LOCAL_STATIONS: ReadonlySet<string> = new Set(['intake', 'spec', 'test-design', 'plan', 'build', 'verify', 'review', 'integrate', 'observe', 'learn']);
/** Repeated from `PROPOSAL_DISMISSAL_CAUSES` (R11, D-R11-14). */
const LOCAL_PROPOSAL_DISMISSAL_CAUSES: ReadonlySet<string> = new Set(['grant-still-needed', 'use-not-recorded', 'denial-intended', 'not-a-cause']);
const RELAY_BOUNDS: ReadonlySet<string> = new Set(['none', 'tokens', 'cost', 'unreadable']);
const LAPSE_REASONS: ReadonlySet<string> = new Set(['applied', 'used', 'below-least-sample', 'rates-no-longer-differ', 'not-measured']);
const UNMEASURED_GRANTS: ReadonlySet<string> = new Set(['tools', 'writable-globs', 'sensitive-grants', 'trigger-kinds', 'subscriptions', 'egress-host', 'install-registry', 'role', 'station', 'escalation', 'denial']);
const UNMEASURED_CAUSES: ReadonlySet<string> = new Set(['no-use-record', 'not-in-scope', 'sandbox-never-closed', 'install-reused', 'role-not-recorded', 'below-least-sample']);
/** Repeated from core's one-host rule (`isHostLiteral`): no wildcard, path, prefix length, backslash or whitespace. */
const NOT_ONE_HOST = /[*?/\\\s]/u;

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((k) => Object.hasOwn(value, k));
}

function isNamed(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isGrantedHost(value: unknown): boolean {
  return isNamed(value) && !NOT_ONE_HOST.test(value);
}

/** Repeated from the learning package's `namedHost` (D-R11-20): a refused host is the agent's choice, so only a DNS name or an address, lowercased and at most 253 characters, is stored. */
const REFUSED_DNS_NAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u;
const REFUSED_IPV6 = /^(?=[^:]*:[^:]*:)[0-9a-f:.]{2,45}$/u;

function isRefusedHost(value: unknown): boolean {
  return typeof value === 'string' && value.length <= 253 && (REFUSED_DNS_NAME.test(value) || (REFUSED_IPV6.test(value) && !value.includes(':::')));
}

/**
 * R11, I3: a learning target is one of five grants or two denials, with
 * exactly its own fields. Anything else, a test, a manifest, a rubric, a
 * metric, an approval, a cap or a path among them, is refused here even
 * where it reached the Vault past the compiler.
 */
export function proposalTargetProblem(t: unknown): string | undefined {
  if (!isRecord(t)) return 'its target is not a record';
  const station = (): boolean => typeof t.station === 'string' && LOCAL_STATIONS.has(t.station);
  switch (t.kind) {
    case 'role':
      return exactKeys(t, ['kind', 'role']) && isNamed(t.role) ? undefined : 'a role target names a role and nothing else';
    case 'escalation':
      return exactKeys(t, ['kind', 'role']) && isNamed(t.role) ? undefined : 'an escalation target names a role and nothing else';
    case 'station':
      return exactKeys(t, ['kind', 'role', 'station']) && isNamed(t.role) && station() ? undefined : 'a station target names a role and a station and nothing else';
    case 'egress-host':
      return exactKeys(t, ['kind', 'role', 'host']) && isNamed(t.role) && isGrantedHost(t.host) ? undefined : 'an egress target names a role and one host and nothing else';
    case 'install-registry':
      return exactKeys(t, ['kind', 'host']) && isGrantedHost(t.host) ? undefined : 'an install-registry target names one host and nothing else';
    case 'refused-connection':
      return exactKeys(t, ['kind', 'role', 'station', 'host']) && isNamed(t.role) && station() && (t.host === null || isRefusedHost(t.host))
        ? undefined : 'a refused-connection target names a role, a station, and one host or none, and nothing else';
    case 'refused-relay':
      return exactKeys(t, ['kind', 'role', 'station', 'bound']) && isNamed(t.role) && station() && typeof t.bound === 'string' && RELAY_BOUNDS.has(t.bound)
        ? undefined : 'a refused-relay target names a role, a station and a relay bound, and nothing else';
    default:
      return `'${String(t.kind)}' is not a grant or a denial a proposal can name`;
  }
}

function evidenceProblem(e: unknown): string | undefined {
  if (!isRecord(e) || !exactKeys(e, ['records', 'omitted'])) return 'its evidence is not records and a count left out';
  if (!Array.isArray(e.records) || !e.records.every((h) => typeof h === 'string' && SHA256_HEX.test(h)) || !isCount(e.omitted, 0)) return 'its evidence is not record hashes and a count';
  return undefined;
}

/** Repeated from core's `LEARNING_LEAST_SAMPLE_FLOOR` (D-R11-03). */
const LOCAL_LEAST_SAMPLE_FLOOR = 5;

/** Core's `Proportion`, whole: its keys, its counts, the rate they give, and a bound on one side. */
function isProportion(p: unknown): boolean {
  if (!isRecord(p)) return false;
  if (p.kind === 'no-sample') return exactKeys(p, ['kind']);
  if (p.kind !== 'rate' || !exactKeys(p, ['kind', 'count', 'sample', 'rate', 'bound']) || !isCount(p.count, 0) || !isCount(p.sample, 1)) return false;
  const { bound } = p;
  return (p.count as number) <= (p.sample as number) && p.rate === (p.count as number) / (p.sample as number)
    && isRecord(bound) && exactKeys(bound, ['side', 'confidence', 'value']) && (bound.side === 'upper' || bound.side === 'lower')
    && typeof bound.confidence === 'number' && bound.confidence > 0 && bound.confidence < 1
    && typeof bound.value === 'number' && bound.value >= 0 && bound.value <= 1;
}

/** R11, A-R11-03: a nightly record's `learning` part, whole, every target inside the union and no field outside the shape (I3, I7). */
export function learningProblem(l: unknown): string | undefined {
  if (l === null || l === undefined) return undefined;
  if (!isRecord(l) || l.collectedBy !== 'runtime') return "its learning part is not collected by the runtime";
  if (!exactKeys(l, ['window', 'leastSample', 'policySha256', 'read', 'proposals', 'lapsed', 'notMeasured', 'unsettledTasks', 'unattributedTasks', 'comparedWith', 'collectedBy'])) return 'its learning part holds a field outside its shape';
  if (!isRecord(l.window) || !exactKeys(l.window, ['from', 'to']) || !isTime(l.window.from) || !isTime(l.window.to)) return 'its learning part carries no window';
  if (typeof l.policySha256 !== 'string' || !SHA256_HEX.test(l.policySha256)) return 'its learning part names no policy hash';
  if (!isCount(l.leastSample, LOCAL_LEAST_SAMPLE_FLOOR) || !isCount(l.unsettledTasks, 0) || !isCount(l.unattributedTasks, 0)) return 'its learning part carries no least sample, or no count of unsettled or unattributed tasks';
  if (!Array.isArray(l.proposals) || !Array.isArray(l.lapsed) || !Array.isArray(l.notMeasured)) return 'its learning part is not lists of proposals, lapses and gaps';
  const least = l.leastSample as number;
  for (const p of l.proposals) {
    if (!isRecord(p) || typeof p.id !== 'string' || !SHA256_HEX.test(p.id)) return 'a proposal carries no id';
    const target = proposalTargetProblem(p.target);
    if (target !== undefined) return target;
    const evidence = evidenceProblem(p.evidence);
    if (evidence !== undefined) return evidence;
    const denial = isRecord(p.target) && (p.target.kind === 'refused-connection' || p.target.kind === 'refused-relay');
    if (p.kind === 'remove-grant') {
      if (denial || !exactKeys(p, ['id', 'kind', 'target', 'sample', 'evidence']) || !isCount(p.sample, least)) return 'a removal names a grant, its sample, at least the least, and its evidence, and nothing else';
    } else if (p.kind === 'review-denial') {
      if (!denial || !exactKeys(p, ['id', 'kind', 'target', 'runs', 'met', 'notMet', 'evidence']) || !isCount(p.runs, least)) return 'a review names a denial, its runs, at least the least, both sides and its evidence, and nothing else';
      for (const side of [p.met, p.notMet]) {
        if (!isRecord(side) || !exactKeys(side, ['runs', 'failed', 'passed', 'unsettled', 'rate']) || !isCount(side.runs, least) || !isCount(side.failed, 0) || !isCount(side.passed, 0) || !isCount(side.unsettled, 0) || !isProportion(side.rate)) {
          return 'a side of a denial is counts, at least the least sample of runs, and a rate, and nothing else';
        }
      }
    } else return 'a proposal removes a grant or reviews a denial';
  }
  for (const lapse of l.lapsed) {
    if (!isRecord(lapse) || !exactKeys(lapse, ['id', 'target', 'reason']) || typeof lapse.id !== 'string' || !SHA256_HEX.test(lapse.id)) return 'a lapse names a proposal, its target and a reason, and nothing else';
    const target = proposalTargetProblem(lapse.target);
    if (target !== undefined) return target;
    if (typeof lapse.reason !== 'string' || !LAPSE_REASONS.has(lapse.reason)) return 'a lapse reason is not one of the five';
  }
  for (const gap of l.notMeasured) {
    if (!isRecord(gap) || !exactKeys(gap, ['grant', 'role', 'cause', 'count']) || typeof gap.grant !== 'string' || !UNMEASURED_GRANTS.has(gap.grant)
      || (gap.role !== null && !isNamed(gap.role)) || typeof gap.cause !== 'string' || !UNMEASURED_CAUSES.has(gap.cause) || !isCount(gap.count, 0)) {
      return 'a grant not measured names the grant, its role, a cause and a count, and nothing else';
    }
  }
  if (!isRecord(l.read) || !exactKeys(l.read, ['runs', 'admitted', 'nightly']) || !isCount(l.read.runs, 0) || !isCount(l.read.admitted, 0) || !isCount(l.read.nightly, 0)) {
    return 'its learning part does not count what it read';
  }
  if (l.comparedWith !== 'none' && (!isRecord(l.comparedWith) || !exactKeys(l.comparedWith, ['record']) || typeof l.comparedWith.record !== 'string' || !SHA256_HEX.test(l.comparedWith.record))) {
    return 'its learning part compares with no record by its hash';
  }
  return undefined;
}

/** R11, A-R11-04: a proposal's dismissal, whole. */
export function proposalDismissalProblem(r: unknown): string | undefined {
  if (!isRecord(r) || r.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (!exactKeys(r, ['proposal', 'cause', 'at', 'collectedBy'])) return 'a dismissal names a proposal, a cause and a time, and nothing else';
  if (typeof r.proposal !== 'string' || !SHA256_HEX.test(r.proposal)) return 'it names no proposal by its id';
  if (typeof r.cause !== 'string' || !LOCAL_PROPOSAL_DISMISSAL_CAUSES.has(r.cause)) return 'its cause is not a proposal dismissal cause';
  return isTime(r.at) ? undefined : 'it carries no time';
}

/** R19: an approved draft's lock, whole. */
function draftLockProblem(r: unknown): string | undefined {
  if (!isRecord(r) || !hasString(r, 'runId')) return 'it names no run';
  if (r.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (typeof r.station !== 'string' || !DRAFT_STATIONS.has(r.station)) return 'it names no drafting station';
  if (!isDraftRef(r.draft)) return 'it names no draft';
  if (!Array.isArray(r.files) || r.files.length === 0 || !r.files.every((f) => isRecord(f) && hasString(f, 'path') && typeof f.sha256 === 'string' && SHA256_HEX.test(f.sha256))) {
    return 'its files are not paths and hashes';
  }
  const approval = r.approval;
  if (!isRecord(approval) || !((approval.by === 'principal' && hasString(approval, 'principal') && approval.principal !== '') || approval.by === 'policy')) {
    return 'it does not say who approved it';
  }
  if (typeof r.baseTreeSha256 !== 'string' || !SHA256_HEX.test(r.baseTreeSha256)) return 'it names no base tree digest';
  return undefined;
}

/** A-I1b-01: the runtime's record of what it did on the remote, whole, or refused. */
function integrationProblem(r: unknown): string | undefined {
  if (!isRecord(r) || !hasString(r, 'runId')) return 'it names no run';
  if (r.collectedBy !== 'runtime') return "collectedBy is not 'runtime'";
  if (r.kind !== 'opened' && r.kind !== 'merged') return 'its kind is neither opened nor merged';
  for (const key of ['repository', 'baseBranch', 'baseCommit', 'branch', 'commit', 'url']) {
    if (!hasString(r, key) || r[key] === '') return `it carries no ${key}`;
  }
  if (typeof r.pullRequest !== 'number' || !Number.isInteger(r.pullRequest) || r.pullRequest < 1) return 'it names no pull request';
  if (r.kind === 'merged' && (!hasString(r, 'mergeCommit') || r.mergeCommit === '')) return 'a merge record carries no merge commit';
  if (r.kind === 'merged' && (!hasString(r, 'mergedAt') || Number.isNaN(Date.parse(r.mergedAt as string)))) return 'a merge record carries no merge time';
  return undefined;
}

function isLockEntry(value: unknown): boolean {
  return isRecord(value) && hasString(value, 'path') && hasString(value, 'sha256') && hasString(value, 'lockedAt') && hasString(value, 'lockedBy');
}

/** As above: an entry list whose elements are not entries is refused here, not resolved as a path later. */
function requireManifest(value: unknown, file: string): LockManifest {
  const ok = isRecord(value) && hasString(value, 'runId') && Array.isArray(value.entries) && value.entries.every(isLockEntry);
  if (!ok) throw new Error(`LocalVault: ${file} does not hold a lock manifest; refusing to report on an unreadable one`);
  return value as unknown as LockManifest;
}

/**
 * Locked paths are artifact-root-relative. An absolute path or a `..` segment
 * would let the Vault and any later reader name different files, which is the
 * shape D-S1-15 records; symlink containment is resolved separately, at hash
 * time, because a path can become an escape after it was locked.
 */
function refuseUnusablePaths(runId: string, paths: readonly string[]): void {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const path of paths) {
    if (path === '') {
      problems.push('an empty path');
      continue;
    }
    if (posix.isAbsolute(path) || win32.isAbsolute(path) || /^[A-Za-z]:/.test(path)) {
      problems.push(`'${path}' is absolute; locked paths are relative to the artifact root`);
    }
    if (path.split(/[\\/]/).includes('..')) {
      problems.push(`'${path}' contains a '..' segment and could leave the artifact root`);
    }
    if (seen.has(path)) problems.push(`'${path}' is listed twice`);
    seen.add(path);
  }
  if (problems.length > 0) {
    throw new Error(`LocalVault: refusing to lock for run ${runId}: ${problems.join('; ')}`);
  }
}

/**
 * The SHA-256 of a locked artifact, or a sentinel saying why there is none.
 * `realpath` is what closes the symlink case: a locked file swapped for a link
 * out of the tree resolves outside the artifact root and is reported as a
 * tamper rather than silently hashed.
 */
async function artifactRoot(artifacts: string): Promise<string> {
  try {
    return await realpath(artifacts);
  } catch (error) {
    throw new Error(
      `LocalVault: the artifact root ${artifacts} cannot be resolved, so no locked path can be verified against it`,
      { cause: error },
    );
  }
}

/**
 * The SHA-256 of a locked artifact, or a sentinel saying why there is none.
 * Resolving the real path is what closes the symlink case: a locked file
 * swapped for a link out of the tree resolves outside the root and is
 * reported as a tamper rather than silently hashed.
 *
 * No failure here throws. Every way of failing to resolve or read the
 * artifact is a mismatch the caller records and refuses on, because a locked
 * artifact the runtime cannot read is not the locked artifact. The root is
 * resolved once by the caller: it is the same for every entry, and losing it
 * is an operational failure rather than a verdict about one path.
 */
async function hashArtifact(root: string, path: string): Promise<string> {
  const target = resolve(root, path);
  let real: string;
  try {
    real = await realpath(target);
  } catch (error) {
    return isAbsent(error) ? MISSING : UNREADABLE;
  }
  if (!contains(root, real)) return ESCAPED;
  try {
    return sha256(await readFile(real));
  } catch (error) {
    return isAbsent(error) ? MISSING : UNREADABLE;
  }
}

/** Under a run's order directory: the marks of records stored and not yet placed. */
const PENDING = 'pending';

/** How often a rename onto a free number is tried again before its error is the answer. */
const RENAME_TRIES = 5;

/** The names in `dir`. An absent directory has none. */
async function namesIn(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (error) {
    if (isAbsent(error)) return [];
    throw error;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isAbsent(error)) return false;
    throw error;
  }
}

/** The numbers of the places in a run's order directory, ascending. An absent directory has none. */
async function placesIn(dir: string): Promise<number[]> {
  const names = await namesIn(dir);
  return names.filter((name) => /^[1-9][0-9]*$/.test(name)).map(Number).sort((x, y) => x - y);
}

/** The kinds whose records are numbered as they are recorded: decisions (A-R77-01), and evidence (A-R41-01). */
type OrderedKind = 'decision' | 'evidence';

/** Where a run's records of one kind are numbered as they are recorded. Beside `objects/`, so that directory holds hash-named records and nothing else. */
function orderDir(store: string, runId: string, kind: OrderedKind): string {
  return join(runDir(store, runId), 'order', kind);
}

function objectFile(store: string, ref: VaultRef): string {
  if (!KINDS.includes(ref.kind)) throw new Error(`LocalVault: '${ref.kind}' is not a Vault reference kind`);
  if (!/^[0-9a-f]{64}$/.test(ref.hash)) throw new Error(`LocalVault: '${ref.hash}' is not a SHA-256 digest`);
  if (ref.kind === 'admission') return join(runDir(store, ref.runId), ADMISSION_FILE);
  return join(runDir(store, ref.runId), 'objects', ref.kind, `${ref.hash}.json`);
}

/**
 * Stores a record under its own SHA-256. Writing the same bytes twice for the
 * same run and kind yields the same reference and leaves the first copy in
 * place: the object is the hash of its content, so a second write has nothing
 * to change (D-S1-03).
 */
async function storeObject(store: string, runId: RunId, kind: VaultRefKind, record: unknown): Promise<VaultRef> {
  const bytes = encode(record);
  const ref: VaultRef = { runId, kind, hash: sha256(bytes) };
  await createExclusive(objectFile(store, ref), bytes);
  return ref;
}

/** A trigger decision's id: the SHA-256 of its source and key. Repeated from `../intake.ts`, which this module cannot import as a value. */
function intakeIdOf(source: string, key: string): string {
  return createHash('sha256').update(`${source}\0${key}`, 'utf8').digest('hex');
}

/** As `intakeProblem` in `../intake.ts`, repeated for the same reason. */
function intakeRecordProblem(d: TriggerDecision, candidate: CandidateRecord | null): string | undefined {
  if ((d.collectedBy as string) !== 'runtime') return 'a trigger decision is collected by the runtime';
  if (d.source === '' || d.key === '') return 'a trigger decision names its source and key';
  const id = intakeIdOf(d.source, d.key);
  if (d.outcome.kind === 'candidate') {
    if (candidate === null) return 'a candidate outcome is written with its candidate';
    if (d.outcome.candidate !== id || candidate.id !== id) return 'a candidate is named by its source and key';
    if ((candidate.collectedBy as string) !== 'runtime') return 'a candidate is collected by the runtime';
    // A kind's candidate is checked against its kind's schema; only a schedule's job writes one under a job's output schema (A-R13a-07).
    if ((candidate.schema as string) !== candidate.kind && !(candidate.kind === 'scheduled' && NIGHTLY_JOB_SCHEMAS.has(candidate.schema))) return "a candidate's schema is its kind's, or a job's on a scheduled candidate";
    if (candidate.body !== null && sha256(Buffer.from(candidate.body.base64, 'base64')) !== candidate.body.sha256) return "a candidate's body hash is the hash of its body";
    return undefined;
  }
  return candidate === null ? undefined : 'only a candidate outcome carries a candidate';
}

async function readJsonOrNull(file: string): Promise<unknown> {
  try {
    return await readJson(file);
  } catch (error) {
    if (isAbsent(error)) return null;
    throw error;
  }
}

export class LocalVault implements Vault {
  readonly #store: string;
  readonly #artifacts: (runId: RunId) => string;
  /** Each refused-delivery count file's pending write, so this process never loses its own increment. */
  readonly #counting = new Map<string, Promise<void>>();

  constructor(roots: VaultRoots) {
    const store = resolve(roots.store);
    this.#store = store;
    const given = roots.artifacts;
    if (typeof given === 'string') {
      const artifacts = this.#apart(given);
      this.#artifacts = () => artifacts;
    } else {
      this.#artifacts = (runId) => this.#apart(given(runId));
    }
  }

  /** An artifact root, resolved, and refused where it holds the store or lies inside it (I1). */
  #apart(root: string): string {
    const artifacts = resolve(root);
    if (contains(this.#store, artifacts) || contains(artifacts, this.#store)) {
      throw new Error(
        `LocalVault: the store (${this.#store}) and the artifact root (${artifacts}) overlap. The artifact root is a tree ` +
          'the Vault does not own; a store inside it, or holding it, is a Vault reached through that tree, which is exactly what I1 denies.',
      );
    }
    return artifacts;
  }

  async read(ref: VaultRef): Promise<Uint8Array> {
    let bytes: Uint8Array;
    try {
      bytes = await readFile(objectFile(this.#store, ref));
    } catch (error) {
      if (!isAbsent(error)) throw error;
      // A base record written before R19 lives only under its fixed name.
      const legacy = ref.kind === 'base-run' ? await readFile(join(runDir(this.#store, ref.runId), BASE_RUN_FILE)).catch(() => undefined) : undefined;
      if (legacy === undefined) throw new Error(`LocalVault: no ${ref.kind} ${ref.hash} for run ${ref.runId}`, { cause: error });
      bytes = legacy;
    }
    // Every other kind is named by its hash, so the file a ref names holds that
    // content. The admission record is named by its run, so a ref carrying some
    // other hash must not read it back as if it matched.
    if ((ref.kind === 'admission' || ref.kind === 'base-run') && sha256(bytes) !== ref.hash) {
      throw new Error(`LocalVault: no ${ref.kind} ${ref.hash} for run ${ref.runId}; the run's ${ref.kind} record hashes to ${sha256(bytes)}`);
    }
    return bytes;
  }

  /**
   * Adds to the run's manifest; never replaces it. `spec` locks the spec and
   * `test-design` locks the acceptance tests, and I3 requires both still
   * verified at every later transition, so a later lock that dropped the
   * earlier one would make the invariant unsatisfiable. An already-locked path
   * is refused rather than re-hashed: re-locking is how a tamper would launder
   * itself, and the station and instant of the first lock are the audit record.
   */
  async lock(runId: RunId, paths: string[], by: StationId): Promise<LockManifest> {
    if (paths.length === 0) {
      throw new Error(`LocalVault: refusing to lock nothing for run ${runId}; an empty manifest would verify as intact`);
    }
    refuseUnusablePaths(runId, paths);

    const locks = join(runDir(this.#store, runId), 'locks');
    const generation = await highestIn(locks);
    const existing: LockEntry[] =
      generation === null ? [] : [...requireManifest(await readJson(join(locks, `${String(generation)}.json`)), `${String(generation)}.json`).entries];

    const already = paths.filter((path) => existing.some((entry) => entry.path === path));
    if (already.length > 0) {
      const held = already.map((path) => {
        const entry = existing.find((e) => e.path === path);
        return `'${path}' (locked at ${entry === undefined ? 'an earlier station' : entry.lockedBy})`;
      });
      throw new Error(
        `LocalVault: refusing to lock ${held.join(', ')} again for run ${runId}. An artifact is fixed from its first ` +
          'lock; re-locking would rebase its hash onto whatever the bytes are now.',
      );
    }

    const artifacts = this.#artifacts(runId);
    const root = await artifactRoot(artifacts);
    const lockedAt = new Date().toISOString();
    const added: LockEntry[] = [];
    for (const path of paths) {
      const hash = await hashArtifact(root, path);
      if (hash === MISSING) throw new Error(`LocalVault: cannot lock ${path} for run ${runId}: no such file under ${artifacts}`);
      if (hash === ESCAPED) throw new Error(`LocalVault: cannot lock ${path} for run ${runId}: it resolves outside ${artifacts}`);
      if (hash === UNREADABLE) throw new Error(`LocalVault: cannot lock ${path} for run ${runId}: it exists but cannot be read as bytes`);
      added.push({ path, sha256: hash, lockedAt, lockedBy: by });
    }

    const manifest: LockManifest = { runId, entries: [...existing, ...added] };
    const next = (generation ?? 0) + 1;
    if (!(await createExclusive(join(locks, `${String(next)}.json`), encode(manifest)))) {
      throw new Error(
        `LocalVault: another writer locked generation ${String(next)} for run ${runId} first; nothing was stored. ` +
          'Re-read the manifest and lock again.',
      );
    }
    return manifest;
  }

  async verifyLocks(runId: RunId): Promise<LockVerdict> {
    const locks = join(runDir(this.#store, runId), 'locks');
    const generation = await highestIn(locks);
    if (generation === null) {
      throw new Error(`LocalVault: nothing is locked for run ${runId}; refusing to report intact`);
    }
    const file = join(locks, `${String(generation)}.json`);
    const manifest = requireManifest(await readJson(file), file);

    const root = await artifactRoot(this.#artifacts(runId));
    const tampered: Array<{ path: string; expected: string; actual: string }> = [];
    for (const entry of manifest.entries) {
      const actual = await hashArtifact(root, entry.path);
      if (actual !== entry.sha256) tampered.push({ path: entry.path, expected: entry.sha256, actual });
    }
    return tampered.length === 0 ? { ok: true } : { ok: false, tampered };
  }

  /** A bundle names the image its build call ran in and the attempt it verifies, or it is not stored (A-R53-01, A-R49-03). */
  writeEvidence(b: EvidenceBundle): Promise<VaultRef> {
    const image = harnessImageProblem((b as { harnessImage?: unknown }).harnessImage) ?? bundleAttemptProblem((b as { attempt?: unknown }).attempt);
    if (image !== undefined) return Promise.reject(new Error(`LocalVault: refusing an evidence bundle for task ${String(b.taskId)}: ${image}`));
    // Placed as a decision is, so a run's bundles are listed in the order they were written (A-R41-01).
    return this.#storeInOrder(b.runId, 'evidence', b);
  }

  recordViolation(v: IntegrityViolation): Promise<VaultRef> {
    return storeObject(this.#store, v.runId, 'violation', v);
  }

  /**
   * Once per run. The record is created with the same exclusive create as run
   * state, under a fixed name rather than its hash, so a second admission for
   * the run finds the file present and stores nothing: a run cannot be
   * re-admitted at another level or under another policy.
   */
  async recordAdmission(a: AdmissionRecord): Promise<VaultRef> {
    if (!isRecord(a) || !isRecord(a.run) || typeof a.run.id !== 'string') {
      throw new Error('LocalVault: an admission record must carry the run it admits');
    }
    // A stack not written at admission cannot be backfilled, so a record without one is refused (R18).
    if (typeof (a.stack as unknown) !== 'string' || a.stack === '') {
      throw new Error(`LocalVault: the admission record of run ${a.run.id} names no stack; nothing was stored`);
    }
    // The roles a run's seats run under cannot be supplied later, so a record without them is refused (D-A-RC-01).
    const roles = rolesProblem(a.roles);
    if (roles !== undefined) throw new Error(`LocalVault: the admission record of run ${a.run.id} does not pin its roles: ${roles}; nothing was stored`);
    // What a run's seats are given of the target's instructions is fixed here, so a set that does not verify is refused (A-R24-03).
    const instructions = repoInstructionsProblem(a.repoInstructions);
    if (instructions !== undefined) throw new Error(`LocalVault: the admission record of run ${a.run.id}: ${instructions}; nothing was stored`);
    const runId = a.run.id;
    const bytes = encode(a);
    if (!(await createExclusive(join(runDir(this.#store, runId), ADMISSION_FILE), bytes))) {
      throw new Error(`LocalVault: run ${runId} already has an admission record; a run is admitted once, and nothing was stored`);
    }
    return { runId, kind: 'admission', hash: sha256(bytes) };
  }

  recordTaskResult(runId: RunId, r: TaskResult): Promise<VaultRef> {
    if (!isRecord(r) || typeof r.taskId !== 'string') {
      return Promise.reject(new Error(`LocalVault: refusing to record a task result for run ${runId} that names no task`));
    }
    return storeObject(this.#store, runId, 'task-result', r);
  }

  /**
   * I2: only a record the runtime collected. A reading is checked for its
   * shape too, because a total derived from a record with a missing count
   * would be a figure nobody measured.
   */
  recordUsage(r: UsageRecord): Promise<VaultRef> {
    const problem = usageProblem(r);
    if (problem !== undefined) return Promise.reject(new Error(`LocalVault: refusing a usage record: ${problem}`));
    return storeObject(this.#store, r.runId, 'usage', r);
  }

  /**
   * I2: only a decision the runtime recorded, attributed to a component that
   * makes its cause. Written under the run's directory whether or not the run
   * has state, so a refused admission leaves this and nothing else (D-P14-01).
   */
  recordDecision(d: EnforcementDecision): Promise<VaultRef> {
    const problem = decisionProblem(d);
    if (problem !== undefined) return Promise.reject(new Error(`LocalVault: refusing an enforcement decision: ${problem}`));
    return this.#storeInOrder(d.runId, 'decision', d);
  }

  /**
   * The record first, then its place, given in one step (A-R77-01), for a
   * decision and for an evidence bundle alike (A-R41-01).
   *
   * A record is recorded at the moment its place appears, and not before.
   * The place is a directory holding one empty file named for the record's
   * hash. It is made under a name no reader lists and renamed onto the next
   * number, and a rename of a directory that is not empty onto a number
   * already taken is refused, so two writers cannot hold one number and no
   * reader meets a place that is claimed and not yet named.
   *
   * Until then the record is stored and marked pending, which is how
   * `#inOrder` tells it from a record stored before places were kept. A
   * writer that stops before the rename leaves a record that is never
   * listed; its retry is given a place when the retry is made.
   */
  async #storeInOrder(runId: RunId, kind: OrderedKind, record: unknown): Promise<VaultRef> {
    const bytes = encode(record);
    const ref: VaultRef = { runId, kind, hash: sha256(bytes) };
    const dir = orderDir(this.#store, runId, kind);
    const file = objectFile(this.#store, ref);
    // A bundle a writer stored and stopped before placing is placed first, so the order of places stays the order
    // written (R41 review, codex-1). A decision is left as it is: it is recorded only once it is placed (A-R77-01).
    const stranded = kind === 'evidence' ? (await this.#inOrder(runId, kind)).stranded.filter((s) => s.hash !== ref.hash) : [];
    for (const earlier of stranded) await this.#place(dir, earlier.hash);
    // A record already stored is listed already, or is another writer's to mark: marking it here would hide it.
    const fresh = !(await exists(file));
    if (fresh) await createExclusive(join(dir, PENDING, ref.hash), new Uint8Array());
    await createExclusive(file, bytes);
    // Stored here for the first time and placed already: a writer after this one found it stranded and placed it.
    if (fresh && kind === 'evidence' && (await this.#inOrder(runId, kind)).placed.some((p) => p.hash === ref.hash)) return ref;
    await this.#place(dir, ref.hash);
    return ref;
  }

  /** Gives `hash` the next free place under `dir`: a claim renamed onto the lowest number not taken. */
  async #place(dir: string, hash: string): Promise<void> {
    const claim = join(dir, `claim-${randomUUID()}`);
    await mkdir(claim, { recursive: true });
    await writeFile(join(claim, hash), new Uint8Array(), { flag: 'wx' });
    let n = ((await placesIn(dir)).at(-1) ?? 0) + 1;
    let refusedFree = 0;
    for (;;) {
      const place = join(dir, String(n));
      try {
        await rename(claim, place);
        return;
      } catch (error) {
        if (await exists(place)) {
          // Another writer took the number; the next one up is then the lowest that can be free.
          n += 1;
          refusedFree = 0;
          continue;
        }
        // Windows refuses a rename while another process has the directory open, as a scanner does for a moment.
        refusedFree += 1;
        if (refusedFree > RENAME_TRIES) throw error;
        await new Promise((done) => setTimeout(done, 20 * refusedFree));
      }
    }
  }

  /**
   * Every decision under the run, in the order recorded (A-R77-01). One
   * stored before places were kept comes first, by the time it carries and
   * then its hash (A-R41-01): its bytes are read for that time and nothing
   * else, and one that cannot be read as a decision stops the listing rather
   * than taking a place it has no claim to (I5).
   */
  async readDecisions(runId: RunId): Promise<readonly VaultRef[]> {
    const { unplaced, placed } = await this.#inOrder(runId, 'decision');
    const timed = await Promise.all(unplaced.map(async (ref) => {
      const file = objectFile(this.#store, ref);
      const record = await readJson(file);
      const at = isRecord(record) && typeof record.decidedAt === 'string' ? Date.parse(record.decidedAt) : Number.NaN;
      if (Number.isNaN(at)) throw new Error(`LocalVault: ${file} carries no time a decision is ordered by, so the order of ${runId}'s decisions cannot be read`);
      return { ref, at };
    }));
    timed.sort((a, b) => a.at - b.at || (a.ref.hash < b.ref.hash ? -1 : a.ref.hash > b.ref.hash ? 1 : 0));
    return [...timed.map((t) => t.ref), ...placed];
  }

  /**
   * Every bundle under the run, in the order recorded; one stored before
   * places were kept comes first, by hash (A-R41-01). A bundle written twice
   * is listed twice: each write is an attempt, and two attempts whose
   * bundles are the same bytes are still two (R41 review, gemini-2). One a
   * writer stored and stopped before placing is listed last, which is where
   * it was written: the next write places it before its own (codex-1). A
   * stored bundle is evidence whether or not its writer finished, and a
   * listing that left it out would hide an attempt.
   */
  async readEvidence(runId: RunId): Promise<readonly VaultRef[]> {
    const { unplaced, placed, stranded } = await this.#inOrder(runId, 'evidence');
    return [...unplaced, ...placed, ...stranded];
  }

  /** The admission record under its fixed name, by the hash of its bytes, or null (A-R41-01). */
  async readAdmission(runId: RunId): Promise<VaultRef | null> {
    let bytes: Uint8Array;
    try {
      bytes = await readFile(join(runDir(this.#store, runId), ADMISSION_FILE));
    } catch (error) {
      if (isAbsent(error)) return null;
      throw error;
    }
    return { runId, kind: 'admission', hash: sha256(bytes) };
  }

  /** Every violation file under the run, referenced or not (A-R41-01). */
  readViolations(runId: RunId): Promise<readonly VaultRef[]> {
    return this.#objects(runId, 'violation');
  }

  /**
   * A run's records of one ordered kind: those stored before places were
   * kept, by hash, and those placed, in the order recorded. The name is the
   * hash, so each ref reads back the file it names.
   *
   * Three readings, in this order, because each is taken while writers run:
   * the stored records, then the pending marks, then the places. A record is
   * marked before it is stored and placed after, so a stored record with no
   * place and no mark was stored before places were kept. One with a mark
   * and no place is `stranded`: its writer has not placed it yet, or
   * stopped before it could. A place is
   * only ever given to a stored record, so every place read is listed while
   * its record is still there, and one that holds anything but one hash is
   * refused, never guessed at (I5).
   */
  async #inOrder(runId: RunId, kind: OrderedKind): Promise<{ readonly unplaced: readonly VaultRef[]; readonly placed: readonly VaultRef[]; readonly stranded: readonly VaultRef[] }> {
    const stored = await this.#objects(runId, kind);
    const dir = orderDir(this.#store, runId, kind);
    const pending = new Set(await namesIn(join(dir, PENDING)));
    // Places are given out with no gaps, so a number past a gap is a listing that raced a writer: stop before it.
    const numbers = (await placesIn(dir)).filter((n, at) => n === at + 1);
    const present = new Set(stored.map((ref) => ref.hash));
    const placed = await Promise.all(numbers.map(async (n) => {
      const place = join(dir, String(n));
      const names = await readdir(place);
      const hash = names.length === 1 ? names[0] : undefined;
      if (hash === undefined || !/^[0-9a-f]{64}$/.test(hash)) {
        throw new Error(`LocalVault: ${place} does not hold one record's hash, so the order of ${runId}'s ${kind} records cannot be read`);
      }
      // Stored after the first reading, or gone from the store since it was placed. The second is not this
      // method's to judge: the nightly re-hash reports a missing record, and the list goes on without it.
      return present.has(hash) || (await exists(objectFile(this.#store, { runId, kind, hash }))) ? hash : null;
    }));
    // A decision carries an occurrence id, so one placed twice is one decision a retry placed again. A bundle
    // carries none, so each place is a write of its own.
    const inOrder = (kind === 'decision' ? [...new Set(placed)] : placed).filter((hash): hash is string => hash !== null);
    const known = new Set(inOrder);
    return {
      unplaced: stored.filter((ref) => !known.has(ref.hash) && !pending.has(ref.hash)),
      placed: inOrder.map((hash): VaultRef => ({ runId, kind, hash })),
      stranded: stored.filter((ref) => !known.has(ref.hash) && pending.has(ref.hash)),
    };
  }

  /** Every usage file under the run, referenced from run state or not (A-I1a-05). */
  readUsage(runId: RunId): Promise<readonly VaultRef[]> {
    return this.#objects(runId, 'usage');
  }

  /**
   * I2: only the runtime's record, whole. Once per run and draft, by an
   * exclusive create: a second base run would let a run or a draft be judged
   * against whichever base suited it, so it is refused and nothing more is
   * stored. The record is stored under its hash first, so the name that makes
   * it once-only never points at a record that is not there (R19).
   */
  async recordBaseRun(r: BaseRunRecord): Promise<VaultRef> {
    const problem = baseRunProblem(r);
    if (problem !== undefined) throw new Error(`LocalVault: refusing a base record: ${problem}`);
    const bytes = encode(r);
    const ref: VaultRef = { runId: r.runId, kind: 'base-run', hash: sha256(bytes) };
    const named = join(runDir(this.#store, r.runId), baseRunFile(r.draft));
    if (await pathExists(named)) {
      throw new Error(`LocalVault: run ${r.runId} already has a base record${r.draft === null ? '' : ` for draft ${r.draft}`}; the checks run over a base once, and nothing was stored`);
    }
    await createExclusive(objectFile(this.#store, ref), bytes);
    if (!(await createExclusive(named, bytes))) {
      throw new Error(`LocalVault: run ${r.runId} already has a base record${r.draft === null ? '' : ` for draft ${r.draft}`}; the checks run over a base once, and nothing was stored`);
    }
    return ref;
  }

  async readBaseRun(runId: RunId, draft: string | null): Promise<VaultRef | null> {
    if (draft !== null && !SHA256_HEX.test(draft)) throw new Error(`LocalVault: '${draft}' is not a draft hash`);
    let bytes: Uint8Array;
    try {
      bytes = await readFile(join(runDir(this.#store, runId), baseRunFile(draft)));
    } catch (error) {
      if (isAbsent(error)) return null;
      throw error;
    }
    return { runId, kind: 'base-run', hash: sha256(bytes) };
  }

  /** I7: only a person's intent, as the principal's channel supplied it (R19). */
  recordIntent(r: IntentRecord): Promise<VaultRef> {
    if (!isRecord(r) || !hasString(r, 'runId')) return Promise.reject(new Error('LocalVault: refusing an intent that names no run'));
    // A bug fix's intent is its three parts, each a person's text; any other is one text (A-R16-02).
    const filled = (v: unknown): boolean => typeof v === 'string' && v.trim() !== '';
    const parts = 'template' in r
      ? (r.template as string) === 'bug-fix' && filled(r.steps) && filled(r.actual) && filled(r.expected) && !('text' in r)
      : filled((r as { text?: unknown }).text);
    if (!parts) return Promise.reject(new Error('LocalVault: refusing an intent that carries no text, or a bug fix missing a part'));
    if ((r.from as string) !== 'principal') return Promise.reject(new Error("LocalVault: refusing an intent that did not come from the principal's channel"));
    if ((r.collectedBy as string) !== 'runtime') return Promise.reject(new Error("LocalVault: refusing an intent: collectedBy is not 'runtime'"));
    return storeObject(this.#store, r.runId, 'intent', r);
  }

  recordRubric(r: RubricRecord): Promise<VaultRef> {
    if (!isRecord(r) || !hasString(r, 'runId') || !hasString(r, 'text') || typeof r.station !== 'string' || !DRAFT_STATIONS.has(r.station)) {
      return Promise.reject(new Error('LocalVault: refusing a rubric that names no run, station, or text'));
    }
    if ((r.collectedBy as string) !== 'runtime') return Promise.reject(new Error("LocalVault: refusing a rubric: collectedBy is not 'runtime'"));
    if (createHash('sha256').update(r.text, 'utf8').digest('hex') !== r.sha256) return Promise.reject(new Error('LocalVault: refusing a rubric whose hash is not its text\'s'));
    return storeObject(this.#store, r.runId, 'rubric', r);
  }

  recordDraft(r: DraftRecord): Promise<VaultRef> {
    const problem = draftProblem(r);
    if (problem !== undefined) return Promise.reject(new Error(`LocalVault: refusing a draft: ${problem}`));
    return storeObject(this.#store, r.runId, 'draft', r);
  }

  recordCriticResult(r: CriticRecord): Promise<VaultRef> {
    const problem = criticProblem(r);
    if (problem !== undefined) return Promise.reject(new Error(`LocalVault: refusing a critic result: ${problem}`));
    return storeObject(this.#store, r.runId, 'critic-result', r);
  }

  recordReviewFindings(r: ReviewFindingsRecord): Promise<VaultRef> {
    const problem = reviewFindingsProblem(r);
    if (problem !== undefined) return Promise.reject(new Error(`LocalVault: refusing a review findings record: ${problem}`));
    return storeObject(this.#store, r.runId, 'review-findings', r);
  }

  readReviewFindings(runId: RunId): Promise<readonly VaultRef[]> {
    return this.#objects(runId, 'review-findings');
  }

  /** Once per run and review task, by an exclusive create, after its seats' records are read and the record held to them (A-R31-04). */
  /** What is wrong with panel record `r` against its seats' findings records as this store holds them, if anything (A-R31-04). */
  async #panelProblem(r: unknown): Promise<string | undefined> {
    if (!isRecord(r)) return 'it is not a record';
    // A seat's record is read only where the seat names one of this run's (I2): never another run's.
    const seats: readonly unknown[] = r.seats instanceof Array ? r.seats : [];
    const refs = seats.map((seat) => (isRecord(seat) && isRef(seat.findings) ? seat.findings as VaultRef : null));
    if (refs.length < 2 || refs.some((ref) => ref === null || ref.runId !== r.runId || ref.kind !== 'review-findings')) {
      return 'a panel names two seats or more, each by a findings record of its run';
    }
    const sources: unknown[] = [];
    for (const ref of refs) {
      const bytes = ref === null ? null : await this.read(ref).catch(() => null);
      sources.push(bytes === null ? null : JSON.parse(new TextDecoder().decode(bytes)) as unknown);
    }
    return reviewPanelProblem(r, sources);
  }

  async recordReviewPanel(r: ReviewPanelRecord): Promise<string> {
    const problem = await this.#panelProblem(r);
    if (problem !== undefined) throw new Error(`LocalVault: refusing a review panel record: ${problem}`);
    const bytes = encode(r);
    const hash = sha256(bytes);
    const file = reviewPanelFile(this.#store, r.runId, r.taskId);
    if (!(await createExclusive(file, bytes)) && sha256(await readFile(file)) !== hash) {
      throw new Error(`LocalVault: run ${r.runId} already holds another panel record for review task ${r.taskId}; nothing more was stored`);
    }
    return hash;
  }

  /** Held to its file's run and task, and to its seats' records, as it was at write: a record changed on disk is refused, not read (gemini-6). */
  async readReviewPanel(runId: RunId, taskId: TaskId): Promise<ReviewPanelRecord | null> {
    const file = reviewPanelFile(this.#store, runId, taskId);
    const read = await readJsonOrNull(file);
    if (read === null) return null;
    if (!isRecord(read) || read.runId !== runId || read.taskId !== taskId) throw new Error(`LocalVault: ${file} is not the panel record of run ${runId} and review task ${taskId}`);
    const problem = await this.#panelProblem(read);
    if (problem !== undefined) throw new Error(`LocalVault: ${file} is not a panel record this store would hold: ${problem}`);
    return read as unknown as ReviewPanelRecord;
  }

  /**
   * Once per run and station, by an exclusive create: an approved draft is
   * locked once (R19). The same record again returns its ref, so a resume
   * after a stop that fell between this and the state's commit can finish
   * (A-R19-11); any other record at that station is refused.
   */
  async recordDraftLock(r: DraftLockRecord): Promise<VaultRef> {
    const problem = draftLockProblem(r);
    if (problem !== undefined) throw new Error(`LocalVault: refusing a draft lock: ${problem}`);
    const bytes = encode(r);
    const ref: VaultRef = { runId: r.runId, kind: 'draft-lock', hash: sha256(bytes) };
    await createExclusive(objectFile(this.#store, ref), bytes);
    const station = join(runDir(this.#store, r.runId), draftLockFile(r.station));
    if (!(await createExclusive(station, bytes)) && sha256(await readFile(station)) !== ref.hash) {
      throw new Error(`LocalVault: run ${r.runId} already locked another draft at ${r.station}; nothing more was stored`);
    }
    return ref;
  }

  async readLocks(runId: RunId): Promise<LockManifest | null> {
    const locks = join(runDir(this.#store, runId), 'locks');
    const generation = await highestIn(locks);
    if (generation === null) return null;
    const file = join(locks, `${String(generation)}.json`);
    return requireManifest(await readJson(file), file);
  }

  /** I2: only what the runtime did, whole. The same act recorded twice is one entry, since the record carries no time. */
  recordIntegration(r: IntegrationRecord): Promise<VaultRef> {
    const problem = integrationProblem(r);
    if (problem !== undefined) return Promise.reject(new Error(`LocalVault: refusing an integration record: ${problem}`));
    return storeObject(this.#store, r.runId, 'integration', r);
  }

  readIntegration(runId: RunId): Promise<readonly VaultRef[]> {
    return this.#objects(runId, 'integration');
  }

  /** Every run directory under the store, whatever it holds, so a run refused at admission is listed too (A-R2-02). */
  async listRuns(): Promise<readonly RunId[]> {
    let entries: Dirent[];
    try {
      entries = await readdir(join(this.#store, 'runs'), { withFileTypes: true });
    } catch (error) {
      if (isAbsent(error)) return [];
      throw error;
    }
    return entries
      .filter((entry) => entry.isDirectory() && RUN_ID.test(entry.name))
      .map((entry) => entry.name as RunId)
      .sort();
  }


  /**
   * One exclusive create under `intake/decisions/<id>.json` holds the
   * decision and its candidate, so the replay key and the outcome are one
   * write (D-R22-02): a failed write leaves no key, and a second one loses
   * the race to `EEXIST`. Kept under `intake/`, beside `runs/`, so
   * `listRuns` never names one (D-R22-03).
   */
  async recordTriggerDecision(d: TriggerDecision, candidate: CandidateRecord | null): Promise<boolean> {
    const problem = intakeRecordProblem(d, candidate);
    if (problem !== undefined) throw new Error(`LocalVault: ${problem}`);
    return createExclusive(join(this.#store, 'intake', 'decisions', `${intakeIdOf(d.source, d.key)}.json`), encode({ decision: d, candidate }));
  }


  async hasTriggerDecision(source: string, key: string): Promise<boolean> {
    return pathExists(join(this.#store, 'intake', 'decisions', `${intakeIdOf(source, key)}.json`));
  }
  async readTriggerDecisions(): Promise<readonly IntakeEntry[]> {
    let names: string[];
    try {
      names = await readdir(join(this.#store, 'intake', 'decisions'));
    } catch (error) {
      if (isAbsent(error)) return [];
      throw error;
    }
    const entries: IntakeEntry[] = [];
    for (const name of names) {
      const id = /^([0-9a-f]{64})\.json$/.exec(name)?.[1];
      if (id === undefined) continue;
      const entry = await this.#intakeEntry(id as CandidateId);
      if (entry !== null) entries.push(entry);
    }
    return entries.sort((a, b) => (a.decision.source === b.decision.source ? a.decision.key.localeCompare(b.decision.key) : a.decision.source.localeCompare(b.decision.source)));
  }

  async readCandidate(id: CandidateId): Promise<IntakeEntry | null> {
    if (!/^[0-9a-f]{64}$/.test(id)) return null;
    const entry = await this.#intakeEntry(id);
    return entry?.candidate == null ? null : entry;
  }

  async markCandidateAdmitted(id: CandidateId, runId: RunId): Promise<boolean> {
    if ((await this.readCandidate(id)) === null) throw new Error(`LocalVault: no candidate ${id}`);
    return createExclusive(join(this.#store, 'intake', 'admitted', `${id}.json`), encode({ runId: requireRunId(runId) }));
  }

  /** The same exclusive mark an admission takes, so a dismissal and an admission cannot both land (D-R16-06). */
  async dismissCandidate(id: CandidateId, cause: DismissalCause, at: string): Promise<boolean> {
    if ((await this.readCandidate(id)) === null) throw new Error(`LocalVault: no candidate ${id}`);
    if (!LOCAL_DISMISSAL_CAUSES.has(cause)) throw new Error(`LocalVault: '${cause}' is not a dismissal cause`);
    if (Number.isNaN(Date.parse(at))) throw new Error(`LocalVault: '${at}' is not a time`);
    return createExclusive(join(this.#store, 'intake', 'admitted', `${id}.json`), encode({ dismissed: { cause, at } }));
  }

  async markCandidateExpired(id: CandidateId, at: string): Promise<void> {
    if ((await this.readCandidate(id)) === null) throw new Error(`LocalVault: no candidate ${id}`);
    // A second call loses the exclusive create and keeps the first time.
    await createExclusive(join(this.#store, 'intake', 'expired', `${id}.json`), encode({ at }));
  }

  /**
   * One file per bucket and hour, rewritten under a per-file chain in this
   * process. Two processes counting into one store can lose an increment; a
   * count is a rate for the nightly review, not a control, and a lost one
   * understates junk traffic rather than admitting any (D-R22-03).
   */
  async countRefusedDelivery(bucket: string, hour: string, cause: CountedRefusalCause): Promise<void> {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}$/.test(hour)) throw new Error(`LocalVault: '${hour}' is not a UTC hour`);
    const file = join(this.#store, 'intake', 'counts', hour, `${sha256(new TextEncoder().encode(bucket))}.json`);
    const previous = this.#counting.get(file) ?? Promise.resolve();
    const next = previous.then(async () => {
      const read = await readJsonOrNull(file);
      const counts: Record<string, number> = isRecord(read) && isRecord(read.counts) ? { ...(read.counts as Record<string, number>) } : {};
      counts[cause] = (counts[cause] ?? 0) + 1;
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, encode({ bucket, hour, counts }));
    });
    this.#counting.set(file, next.catch(() => undefined));
    await next;
  }

  async readRefusedDeliveryCounts(): Promise<readonly RefusedDeliveryCount[]> {
    const root = join(this.#store, 'intake', 'counts');
    let hours: string[];
    try {
      hours = await readdir(root);
    } catch (error) {
      if (isAbsent(error)) return [];
      throw error;
    }
    const out: RefusedDeliveryCount[] = [];
    for (const hour of hours.sort()) {
      const rows: RefusedDeliveryCount[] = [];
      for (const name of await readdir(join(root, hour))) {
        const read = await readJson(join(root, hour, name));
        if (!isRecord(read) || typeof read.bucket !== 'string' || !isRecord(read.counts)) throw new Error(`LocalVault: ${join(root, hour, name)} is not a refused-delivery count`);
        rows.push({ bucket: read.bucket, hour, counts: read.counts });
      }
      out.push(...rows.sort((a, b) => a.bucket.localeCompare(b.bucket)));
    }
    return out;
  }

  /** Under `nightly/<sha256>.json`, beside `runs/` and `intake/`, so `listRuns` never names one (A-R13a-02). */
  async recordNightly(r: NightlyRecord): Promise<string> {
    if (!isRecord(r) || (r.collectedBy as string) !== 'runtime') throw new Error("LocalVault: a nightly record is collected by the runtime");
    // A learning part holds only what a proposal may name (R11, I3): a target outside the union is refused here, past any compiler.
    const learning = learningProblem((r as { learning?: unknown }).learning);
    if (learning !== undefined) throw new Error(`LocalVault: refusing a nightly record: ${learning}`);
    // A seat's record names the image its call ran in, as a usage record does (R137, A-R53-01).
    const image = nightlyReviewImageProblem((r as { review?: unknown }).review);
    if (image !== undefined) throw new Error(`LocalVault: refusing a nightly record: ${image}`);
    const bytes = encode(r);
    const hash = sha256(bytes);
    await createExclusive(join(this.#store, NIGHTLY_DIR, `${hash}.json`), bytes);
    return hash;
  }

  async readNightly(): Promise<readonly NightlyEntry[]> {
    const dir = join(this.#store, NIGHTLY_DIR);
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if (isAbsent(error)) return [];
      throw error;
    }
    const out: NightlyEntry[] = [];
    for (const name of names) {
      const hash = CONTENT_NAME.exec(name)?.[1];
      if (hash === undefined) continue;
      const bytes = await readFile(join(dir, name));
      const record = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      if (!isRecord(record) || record.collectedBy !== 'runtime') throw new Error(`LocalVault: ${join(dir, name)} is not a nightly record`);
      // The hash is the name's, not recomputed: a drifted record is the re-hash's to find, not this reader's to hide.
      // A record stored before R13b has no review, one before R8a no observation, and one before R11 no learning; each is read as none.
      // A review stored before R137 names no image, and an integrity record stored before R49 no anchor: each reads as what it had.
      out.push({ record: nightlyAsRead(record), sha256: hash });
    }
    return out.sort((a, b) => a.record.date.localeCompare(b.record.date) || a.record.schedule.localeCompare(b.record.schedule) || a.sha256.localeCompare(b.sha256));
  }

  /**
   * The mark first: the finding's exclusive create under `by-finding/` is
   * what refuses a second outcome, and a stop between the two writes leaves
   * the mark and its bytes, which the reader reads (R28).
   */
  async recordFindingOutcome(r: FindingOutcomeRecord): Promise<string | null> {
    const problem = findingOutcomeProblem(r);
    if (problem !== undefined) throw new Error(`LocalVault: refusing a finding outcome: ${problem}`);
    const bytes = encode(r);
    const hash = sha256(bytes);
    if (!(await createExclusive(join(this.#store, FINDING_OUTCOMES_DIR, 'by-finding', `${findingKeyOf(r.finding)}.json`), bytes))) return null;
    await createExclusive(join(this.#store, FINDING_OUTCOMES_DIR, `${hash}.json`), bytes);
    return hash;
  }

  async readFindingOutcomes(): Promise<readonly FindingOutcomeEntry[]> {
    const dir = join(this.#store, FINDING_OUTCOMES_DIR, 'by-finding');
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if (isAbsent(error)) return [];
      throw error;
    }
    const out: FindingOutcomeEntry[] = [];
    for (const name of names) {
      const key = CONTENT_NAME.exec(name)?.[1];
      if (key === undefined) continue;
      const bytes = await readFile(join(dir, name));
      const record = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      // A file that is not an outcome, or is filed under another finding, is a fault, never one to skip (I5).
      const problem = findingOutcomeProblem(record);
      if (problem !== undefined) throw new Error(`LocalVault: ${join(dir, name)} is not a finding outcome: ${problem}`);
      if (findingKeyOf((record as FindingOutcomeRecord).finding) !== key) throw new Error(`LocalVault: ${join(dir, name)} is filed under another finding`);
      out.push({ record: record as FindingOutcomeRecord, sha256: sha256(bytes) });
    }
    return out.sort((a, b) => a.record.at.localeCompare(b.record.at) || a.sha256.localeCompare(b.sha256));
  }

  /** The mark first, as for a finding's outcome: the exclusive create under `by-proposal/` is what refuses a second dismissal (R11). */
  async recordProposalDismissal(r: ProposalDismissalRecord): Promise<string | null> {
    const problem = proposalDismissalProblem(r);
    if (problem !== undefined) throw new Error(`LocalVault: refusing a proposal dismissal: ${problem}`);
    const bytes = encode(r);
    const hash = sha256(bytes);
    if (!(await createExclusive(join(this.#store, PROPOSAL_DISMISSALS_DIR, 'by-proposal', `${r.proposal}.json`), bytes))) return null;
    await createExclusive(join(this.#store, PROPOSAL_DISMISSALS_DIR, `${hash}.json`), bytes);
    return hash;
  }

  async readProposalDismissals(): Promise<readonly ProposalDismissalEntry[]> {
    const dir = join(this.#store, PROPOSAL_DISMISSALS_DIR, 'by-proposal');
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if (isAbsent(error)) return [];
      throw error;
    }
    const out: ProposalDismissalEntry[] = [];
    for (const name of names) {
      const key = CONTENT_NAME.exec(name)?.[1];
      if (key === undefined) continue;
      const bytes = await readFile(join(dir, name));
      const record = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      // A file that is not a dismissal, or is filed under another proposal, is a fault, never one to skip (I5).
      const problem = proposalDismissalProblem(record);
      if (problem !== undefined) throw new Error(`LocalVault: ${join(dir, name)} is not a proposal dismissal: ${problem}`);
      if ((record as ProposalDismissalRecord).proposal !== key) throw new Error(`LocalVault: ${join(dir, name)} is filed under another proposal`);
      out.push({ record: record as ProposalDismissalRecord, sha256: sha256(bytes) });
    }
    return out.sort((a, b) => a.record.at.localeCompare(b.record.at) || a.sha256.localeCompare(b.sha256));
  }

  /** Under `runs/<id>/observations/<sha256>.json`, or `observations/<sha256>.json` beside the runs (D-R8a-03). */
  async recordObservation(r: ObservationRecord): Promise<string> {
    const problem = observationProblem(r);
    if (problem !== undefined) throw new Error(`LocalVault: refusing an observation: ${problem}`);
    const dir = r.runId === null ? join(this.#store, OBSERVATIONS_DIR) : join(runDir(this.#store, r.runId), OBSERVATIONS_DIR);
    const bytes = encode(r);
    const hash = sha256(bytes);
    await createExclusive(join(dir, `${hash}.json`), bytes);
    return hash;
  }

  async readObservations(runId: RunId | null): Promise<readonly ObservationEntry[]> {
    const dir = runId === null ? join(this.#store, OBSERVATIONS_DIR) : join(runDir(this.#store, runId), OBSERVATIONS_DIR);
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if (isAbsent(error)) return [];
      throw error;
    }
    const out: ObservationEntry[] = [];
    for (const name of names) {
      const hash = CONTENT_NAME.exec(name)?.[1];
      if (hash === undefined) continue;
      const record = await readJson(join(dir, name));
      // A record that is not an observation is a fault, never a record to skip (I5); a drifted hash is the re-hash's to find.
      const problem = observationProblem(record);
      if (problem !== undefined) throw new Error(`LocalVault: ${join(dir, name)} is not an observation: ${problem}`);
      if ((record as ObservationRecord).runId !== runId) throw new Error(`LocalVault: ${join(dir, name)} names another run`);
      out.push({ record: record as ObservationRecord, sha256: hash });
    }
    return out.sort((a, b) => a.record.recordedAt.localeCompare(b.record.recordedAt) || a.sha256.localeCompare(b.sha256));
  }

  /**
   * Walks the whole store, sorted, and yields every file in it. A file under
   * `runs/<id>/objects/<kind>/` or `nightly/` is named by its hash; every
   * other is named by a run, a number, or an id. An entry that is neither a
   * file nor a directory is not a record this store writes, and stops the
   * walk rather than being skipped (I5).
   */
  async *listObjects(): AsyncIterable<StoredObject> {
    const store = this.#store;
    async function* walk(dir: string, rel: readonly string[]): AsyncGenerator<StoredObject> {
      let entries: Dirent[];
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (error) {
        if (isAbsent(error) && rel.length === 0) return;
        throw error;
      }
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const entry of entries) {
        const parts = [...rel, entry.name];
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          yield* walk(full, parts);
          continue;
        }
        if (!entry.isFile()) throw new Error(`LocalVault: ${parts.join('/')} in the store is neither a file nor a directory`);
        yield { path: parts.join('/'), runId: runOf(parts), named: contentNamed(parts) ? 'content' : 'name', bytes: await readFile(full) };
      }
    }
    yield* walk(store, []);
  }

  async #intakeEntry(id: CandidateId): Promise<IntakeEntry | null> {
    const file = join(this.#store, 'intake', 'decisions', `${id}.json`);
    let bytes: Uint8Array;
    try {
      bytes = await readFile(file);
    } catch (error) {
      if (isAbsent(error)) return null;
      throw error;
    }
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!isRecord(parsed) || !isRecord(parsed.decision) || intakeIdOf(String(parsed.decision.source), String(parsed.decision.key)) !== id) {
      throw new Error(`LocalVault: ${file} is not the trigger decision its name says`);
    }
    const admitted = await readJsonOrNull(join(this.#store, 'intake', 'admitted', `${id}.json`));
    const expired = await readJsonOrNull(join(this.#store, 'intake', 'expired', `${id}.json`));
    const stored = (parsed.candidate ?? null) as (Omit<CandidateRecord, 'schema'> & { schema?: CandidateRecord['schema'] }) | null;
    return {
      decision: parsed.decision as unknown as TriggerDecision,
      // A candidate stored before R13a names no schema: its fields were checked against its kind's (A-R13a-07).
      candidate: stored === null ? null : { ...stored, schema: stored.schema ?? stored.kind },
      sha256: sha256(bytes),
      admittedAs: isRecord(admitted) && typeof admitted.runId === 'string' ? (admitted.runId as RunId) : null,
      expiredAt: isRecord(expired) && typeof expired.at === 'string' ? expired.at : null,
      // The spend mark holds a run or a dismissal, never both (D-R16-06).
      dismissed: isRecord(admitted) && isRecord(admitted.dismissed) && typeof admitted.dismissed.cause === 'string' && typeof admitted.dismissed.at === 'string'
        ? { cause: admitted.dismissed.cause as DismissalCause, at: admitted.dismissed.at }
        : null,
    };
  }
  async #objects(runId: RunId, kind: 'decision' | 'evidence' | 'violation' | 'usage' | 'integration' | 'review-findings'): Promise<readonly VaultRef[]> {
    const dir = join(runDir(this.#store, runId), 'objects', kind);
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if (isAbsent(error)) return [];
      throw error;
    }
    return names
      .map((name) => /^([0-9a-f]{64})\.json$/.exec(name)?.[1])
      .filter((hash): hash is string => hash !== undefined)
      .sort()
      .map((hash) => ({ runId, kind, hash }));
  }

  async readRunState(runId: RunId): Promise<RunState> {
    const states = join(runDir(this.#store, runId), 'state');
    const version = await highestIn(states);
    if (version === null) throw Object.assign(new Error(`LocalVault: no run state for ${runId}`), { code: 'no-run-state' as const, runId }) satisfies NoRunState;
    const file = join(states, `${String(version)}.json`);
    return requireRunState(await readJson(file), file);
  }

  /**
   * Compare-and-swap, arbitrated by the filesystem. The next version's file is
   * created with `wx`, so of any number of writers holding the same
   * `ifVersion` exactly one creates it and the rest are refused with `EEXIST`.
   * There is deliberately no read-then-compare here: that shape loses an
   * update whenever two writers interleave between the read and the write, and
   * it passes a sequential test while doing so.
   *
   * `ifVersion` is authoritative and `s.version` is ignored; the contract left
   * the choice to this unit (D-S1, S1 spec section 2). The precondition below
   * is an extra refusal, not the concurrency control: it rejects a version
   * that never existed, so a caller cannot jump the run forward and leave a
   * hole in its history.
   */
  async commitRunState(s: RunState, ifVersion: string): Promise<RunState> {
    if (!VERSION.test(ifVersion)) {
      throw new Error(`LocalVault: '${ifVersion}' is not a run state version`);
    }
    const states = join(runDir(this.#store, s.runId), 'state');
    const current = Number(ifVersion);
    if (!Number.isSafeInteger(current)) throw new Error(`LocalVault: run state version ${ifVersion} is out of range`);

    const held = await highestIn(states);
    if (current === 0 ? held !== null : held === null || held < current) {
      const at = held === null ? 'no committed state' : `version ${String(held)}`;
      throw new Error(`LocalVault: run ${s.runId} has ${at}, so version ${ifVersion} was never current; nothing stored`);
    }

    // The history it replaces, read before anything is written: a commit may extend it and never shorten or rewrite it (codex-5).
    const previous = current === 0 ? [] : requireRunState(await readJson(join(states, `${ifVersion}.json`)), `${ifVersion}.json`).stations;
    const problem = stationsProblem(previous, (s as { stations?: unknown }).stations);
    if (problem !== undefined) throw new Error(`LocalVault: refusing run ${s.runId}'s state: ${problem}; nothing stored`);

    const next = String(current + 1);
    const stored: RunState = { ...s, version: next };
    if (!(await createExclusive(join(states, `${next}.json`), encode(stored)))) {
      throw new Error(
        `LocalVault: run ${s.runId} has already moved past version ${ifVersion}; another writer committed ${next} first. ` +
          'Nothing was stored. Re-read the state and commit again.',
      );
    }
    return stored;
  }
}

/**
 * The one check every reader of an admission record's repository
 * instructions makes (A-R24-03): each file names a path in the fixed list,
 * once, and its hash is the hash of its text, so the record holds exactly the
 * versions it names and a resume delivers what admission read (I3, I5).
 */

/** A path the reader can list: the two root files, a rule, or a skill's `SKILL.md`. */
const LISTED = /^(?:CLAUDE\.md|AGENTS\.md|\.claude\/rules\/[^/]+\.md|\.(?:claude|agents)\/skills\/[^/]+\/SKILL\.md)$/u;

/** Whether `path` is one the fixed list can name. */
export function isRepoInstructionPath(path: string): boolean {
  return LISTED.test(path) && !path.split('/').some((part) => part === '.' || part === '..');
}

/** An image's content ID as the container engine names it: `sha256:` and 64 hex digits (A-R53-01). */
export const IMAGE_CONTENT_ID = /^sha256:[0-9a-f]{64}$/;

/**
 * Why `value` is not a harness image the runtime can write, or undefined
 * (A-R53-01). `not-recorded` is only ever read, for a record written before
 * R53, so writing it is refused, as is an ID that is not a content ID: a tag
 * or a repository digest names bytes the engine can change under it.
 */
export function harnessImageProblem(value: unknown): string | undefined {
  if (value === 'no-sandbox') return undefined;
  if (value === 'not-recorded') return "its harness image is 'not-recorded', which is how a record from before R53 is read and is never written (A-R53-01)";
  if (!isRecord(value) || typeof value.id !== 'string') return 'it names no harness image the call ran in (A-R53-01)';
  if (!IMAGE_CONTENT_ID.test(value.id)) return `its harness image ${JSON.stringify(value.id)} is not a content ID, sha256: and 64 hex digits (A-R53-01)`;
  return undefined;
}

/**
 * Why `value` is not the attempt a bundle can be written with, or undefined
 * (A-R49-03): the task's `starts` count, a whole number from 1. `not-recorded`
 * is only ever read, for a bundle stored before R49, so writing it is refused.
 */
export function bundleAttemptProblem(value: unknown): string | undefined {
  if (value === 'not-recorded') return "its attempt is 'not-recorded', which is how a bundle from before R49 is read and is never written (A-R49-03)";
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) return 'it names no attempt, the starts count of the build call it verifies (A-R49-03)';
  return undefined;
}

/**
 * Why a nightly record's review cannot be written for the image it names, or
 * undefined (R137). A review names the image its seat's sandbox was started
 * from, or null where no call was made. One that read a call's cost or its
 * egress, or holds a claim or a finding, came from a call made in a sandbox,
 * so it names that sandbox's image. Absent is how a review from before R137
 * is read, and is never written. A review that is not an object names
 * nothing, whatever type it was given (external review of R137, codex-3).
 */
export function nightlyReviewImageProblem(review: unknown): string | undefined {
  if (review === null || review === undefined) return undefined;
  if (!isRecord(review) || Array.isArray(review)) return 'its review is not an object, so it names no harness image (R137)';
  if (!Object.hasOwn(review, 'harnessImage')) return 'its review names no harness image, which is how a review from before R137 is read and is never written (R137)';
  if (review.harnessImage === null) {
    const called = review.usage !== null || review.egress !== null || review.claim !== null || !Array.isArray(review.findings) || review.findings.length > 0;
    return called ? "its review holds what a call made in a sandbox produced and names no image that sandbox was started from (R137)" : undefined;
  }
  const problem = harnessImageProblem(review.harnessImage);
  return problem === undefined ? undefined : `its review: ${problem}`;
}

/**
 * A nightly record as read: a part a record from before its unit lacks is
 * none, a review from before R137 names its image `not-recorded`, and an
 * integrity record from before R49 rests on the store alone, `not-named`. The
 * stored bytes, and so the record's name, are not touched.
 */
export function nightlyAsRead(record: Record<string, unknown>): NightlyRecord {
  const read: Record<string, unknown> = { review: null, observation: null, learning: null, ...record };
  const review = read.review;
  if (isRecord(review) && !Object.hasOwn(review, 'harnessImage')) read.review = { ...review, harnessImage: 'not-recorded' };
  if (isRecord(read.integrity)) read.integrity = { anchor: 'not-named', ...read.integrity };
  return read as unknown as NightlyRecord;
}

/** Why `value` is not a repository instruction set a record can hold, or undefined. Absent is the empty set. */
export function repoInstructionsProblem(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return 'its repository instructions are not a list';
  const seen = new Set<string>();
  for (const file of value as unknown[]) {
    const f = (typeof file === 'object' && file !== null ? file : {}) as Record<string, unknown>;
    if (typeof f.path !== 'string' || typeof f.sha256 !== 'string' || typeof f.text !== 'string' || typeof f.frontMatterDropped !== 'boolean') {
      return 'a repository instruction file carries no path, hash, text, and front-matter mark';
    }
    if (!isRepoInstructionPath(f.path)) return `'${f.path}' is not a path the repository instruction list names`;
    if (seen.has(f.path)) return `repository instruction file '${f.path}' is listed twice`;
    seen.add(f.path);
    if (createHash('sha256').update(f.text, 'utf8').digest('hex') !== f.sha256) {
      return `repository instruction file '${f.path}': its hash is not the hash of its text`;
    }
  }
  return undefined;
}
