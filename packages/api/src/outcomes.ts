/**
 * Outcome measurement across runs (R2, `docs/plan/R2-outcomes.md`). Every
 * figure is derived from Vault records — admission, run state, evidence,
 * P13's usage, P14's decisions, and the integration record — and never from
 * a model's account or from what a workspace holds now (I2). The same records
 * read twice give the same figures, so any of them can be recomputed from the
 * Vault alone (D-A-BR-05).
 *
 * Two kinds of number, never blended: safety (work the line called done that
 * was not) and throughput (how much it finishes without a human).
 */
import { approvalKey, gatedIterations, levelOf } from '@olympus-ai/core';
import type { AutonomyLevel, ModelIdentity, RunId, RunState, StationEntry, StationId, TaskId, TaskStatus, VaultRef } from '@olympus-ai/core';
import {
  findingKeyOf, isNoRunState, type AdmissionRecord, type CriticRecord, type EnforcementDecision, type EvidenceBundle, type IntegrationRecord, type ObservationRecord,
  type UsageRecord, type Vault,
} from '@olympus-ai/vault';
import { distribution, failureRate, successRate, type Distribution, type Proportion } from './bounds.js';
import { costTotals, readUsage, type UsageTotal } from './cost.js';
import { isPreviewDecision } from './decisions.js';
import { readIntegration } from './line.js';
import { findingGaps, outcomesByFinding, raisedFindings } from './findings.js';

/**
 * How a run ended, read from its records alone. `passed` crossed its last exit
 * with no merge recorded: a run with no integrator, which a human merges.
 * `unfinished` is every run with no terminal record yet.
 */
export type RunEnding = 'refused' | 'merged' | 'passed' | 'cancelled' | 'halted' | 'parked' | 'unfinished';

/**
 * One attempt: one evidence bundle, judged by the runtime's verdict, with
 * whether the agent's claim held. `unjudged` is a bundle the Vault holds and
 * run state does not reference: a verify wrote it and stopped before its
 * commit, so no verdict was ever committed for it (A-R41-01). It is counted
 * as an attempt and enters no rate a verdict decides.
 */
export interface AttemptRecord {
  readonly outcome: 'passed' | 'failed' | 'unjudged';
  readonly claimMismatch: boolean;
}

export interface TaskRecord {
  readonly taskId: TaskId;
  /** The station its calls were made at, from the usage records; null for a task that made none. */
  readonly station: StationId | null;
  readonly status: TaskStatus;
  /** Iterations a gate judged: a rebuild a conflict forced is not one (D-R4-03). */
  readonly iterations: number;
  readonly attempts: readonly AttemptRecord[];
  /** The model of the task's first call, from the usage record of its first start. */
  readonly firstModel: string | null;
  /** Every model the task's calls were resolved to; more than one is a task that escalated. */
  readonly models: readonly string[];
}

/** Everything R2 reads about one run, as the Vault holds it. */
export interface RunRecords {
  readonly runId: RunId;
  readonly ending: RunEnding;
  /** Null for a run refused at admission, which has no admission record. */
  readonly requestedLevel: AutonomyLevel | null;
  /**
   * The stack admission recorded (R18). Null where no record names one: a run
   * refused at admission, which has no admission record, or one admitted before
   * R18. Keyed `unrecorded`, never guessed.
   */
  readonly stack: string | null;
  /** Admission time; for a run refused at admission, the refusal's. Null where neither exists. */
  readonly startedAt: string | null;
  /** GitHub's merge time (A-R2-01); null unless merged. */
  readonly mergedAt: string | null;
  /** The merge commit GitHub made (A-I1b-01); null unless merged. A signal recorded before the merge was is joined to the run on it (codex-3). */
  readonly mergeCommit: string | null;
  readonly approvalsSpent: number;
  readonly tasks: readonly TaskRecord[];
  /** In the order the Vault recorded them, never by the time each carries (A-R41-01). */
  readonly decisions: readonly EnforcementDecision[];
  readonly usage: readonly UsageRecord[];
  /** Null for a run with no state. */
  readonly cost: UsageTotal | null;
  /**
   * The weakest independence grade among the run's review seats (D-A-DS-06),
   * `no-review` where none was seated, and `reduced` for a seat recorded
   * before grades, which said only that its family was shared.
   */
  readonly reviewGrade: string;
  /** One entry per critic result the run recorded: its grade, and whether it found anything (R19). */
  readonly critiques: ReadonlyArray<{ readonly grade: string; readonly found: boolean }>;
  /** Every observation stored under the run (R8a); empty for a run never merged or never observed. */
  readonly observations: readonly ObservationRecord[];
  /**
   * Whether any evidence bundle of the run records changed-line coverage, the
   * one input a code finding is addressed by (R28). False for every run until
   * M3 gives a coverage check's report a channel (D-P7-05).
   */
  readonly lineCoverage: boolean;
  /**
   * Every station the run entered, and when, as run state holds them
   * (A-R12-02). Empty for a run with no state, and for a state committed
   * before R12, which recorded none.
   */
  readonly stations: readonly StationEntry[];
  /**
   * When the station the run last entered ended, on the runtime's clock
   * (D-R116-02): the cancellation, the halt, the spent `integrate` grant of a
   * passed run, a parked run's last park (D-R116-03), or the close of a merged
   * run's observation window. Null for an unfinished run, and for a merged
   * one still observing or stopped before it entered `observe`.
   */
  readonly endedAt: string | null;
}

/** One refused finding or unreadable result as R2 counts it beside the rates (R28 triage). */
export interface FindingGapInput {
  readonly seat: string;
  readonly family: string;
  readonly kind: 'refused' | 'unreadable';
}

/**
 * What R2 is told about findings beyond the rated ones. `lineCoverage` is
 * whether any run in the store, in the window or not, recorded line coverage
 * in its accepted evidence: a later run outside the window can resolve a
 * finding raised inside it (R28 triage, codex-5). Absent, it is read from
 * the runs given.
 */
export interface FindingContext {
  readonly gaps?: readonly FindingGapInput[];
  readonly lineCoverage?: boolean;
}

/** One located finding as R2 counts it (R28): its seat, its family, and what became of it. */
export interface FindingInput {
  /** `review`, `security`, `critic`, or `nightly:<job>`. */
  readonly seat: string;
  readonly family: string;
  /** Whether only a covered change could resolve it, which needs line coverage in the evidence. */
  readonly code: boolean;
  readonly outcome: 'open' | 'addressed' | 'dismissed';
}

/**
 * What became of the findings one seat kind or one family raised (R28), over
 * findings raised, each with its sample and bound. `addressed` is `unmeasured`
 * where the group holds a finding only a covered change could resolve and no
 * run in the window recorded line coverage: a rate of nothing addressed there
 * would be a measurement no input could have made (D-R28-01).
 */
export interface FindingRates {
  readonly raised: number;
  /** Findings the group returned that named nothing the runtime could locate or record: never in a rate (R28 triage). */
  readonly refused: number;
  /** Results the group returned that could not be read at all, whose findings are unknown in number (R28 triage). */
  readonly unreadable: number;
  readonly addressed: Proportion | { readonly kind: 'unmeasured'; readonly cause: 'no-line-coverage' };
  readonly dismissed: Proportion;
  readonly open: Proportion;
}

/** A window over admission time, inclusive at `from` and exclusive at `to`. */
export interface OutcomeWindow {
  readonly from?: string;
  readonly to?: string;
}

export type Keyed<T> = Readonly<Record<string, T>>;

/**
 * Where runs spend their time, per station (R116). Every figure is keyed by
 * station and derived from the station entries run state holds and the
 * approval requests and grants the decision record holds; no model reports a
 * time or a count, and nothing is read from a provider.
 */
export interface StationFlow {
  /**
   * Milliseconds from a run's entry to a station to its entry to the next, or
   * to the run's end (D-R116-02), one sample per finished run and station,
   * its visits summed. An unfinished run is in no sample.
   */
  readonly timeInStation: Keyed<Distribution>;
  /**
   * The part of that time the run stood at a refused exit for want of a human
   * approval: R2's approval waits, by the station the request was made at, a
   * request still open on a finished run running to its end. One sample for
   * every sample of time in station, zero where it waited for nothing.
   */
  readonly waitingInStation: Keyed<Distribution>;
  /** Unfinished runs, by the last station each entered; `unrecorded` where its state names none. */
  readonly inFlight: Keyed<number>;
  /** Finished runs whose state recorded no station entries (before R12): in no sample, never a zero. */
  readonly unrecorded: number;
  /** Finished runs whose last station has no end on record: a merged run still observing, or one stopped before `observe`. Its earlier stations are counted. */
  readonly unended: number;
  /**
   * Samples of one run at one station the records cannot measure, left out of
   * both distributions: a negative or unreadable time, a host clock that
   * stepped back; a wait whose request no visit holds; or waiting longer than
   * the time in station. Counted, never clamped and never read as zero.
   */
  readonly unmeasured: number;
}

export interface Outcomes {
  readonly window: OutcomeWindow;
  readonly population: Readonly<Record<RunEnding, number>> & { readonly total: number };
  readonly safety: {
    /** Attempts the agent ended whose verdict was not a pass, or whose claim differed from the evidence. */
    readonly caughtFalseDone: Proportion;
    readonly caughtFalseDoneByStation: Keyed<Proportion>;
    /** Keyed by the task's one model, or `escalated` where its calls ran on more than one. */
    readonly caughtFalseDoneByModel: Keyed<Proportion>;
    readonly caughtFalseDoneByLevel: Keyed<Proportion>;
    /** Keyed by the stack admission recorded, or `unrecorded` (R18). */
    readonly caughtFalseDoneByStack: Keyed<Proportion>;
    /** Keyed by the run's weakest review-seat grade, so what a cheaper, less independent seat costs is seen (D-A-DS-06). */
    readonly caughtFalseDoneByGrade: Keyed<Proportion>;
    /**
     * Merged runs, each of which passed every gate, that then had a rollback
     * or a failed check on the merge commit, over merged runs whose window
     * closed (R8a). A run still observing is in no denominator.
     */
    readonly escapedFalseDone: Proportion;
    readonly observed: ObservedSafety;
    /** Attempts whose bundle no committed state references: counted here and per task, and in no rate above (A-R41-01). */
    readonly unjudgedAttempts: number;
    /**
     * By run id, the sandboxes with a proxy that were opened and never closed
     * in the record, so what their proxies decided is missing from it
     * (A-R41-01). A run with none has no entry.
     */
    readonly egressNeverClosed: Keyed<number>;
  };
  readonly throughput: {
    /** Merged runs that spent no approval, over admitted runs that finished. Per run: approvals are granted per station exit. */
    readonly autonomyRatio: Proportion;
    readonly autonomyRatioByLevel: Keyed<Proportion>;
    readonly autonomyRatioByStack: Keyed<Proportion>;
    /** Keyed by the run's weakest review-seat grade (D-A-DS-06). */
    readonly autonomyRatioByGrade: Keyed<Proportion>;
    /** Critic results that found anything, over critic results, keyed by the critic's grade against its drafter (R19). */
    readonly criticFindingsByGrade: Keyed<Proportion>;
    readonly firstPassYieldByStation: Keyed<Proportion>;
    /** Keyed by the model of each task's first call. */
    readonly firstPassYieldByModel: Keyed<Proportion>;
    readonly firstPassYieldByStack: Keyed<Proportion>;
    /**
     * The product of the first-pass yields at `rolledYieldStations` and no
     * other key; null when any of them has no sample (#37, R11).
     */
    readonly rolledYield: number | null;
    /** The stations `rolledYield` multiplied: `ROLLED_YIELD_STATIONS`, published beside it so the figure never reads as line-wide. */
    readonly rolledYieldStations: readonly StationId[];
    readonly iterationsToGreen: Distribution;
    readonly attemptsPerTask: Distribution;
    /** Runs whose `review` exit was refused for any reason but a pending approval, over runs that seated a reviewer. */
    readonly reviewExitRefused: Proportion;
    readonly decisionsByCause: Keyed<number>;
    readonly refusalsByReason: Keyed<number>;
    readonly parksByCause: Keyed<number>;
    /** Milliseconds from the first `approval-required` refusal of an exit to the grant that cleared it, keyed `station:level`. */
    readonly approvalWait: Keyed<Distribution>;
    /** Approval requests no grant has cleared yet, keyed `station:level`; counted, never folded into a wait. */
    readonly approvalsOpen: Keyed<number>;
    /** Milliseconds from admission to GitHub's merge time, merged runs only. */
    readonly cycleTime: Distribution;
    readonly costPerMergedChange: CostPerMerge;
    /**
     * Milliseconds from a change's merge to its rollback, for changes whose
     * window closed, each from two times of one source and never one figure
     * of two (D-A-OB-06, D-R8a-09). The baseline beside the line's own.
     */
    readonly timeToRestore: Beside<BySource>;
    /** The baseline's lead time from first commit to merge, committer-claimed; a change with one parent is counted as not measurable. */
    readonly baselineLeadTime: { readonly committerClaimed: Distribution; readonly notMeasurable: number };
  };
  /** Time in station, waiting in station, and runs in flight (R116): shown side by side, never reduced to one ratio. */
  readonly flow: StationFlow;
  /** Findings raised and what became of them, per seat kind and per reviewer family (R28). */
  readonly findings: { readonly bySeat: Keyed<FindingRates>; readonly byFamily: Keyed<FindingRates> };
  /** What every bound here assumes, said with the figures (D-A-OB-08). */
  readonly boundAssumption: string;
  /** What is not measured, said once so a reader never takes an absence for a zero. */
  readonly notMeasured: readonly string[];
}

/** One figure for the line's own changes and one for the baseline, beside each other, never one figure (D-A-BR-04). */
export interface Beside<T> {
  readonly line: T;
  readonly baseline: T;
}

/** Durations by where their times came from; no distribution holds two sources. */
export interface BySource {
  readonly providerReported: Distribution;
  readonly committerClaimed: Distribution;
}

/** How one merged run's observation stands: still watched, or closed with or without a failure. */
export type RunObservation = 'observing' | 'clean' | 'failed';

/**
 * A merged run's observation plan as the runtime judged it at window close
 * (R8b, D-A-OB-13): how many planned checks were seen working, seen
 * regressed, or never reported, and whether the rollback condition held. It
 * sits beside the rates and enters none of them.
 */
export interface PlanReading {
  readonly working: number;
  readonly regressed: number;
  readonly missing: number;
  readonly rollbackConditionMet: boolean;
}

/** What post-merge observation shows (R8a). Each rate is over changes whose window closed. */
export interface ObservedSafety {
  /** Merged runs whose window has not closed: counted here, in no denominator (D-A-OB-03). */
  readonly observing: number;
  /** A rollback or a failed check on the merge commit, over changes whose window closed. */
  readonly changeFailure: Beside<Proportion>;
  /** The line's change-failure rate keyed by each role whose calls built the change. */
  readonly changeFailureByRole: Keyed<Proportion>;
  /** Keyed by each build seat's identity: role, driver, and model (A-R9-01). */
  readonly changeFailureBySeat: Keyed<Proportion>;
  readonly rollbacks: Beside<number>;
  /** Reported on their own line and never counted as a rollback (D-A-OB-04). */
  readonly partialReversals: Beside<number>;
  readonly checkFailures: Beside<number>;
  /** Deploy signals that reported a failure or an error, counted apart: none makes a change failed or enters a rate (R30). */
  readonly deployFailures: Beside<number>;
  /** Failed checks beside the runs on a commit no closed change carries: still observing, or no change a walk opened. */
  readonly unattributed: number;
  readonly perRun: Keyed<RunObservation>;
  /** Each merged run whose plan was read, by run id; a run with no plan, or one still observing, has no entry. */
  readonly plans: Keyed<PlanReading>;
}

/** Observations kept beside the runs: the baseline's changes, and signals no run's commit carried. */
export interface BaselineRecords {
  readonly observations: readonly ObservationRecord[];
}

export type CostPerMerge =
  | { readonly kind: 'no-sample'; readonly spentUsd: number }
  | {
      readonly kind: 'cost';
      readonly usd: number;
      readonly spentUsd: number;
      readonly merges: number;
      /** `lower` when any call's cost is unknown — lost, or made with no relay — so the figure is at least this. */
      readonly bound: 'exact' | 'lower';
    };

/**
 * The stations rolled yield requires (#37, R11): those at which the runtime
 * judges an attempt. An attempt is an evidence bundle and only `verify`
 * writes one, for a build task, so this is `build` alone until a unit makes
 * another station judge one. `review` passes a task whatever was found
 * (D-P4-07), so its yield would be near one and mean nothing.
 */
export const ROLLED_YIELD_STATIONS: readonly StationId[] = Object.freeze(['build']);

export const NOT_MEASURED: readonly string[] = [
  'role per call: read from the station, review being the reviewer',
  "a failed check's name: known by its check run id alone, read from the provider by a person (D-A-OB-05)",
  'pull request open and review times: need a provider adapter, never the core (D-A-BR-04)',
  'a check that recovered: no trigger delivers a success (D-A-OB-07)',
  "equal exposure between the line and its baseline: a run's window opens at GitHub's merge time and a baseline change's when a walk first sees it, so a baseline change is watched up to one walk longer (codex-6)",
];

/** Said with every bound (D-A-OB-08, D-R2-11). */
export const BOUND_ASSUMPTION = 'Each bound is a one-sided 95% Clopper-Pearson bound, which assumes independent trials. Runs on one repository share a codebase and are not independent, so a bound here is narrower than the truth. No rate here admits or caps an autonomy level.';

const decode = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

/** The key a run's stack is kept under: the recorded stack, or `unrecorded` where no record names one (R18). */
export const UNRECORDED_STACK = 'unrecorded';

function stackKey(run: RunRecords): string {
  return run.stack ?? UNRECORDED_STACK;
}

/** The stack an admission record names, or null for one written before R18. Read from a record, so its type is not trusted. */
function recordedStack(admission: AdmissionRecord): string | null {
  const stack: unknown = (admission as Partial<AdmissionRecord>).stack;
  return typeof stack === 'string' && stack !== '' ? stack : null;
}

/** The model as one key: provider, family, and model, so two families never share a row (I6). */
export function modelKey(m: ModelIdentity): string {
  return `${m.provider}/${m.family}/${m.model}`;
}

/**
 * How many sandboxes with a proxy a run's decisions open and never close
 * (A-R41-01). The runtime records an opening before anything runs in such a
 * sandbox and a closing once every connection its proxy logged is written, so
 * an opening no closing names is a sandbox whose verdicts are not in the
 * record: its teardown was lost, or the process stopped first.
 */
export function egressNeverClosed(decisions: readonly EnforcementDecision[]): number {
  const closed = new Set(decisions.flatMap((d) => (d.decision.cause === 'egress-closed' ? [d.decision.sandbox] : [])));
  return decisions.filter((d) => d.decision.cause === 'egress-opened' && !closed.has(d.decision.sandbox)).length;
}

/** Reads one run's records. A run with no state is one refused at admission, admitted and stopped before its first state, or one with nothing yet. */
export async function readRunRecords(vault: Vault, runId: RunId): Promise<RunRecords> {
  const decisions: EnforcementDecision[] = [];
  // In the Vault's order, which is the order recorded: a host clock that stepped back does not reorder them (A-R41-01, #164).
  for (const ref of await vault.readDecisions(runId)) {
    const decision = decode(await vault.read(ref)) as EnforcementDecision;
    // A person's view of the run is no part of what the run did (R32, D-R32-06).
    if (!isPreviewDecision(decision.decision)) decisions.push(decision);
  }

  // Integration before state: a merge happens only after its grant is committed, so a state read
  // after a merge was seen holds that grant, and a merge is never paired with an older state.
  const integration: IntegrationRecord[] = await readIntegration(vault, runId);

  let state: RunState;
  try {
    state = await vault.readRunState(runId);
  } catch (error) {
    // Only absence is absence; a state that cannot be read is a fault, never a run with no evidence (I5).
    if (!isNoRunState(error)) throw error;
    const refusal = decisions.find((d) => d.decision.cause === 'admission-refused');
    // A run admitted and stopped before its first state has its admission record and nothing else: read from the
    // Vault, which finds it with no state to reference it (A-R41-01, #59).
    const admitted = await vault.readAdmission(runId);
    const record = admitted === null ? null : (decode(await vault.read(admitted)) as AdmissionRecord);
    return {
      runId,
      ending: refusal === undefined ? 'unfinished' : 'refused',
      requestedLevel: record?.run.requestedLevel ?? null,
      stack: record === null ? null : recordedStack(record),
      startedAt: refusal?.decidedAt ?? record?.run.createdAt ?? null,
      mergedAt: null,
      mergeCommit: null,
      lineCoverage: false,
      approvalsSpent: 0,
      tasks: [],
      decisions,
      usage: [],
      cost: null,
      reviewGrade: 'no-review',
      critiques: [],
      observations: [],
      stations: [],
      endedAt: null,
    };
  }

  const admission = decode(await vault.read(state.admission)) as AdmissionRecord;
  const merged = integration.find((r) => r.kind === 'merged');
  const usage = await readUsage(vault, state);

  // Every bundle the Vault holds for the run, referenced by run state or not (A-R41-01, #59). The ones state
  // references keep state's order, which is the order their verdicts were committed in; the Vault's order places
  // the ones it does not, so a store from before the Vault kept that order reads as it always did.
  // A bundle listed more often than state references it was written again and never committed: the first
  // listings are the committed ones (R41 review, gemini-2).
  const left = new Map<string, number>();
  for (const ref of state.evidenceRefs) left.set(ref.hash, (left.get(ref.hash) ?? 0) + 1);
  const held: Array<{ ref: VaultRef; committed: boolean }> = [];
  let next = 0;
  for (const ref of await vault.readEvidence(runId)) {
    const uncommitted = left.get(ref.hash) ?? 0;
    const inState = uncommitted > 0 ? state.evidenceRefs[next] : undefined;
    if (inState === undefined) {
      held.push({ ref, committed: false });
      continue;
    }
    left.set(ref.hash, uncommitted - 1);
    next += 1;
    held.push({ ref: inState, committed: true });
  }
  // A ref state holds twice, or one the listing did not return, is read where state has it: a missing record throws below (I5).
  for (const ref of state.evidenceRefs.slice(next)) held.push({ ref, committed: true });
  const stored: Array<{ bundle: EvidenceBundle; committed: boolean }> = [];
  for (const { ref, committed } of held) stored.push({ bundle: decode(await vault.read(ref)) as EvidenceBundle, committed });
  const bundles = stored.filter((s) => s.committed).map((s) => s.bundle);

  const tasks = Object.entries(state.tasks).map(([id, status]): TaskRecord => {
    const taskId = id as TaskId;
    const own = stored.filter((s) => s.bundle.taskId === taskId);
    const lastCommitted = [...own].reverse().find((s) => s.committed);
    // The line builds again only after a failed verdict, so every committed bundle before the last failed;
    // the last carries the task's status, the runtime's verdict and nothing else (I2). A bundle no commit
    // references has no committed verdict, and is given none here.
    const attempts = own.map((s): AttemptRecord => ({
      outcome: !s.committed ? 'unjudged' : s === lastCommitted && status === 'passed' ? 'passed' : 'failed',
      claimMismatch: s.bundle.claimEvidenceDiff.length > 0,
    }));
    const calls = usage.filter((r) => r.taskId === taskId);
    const first = calls.find((r) => r.attempt === 1) ?? calls[0];
    const spent = state.attempts[taskId];
    return {
      taskId,
      station: calls[0]?.station ?? null,
      status,
      iterations: spent === undefined ? 0 : gatedIterations(spent),
      attempts,
      firstModel: first === undefined ? null : modelKey(first.model),
      models: [...new Set(calls.map((r) => modelKey(r.model)))].sort(),
    };
  });

  const lastExit = approvalKey('integrate', levelOf(admission.run.requestedLevel, state.narrowed));
  const ending: RunEnding = merged !== undefined
    ? 'merged'
    : state.cancelled !== null
      ? 'cancelled'
      : state.halted !== null
        ? 'halted'
        : state.approvals.some((g) => g.key === lastExit && g.usedAt !== null)
          // The grant for the last exit is spent in the commit that ends a passed run, as `runStanding` reads it (D-P9-08).
          ? 'passed'
          : Object.values(state.tasks).includes('parked') || Object.values(state.drafts).some((d) => d.parked)
          ? 'parked'
          : 'unfinished';
  const observations = (await vault.readObservations(runId)).map((e) => e.record);

  return {
    runId,
    ending,
    requestedLevel: admission.run.requestedLevel,
    stack: recordedStack(admission),
    startedAt: admission.run.createdAt,
    mergedAt: merged?.kind === 'merged' ? merged.mergedAt : null,
    mergeCommit: merged?.kind === 'merged' ? merged.mergeCommit : null,
    // The drive merges before it spends the integrate grant (D-I1b-01), so on a merged run that grant
    // was consumed by the merge, spent in state or not yet.
    approvalsSpent: state.approvals.filter((g) => g.usedAt !== null || (merged !== undefined && g.key === lastExit)).length,
    tasks,
    decisions,
    usage,
    cost: costTotals(usage).run,
    reviewGrade: reviewGradeOf(state),
    critiques: await critiquesOf(vault, state),
    observations,
    // A bundle stored before R28 names no lines.
    // Only a passed task's last bundle is accepted evidence a resolution reads; a failed attempt's is not (R28 triage, codex-5).
    lineCoverage: tasks.some((t) => t.status === 'passed' && (bundles.filter((b) => b.taskId === t.taskId).at(-1)?.tamper.changedLines ?? null) !== null),
    stations: state.stations,
    endedAt: endOf(ending, state, lastExit, decisions, usage, observations),
  };
}

/** The latest of some times, by the instant each names; null where none parses. */
function latestOf(times: readonly string[]): string | null {
  let latest: string | null = null;
  for (const t of times) if (Number.isFinite(Date.parse(t)) && (latest === null || Date.parse(t) > Date.parse(latest))) latest = t;
  return latest;
}

/**
 * When the station a finished run last entered ended, from the record that
 * ended it, on the runtime's clock alone (D-R116-02). GitHub's merge time is
 * a second clock and is never read here.
 */
function endOf(ending: RunEnding, state: RunState, lastExit: string, decisions: readonly EnforcementDecision[], usage: readonly UsageRecord[], observations: readonly ObservationRecord[]): string | null {
  switch (ending) {
    case 'cancelled':
      return state.cancelled?.at ?? null;
    case 'halted':
      return state.halted?.at ?? null;
    case 'passed':
      // The grant for the last exit is spent in the commit that ends a passed run (D-P9-08).
      return state.approvals.find((g) => g.key === lastExit && g.usedAt !== null)?.usedAt ?? null;
    case 'merged': {
      // A merged run is watched at `observe` until the history walk closes its window (R8a); one stopped between its
      // merge and that entry, or still watched, has no end on record. The close is read from the decision the walk
      // records with it, first in the order recorded; a host clock that stepped back cannot reorder that (R116 review,
      // codex-2). A close whose decision was never written is read from its observation, the earliest.
      if (state.stations.at(-1)?.station !== 'observe') return null;
      const decided = decisions.find((d) => d.decision.cause === 'observation-closed');
      if (decided !== undefined) return decided.decidedAt;
      return [...observations].filter((o) => o.signal.kind === 'window-closed').sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt))[0]?.recordedAt ?? null;
    }
    case 'parked': {
      // Each park at its first record in the last visit: a resume records a park again, and that is no new time
      // (D-P14-07, D-R116-03); a park from an earlier visit is not this one's. The parks are taken in the order recorded,
      // the last of them ending the visit (R116 review, codex-2, gemini-3). A call a task beside it made after that
      // park is still time the run spent there.
      const last = state.stations.at(-1);
      if (last === undefined) return null;
      const entered = Date.parse(last.enteredAt);
      const parks = new Map<string, string>();
      for (const d of decisions) {
        if (d.decision.cause !== 'station-refused' || d.decision.refusal.reason !== 'parked') continue;
        if (d.station !== last.station || !(Date.parse(d.decidedAt) >= entered)) continue;
        const key = JSON.stringify(d.taskId);
        if (!parks.has(key)) parks.set(key, d.decidedAt);
      }
      const parked = [...parks.values()].at(-1);
      if (parked === undefined) return null;
      const calls = usage.flatMap((u) => (u.station === last.station && u.timing !== 'not-recorded' && u.timing.endedAt !== null && Date.parse(u.timing.endedAt) > Date.parse(parked) ? [u.timing.endedAt] : []));
      return latestOf([parked, ...calls]);
    }
    case 'refused':
    case 'unfinished':
      return null;
  }
}

const GRADE_ORDER: readonly string[] = ['different-family', 'different-model', 'reduced', 'same-model'];

/** The weakest grade among the run's review seats. A seat recorded before grades reads `independent` as another family, and `reduced` as itself. */
function reviewGradeOf(state: RunState): string {
  let weakest: string | null = null;
  for (const seat of state.reviews) {
    const raw = seat.independence as string;
    const grade = raw === 'independent' ? 'different-family' : raw;
    if (weakest === null || GRADE_ORDER.indexOf(grade) > GRADE_ORDER.indexOf(weakest)) weakest = grade;
  }
  return weakest ?? 'no-review';
}

/** Every critic result the run recorded, by grade, from the attempts run state holds (R19). */
async function critiquesOf(vault: Vault, state: RunState): Promise<RunRecords['critiques']> {
  const critiques: Array<{ grade: string; found: boolean }> = [];
  for (const drafts of Object.values(state.drafts)) {
    for (const attempt of drafts.attempts) {
      if (attempt.critic === null || attempt.critic === 'not-seated') continue;
      const critic = decode(await vault.read(attempt.critic)) as CriticRecord;
      critiques.push({ grade: critic.grade, found: critic.findings.length > 0 });
    }
  }
  return critiques;
}

function inWindow(at: string | null, window: OutcomeWindow): boolean {
  if (window.from === undefined && window.to === undefined) return true;
  if (at === null) return false;
  const t = Date.parse(at);
  return (window.from === undefined || t >= Date.parse(window.from)) && (window.to === undefined || t < Date.parse(window.to));
}

/** Counts per key, turned into proportions once every count is in. */
class Tally {
  readonly #counts = new Map<string, { count: number; sample: number }>();

  add(key: string, hit: boolean): void {
    const c = this.#counts.get(key) ?? { count: 0, sample: 0 };
    this.#counts.set(key, { count: c.count + (hit ? 1 : 0), sample: c.sample + 1 });
  }

  rates(as: (count: number, sample: number) => Proportion): Keyed<Proportion> {
    return Object.fromEntries([...this.#counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, c]) => [k, as(c.count, c.sample)]));
  }
}

function bump(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

/** Every run the Vault names (A-R2-02), read whole. The store picks the runs, never a caller. */
export async function outcomes(vault: Vault, window: OutcomeWindow = {}): Promise<Outcomes> {
  const runs: RunRecords[] = [];
  const everyRun: RunRecords[] = [];
  for (const runId of await vault.listRuns()) {
    const run = await readRunRecords(vault, runId);
    everyRun.push(run);
    if (inWindow(run.startedAt, window)) runs.push(run);
  }
  const beside = (await vault.readObservations(null)).map((e) => e.record);
  // A run's findings are in the window when its run is; a nightly one when the day it covers is (R28).
  const inRuns = new Set(runs.map((r) => r.runId));
  const inScope = (f: { readonly runId: RunId | null; readonly date: string | null }): boolean =>
    f.runId !== null ? inRuns.has(f.runId) : f.date !== null && inWindow(`${f.date}T00:00:00.000Z`, window);
  const decided = await outcomesByFinding(vault);
  const findings = (await raisedFindings(vault))
    .filter(inScope)
    .map((f): FindingInput => ({ seat: f.seat, family: f.family, code: f.cites.kind === 'code', outcome: decided.get(findingKeyOf(f.ref))?.outcome.kind ?? 'open' }));
  const gaps = (await findingGaps(vault)).filter(inScope).map((g): FindingGapInput => ({ seat: g.seat, family: g.family, kind: g.kind }));
  return deriveOutcomes(runs, window, { observations: beside.filter((o) => inWindow(openedAt(o), window) || o.signal.kind !== 'window-closed') }, findings, { gaps, lineCoverage: everyRun.some((r) => r.lineCoverage) });
}

/**
 * The rates of one group of findings (R28). Resolved is a success, bounded
 * below; dismissed and open are failures to act, bounded above.
 */
function findingRates(items: readonly FindingInput[], gaps: readonly FindingGapInput[], lineCoverage: boolean): FindingRates {
  const n = items.length;
  const count = (o: FindingInput['outcome']): number => items.filter((f) => f.outcome === o).length;
  // A resolution on record is the input itself, so the rate is measured wherever one exists (R28 triage, codex-5).
  const measured = lineCoverage || count('addressed') > 0 || !items.some((f) => f.code);
  return {
    raised: n,
    refused: gaps.filter((g) => g.kind === 'refused').length,
    unreadable: gaps.filter((g) => g.kind === 'unreadable').length,
    addressed: measured ? successRate(count('addressed'), n) : { kind: 'unmeasured', cause: 'no-line-coverage' },
    dismissed: failureRate(count('dismissed'), n),
    open: failureRate(count('open'), n),
  };
}

function groupRates(items: readonly FindingInput[], gaps: readonly FindingGapInput[], key: (f: { readonly seat: string; readonly family: string }) => string, lineCoverage: boolean): Keyed<FindingRates> {
  const keys = [...new Set([...items.map(key), ...gaps.map(key)])].sort((a, b) => a.localeCompare(b));
  return Object.fromEntries(keys.map((k) => [k, findingRates(items.filter((f) => key(f) === k), gaps.filter((g) => key(g) === k), lineCoverage)]));
}

/** When a closed change's window opened, from its `window-closed` record; null for any other record. */
function openedAt(o: ObservationRecord): string | null {
  return o.signal.kind === 'window-closed' ? o.signal.opened.at : null;
}

/** A signal's identity, so the same signal recorded twice — a walk run again, a delivery sent twice — counts once. */
function signalKey(o: ObservationRecord): string {
  const s = o.signal;
  // A deployment reports more than once, and a commit is deployed more than once: each status is its own signal (R30).
  const own = s.kind === 'check-failure' ? s.checkRun : s.kind === 'deploy' ? [s.deployment, s.state, s.environment, s.at.at] : null;
  return JSON.stringify([o.change, s.kind, 'commit' in s ? s.commit : null, own]);
}

interface ChangeOutcome {
  readonly closed: boolean;
  readonly failed: boolean;
  readonly rollbacks: number;
  readonly partials: number;
  readonly checkFailures: number;
  readonly deployFailures: number;
  /** Merge to first counted rollback, from two times of one source; null without a counted rollback. */
  readonly restore: { readonly source: 'provider-reported' | 'committer-claimed'; readonly ms: number } | null;
}

/**
 * One change's outcome from its records (D-R8a-07): a signal counts only when
 * recorded before the change's window closed. `merged` is the change's
 * provider-reported landing time where one is known.
 */
function changeOutcome(records: readonly ObservationRecord[], merged: string | null): ChangeOutcome {
  const seen = new Set<string>();
  const unique = records.filter((o) => {
    const key = signalKey(o);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const closedAt = unique.find((o) => o.signal.kind === 'window-closed');
  const counted = closedAt === undefined ? [] : unique.filter((o) => o.signal.kind !== 'window-closed' && o.recordedAt <= closedAt.recordedAt);
  const rollbacks = counted.filter((o) => o.signal.kind === 'rollback');
  const checkFailures = counted.filter((o) => o.signal.kind === 'check-failure').length;
  let restore: ChangeOutcome['restore'] = null;
  const first = [...rollbacks].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))[0];
  if (first?.signal.kind === 'rollback' && closedAt?.signal.kind === 'window-closed') {
    restore = first.signal.at.source === 'provider-reported' && merged !== null
      ? { source: 'provider-reported', ms: Date.parse(first.signal.at.at) - Date.parse(merged) }
      : { source: 'committer-claimed', ms: Date.parse(first.signal.committedAt) - Date.parse(closedAt.signal.committedAt) };
  }
  return {
    closed: closedAt !== undefined,
    failed: rollbacks.length > 0 || checkFailures > 0,
    rollbacks: rollbacks.length,
    partials: counted.filter((o) => o.signal.kind === 'partial-reversal').length,
    checkFailures,
    // Counted, and in no rate: a deploy can fail for a reason that is not the change (R30).
    deployFailures: counted.filter((o) => o.signal.kind === 'deploy' && o.signal.state !== 'success').length,
    restore,
  };
}

function bySource(changes: readonly ChangeOutcome[]): BySource {
  const of = (source: 'provider-reported' | 'committer-claimed'): Distribution =>
    distribution(changes.flatMap((c) => (c.restore?.source === source ? [c.restore.ms] : [])));
  return { providerReported: of('provider-reported'), committerClaimed: of('committer-claimed') };
}

/** The roles and seat identities whose calls built a run's change, read from its usage records (A-R9-01). */
function builders(run: RunRecords): { roles: string[]; seats: string[] } {
  const built = run.usage.filter((u) => u.station === 'build');
  return {
    roles: [...new Set(built.map((u) => u.role.id))].sort(),
    seats: [...new Set(built.map((u) => `${u.role.id} ${u.driver ?? 'unrecorded'} ${modelKey(u.model)}`))].sort(),
  };
}

/** Observation's figures, the line's from its runs and the baseline's from the records beside them. */
function observedFigures(runs: readonly RunRecords[], baseline: BaselineRecords | null): {
  safety: ObservedSafety; escaped: Proportion; timeToRestore: Beside<BySource>; leadTime: Outcomes['throughput']['baselineLeadTime'];
} {
  const merged = runs.filter((r) => r.ending === 'merged');
  // A signal on a run's merge commit delivered before the run's merge was recorded is kept beside the runs; it is the
  // run's by commit identity all the same, so it joins the run's own records here and leaves the baseline (codex-3).
  const besideRecords = baseline?.observations ?? [];
  const runCommits = new Set(merged.flatMap((r) => (r.mergeCommit === null ? [] : [r.mergeCommit])));
  const outcomesOf = merged.map((r) => ({
    run: r,
    outcome: changeOutcome([...r.observations, ...besideRecords.filter((o) => o.change === r.mergeCommit)], r.mergedAt),
  }));
  const closed = outcomesOf.filter((o) => o.outcome.closed);
  const byRole = new Tally();
  const bySeat = new Tally();
  for (const { run, outcome } of closed) {
    const { roles, seats } = builders(run);
    for (const role of roles) byRole.add(role, outcome.failed);
    for (const seat of seats) bySeat.add(seat, outcome.failed);
  }
  const perRun: Record<string, RunObservation> = {};
  for (const { run, outcome } of outcomesOf) perRun[run.runId] = !outcome.closed ? 'observing' : outcome.failed ? 'failed' : 'clean';
  const plans: Record<string, PlanReading> = {};
  for (const run of merged) {
    const read = run.observations.filter((o) => o.signal.kind === 'plan-signal');
    if (read.length === 0) continue;
    const count = (status: 'working' | 'regressed' | 'missing'): number => read.filter((o) => o.signal.kind === 'plan-signal' && o.signal.status === status).length;
    plans[run.runId] = {
      working: count('working'), regressed: count('regressed'), missing: count('missing'),
      rollbackConditionMet: run.observations.some((o) => o.signal.kind === 'rollback-condition-met'),
    };
  }

  // The baseline: every change a walk closed beside the runs, joined with the signals beside the runs on its commit.
  const records = besideRecords.filter((o) => !runCommits.has(o.change));
  const byChange = new Map<string, ObservationRecord[]>();
  for (const o of records) byChange.set(o.change, [...(byChange.get(o.change) ?? []), o]);
  const pushedAt = new Map<string, string>();
  for (const o of records) if (o.signal.kind === 'pushed') pushedAt.set(o.signal.commit, o.signal.at.at);
  const baseChanges: ChangeOutcome[] = [];
  const lead: number[] = [];
  let notMeasurable = 0;
  let unattributed = 0;
  for (const [change, own] of byChange) {
    const closedAt = own.find((o) => o.signal.kind === 'window-closed');
    if (closedAt === undefined) {
      // A failed check on a commit no closed change carries: one still observing, or one no walk opened as a change.
      unattributed += own.filter((o) => o.signal.kind === 'check-failure').length;
      continue;
    }
    baseChanges.push(changeOutcome(own, pushedAt.get(change) ?? null));
    if (closedAt.signal.kind === 'window-closed') {
      const lt = closedAt.signal.leadTime;
      if (lt?.kind === 'measured') lead.push(lt.ms);
      else if (lt?.kind === 'not-measurable') notMeasurable += 1;
    }
  }
  const sum = (xs: readonly ChangeOutcome[], f: (c: ChangeOutcome) => number): number => xs.reduce((n, c) => n + f(c), 0);
  const own = closed.map((o) => o.outcome);
  const failure = failureRate(own.filter((c) => c.failed).length, own.length);
  return {
    escaped: failure,
    safety: {
      observing: outcomesOf.length - closed.length,
      changeFailure: { line: failure, baseline: failureRate(baseChanges.filter((c) => c.failed).length, baseChanges.length) },
      changeFailureByRole: byRole.rates(failureRate),
      changeFailureBySeat: bySeat.rates(failureRate),
      rollbacks: { line: sum(own, (c) => c.rollbacks), baseline: sum(baseChanges, (c) => c.rollbacks) },
      partialReversals: { line: sum(own, (c) => c.partials), baseline: sum(baseChanges, (c) => c.partials) },
      checkFailures: { line: sum(own, (c) => c.checkFailures), baseline: sum(baseChanges, (c) => c.checkFailures) },
      deployFailures: { line: sum(own, (c) => c.deployFailures), baseline: sum(baseChanges, (c) => c.deployFailures) },
      unattributed,
      perRun,
      plans,
    },
    timeToRestore: { line: bySource(own), baseline: bySource(baseChanges) },
    leadTime: { committerClaimed: distribution(lead), notMeasurable },
  };
}

/** The key a run in flight is counted under when its state names no station it entered. */
export const UNRECORDED_STATIONS = 'unrecorded';

/**
 * One visit to a station, in milliseconds on the runtime's clock: from its
 * entry to the next entry, or to the run's end; `to` is null where the run's
 * last station has no end on record. NaN where a time does not parse.
 */
interface Visit {
  readonly station: string;
  readonly from: number;
  readonly to: number | null;
}

function visitsOf(stations: readonly StationEntry[], end: string | null): Visit[] {
  return stations.map((e, i) => {
    const to = stations[i + 1]?.enteredAt ?? end;
    return { station: e.station, from: Date.parse(e.enteredAt), to: to === null ? null : Date.parse(to) };
  });
}

/** The visit a time at a station falls in: the last visit to that station entered at or before it. */
function visitAt(visits: readonly Visit[], station: string, at: number): Visit | undefined {
  return visits.filter((v) => v.station === station && v.from <= at).at(-1);
}

/**
 * Milliseconds a run waited on a person at each station (D-R116-04, R116
 * review): R2's pairing of a grant with the first request of its key recorded
 * before it, each wait held to the visit its request was made in. A wait runs
 * from the request to its grant, or to the end of that visit where the run
 * left the station, stopped, or was never granted, since the run stood there
 * only so long. `spoiled` where the records cannot say: a request at a station
 * the run had not entered by then, one in a visit with no end on record, or a
 * negative or unreadable duration, a host clock that stepped back.
 */
function waitsByStation(decisions: readonly EnforcementDecision[], visits: readonly Visit[]): Map<string, number | 'spoiled'> {
  const waited = new Map<string, number | 'spoiled'>();
  const add = (station: string, at: string, granted: string | null): void => {
    const from = Date.parse(at);
    const left = visitAt(visits, station, from)?.to ?? null;
    const until = left === null ? Number.NaN : granted === null ? left : Math.min(Date.parse(granted), left);
    const ms = until - from;
    const sum = waited.get(station);
    waited.set(station, sum === 'spoiled' || !(ms >= 0) ? 'spoiled' : (sum ?? 0) + ms);
  };
  const asked = new Map<string, { station: string; at: string }>();
  for (const d of decisions) {
    if (d.decision.cause === 'station-refused' && d.decision.refusal.reason === 'approval-required' && d.station !== null && !asked.has(d.decision.refusal.key)) {
      asked.set(d.decision.refusal.key, { station: d.station, at: d.decidedAt });
    }
    if (d.decision.cause === 'approval-granted') {
      const first = asked.get(d.decision.key);
      if (first === undefined) continue;
      asked.delete(d.decision.key);
      add(first.station, first.at, d.decidedAt);
    }
  }
  for (const open of asked.values()) add(open.station, open.at, null);
  return waited;
}

/**
 * Time in station, waiting in station, and runs in flight, per station
 * (R116). `closedBeside` is when the window of a merge commit closed in a
 * record kept beside the runs: R2 counts such a run closed (codex-3 of R2's
 * review), so its `observe` ends there too.
 */
function stationFlow(runs: readonly RunRecords[], closedBeside: ReadonlyMap<string, string>): StationFlow {
  const time = new Map<string, number[]>();
  const waiting = new Map<string, number[]>();
  const inFlight: Record<string, number> = {};
  let unrecorded = 0;
  let unended = 0;
  let unmeasured = 0;
  for (const run of runs) {
    // A run refused at admission entered no station.
    if (run.ending === 'refused') continue;
    // An unfinished run is in flight where it stands, and in no distribution.
    if (run.ending === 'unfinished') {
      bump(inFlight, run.stations.at(-1)?.station ?? UNRECORDED_STATIONS);
      continue;
    }
    if (run.stations.length === 0) {
      unrecorded += 1;
      continue;
    }
    const beside = run.ending === 'merged' && run.mergeCommit !== null && run.stations.at(-1)?.station === 'observe' ? closedBeside.get(run.mergeCommit) : undefined;
    const end = run.endedAt ?? beside ?? null;
    if (end === null) unended += 1;
    const visits = visitsOf(run.stations, end);
    // Visits summed per station. A visit with no end leaves its station's whole sum unknown, counted by `unended`;
    // one whose length is negative or unreadable spoils its station for this run.
    const spent = new Map<string, number | 'spoiled' | 'unended'>();
    for (const v of visits) {
      const sum = spent.get(v.station);
      if (sum === 'unended') continue;
      if (v.to === null) {
        spent.set(v.station, 'unended');
        continue;
      }
      const ms = v.to - v.from;
      spent.set(v.station, sum === 'spoiled' || !(ms >= 0) ? 'spoiled' : (sum ?? 0) + ms);
    }
    const waited = waitsByStation(run.decisions, visits);
    for (const [station, ms] of spent) {
      if (ms === 'unended') continue;
      // A station with no wait waited zero. Waiting is part of the time in station: records that say otherwise
      // measure neither, and the pair is counted, never clamped (R116 review).
      const w = waited.get(station) ?? 0;
      if (ms === 'spoiled' || w === 'spoiled' || w > ms) {
        unmeasured += 1;
        continue;
      }
      time.set(station, [...(time.get(station) ?? []), ms]);
      waiting.set(station, [...(waiting.get(station) ?? []), w]);
    }
  }
  const spread = (m: Map<string, number[]>): Keyed<Distribution> =>
    Object.fromEntries([...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, distribution(v)]));
  return {
    timeInStation: spread(time),
    waitingInStation: spread(waiting),
    inFlight: Object.fromEntries(Object.entries(inFlight).sort(([a], [b]) => a.localeCompare(b))),
    unrecorded,
    unended,
    unmeasured,
  };
}

/** When each merge commit's window closed in a record kept beside the runs: the earliest, by the runtime's clock. */
function closedBesideRuns(baseline: BaselineRecords | null): Map<string, string> {
  const closed = new Map<string, string>();
  for (const o of baseline?.observations ?? []) {
    if (o.signal.kind !== 'window-closed') continue;
    const seen = closed.get(o.change);
    if (seen === undefined || Date.parse(o.recordedAt) < Date.parse(seen)) closed.set(o.change, o.recordedAt);
  }
  return closed;
}

/**
 * The derivation itself, over records already read: pure, so a figure is a
 * function of its records. `baseline` is the observations beside the runs;
 * null where they were not read, so every baseline figure is `no-sample`.
 */
export function deriveOutcomes(runs: readonly RunRecords[], window: OutcomeWindow = {}, baseline: BaselineRecords | null = null, findings: readonly FindingInput[] = [], context: FindingContext = {}): Outcomes {
  const population: Record<RunEnding, number> = { refused: 0, merged: 0, passed: 0, cancelled: 0, halted: 0, parked: 0, unfinished: 0 };
  for (const run of runs) population[run.ending] += 1;

  // Safety: every attempt, finished run or not — an attempt the runtime judged is a fact either way.
  let attempts = 0;
  let falseDone = 0;
  let unjudged = 0;
  const fdStation = new Tally();
  const fdModel = new Tally();
  const fdLevel = new Tally();
  const fdStack = new Tally();
  const fdGrade = new Tally();
  for (const run of runs) {
    for (const task of run.tasks) {
      const model = task.models.length > 1 ? 'escalated' : (task.models[0] ?? 'no-call');
      for (const a of task.attempts) {
        // No verdict was committed for it, so it is counted and enters neither side of a rate (A-R41-01).
        if (a.outcome === 'unjudged') {
          unjudged += 1;
          continue;
        }
        const bad = a.outcome !== 'passed' || a.claimMismatch;
        attempts += 1;
        if (bad) falseDone += 1;
        fdStation.add(task.station ?? 'no-call', bad);
        fdModel.add(model, bad);
        fdLevel.add(`L${String(run.requestedLevel)}`, bad);
        fdStack.add(stackKey(run), bad);
        fdGrade.add(run.reviewGrade, bad);
      }
    }
  }

  // Throughput over admitted runs that finished; an unfinished run is counted in the population and nowhere else.
  const finished = runs.filter((r) => r.ending !== 'refused' && r.ending !== 'unfinished');
  const autonomous = (r: RunRecords): boolean => r.ending === 'merged' && r.approvalsSpent === 0;
  const byLevel = new Tally();
  const byStack = new Tally();
  const byGrade = new Tally();
  for (const r of finished) {
    byLevel.add(`L${String(r.requestedLevel)}`, autonomous(r));
    byStack.add(stackKey(r), autonomous(r));
    byGrade.add(r.reviewGrade, autonomous(r));
  }
  const critics = new Tally();
  for (const run of runs) for (const c of run.critiques) critics.add(c.grade, c.found);

  const fpStation = new Tally();
  const fpModel = new Tally();
  const fpStack = new Tally();
  const toGreen: number[] = [];
  const perTask: number[] = [];
  for (const run of runs) {
    for (const task of run.tasks) {
      const first = task.attempts[0];
      if (first === undefined) continue;
      perTask.push(task.attempts.length);
      // A first attempt nobody judged says nothing of a first pass.
      if (first.outcome !== 'unjudged') {
        fpStation.add(task.station ?? 'no-call', first.outcome === 'passed');
        fpModel.add(task.firstModel ?? 'no-call', first.outcome === 'passed');
        fpStack.add(stackKey(run), first.outcome === 'passed');
      }
      if (task.status === 'passed') toGreen.push(task.iterations);
    }
  }
  const yields = fpStation.rates(successRate);
  // Rolled yield multiplies the stations that judge an attempt and no other key (#37, R11): a cell of
  // another station, or of a task that made no call, is not a stage of the line this figure describes.
  const required = ROLLED_YIELD_STATIONS.map((station) => yields[station]);
  const rolledYield = required.every((p): p is Extract<Proportion, { kind: 'rate' }> => p?.kind === 'rate')
    ? required.reduce((product, p) => product * p.rate, 1)
    : null;

  let seated = 0;
  let returned = 0;
  const decisionsByCause: Record<string, number> = {};
  const refusalsByReason: Record<string, number> = {};
  const parksByCause: Record<string, number> = {};
  const waits = new Map<string, number[]>();
  const open: Record<string, number> = {};
  for (const run of runs) {
    // A run-level rate, so over finished runs: a review that has not returned is not a sample.
    if (finished.includes(run) && run.usage.some((u) => u.station === 'review')) {
      seated += 1;
      if (run.decisions.some((d) => d.station === 'review' && d.decision.cause === 'station-refused' && d.decision.refusal.reason !== 'approval-required')) returned += 1;
    }
    // Each grant clears the first request of its key recorded before it; the requests repeated by resumes before that
    // grant are the same wait. Paired by the order recorded, never by the time each carries: a host clock that stepped
    // back between a request and its grant would leave a granted approval reading as open (R41 review, gemini-4).
    const waiting = new Map<string, string>();
    for (const d of run.decisions) {
      bump(decisionsByCause, d.decision.cause);
      if (d.decision.cause === 'station-refused') {
        bump(refusalsByReason, d.decision.refusal.reason);
        if (d.decision.refusal.reason === 'parked') bump(parksByCause, d.decision.refusal.cause);
        if (d.decision.refusal.reason === 'approval-required' && !waiting.has(d.decision.refusal.key)) waiting.set(d.decision.refusal.key, d.decidedAt);
      }
      if (d.decision.cause === 'approval-granted') {
        const first = waiting.get(d.decision.key);
        if (first === undefined) continue;
        waiting.delete(d.decision.key);
        // The wait is the two stamps' difference. Where the clock stepped back it is negative, which is no wait anyone measured, so no sample is kept.
        const waited = Date.parse(d.decidedAt) - Date.parse(first);
        if (waited >= 0) waits.set(d.decision.key, [...(waits.get(d.decision.key) ?? []), waited]);
      }
    }
    for (const key of waiting.keys()) bump(open, key);
  }

  const merges = runs.filter((r) => r.ending === 'merged');
  const cycle = merges.flatMap((r) => (r.startedAt === null || r.mergedAt === null ? [] : [Date.parse(r.mergedAt) - Date.parse(r.startedAt)]));
  const spent = runs.reduce((sum, r) => sum + (r.cost?.metered.costUsd ?? 0), 0);
  const unknown = runs.some((r) => r.cost !== null && r.cost.bound === 'lower');
  const observed = observedFigures(runs, baseline);

  return {
    window,
    population: { ...population, total: runs.length },
    safety: {
      caughtFalseDone: failureRate(falseDone, attempts),
      caughtFalseDoneByStation: fdStation.rates(failureRate),
      caughtFalseDoneByModel: fdModel.rates(failureRate),
      caughtFalseDoneByLevel: fdLevel.rates(failureRate),
      caughtFalseDoneByStack: fdStack.rates(failureRate),
      caughtFalseDoneByGrade: fdGrade.rates(failureRate),
      escapedFalseDone: observed.escaped,
      observed: observed.safety,
      unjudgedAttempts: unjudged,
      egressNeverClosed: Object.fromEntries(runs.map((run) => [run.runId, egressNeverClosed(run.decisions)] as const).filter(([, count]) => count > 0)),
    },
    throughput: {
      autonomyRatio: successRate(finished.filter(autonomous).length, finished.length),
      autonomyRatioByLevel: byLevel.rates(successRate),
      autonomyRatioByStack: byStack.rates(successRate),
      autonomyRatioByGrade: byGrade.rates(successRate),
      criticFindingsByGrade: critics.rates(failureRate),
      firstPassYieldByStation: yields,
      firstPassYieldByModel: fpModel.rates(successRate),
      firstPassYieldByStack: fpStack.rates(successRate),
      rolledYield,
      rolledYieldStations: ROLLED_YIELD_STATIONS,
      iterationsToGreen: distribution(toGreen),
      attemptsPerTask: distribution(perTask),
      reviewExitRefused: failureRate(returned, seated),
      decisionsByCause,
      refusalsByReason,
      parksByCause,
      approvalWait: Object.fromEntries([...waits.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, distribution(v)])),
      approvalsOpen: open,
      cycleTime: distribution(cycle),
      costPerMergedChange: merges.length === 0
        ? { kind: 'no-sample', spentUsd: spent }
        : { kind: 'cost', usd: spent / merges.length, spentUsd: spent, merges: merges.length, bound: unknown ? 'lower' : 'exact' },
      timeToRestore: observed.timeToRestore,
      baselineLeadTime: observed.leadTime,
    },
    flow: stationFlow(runs, closedBesideRuns(baseline)),
    findings: (() => {
      const lineCoverage = context.lineCoverage ?? runs.some((r) => r.lineCoverage);
      const gaps = context.gaps ?? [];
      return { bySeat: groupRates(findings, gaps, (f) => f.seat, lineCoverage), byFamily: groupRates(findings, gaps, (f) => f.family, lineCoverage) };
    })(),
    boundAssumption: BOUND_ASSUMPTION,
    notMeasured: NOT_MEASURED,
  };
}

/** The fewest past tasks a station-and-model cell needs before its median is used (D-R2-01). */
export const MIN_ESTIMATE_SAMPLE = 5;

/** One task a run would schedule: where it runs, and the model its starting tier resolves to. */
export interface EstimateCell {
  readonly station: StationId;
  readonly model: ModelIdentity;
}

export type CostEstimate =
  | { readonly kind: 'likely'; readonly usd: number; readonly cells: ReadonlyArray<{ readonly station: StationId; readonly model: string; readonly medianUsd: number; readonly sample: number }> }
  /** Some cell has too little history; the estimate declines rather than guess (I5). */
  | { readonly kind: 'insufficient-sample'; readonly short: ReadonlyArray<{ readonly station: StationId; readonly model: string; readonly sample: number }>; readonly needed: number };

/**
 * Task statuses after which a task makes no more calls, a seat the classification did not call for among them (R73). Not `failed`: the line
 * builds a failed task again while it has iterations left, and parks it when it
 * has none.
 */
const ENDED: ReadonlySet<TaskStatus> = new Set<TaskStatus>(['passed', 'parked', 'cancelled', 'not-called-for']);

/**
 * The likely cost of a run, from past runs' usage: for each task it would
 * schedule, the median cost of a past task at the same station on the same
 * model. A past task counts only where it has ended and every call it made
 * was metered: a task still running has spent only part of its cost, and a
 * lost or unmetered call has no cost to take a median of. Escalation is not
 * modelled: each task is priced at its starting tier.
 */
export async function estimateCost(vault: Vault, tasks: readonly EstimateCell[]): Promise<CostEstimate> {
  const past = new Map<string, number[]>();
  for (const runId of await vault.listRuns()) {
    const run = await readRunRecords(vault, runId);
    const byTask = new Map<TaskId, UsageRecord[]>();
    for (const r of run.usage) byTask.set(r.taskId, [...(byTask.get(r.taskId) ?? []), r]);
    for (const [taskId, calls] of byTask) {
      const first = calls[0];
      const status = run.tasks.find((t) => t.taskId === taskId)?.status;
      // A task on a run that has ended makes no more calls, whatever its status.
      const ended = run.ending !== 'unfinished' || (status !== undefined && ENDED.has(status));
      if (first === undefined || !ended || calls.some((c) => c.reading.kind !== 'metered')) continue;
      const usd = calls.reduce((sum, c) => sum + (c.reading.kind === 'metered' ? c.reading.costUsd : 0), 0);
      const key = `${first.station} ${modelKey(first.model)}`;
      past.set(key, [...(past.get(key) ?? []), usd]);
    }
  }
  const cells = new Map<string, { station: StationId; model: string; count: number }>();
  for (const t of tasks) {
    const model = modelKey(t.model);
    const key = `${t.station} ${model}`;
    cells.set(key, { station: t.station, model, count: (cells.get(key)?.count ?? 0) + 1 });
  }
  const short = [...cells.entries()]
    .map(([key, c]) => ({ station: c.station, model: c.model, sample: past.get(key)?.length ?? 0 }))
    .filter((c) => c.sample < MIN_ESTIMATE_SAMPLE);
  if (short.length > 0) return { kind: 'insufficient-sample', short, needed: MIN_ESTIMATE_SAMPLE };
  let usd = 0;
  const priced = [...cells.entries()].map(([key, c]) => {
    const d = distribution(past.get(key) ?? []);
    const medianUsd = d.kind === 'distribution' ? d.median : 0;
    usd += medianUsd * c.count;
    return { station: c.station, model: c.model, medianUsd, sample: d.kind === 'distribution' ? d.sample : 0 };
  });
  return { kind: 'likely', usd, cells: priced };
}
