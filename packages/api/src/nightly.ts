/**
 * The nightly jobs (R13a, R13b, R11). The three that call no model are here,
 * with the learning job's reading in `learning.ts`; the two that seat a
 * reviewer are in `nightly-review.ts`. A schedule that names a job
 * template runs one of them in place of recording a candidate; each writes
 * one `NightlyRecord` beside the runs, and each reads the schedule's id from
 * the event and nothing else (A-R13a-01).
 *
 * - `nightly-integrity` re-hashes every object the store holds, checks every
 *   ref a run's state names, verifies the locks of a run still in flight, and
 *   checks R2's rates against the last snapshot (D-A-NR-03, D-A-NR-07).
 * - `nightly-security` runs R17's scanners over the head of the target's
 *   default branch under `deny-all`, and audits its lockfile in a separate
 *   sandbox granted the advisory host alone (D-A-NR-04, D-R13a-04).
 * - `learn-proposals` reads every run admitted in the policy's window and
 *   records what grants no use needed and what denials met failed work, as
 *   proposals a person applies by editing the policy (R11, D-A-LC-10).
 *
 * A part that cannot finish is a refusal, with its findings so far kept
 * beside it, and never "nothing found" (I5). A finding becomes an `intake`
 * candidate carrying its scanner, rule, path, and line, which a person admits
 * like any other; no job opens a change, drafts a fix, or narrows a grant
 * (D-A-SC-03, I2). Every field written is the runtime's.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AUDITORS, INSTALLERS, UNSUPPORTED_LOCKFILES, type AuditFinding, type DependencyAuditor } from '@olympus-ai/adapters';
import { checkFields, isReviewJobTemplate, type JobTemplateId, type NightlyScanner, type Policy, type RunId, type RunState, type TriggerSchedule, type VaultRef } from '@olympus-ai/core';
import type { Finding, SecurityCheckSpec } from '@olympus-ai/integrity';
import { materialize, resolveCommit } from '@olympus-ai/readiness';
import type { EgressLog, SandboxHandle, SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import {
  isNoRunState, type HistoryAnchor, type HistoryAnchorEntry, type IntegrityAnchorReading, type IntegrityCoverage, type LearningCoverage, type NightlyEntry, type NightlyFinding, type NightlyRecord, type NightlyRefusal,
  type NightlyReview, type ObservationCoverage, type RateSnapshot, type RecordDriftProblem, type SecurityCoverage, type Vault,
} from '@olympus-ai/vault';
import { installInput } from './install.js';
import { learnProposals } from './learning.js';
import type { Intake } from './intake.js';
import type { CheckReader } from './observation-plan.js';
import { recordSignal, walkHistory } from './observe.js';
import { reviewJob, type NightlySeatOptions } from './nightly-review.js';
import { deriveOutcomes, readRunRecords, type RunEnding, type RunRecords } from './outcomes.js';
import { scanTree } from './scan.js';
import { scannerFor, type SecurityScanners } from './security.js';
import type { WorkspaceStore } from './workspace.js';

/** The checkout the sweep reads and the branch runs merge into: the target's default branch (D-R13a-04). */
export interface NightlyTarget {
  readonly checkout: string;
  readonly branch: string;
  /** What `observe-history` reads a run's planned checks through (R8b). Absent or null, a planned run's window stays open, refused. */
  readonly checks?: CheckReader | null;
}

export interface NightlyOptions {
  readonly vault: Vault;
  readonly sandbox: SandboxProvider;
  readonly workspaces: WorkspaceStore;
  /** The host profile's limits, or null for a sandbox that runs no image. */
  readonly limits: Readonly<Omit<SandboxSpec['limits'], 'wallClockMs'>> | null;
  readonly scanners: SecurityScanners;
  /** Null on a host with no target, where `nightly-security` is refused `no-target`. */
  readonly target: NightlyTarget | null;
  readonly auditors?: readonly DependencyAuditor[];
  /** What seats the two reviewer jobs (R13b). Absent or null, each is refused `no-reviewer` (I5). */
  readonly seat?: NightlySeatOptions | null;
  /**
   * A log outside the store holding each night's integrity record, which the
   * integrity job takes its baseline from and appends to (A-R49-02). Absent or
   * null, the baseline rests on the store alone, and the record says so.
   */
  readonly anchor?: HistoryAnchor | null;
  readonly now?: () => number;
}

/** Endings no later step changes: a snapshot covers these runs alone (D-R13a-03). */
export const SETTLED: ReadonlySet<RunEnding> = new Set<RunEnding>(['refused', 'merged', 'cancelled']);

/**
 * Whether a run's figures can no longer change, so a snapshot may hold it: a
 * settled ending, and for a merged run a closed observation window too, since
 * its escaped status is open until then (D-R8a-12).
 */
export function settledForRates(run: RunRecords): boolean {
  return SETTLED.has(run.ending) && (run.ending !== 'merged' || run.observations.some((o) => o.signal.kind === 'window-closed'));
}

/** A finding's fingerprint is the runtime's SHA-256, hex; nothing else is a key (codex-3). */
const FINGERPRINT = /^[0-9a-f]{64}$/u;

/** How long one scan or the audit may run. */
export const NIGHTLY_STEP_TIMEOUT_MS = 15 * 60_000;

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'unknown error';
}

/**
 * R2's figures over settled runs, without the findings (R28): a finding's
 * outcome is written after its run settles, by a person or a later merge, so
 * its rates move with no run changing and are no drift. They are R2's to
 * report, never this snapshot's to compare.
 */
function settledFigures(runs: readonly RunRecords[]): Omit<ReturnType<typeof deriveOutcomes>, 'findings'> {
  const { findings: _findings, ...figures } = deriveOutcomes(runs);
  return figures;
}

/**
 * Groups of figures added to R2's derivation after snapshots were taken
 * (R116's station flow, R11's rolled-yield stations). Every snapshot taken since holds at least one key
 * under each, so a prior snapshot that holds none was taken before the group
 * existed: the group is recorded that night and compared from the next, never
 * read as drift the night it first appears, while every other figure is
 * compared as always (D-R116-05).
 */
export const ADDED_FIGURE_GROUPS: readonly string[] = ['flow', 'throughput.rolledYieldStations'];

/** Every figure that differs between the prior snapshot and tonight's, by its dotted path, both values as JSON or `absent`. */
export function rateDrifts(prior: Readonly<Record<string, string>>, figures: Readonly<Record<string, string>>): Array<{ rate: string; snapshot: string; observed: string }> {
  const under = (group: string, rate: string): boolean => rate === group || rate.startsWith(`${group}.`);
  const unheld = ADDED_FIGURE_GROUPS.filter((group) => !Object.keys(prior).some((rate) => under(group, rate)));
  const drifts: Array<{ rate: string; snapshot: string; observed: string }> = [];
  for (const rate of new Set([...Object.keys(prior), ...Object.keys(figures)])) {
    if (unheld.some((group) => under(group, rate))) continue;
    const snapshot = prior[rate] ?? 'absent';
    const observed = figures[rate] ?? 'absent';
    if (snapshot !== observed) drifts.push({ rate, snapshot, observed });
  }
  return drifts;
}

/** Every leaf of a JSON value, by its dotted path, as JSON: two snapshots compare figure by figure. */
export function flattenFigures(value: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (value !== null && typeof value === 'object') {
    const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) out[prefix] = JSON.stringify(value);
    for (const [key, child] of entries) flattenFigures(child, prefix === '' ? key : `${prefix}.${key}`, out);
    return out;
  }
  out[prefix] = value === undefined ? 'undefined' : JSON.stringify(value);
  return out;
}

/** Every ref a run's state names, each with the path it is stored under. */
function refsOf(state: RunState): VaultRef[] {
  const refs: VaultRef[] = [state.admission, ...Object.values(state.results), ...state.evidenceRefs, ...state.violations, ...state.usage];
  for (const draft of Object.values(state.drafts)) {
    for (const attempt of draft.attempts) {
      if (attempt.draft !== null) refs.push(attempt.draft);
      if (attempt.critic !== null && attempt.critic !== 'not-seated') refs.push(attempt.critic);
      if (attempt.baseRun !== null) refs.push(attempt.baseRun);
    }
    if (draft.locked !== null) refs.push(draft.locked);
  }
  return refs;
}

function pathOf(ref: VaultRef): string {
  return ref.kind === 'admission' ? `runs/${ref.runId}/admission.json` : `runs/${ref.runId}/objects/${ref.kind}/${ref.hash}.json`;
}

/** A refused-delivery count is rewritten while its hour is open: one for the hour the last night started in, or later, may still move. */
function stillOpen(path: string, priorStartedAt: string): boolean {
  const hour = /^intake\/counts\/([^/]+)\//u.exec(path)?.[1];
  return hour !== undefined && hour >= priorStartedAt.slice(0, 13);
}

type Drift = Extract<NightlyFinding, { kind: 'record-drift' }>;

function drift(runId: RunId | null, record: string, problem: RecordDriftProblem, expected: string, observed: string): Drift {
  return { kind: 'record-drift', runId, record, problem, expected, observed };
}

/** The refusals as the record's tuple, or null where there are none. */
function refusedWith(refusals: readonly NightlyRefusal[]): NightlyRecord['outcome'] {
  const [first, ...rest] = refusals;
  return first === undefined ? { kind: 'completed' } : { kind: 'refused', refusals: [first, ...rest] };
}

export class NightlyJobs {
  readonly #options: NightlyOptions;
  readonly #now: () => number;

  constructor(options: NightlyOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  /** Runs the schedule's job for `date` and writes its record; returns the record and its hash. */
  async run(policy: Policy, schedule: TriggerSchedule & { readonly template: JobTemplateId }, date: string, intake: Intake): Promise<{ record: NightlyRecord; sha256: string }> {
    const startedAt = new Date(this.#now()).toISOString();
    let part: Part;
    try {
      const { template } = schedule;
      if (template === 'nightly-integrity') part = await this.#integrity(schedule, date);
      else if (template === 'nightly-security') part = await this.#security(policy, schedule, date, intake);
      else if (template === 'observe-history') {
        const walked = await walkHistory(this.#options.vault, this.#options.target, policy, this.#now);
        part = { findings: [], refusals: walked.refusals, integrity: null, security: null, observation: walked.observation };
      }
      else if (template === 'learn-proposals') {
        // The loop reads the store and proposes; it seats no model, provisions no sandbox, and writes no policy (R11, I4).
        const learned = await learnProposals(this.#options.vault, policy, Date.parse(startedAt));
        part = { findings: [], refusals: learned.refusals, integrity: null, security: null, ...(learned.learning === null ? {} : { learning: learned.learning }) };
      }
      else if (isReviewJobTemplate(template)) {
        const { vault, sandbox, workspaces, limits, target } = this.#options;
        const reviewed = await reviewJob(template, {
          vault, sandbox, root: workspaces.root, user: workspaces.user, limits, target, seat: this.#options.seat ?? null, now: this.#now,
        }, policy, schedule, date, intake);
        part = { findings: [], refusals: reviewed.refusals, integrity: null, security: null, review: reviewed.review };
      } else throw new Error(`no job is named ${String(template)}`);
    } catch (error) {
      // A failure no part caught still writes the record, refused, so the firing is never left without one (codex-5).
      part = { findings: [], refusals: [{ part: 'job', cause: 'job-failed', detail: describe(error) }], integrity: null, security: null };
    }
    const record: NightlyRecord = {
      schedule: schedule.id, template: schedule.template, date, startedAt, endedAt: new Date(this.#now()).toISOString(),
      outcome: refusedWith(part.refusals), findings: part.findings,
      integrity: part.integrity, security: part.security, review: part.review ?? null, observation: part.observation ?? null, learning: part.learning ?? null, collectedBy: 'runtime',
    };
    const sha256 = await this.#options.vault.recordNightly(record);
    if (part.append !== undefined && part.append !== null) {
      try {
        await part.append.anchor.append({ schedule: schedule.id, date, record: sha256, previous: part.append.previous, at: new Date(this.#now()).toISOString(), collectedBy: 'runtime' });
      } catch {
        // Caught: the record stands and its firing is written. The record cannot say what became of its own entry, so the
        // next night names this date `anchor-behind` (A-R49-02).
      }
    }
    return { record, sha256 };
  }

  /** A delivery's signal, recorded in place of a candidate (R8a, D-R8a-11); the observation's hash is returned. */
  signal(kind: 'post-merge' | 'ci-failure' | 'deploy-status', fields: Readonly<Record<string, string>>, signedAt: number): Promise<string> {
    return recordSignal(this.#options.vault, this.#now, kind, fields, signedAt);
  }

  async #integrity(schedule: TriggerSchedule, date: string): Promise<Part> {
    const { vault } = this.#options;
    const findings: NightlyFinding[] = [];
    const refusals: NightlyRefusal[] = [];

    // The anchor first, before anything is compared: where the host names one, what the last night was is its word, never the store's (A-R49-02).
    const anchor = this.#options.anchor ?? null;
    let reading: IntegrityAnchorReading = 'not-named';
    let entry: HistoryAnchorEntry | null = null;
    if (anchor !== null) {
      try {
        entry = await anchor.latest(schedule.id);
        reading = entry === null ? 'no-entry' : { date: entry.date, record: entry.record };
      } catch (error) {
        reading = 'unreadable';
        refusals.push({ part: 'anchor', cause: 'anchor-unreadable', detail: `the history anchor could not be read, so nothing is compared against a baseline and nothing is appended: ${describe(error)}` });
      }
    }

    let held: NightlyEntry[] | null = null;
    try {
      held = [...(await vault.readNightly())].filter((e) => e.record.schedule === schedule.id && e.record.integrity !== null);
    } catch (error) {
      refusals.push({ part: 'store', cause: 'store-unreadable', detail: `the nightly records could not be read: ${describe(error)}` });
    }
    // Each earlier firing names the record its job wrote. A baseline no firing names was not written by this job (codex-4, gemini-2).
    const named = new Map<string, string>();
    for (const decided of await vault.readTriggerDecisions()) {
      const { source, key, outcome } = decided.decision;
      if (source === `schedule:${schedule.id}` && outcome.kind === 'job') named.set(key, outcome.nightly);
    }

    let prior: NightlyEntry | undefined;
    if (entry !== null) {
      // The entry's record is the baseline and no other: held under its name, as this schedule's integrity record for its date.
      const anchored = entry;
      prior = held?.find((e) => e.sha256 === anchored.record && e.record.date === anchored.date);
      if (held !== null && prior === undefined) {
        findings.push(drift(null, `nightly/${anchored.record}.json`, 'missing', anchored.record, `missing (named by the history anchor for ${anchored.date})`));
        refusals.push({ part: 'anchor', cause: 'anchor-mismatch', detail: `the history anchor names ${anchored.record} as the record for ${anchored.date}, and the store does not hold it as that night's, so nothing is compared` });
      }
      // R13a's check stays, as a finding: it no longer decides the baseline where the anchor does.
      if (prior !== undefined && named.get(anchored.date) !== anchored.record) {
        findings.push(drift(null, `nightly/${anchored.record}.json`, 'changed-since-snapshot', named.get(anchored.date) ?? 'unnamed', anchored.record));
      }
      // A record the anchor never took is no baseline. The comparison is still made, against the anchored one.
      const ahead = [...new Set((held ?? []).filter((e) => e.record.date > anchored.date && e.record.date < date).map((e) => e.record.date))];
      for (const day of ahead) {
        refusals.push({ part: 'anchor', cause: 'anchor-behind', detail: `the store holds an integrity record for ${day}, after the history anchor's last entry for ${anchored.date}, which the anchor never took, so it is no baseline` });
      }
    } else {
      let earlier = held?.filter((e) => e.record.date < date) ?? [];
      if (reading === 'no-entry') {
        // A record written under an anchor that holds none of the schedule's entries was never taken by it: the anchor's
        // word is that no such night is known. One written before any anchor rests on the store, as it did (A-R49-04).
        const untaken = earlier.filter((e) => e.record.integrity?.anchor !== 'not-named');
        for (const day of new Set(untaken.map((e) => e.record.date))) {
          refusals.push({ part: 'anchor', cause: 'anchor-behind', detail: `the store holds an integrity record for ${day} written under a history anchor, and the anchor holds no entry, so it is no baseline` });
        }
        earlier = earlier.filter((e) => !untaken.includes(e));
      }
      prior = earlier.at(-1);
      if (prior !== undefined && named.get(prior.record.date) !== prior.sha256) {
        findings.push(drift(null, `nightly/${prior.sha256}.json`, 'changed-since-snapshot', named.get(prior.record.date) ?? 'unnamed', prior.sha256));
        refusals.push({ part: 'store', cause: 'baseline-unrecorded', detail: `the record for ${prior.record.date} is not the one that night's firing names, so nothing is compared against it` });
        prior = undefined;
      }
      // An anchor that could not be read leaves no baseline to trust: nothing is compared.
      if (reading === 'unreadable') prior = undefined;
    }

    // Re-hash: the store names every object, and each content-addressed one is checked against its name.
    const hashes: Record<string, string> = {};
    let objects = 0;
    let storeRead = true;
    try {
      for await (const object of vault.listObjects()) {
        objects += 1;
        const observed = sha256(object.bytes);
        hashes[object.path] = observed;
        if (object.named === 'content') {
          const expected = /([0-9a-f]{64})\.json$/u.exec(object.path)?.[1] ?? '';
          if (observed !== expected) findings.push(drift(object.runId, object.path, 'hash-mismatch', expected, observed));
        }
      }
    } catch (error) {
      storeRead = false;
      refusals.push({ part: 'store', cause: 'store-unreadable', detail: describe(error) });
    }

    // The store holds the anchored record under its name only where the bytes under that name hash to it: a file
    // kept under the name and given other bytes is not that record, and its snapshot is no baseline (A-R49-02).
    if (entry !== null && prior !== undefined && hashes[`nightly/${prior.sha256}.json`] !== prior.sha256) {
      if (storeRead) {
        findings.push(drift(null, `nightly/${prior.sha256}.json`, 'missing', prior.sha256, `missing (named by the history anchor for ${entry.date}; the file under that name holds other bytes)`));
        refusals.push({ part: 'anchor', cause: 'anchor-mismatch', detail: `the history anchor names ${prior.sha256} as the record for ${entry.date}, and the file the store holds under that name is not it, so nothing is compared` });
      }
      prior = undefined;
    }

    // Every record a firing names is still held.
    if (storeRead) {
      for (const [day, hash] of named) {
        if (hashes[`nightly/${hash}.json`] === undefined) findings.push(drift(null, `nightly/${hash}.json`, 'missing', hash, `missing (named by the firing of ${day})`));
      }
    }

    // Against the last night: a record that changed or went missing since it was hashed.
    const priorCoverage = prior?.record.integrity ?? null;
    if (storeRead && prior !== undefined && priorCoverage !== null) {
      for (const [path, expected] of Object.entries(priorCoverage.hashes)) {
        if (stillOpen(path, prior.record.startedAt)) continue;
        const observed = hashes[path];
        const runId = /^runs\/([^/]+)\//u.exec(path)?.[1] as RunId | undefined;
        if (observed === undefined) findings.push(drift(runId ?? null, path, 'missing', expected, 'missing'));
        else if (observed !== expected) findings.push(drift(runId ?? null, path, 'changed-since-snapshot', expected, observed));
      }
    }

    // Refs, locks, and rates, run by run.
    const records = new Map<RunId, RunRecords>();
    let ratesRead = true;
    for (const runId of await vault.listRuns()) {
      let state: RunState | null = null;
      try {
        state = await vault.readRunState(runId);
      } catch (error) {
        if (!isNoRunState(error)) {
          refusals.push({ part: 'store', cause: 'store-unreadable', detail: `run ${runId}: ${describe(error)}` });
          continue;
        }
      }
      if (storeRead && state !== null) {
        for (const ref of refsOf(state)) {
          const path = pathOf(ref);
          const observed = hashes[path] ?? (ref.kind === 'base-run' ? hashes[`runs/${runId}/base-run.json`] : undefined);
          if (observed === undefined) findings.push(drift(runId, path, 'missing', ref.hash, 'missing'));
          else if (observed !== ref.hash) findings.push(drift(runId, path, 'hash-mismatch', ref.hash, observed));
        }
      }
      let run: RunRecords;
      try {
        run = await readRunRecords(vault, runId);
      } catch (error) {
        ratesRead = false;
        refusals.push({ part: 'rates', cause: 'rates-unreadable', detail: `run ${runId}: ${describe(error)}` });
        continue;
      }
      records.set(runId, run);
      // A lock governs only while its run can still move; a settled run's artifacts may be edited for the next (D-R13a-05).
      if (SETTLED.has(run.ending)) continue;
      try {
        if ((await vault.readLocks(runId)) === null) continue;
        const verdict = await vault.verifyLocks(runId);
        if (!verdict.ok) for (const t of verdict.tampered) findings.push(drift(runId, `runs/${runId}/locks: ${t.path}`, 'lock-unverified', t.expected, t.actual));
      } catch (error) {
        refusals.push({ part: 'locks', cause: 'locks-unreadable', detail: `run ${runId}: ${describe(error)}` });
      }
    }

    // Rates: the last snapshot's runs, derived again from the records as they now stand (D-A-NR-03).
    let rates: RateSnapshot | null = null;
    if (ratesRead) {
      const priorRates = priorCoverage?.rates ?? null;
      if (priorRates !== null) {
        const again: RunRecords[] = [];
        for (const runId of priorRates.runs) {
          const run = records.get(runId);
          if (run === undefined) findings.push({ kind: 'rate-drift', rate: `runs.${runId}`, snapshot: '"settled"', observed: 'absent' });
          else {
            if (!settledForRates(run)) findings.push({ kind: 'rate-drift', rate: `runs.${runId}`, snapshot: '"settled"', observed: JSON.stringify(run.ending) });
            again.push(run);
          }
        }
        const figures = flattenFigures(settledFigures(again));
        for (const drift of rateDrifts(priorRates.figures, figures)) findings.push({ kind: 'rate-drift', ...drift });
      }
      const settled = [...records.values()].filter(settledForRates);
      rates = { runs: settled.map((r) => r.runId).sort(), figures: flattenFigures(settledFigures(settled)) };
    }

    // Drift that names a run is also in that run's P14 record (A-R13a-04).
    for (const finding of findings) {
      if (finding.kind !== 'record-drift' || finding.runId === null) continue;
      await vault.recordDecision({
        runId: finding.runId, taskId: null, station: null, decidedAt: new Date(this.#now()).toISOString(), occurrence: randomUUID(),
        decision: { cause: 'record-drift', decidedBy: 'nightly', record: finding.record, problem: finding.problem, expected: finding.expected, observed: finding.observed },
        collectedBy: 'runtime',
      });
    }

    const integrity: IntegrityCoverage = {
      objects, hashes, comparedWith: prior === undefined ? 'none' : { record: prior.sha256 }, rates, anchor: reading,
    };
    // Tonight's record is appended once written, naming as its previous the record the anchor named when it was read.
    // An anchor that could not be read takes nothing: an entry added to a log that could not be read may fork it.
    // Nor is a night that could not read the store: what its snapshot leaves out, the next night would not miss (A-R49-04).
    const whole = !refusals.some((r) => r.cause === 'store-unreadable');
    const append = anchor === null || reading === 'unreadable' || !whole ? null : { anchor, previous: entry?.record ?? null };
    return { findings, refusals, integrity, security: null, append };
  }

  async #security(policy: Policy, schedule: TriggerSchedule, date: string, intake: Intake): Promise<Part> {
    const { target } = this.#options;
    const findings: NightlyFinding[] = [];
    const refusals: NightlyRefusal[] = [];
    const nightly = policy.triggers.nightly;
    const egress: Array<SecurityCoverage['egress'][number]> = [];
    const coverage = (commit: { branch: string; commit: string } | null, ran: SecurityCoverage['ran'], audited: SecurityCoverage['audited']): SecurityCoverage => ({ target: commit, ran, audited, egress });
    if (nightly === undefined) {
      refusals.push({ part: 'policy', cause: 'no-policy', detail: 'the policy names no nightly block, so no scanner or advisory host is granted' });
      return { findings, refusals, integrity: null, security: coverage(null, [], null) };
    }
    if (target === null) {
      refusals.push({ part: 'target', cause: 'no-target', detail: 'this host names no default branch to scan' });
      return { findings, refusals, integrity: null, security: coverage(null, [], null) };
    }
    const dir = join(this.#options.workspaces.root, 'nightly', `${schedule.id}-${date}-${randomUUID()}`);
    const tree = join(dir, 'tree');
    const ran: Array<SecurityCoverage['ran'][number]> = [];
    let commit: string;
    let files: readonly string[];
    try {
      commit = await resolveCommit(target.checkout, `refs/heads/${target.branch}`);
      await mkdir(tree, { recursive: true });
      files = (await materialize(target.checkout, commit, tree)).files;
    } catch (error) {
      await rm(dir, { recursive: true, force: true });
      refusals.push({ part: 'target', cause: 'target-unreadable', detail: describe(error) });
      return { findings, refusals, integrity: null, security: coverage(null, [], null) };
    }
    const where = { branch: target.branch, commit };
    let audited: SecurityCoverage['audited'] = null;
    try {
      for (const [index, selected] of nightly.scanners.entries()) {
        const outcome = await this.#scan(tree, join(dir, `scan-${String(index)}`), selected);
        if (outcome.egress !== null) egress.push({ part: selected.kind, log: outcome.egress });
        if (!outcome.ok) {
          refusals.push({ part: selected.kind, cause: 'scan-failed', detail: outcome.reason });
          continue;
        }
        ran.push(selected.kind);
        for (const f of outcome.findings) {
          findings.push(await this.#finding(intake, policy, schedule, date, selected.kind, f.rule, f.location.path, f.location.line, f.fingerprint));
        }
      }
      const audit = await this.#audit(tree, files, join(dir, 'audit'), nightly.advisoryHost);
      if (audit.egress !== null) egress.push({ part: 'dependency-audit', log: audit.egress });
      if (!audit.ok) refusals.push({ part: 'dependency-audit', cause: audit.cause, detail: audit.detail });
      else {
        ran.push('dependency-audit');
        audited = { lockfile: audit.auditor.lockfile, stack: audit.auditor.stack };
        for (const f of audit.findings) {
          findings.push(await this.#finding(intake, policy, schedule, date, 'dependency-audit', f.rule, audit.auditor.lockfile, f.line, f.fingerprint));
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    return { findings, refusals, integrity: null, security: coverage(where, ran, audited) };
  }

  /** One R17 scanner over the tree, as `verify` runs it: a copy, `deny-all`, the pinned image, the tree the only data mount. */
  async #scan(
    tree: string, scratch: string, selected: NightlyScanner,
  ): Promise<({ ok: true; findings: readonly Finding[] } | { ok: false; reason: string }) & { egress: EgressLog | null }> {
    const scanner = scannerFor(selected.kind, this.#options.scanners);
    // A policy reaches here without passing a file's load, so rules that hold none are refused here too, before any sandbox (I5, R47).
    const empty = selected.config === null ? null : scanner.rulesProblem(selected.config);
    if (empty !== null) return { ok: false, reason: `its rules ${empty}; a scan that runs no rule would record nothing found`, egress: null };
    const check: SecurityCheckSpec = { id: `nightly-${selected.kind}`, kind: selected.kind, required: true, timeoutMs: NIGHTLY_STEP_TIMEOUT_MS, image: scanner.image, config: selected.config };
    const scanned = await scanTree({
      sandbox: this.#options.sandbox, tree, scratch: { dir: scratch, tree: join(scratch, 'tree'), config: join(scratch, 'config') },
      // Nightly installs nothing into the tree it scans, so nothing in it is the install's and all of it is scanned.
      check, scanner, limits: this.#options.limits, user: this.#options.workspaces.user, installed: [],
    });
    if (!scanned.ok) return { ok: false, reason: scanned.reason, egress: scanned.at === 'exec' ? scanned.egress : null };
    if (scanned.result.findings === null) return { ok: false, reason: `the scanner exited ${String(scanned.result.exitCode)} without a whole report`, egress: scanned.egress };
    return { ok: true, findings: scanned.result.findings, egress: scanned.egress };
  }

  /** The lockfile's audit in its own sandbox: the manifest and lockfile alone, read-only, egress to the advisory host alone (D-R13a-06). */
  async #audit(
    tree: string, files: readonly string[], scratch: string, advisoryHost: string,
  ): Promise<({ ok: true; auditor: DependencyAuditor; findings: readonly AuditFinding[] } | { ok: false; cause: NightlyRefusal['cause']; detail: string }) & { egress: EgressLog | null }> {
    const root = new Set(files.filter((f) => !f.includes('/')));
    const auditors = this.#options.auditors ?? AUDITORS;
    const lockfiles = [...auditors.map((a) => a.lockfile), ...UNSUPPORTED_LOCKFILES].filter((name) => root.has(name));
    // Lockfiles of two stacks: auditing whichever is listed first would leave the other unaudited (gemini-3).
    if (lockfiles.length > 1) return { ok: false, cause: 'unsupported-stack', detail: `the default branch holds ${lockfiles.join(' and ')}; which stack it uses is not decided`, egress: null };
    const auditor = auditors.find((a) => root.has(a.lockfile));
    if (auditor === undefined) {
      const other = UNSUPPORTED_LOCKFILES.find((name) => root.has(name));
      return other === undefined
        ? { ok: false, cause: 'no-lockfile', detail: 'the default branch holds no lockfile at its root', egress: null }
        : { ok: false, cause: 'unsupported-stack', detail: `${other} is a lockfile no audit covers`, egress: null };
    }
    // The grant is the policy's and the host is the auditor's: where they differ the audit could reach nothing it asks, and is not run (A-R47-01).
    if (advisoryHost !== auditor.advisoryHost) {
      return { ok: false, cause: 'advisory-unreachable', detail: `the policy grants ${advisoryHost}, and the ${auditor.stack} audit reads ${auditor.advisoryHost}; no sandbox was provisioned`, egress: null };
    }
    await mkdir(scratch, { recursive: true });
    // A settings file reaches the audit as it reaches the install of the same lockfile: the keys its installer keeps.
    // pnpm reads which advisories to leave out of its report from that file (run in the pinned image; external review of R84, gemini-2).
    const settings = INSTALLERS.find((installer) => installer.lockfile === auditor.lockfile && installer.kept !== null);
    for (const name of auditor.files) {
      if (!root.has(name)) continue;
      const bytes = await readFile(join(tree, name));
      const copy = settings !== undefined && settings.kept?.file === name ? installInput(settings, name, bytes) : ({ ok: true, bytes } as const);
      if (!copy.ok) return { ok: false, cause: 'audit-failed', detail: `no sandbox was provisioned: ${copy.reason}`, egress: null };
      await writeFile(join(scratch, name), copy.bytes);
    }
    const lockfileText = await readFile(join(scratch, auditor.lockfile), 'utf8');
    const spec: SandboxSpec = {
      image: auditor.image,
      mounts: { workspace: { source: scratch, target: '/workspace', mode: 'ro' }, others: [] },
      egress: { mode: 'allowlist', allow: [advisoryHost] },
      limits: this.#options.limits === null ? { cpus: 0, memoryMb: 0, pids: 0, wallClockMs: NIGHTLY_STEP_TIMEOUT_MS } : { ...this.#options.limits, wallClockMs: NIGHTLY_STEP_TIMEOUT_MS },
      user: { ...this.#options.workspaces.user },
    };
    let handle: SandboxHandle;
    try {
      handle = await this.#options.sandbox.provision(spec);
    } catch (error) {
      return { ok: false, cause: 'audit-failed', detail: `its sandbox could not be provisioned: ${describe(error)}`, egress: null };
    }
    let outcome: { ok: true; auditor: DependencyAuditor; findings: readonly AuditFinding[] } | { ok: false; cause: NightlyRefusal['cause']; detail: string };
    let egress: EgressLog;
    try {
      // No audit fetches its tool here (R87). pnpm asks once, as npm is told to: a refused host is then one refused connection, not a retry policy.
      const exec = await this.#options.sandbox.exec(handle, [...auditor.invocation], { env: { HOME: '/tmp', PNPM_CONFIG_FETCH_RETRIES: '0' } });
      const parsed = auditor.parse(exec.stdout, exec.exitCode, lockfileText, exec.stderr);
      if (parsed.ok) outcome = { ok: true, auditor, findings: parsed.findings };
      else {
        outcome = parsed.unreachable
          ? { ok: false, cause: 'advisory-unreachable', detail: `the audit could not reach ${advisoryHost} (exit ${String(exec.exitCode)})` }
          : { ok: false, cause: 'audit-failed', detail: `the audit exited ${String(exec.exitCode)} without a whole report` };
      }
    } catch (error) {
      outcome = { ok: false, cause: 'audit-failed', detail: describe(error) };
    } finally {
      // Read after the audit whatever it did, so the record holds what the proxy decided (D-P14-04).
      ({ egress } = await this.#options.sandbox.destroy(handle));
    }
    // A report counts only where the proxy saw the advisory host reached; a grant is permission, not contact (codex-2).
    const reached = egress.kind === 'proxied' && egress.connections.some((c) => c.verdict !== 'refused' && c.host === advisoryHost);
    if (outcome.ok && !reached) {
      return { ok: false, cause: 'advisory-unreachable', detail: `the audit's proxy recorded no connection to ${advisoryHost}`, egress };
    }
    return { ...outcome, egress };
  }

  /** A finding, with the candidate it became or why it became none (D-R13a-07). */
  async #finding(
    intake: Intake, policy: Policy, schedule: TriggerSchedule, date: string,
    scanner: SecurityCoverage['ran'][number], rule: string, path: string, line: number | null, fingerprint: string,
  ): Promise<NightlyFinding> {
    // Checked before any record holds them: an unlocated finding is checked with a stand-in line, which is not kept.
    const checked = checkFields('nightly-finding', { scanner, rule, path, line: String(line ?? 1) });
    if (!checked.ok) return { kind: 'security-unrecordable', scanner, defects: checked.defects };
    if (!FINGERPRINT.test(fingerprint)) return { kind: 'security-unrecordable', scanner, defects: [{ field: 'fingerprint', problem: 'out-of-class' }] };
    const candidate = line === null
      ? { none: 'unlocated' as const }
      : await intake.recordFinding(policy, schedule, `${date}:${scanner}:${fingerprint}`, { scanner, rule, path, line: String(line) });
    return { kind: 'security', scanner, rule, path, line, fingerprint, candidate };
  }
}

interface Part {
  readonly findings: NightlyFinding[];
  readonly refusals: NightlyRefusal[];
  readonly integrity: IntegrityCoverage | null;
  readonly security: SecurityCoverage | null;
  readonly review?: NightlyReview;
  readonly observation?: ObservationCoverage;
  readonly learning?: LearningCoverage;
  /** The integrity job's: the anchor tonight's record is appended to, and the record its entry names as previous; null appends nothing. */
  readonly append?: { readonly anchor: HistoryAnchor; readonly previous: string | null } | null;
}
