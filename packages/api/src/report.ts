/**
 * The per-run report (D-I1b-07). Every figure is read from the Vault — run
 * state, the usage records, the evidence bundles, P14's enforcement record,
 * and the integration records — and never from a model's account (I2). A
 * claim appears only as the runtime's diff of it against the evidence.
 */
import { M1_STATIONS } from '@olympus-ai/core';
import type { CandidateId, ModelIdentity, RunId, RunState, RunTemplateId, StationId, TaskAttempts, TaskId, TaskStatus, TemplateId, TriggerKind } from '@olympus-ai/core';
import type { DraftLockRecord, DraftRecord, EnforcementDecision, EvidenceBundle, IntegrationRecord, Vault } from '@olympus-ai/vault';
import { isPreviewDecision } from './decisions.js';
import { graphDraftPath } from './planning.js';
import { costTotals, readUsage, spentBudgets, tokenEfficiency, type CostTotals, type SpentBudget, type TaskEfficiency } from './cost.js';
import { readIntegration } from './line.js';
import type { CostPerMerge } from './outcomes.js';
import { runStanding, type RunStanding, type StandingSource } from './run.js';
import type { WorkspaceStore } from './workspace.js';

/** Where a station's exit gate stands, derived from the run's position and standing. */
export type GateOutcome = 'passed' | 'awaiting-approval' | 'stopped' | 'refused' | 'open' | 'not-reached';

export interface StationReport {
  readonly station: StationId;
  readonly gate: GateOutcome;
  /** Iterations, retries, and starts summed over the tasks that ran at this station, and every conflict among them (R4). */
  readonly attempts: TaskAttempts;
  /** Human approvals granted for this station's exit, from P14's record. */
  readonly approvals: number;
  /** Refusals P14 recorded at this station, by reason. */
  readonly refusals: Readonly<Record<string, number>>;
}

export interface RunReport {
  readonly runId: RunId;
  readonly requestedLevel: number;
  /** The run's template, from its admission record; null for none (A-R16-02). */
  readonly template: RunTemplateId | null;
  /**
   * The candidate the run was admitted from, as its record names it: the
   * kind, the template, and the schema's fields, such as an issue's
   * repository and number (D-A-BG-07). For a person to read; no field of it
   * reaches a request. Null for a person's own run.
   */
  readonly candidate: { readonly id: CandidateId; readonly kind: TriggerKind; readonly template: TemplateId; readonly extracted: Readonly<Record<string, string>> } | null;
  readonly standing: RunStanding;
  /** `records` when the standing was read from the Vault alone; `workspace` when it includes a live lock check of the working copy (D-I1b-15). */
  readonly standingSource: StandingSource;
  readonly cost: CostTotals;
  /**
   * Cache-read tokens over all input tokens — input, cache read, and cache
   * write — of the metered calls; null when no call was metered.
   */
  readonly cacheHitRate: number | null;
  /**
   * Whether the tokens were spent well (R59), every figure from the usage
   * records: per task, what it read for what it wrote; the run's dollars per
   * change merged, `no-sample` while nothing has merged; and each task whose
   * last call reached a bound of its budget.
   */
  readonly efficiency: {
    readonly tasks: readonly TaskEfficiency[];
    readonly costPerAcceptedChange: CostPerMerge;
    readonly spentBudgets: readonly SpentBudget[];
  };
  /** Each driver call's model, as the runtime resolved it before the call (A-I1a-01). */
  readonly calls: ReadonlyArray<{ readonly taskId: TaskId; readonly station: StationId; readonly attempt: number; readonly model: ModelIdentity }>;
  /**
   * `objective` is what a drafted graph's task was to deliver, read from the
   * locked draft the Vault holds; null for a drafting seat and for a
   * supplied graph's task, whose graph file the Vault does not hold (R5a).
   */
  readonly tasks: ReadonlyArray<{ readonly taskId: TaskId; readonly station: StationId | null; readonly status: TaskStatus; readonly attempts: TaskAttempts; readonly objective: string | null }>;
  readonly stations: readonly StationReport[];
  /** Where the agent's claim and the runtime's evidence differ, per evidence bundle. */
  readonly mismatches: ReadonlyArray<{ readonly taskId: TaskId; readonly diffSha256: string; readonly differences: readonly string[] }>;
  /** Every decision P14 recorded, by cause. */
  readonly decisions: Readonly<Record<string, number>>;
  /** Station refusals by reason, the parks among them by cause. */
  readonly refusals: Readonly<Record<string, number>>;
  readonly parks: Readonly<Record<string, number>>;
  readonly integration: readonly IntegrationRecord[];
}

const decode = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

function bump(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

function gateAt(index: number, current: number, standing: RunStanding): GateOutcome {
  if (standing.standing === 'passed') return 'passed';
  if (index < current) return 'passed';
  if (index > current) return 'not-reached';
  return standing.standing;
}

/**
 * Each task's objective as the locked graph draft states it, from the bytes
 * the runtime read and recorded (R5a). Empty where the run locked no drafted
 * graph. Read as data from the record, never parsed for anything else.
 */
async function objectivesOf(vault: Vault, state: RunState): Promise<Map<TaskId, string>> {
  const out = new Map<TaskId, string>();
  const plan = state.drafts.plan;
  const lockRef = plan?.locked ?? null;
  if (plan === undefined || lockRef === null) return out;
  const lock = decode(await vault.read(lockRef)) as DraftLockRecord;
  const attempt = plan.attempts.find((a) => a.attempt === lock.draft.attempt);
  if (attempt?.draft == null) return out;
  const record = decode(await vault.read(attempt.draft)) as DraftRecord;
  const file = record.files.find((f) => f.path === graphDraftPath(state.runId));
  if (file === undefined) return out;
  const graph = decode(Buffer.from(file.base64, 'base64')) as { tasks?: unknown } | null;
  const tasks: readonly unknown[] = Array.isArray(graph?.tasks) ? graph.tasks : [];
  for (const task of tasks) {
    const t = (typeof task === 'object' && task !== null ? task : {}) as { id?: unknown; objective?: unknown };
    if (typeof t.id === 'string' && typeof t.objective === 'string') out.set(t.id as TaskId, t.objective);
  }
  return out;
}

export async function runReport(vault: Vault, workspaces: WorkspaceStore, runId: RunId): Promise<RunReport> {
  const { state, standing, source } = await runStanding(vault, workspaces, runId);
  const admission = decode(await vault.read(state.admission)) as { run?: { requestedLevel?: unknown }; template?: RunTemplateId | null; candidate?: { id: CandidateId } | null } | null;
  const requestedLevel = admission?.run?.requestedLevel;
  if (typeof requestedLevel !== 'number') throw new Error(`report: the admission record of run ${runId} names no level`);

  const usage = await readUsage(vault, state);
  const cost = costTotals(usage);
  const m = cost.run.metered;
  const input = m.inputTokens + m.cacheReadTokens + m.cacheWriteTokens;
  const calls = usage.filter((r) => r.reading.kind !== 'pending').map((r) => ({ taskId: r.taskId, station: r.station, attempt: r.attempt, model: r.model }));

  // A task's station is the one its calls were made at; a task that made none has none to report.
  const stationOf = new Map<TaskId, StationId>(usage.map((r) => [r.taskId, r.station]));
  const objectives = await objectivesOf(vault, state);
  const tasks = Object.entries(state.tasks).map(([id, status]) => {
    const taskId = id as TaskId;
    const attempts = state.attempts[taskId] ?? { iterations: 0, retries: 0, starts: 0, conflicts: [] };
    return { taskId, station: stationOf.get(taskId) ?? null, status, attempts, objective: objectives.get(taskId) ?? null };
  });

  const decisions: EnforcementDecision[] = [];
  for (const ref of await vault.readDecisions(runId)) {
    const decision = decode(await vault.read(ref)) as EnforcementDecision;
    if (!isPreviewDecision(decision.decision)) decisions.push(decision);
  }
  const byCause: Record<string, number> = {};
  const refusals: Record<string, number> = {};
  const parks: Record<string, number> = {};
  for (const d of decisions) {
    bump(byCause, d.decision.cause);
    if (d.decision.cause === 'station-refused') {
      bump(refusals, d.decision.refusal.reason);
      if (d.decision.refusal.reason === 'parked') bump(parks, d.decision.refusal.cause);
    }
  }

  const current = M1_STATIONS.indexOf(state.station);
  const stations = M1_STATIONS.map((station, index): StationReport => {
    const attempts = tasks.filter((t) => t.station === station).reduce<TaskAttempts>(
      (sum, t) => ({
        iterations: sum.iterations + t.attempts.iterations,
        retries: sum.retries + t.attempts.retries,
        starts: sum.starts + t.attempts.starts,
        conflicts: [...sum.conflicts, ...t.attempts.conflicts],
      }),
      { iterations: 0, retries: 0, starts: 0, conflicts: [] },
    );
    const at = decisions.filter((d) => d.station === station);
    const stationRefusals: Record<string, number> = {};
    for (const d of at) if (d.decision.cause === 'station-refused') bump(stationRefusals, d.decision.refusal.reason);
    return {
      station,
      gate: gateAt(index, current, standing),
      attempts,
      approvals: at.filter((d) => d.decision.cause === 'approval-granted').length,
      refusals: stationRefusals,
    };
  });

  const mismatches: Array<{ taskId: TaskId; diffSha256: string; differences: readonly string[] }> = [];
  for (const ref of state.evidenceRefs) {
    const bundle = decode(await vault.read(ref)) as EvidenceBundle;
    if (bundle.claimEvidenceDiff.length > 0) mismatches.push({ taskId: bundle.taskId, diffSha256: bundle.diffSha256, differences: bundle.claimEvidenceDiff });
  }

  // The issue a run came from, named from the candidate the admission record names (D-A-BG-07).
  const from = admission?.candidate ?? null;
  const entry = from === null ? null : await vault.readCandidate(from.id);
  const candidate = entry?.candidate == null
    ? null
    : { id: entry.candidate.id, kind: entry.candidate.kind, template: entry.candidate.template, extracted: entry.candidate.extracted };
  const integration = await readIntegration(vault, runId);
  // An accepted change is a merge the runtime recorded; a resume that records the same merge again has not merged twice.
  const merges = new Set(integration.flatMap((r) => (r.kind === 'merged' ? [r.mergeCommit] : []))).size;
  const spentUsd = m.costUsd;
  const costPerAcceptedChange: CostPerMerge = merges === 0
    ? { kind: 'no-sample', spentUsd }
    : { kind: 'cost', usd: spentUsd / merges, spentUsd, merges, bound: cost.run.bound };
  return {
    runId,
    requestedLevel,
    template: admission?.template ?? null,
    candidate,
    standing,
    standingSource: source,
    cost,
    cacheHitRate: input === 0 ? null : m.cacheReadTokens / input,
    efficiency: { tasks: tokenEfficiency(usage), costPerAcceptedChange, spentBudgets: spentBudgets(usage) },
    calls,
    tasks,
    stations,
    mismatches,
    decisions: byCause,
    refusals,
    parks,
    integration,
  };
}
