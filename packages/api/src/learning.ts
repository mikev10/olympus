/**
 * The `learn-proposals` job's reading of the store, and a person's view of
 * what it proposed (R11). The derivations are `@olympus-ai/learning`'s; this
 * file reads the records they need, hands them over, and writes nothing but
 * the job's nightly record (through `NightlyJobs`) and a person's dismissal.
 *
 * No code here writes the policy file, the roles directory or the rubrics:
 * a proposal is applied by a person's edit, which governs the runs admitted
 * after it, and what became of a proposal is derived by the next firing,
 * never set (I2, I4).
 */
import { createHash } from 'node:crypto';
import type { Policy, RunId, VaultRef } from '@olympus-ai/core';
import { deriveLearning, type Hashed, type LearningRun, type NightlySeatUse } from '@olympus-ai/learning';
import {
  isNoRunState,
  type AdmissionRecord, type EnforcementDecision, type InstallRecord, type LearningCoverage, type LearningProposal, type NightlyEntry, type NightlyRefusal,
  type ProposalDismissalCause, type ProposalTarget, type UsageRecord, type Vault,
} from '@olympus-ai/vault';
import { settledForRates } from './nightly.js';
import { readRunRecords } from './outcomes.js';

function decode(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(bytes));
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : typeof error === 'string' ? error : 'unknown error';
}

/** The SHA-256 of the resolved policy a firing was given, as JSON. */
export function policySha256(policy: Policy): string {
  return createHash('sha256').update(JSON.stringify(policy)).digest('hex');
}

async function hashed<T>(vault: Vault, refs: readonly VaultRef[]): Promise<Array<Hashed<T>>> {
  const out: Array<Hashed<T>> = [];
  for (const ref of refs) out.push({ record: decode(await vault.read(ref)) as T, sha256: ref.hash });
  return out;
}

/**
 * A listed run with no admission record was refused at admission, or stopped
 * before one was written, and is in no sample. A run that holds what only an
 * admitted run can, a call, a state or a decision of a task, has lost its
 * admission: a use it recorded would go unread, so the firing is refused (I5,
 * D-R11-21).
 */
async function assertNeverAdmitted(vault: Vault, runId: RunId): Promise<void> {
  const lost = (what: string): Error => new Error(`run ${runId} holds ${what} and no admission record`);
  if ((await vault.readUsage(runId)).length > 0) throw lost('a call');
  const decisions = await hashed<EnforcementDecision>(vault, await vault.readDecisions(runId));
  if (decisions.some((d) => d.record.taskId !== null)) throw lost("a task's decision");
  try {
    await vault.readRunState(runId);
  } catch (error) {
    if (isNoRunState(error)) return;
    throw error;
  }
  throw lost('a state');
}

/**
 * Whether the run's base or any tree it judged took an install another run
 * made (R62). The install record says so (`madeInRun`), and no connection
 * does: the registries were reached by the run that made it (D-R11-25).
 */
async function reusedAnInstall(vault: Vault, runId: RunId, draftBases: readonly VaultRef[]): Promise<boolean> {
  const base = await vault.readBaseRun(runId, null);
  const refs = [...(await vault.readEvidence(runId)), ...draftBases, ...(base === null ? [] : [base])];
  for (const ref of refs) {
    // A record from before R34 carries no install, and is read as none.
    const { install } = decode(await vault.read(ref)) as { readonly install?: InstallRecord | null };
    if (install != null && install.madeInRun !== runId) return true;
  }
  return false;
}

/** One run, if it was admitted in the window; null otherwise. Throws on any record it cannot read (I5). */
async function learningRun(vault: Vault, runId: RunId, from: number, to: number): Promise<LearningRun | null> {
  const admissionRef = await vault.readAdmission(runId);
  if (admissionRef === null) {
    await assertNeverAdmitted(vault, runId);
    return null;
  }
  const admission = decode(await vault.read(admissionRef)) as AdmissionRecord;
  const admittedAt = Date.parse(admission.run.createdAt);
  if (Number.isNaN(admittedAt)) throw new Error(`run ${runId}'s admission carries no time, so whether it is in the window cannot be read`);
  if (admittedAt < from || admittedAt > to) return null;
  const records = await readRunRecords(vault, runId);
  const decisions = await hashed<EnforcementDecision>(vault, await vault.readDecisions(runId));
  const usage = await hashed<UsageRecord>(vault, await vault.readUsage(runId));
  let narrowed = decisions.some((d) => d.record.decision.cause === 'capability-narrowed');
  // Each test draft's base run is named by the attempt that made it, and the declared checks' by the run alone.
  let draftBases: readonly VaultRef[] = [];
  try {
    const state = await vault.readRunState(runId);
    narrowed ||= state.narrowed !== null;
    draftBases = (state.drafts['test-design']?.attempts ?? []).flatMap((a) => (a.baseRun === null ? [] : [a.baseRun]));
  } catch (error) {
    // A run admitted and stopped before its first state has none; a state that cannot be read is a fault (I5).
    if (!isNoRunState(error)) throw error;
  }
  return {
    runId, admission: admissionRef.hash, policy: admission.policy, narrowed, atRest: records.ending !== 'unfinished',
    reusedInstall: await reusedAnInstall(vault, runId, draftBases), settled: settledForRates(records),
    tasks: records.tasks.map((t) => ({ taskId: t.taskId, status: t.status })), usage, decisions,
  };
}

/** A nightly reviewer's seat in the window: its role, and the hosts its proxy let it reach (D-R11-06). */
function seatsOf(entries: readonly NightlyEntry[], from: number, to: number): NightlySeatUse[] {
  const seats: NightlySeatUse[] = [];
  for (const { record } of entries) {
    const at = Date.parse(record.startedAt);
    if (record.review?.role == null || Number.isNaN(at) || at < from || at > to) continue;
    const egress = record.review.egress;
    const hosts = egress?.kind === 'proxied' ? egress.connections.flatMap((c) => (c.verdict !== 'refused' && c.host !== null ? [c.host] : [])) : [];
    seats.push({ role: record.review.role.id, hosts });
  }
  return seats;
}

/** The latest completed `learn-proposals` firing that started before `before`, with its part. */
export function latestLearning(entries: readonly NightlyEntry[], before = Number.POSITIVE_INFINITY): { record: string; learning: LearningCoverage; startedAt: string } | null {
  let latest: { record: string; learning: LearningCoverage; startedAt: string } | null = null;
  for (const { record, sha256 } of entries) {
    if (record.template !== 'learn-proposals' || record.outcome.kind !== 'completed' || record.learning === null) continue;
    if (Date.parse(record.startedAt) >= before) continue;
    if (latest === null || record.startedAt > latest.startedAt || (record.startedAt === latest.startedAt && sha256 > latest.record)) {
      latest = { record: sha256, learning: record.learning, startedAt: record.startedAt };
    }
  }
  return latest;
}

/**
 * One firing's reading and derivation. Every run the store lists is read;
 * a store it cannot read whole refuses the firing with no proposal, since a
 * proposal from part of the record is one from a chosen sample (I5).
 */
export async function learnProposals(vault: Vault, policy: Policy, startedAt: number): Promise<{ refusals: NightlyRefusal[]; learning: LearningCoverage | null }> {
  const block = policy.triggers.learning;
  if (block === undefined) {
    return { refusals: [{ part: 'policy', cause: 'no-policy', detail: "the policy names no learning block, so no window and no least sample are known; nothing is implied" }], learning: null };
  }
  const to = startedAt;
  const from = startedAt - block.windowMs;
  let listed: readonly RunId[];
  const runs: LearningRun[] = [];
  let nightly: readonly NightlyEntry[];
  try {
    listed = await vault.listRuns();
    for (const runId of listed) {
      const run = await learningRun(vault, runId, from, to);
      if (run !== null) runs.push(run);
    }
    nightly = await vault.readNightly();
  } catch (error) {
    return { refusals: [{ part: 'store', cause: 'store-unreadable', detail: `the store could not be read whole, so nothing is proposed: ${describe(error)}` }], learning: null };
  }
  const learning = deriveLearning({
    policy, policySha256: policySha256(policy),
    window: { from: new Date(from).toISOString(), to: new Date(to).toISOString() }, leastSample: block.leastSample,
    listed: listed.length, runs,
    nightly: { read: nightly.length, seats: seatsOf(nightly, from, to) },
    prior: latestLearning(nightly, to),
  });
  return { refusals: [], learning };
}

/** A proposal as the API and the CLI show it: open or dismissed, from the latest completed firing (R11). */
export interface ProposalSummary {
  readonly id: string;
  readonly kind: LearningProposal['kind'];
  readonly target: ProposalTarget;
  readonly state: { readonly kind: 'open' } | { readonly kind: 'dismissed'; readonly cause: ProposalDismissalCause; readonly at: string };
  readonly proposal: LearningProposal;
}

/** What a person reads: the latest completed firing's proposals and what lapsed since the one before, with every dismissal applied. */
export interface ProposalsView {
  /** The nightly record the proposals are read from, or null before the first completed firing. */
  readonly record: string | null;
  /**
   * The latest firing, where it was refused after the one shown, with its
   * causes: what is shown is then older than the last attempt (D-R11-26).
   * Null where the latest firing completed, or there was none.
   */
  readonly refusedSince: { readonly record: string; readonly startedAt: string; readonly causes: ReadonlyArray<NightlyRefusal['cause']> } | null;
  readonly window: LearningCoverage['window'] | null;
  readonly proposals: readonly ProposalSummary[];
  readonly lapsed: LearningCoverage['lapsed'];
  readonly notMeasured: LearningCoverage['notMeasured'];
}

/** The latest `learn-proposals` firing, where it was refused and started after `since`. */
function refusedSince(entries: readonly NightlyEntry[], since: string | null): ProposalsView['refusedSince'] {
  let latest: ProposalsView['refusedSince'] = null;
  for (const { record, sha256 } of entries) {
    if (record.template !== 'learn-proposals' || record.outcome.kind !== 'refused') continue;
    if ((since !== null && record.startedAt <= since) || (latest !== null && record.startedAt <= latest.startedAt)) continue;
    latest = { record: sha256, startedAt: record.startedAt, causes: [...new Set(record.outcome.refusals.map((r) => r.cause))] };
  }
  return latest;
}

export async function listProposals(vault: Vault): Promise<ProposalsView> {
  const nightly = await vault.readNightly();
  const latest = latestLearning(nightly);
  const refused = refusedSince(nightly, latest?.startedAt ?? null);
  const dismissed = new Map((await vault.readProposalDismissals()).map((e) => [e.record.proposal, e.record]));
  if (latest === null) return { record: null, refusedSince: refused, window: null, proposals: [], lapsed: [], notMeasured: [] };
  const proposals = latest.learning.proposals.map((p): ProposalSummary => {
    const d = dismissed.get(p.id);
    return { id: p.id, kind: p.kind, target: p.target, state: d === undefined ? { kind: 'open' } : { kind: 'dismissed', cause: d.cause, at: d.at }, proposal: p };
  });
  return { record: latest.record, refusedSince: refused, window: latest.learning.window, proposals, lapsed: latest.learning.lapsed, notMeasured: latest.learning.notMeasured };
}

/**
 * A person's dismissal of a proposal, with a cause and no text (R11). Only a
 * proposal some firing derived can be dismissed; one dismissed before keeps
 * its first dismissal.
 */
export async function dismissProposal(
  vault: Vault, id: string, cause: ProposalDismissalCause, at: string,
): Promise<{ readonly kind: 'dismissed' } | { readonly kind: 'unknown' } | { readonly kind: 'decided'; readonly cause: ProposalDismissalCause }> {
  if (!/^[0-9a-f]{64}$/u.test(id)) return { kind: 'unknown' };
  const known = (await vault.readNightly()).some((e) => e.record.learning?.proposals.some((p) => p.id === id) === true);
  if (!known) return { kind: 'unknown' };
  const written = await vault.recordProposalDismissal({ proposal: id, cause, at, collectedBy: 'runtime' });
  if (written === null) {
    const prior = (await vault.readProposalDismissals()).find((e) => e.record.proposal === id);
    if (prior === undefined) throw new Error(`learning: ${id} was refused a second dismissal, and none is stored`);
    return { kind: 'decided', cause: prior.record.cause };
  }
  return { kind: 'dismissed' };
}
