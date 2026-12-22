/**
 * The learning loop's derivations (R11): pure functions from the records a
 * firing read to the proposals it records. Nothing here opens a file, a
 * socket or a process, is handed a store, or writes anything; `api` reads
 * the store and calls it, and the job writes what it returns (I1, I4).
 *
 * Two kinds of proposal, both for a person:
 *
 * - **An unused grant is proposed for removal**, for five kinds whose use a
 *   record could show: a role, a station in a role's list, a host in a
 *   role's egress, a host in `installRegistries`, a role's escalation grant.
 *   The sample is the window's runs at rest whose admitted policy held the
 *   grant; one use in any run that held it, at rest or not, and no proposal.
 * - **A denial that recurs on failed work is proposed for review**: a
 *   refused connection by its host, or a refused relay request by the bound
 *   that ran out, among the tasks of one role at one station. Made only
 *   where the failure rate with the denial, bounded below, is above the
 *   rate without it, bounded above, with every unsettled task counted
 *   against the proposal (D-R11-12).
 *
 * The loop narrows or asks and never widens: no proposal grants anything,
 * and no target can name what judges (I3). What became of a proposal is
 * derived by the next firing, never set (I2).
 */
import { createHash } from 'node:crypto';
import {
  isHostLiteral, rateBound,
  type EscalationGrant, type Policy, type Proportion, type RoleId, type RunId, type StationId, type TaskId, type TaskStatus,
} from '@olympus-ai/core';
import type {
  DenialSide, DenialTarget, EnforcementDecision, GrantTarget, LapseReason, LearningCoverage, LearningProposal, ProposalEvidence,
  ProposalTarget, UnmeasuredCause, UnmeasuredEntry, UsageRecord,
} from '@olympus-ai/vault';

/** The most record hashes a proposal carries; the rest are counted (D-R11-15). */
export const LEARNING_EVIDENCE_CAP = 20;

/** The longest refused host a proposal names; a longer one is counted under no name (I7). */
export const NAMED_HOST_MAX = 253;

/** A record as the firing read it, beside the hash it is stored under. */
export interface Hashed<T> {
  readonly record: T;
  readonly sha256: string;
}

/** One run admitted in the window, as `api` read it from the store. */
export interface LearningRun {
  readonly runId: RunId;
  /** The admission record's hash: the evidence that the run held a grant. */
  readonly admission: string;
  /** The policy the run was admitted with, from its admission record. */
  readonly policy: Policy;
  /** Whether the run was narrowed: its sandboxes took a narrowed egress, so it is in no host sample (D-R11-08). */
  readonly narrowed: boolean;
  /** Whether the run has stopped moving, at whatever end: one still in motion may yet use a grant, so it is in no grant's sample (D-R11-24). */
  readonly atRest: boolean;
  /** Whether a tree of the run took an install another run made: its registries were reached then, and no connection of this run says so (D-R11-25). */
  readonly reusedInstall: boolean;
  /** Whether the run can no longer change (`settledForRates`): a failed task on an unsettled run is unsettled. */
  readonly settled: boolean;
  /** Every task run state holds, with its status. */
  readonly tasks: ReadonlyArray<{ readonly taskId: TaskId; readonly status: TaskStatus }>;
  readonly usage: ReadonlyArray<Hashed<UsageRecord>>;
  /** In the Vault's order. */
  readonly decisions: ReadonlyArray<Hashed<EnforcementDecision>>;
}

/** A nightly reviewer's seat in the window: a use of its role at `review`, and of each host its proxy permitted (D-R11-06). */
export interface NightlySeatUse {
  readonly role: RoleId;
  readonly hosts: readonly string[];
}

export interface LearningInput {
  /** The policy the firing was given, and its SHA-256: the grants examined. */
  readonly policy: Policy;
  readonly policySha256: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly leastSample: number;
  /** How many runs the store listed. */
  readonly listed: number;
  /** The runs admitted in the window. */
  readonly runs: readonly LearningRun[];
  readonly nightly: { readonly read: number; readonly seats: readonly NightlySeatUse[] };
  /** The latest completed firing before this one, or null on the first. */
  readonly prior: { readonly record: string; readonly learning: LearningCoverage } | null;
}

/** A proposal's id: the SHA-256 of its kind and target, keys sorted, so the same proposal derived again has the same id (D-R11-13). */
export function proposalId(kind: LearningProposal['kind'], target: ProposalTarget): string {
  return createHash('sha256').update(canonical({ kind, target })).digest('hex');
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function lower(host: string): string {
  return host.toLowerCase();
}

/** A DNS name: labels of letters, digits and inner hyphens, 63 at most each. */
const DNS_NAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u;
/** An IPv6 address's alphabet, with the two colons every one holds. */
const IPV6 = /^(?=[^:]*:[^:]*:)[0-9a-f:.]{2,45}$/u;

/**
 * A refused host as a proposal may name it: a DNS name or an address, one
 * host by the policy's rule and within the stated length, lowercased.
 * Anything else is null, counted under one key and not named (I7). The
 * policy's rule alone admits punctuation, a control character and a
 * direction override, and this text is the agent's choice (D-R11-20).
 */
export function namedHost(host: string | null): string | null {
  if (host === null || host.length > NAMED_HOST_MAX || !isHostLiteral(host)) return null;
  const name = lower(host);
  return DNS_NAME.test(name) || (IPV6.test(name) && !name.includes(':::')) ? name : null;
}

function evidenceOf(hashes: readonly string[]): ProposalEvidence {
  const unique = [...new Set(hashes)].sort();
  return { records: unique.slice(0, LEARNING_EVIDENCE_CAP), omitted: Math.max(0, unique.length - LEARNING_EVIDENCE_CAP) };
}

/**
 * The roles a task is attributed to (D-R11-05): the role each of its calls
 * names, and, for a call at `review`, every role the run's admitted policy
 * lets act there. A review seat's call names `reviewer` while the scope it
 * ran under is its task's role's, and the task graph that names that role
 * is a file in the run's base, not a record. Counting every role that could
 * have been the one errs towards proposing nothing.
 */
function rolesByTask(run: LearningRun): Map<string, Set<RoleId>> {
  const reviewing = Object.entries(run.policy.roles).flatMap(([role, scope]) => (scope.stations.includes('review') ? [role as RoleId] : []));
  const roles = new Map<string, Set<RoleId>>();
  for (const { record } of run.usage) {
    const set = roles.get(record.taskId) ?? new Set<RoleId>();
    set.add(record.role.id);
    if (record.station === 'review') for (const role of reviewing) set.add(role);
    roles.set(record.taskId, set);
  }
  return roles;
}

/** The station a task acts at: its first call's, or null for a task that made none. */
function stationOf(run: LearningRun, task: string): StationId | null {
  return run.usage.find((u) => u.record.taskId === task)?.record.station ?? null;
}

/** One run's uses, attributed (D-R11-05, D-R11-10). `anyRole` holds what was used on a task no role can be named for: it counts for every role. */
interface RunUses {
  readonly roles: Set<RoleId>;
  readonly stations: Set<string>;
  readonly hosts: Map<RoleId, Set<string>>;
  readonly anyRoleHosts: Set<string>;
  readonly allHosts: Set<string>;
  readonly escalated: Set<RoleId>;
  readonly anyRoleEscalated: boolean;
  /** Sandboxes opened and never closed: on a task of each role, and on a task of no named role. */
  readonly unclosed: Map<RoleId, number>;
  readonly unclosedAnyRole: number;
}

function stationKey(role: RoleId, station: string): string {
  return `${role}\u0000${station}`;
}

function usesOf(run: LearningRun): RunUses {
  const byTask = rolesByTask(run);
  const uses: RunUses = {
    roles: new Set(), stations: new Set(), hosts: new Map(), anyRoleHosts: new Set(), allHosts: new Set(),
    escalated: new Set(), anyRoleEscalated: false, unclosed: new Map(), unclosedAnyRole: 0,
  };
  let anyEscalated = false;
  let unclosedAnyRole = 0;
  for (const { record } of run.usage) {
    const roles = new Set<RoleId>([record.role.id, ...(byTask.get(record.taskId) ?? [])]);
    for (const role of roles) {
      uses.roles.add(role);
      uses.stations.add(stationKey(role, record.station));
    }
  }
  const closed = new Set<string>();
  for (const { record } of run.decisions) if (record.decision.cause === 'egress-closed') closed.add(record.decision.sandbox);
  for (const { record } of run.decisions) {
    const d = record.decision;
    const roles = record.taskId === null ? undefined : byTask.get(record.taskId);
    if (d.cause === 'egress-connection' && d.connection.verdict !== 'refused' && d.connection.host !== null) {
      const host = lower(d.connection.host);
      uses.allHosts.add(host);
      if (roles === undefined || roles.size === 0) uses.anyRoleHosts.add(host);
      else for (const role of roles) uses.hosts.set(role, (uses.hosts.get(role) ?? new Set()).add(host));
    } else if (d.cause === 'tier-escalated') {
      if (roles === undefined || roles.size === 0) anyEscalated = true;
      else for (const role of roles) uses.escalated.add(role);
    } else if (d.cause === 'egress-opened' && !closed.has(d.sandbox)) {
      if (roles === undefined || roles.size === 0) unclosedAnyRole += 1;
      else for (const role of roles) uses.unclosed.set(role, (uses.unclosed.get(role) ?? 0) + 1);
    }
  }
  return { ...uses, anyRoleEscalated: anyEscalated, unclosedAnyRole };
}

/** Whether a policy holds a grant: the test both for a run's sample and for `applied`. */
function holds(policy: Policy, target: ProposalTarget): boolean {
  if (target.kind === 'install-registry') return policy.installRegistries.some((h) => lower(h) === target.host);
  const scope = Object.hasOwn(policy.roles, target.role) ? policy.roles[target.role] : undefined;
  if (scope === undefined) return false;
  switch (target.kind) {
    case 'role': return true;
    case 'station': return scope.stations.includes(target.station);
    case 'egress-host': return scope.network.egress !== 'none' && scope.network.egress.some((h) => lower(h) === target.host);
    case 'escalation': return !isNoEscalation(scope.escalation);
    case 'refused-connection':
    case 'refused-relay':
      return scope.stations.includes(target.station);
  }
}

function isNoEscalation(grant: EscalationGrant): boolean {
  return grant === 'none';
}

/** What a target came to tonight: a proposal, or why not. */
type Verdict =
  | { readonly kind: 'proposed'; readonly proposal: LearningProposal }
  | { readonly kind: 'lapsed'; readonly reason: LapseReason }
  | { readonly kind: 'not-measured'; readonly cause: Extract<UnmeasuredCause, 'sandbox-never-closed' | 'install-reused'>; readonly count: number };

interface Derivation {
  readonly input: LearningInput;
  readonly uses: ReadonlyMap<RunId, RunUses>;
  readonly nightlyRoles: ReadonlySet<RoleId>;
  readonly nightlyHosts: ReadonlyMap<RoleId, ReadonlySet<string>>;
}

/** A grant's verdict over its sample (D-R11-04 to D-R11-10). */
function grantVerdict(d: Derivation, target: GrantTarget): Verdict {
  const { input } = d;
  if (!holds(input.policy, target)) return { kind: 'lapsed', reason: 'applied' };
  const host = target.kind === 'egress-host' || target.kind === 'install-registry';
  const holders = input.runs.filter((r) => holds(r.policy, target));
  // A run in motion may yet use the grant (D-R11-24), and a narrowed run took a narrowed egress, so it could not show a host's use (D-R11-08).
  const sample = holders.filter((r) => r.atRest && !(target.kind === 'egress-host' && r.narrowed));
  let used = false;
  let unclosed = 0;
  let reused = 0;
  // A use counts wherever it is on record, so every run that held the grant is read, in the sample or not.
  for (const run of holders) {
    const u = d.uses.get(run.runId);
    if (u === undefined) continue;
    switch (target.kind) {
      case 'role': used ||= u.roles.has(target.role); break;
      case 'station': used ||= u.stations.has(stationKey(target.role, target.station)); break;
      case 'egress-host':
        used ||= (u.hosts.get(target.role)?.has(target.host) ?? false) || u.anyRoleHosts.has(target.host);
        unclosed += (u.unclosed.get(target.role) ?? 0) + u.unclosedAnyRole;
        break;
      case 'install-registry':
        used ||= u.allHosts.has(target.host);
        unclosed += [...u.unclosed.values()].reduce((a, b) => a + b, 0) + u.unclosedAnyRole;
        if (run.reusedInstall) reused += 1;
        break;
      case 'escalation': used ||= u.escalated.has(target.role) || u.anyRoleEscalated; break;
    }
  }
  // A nightly reviewer's seat is a use of its role at review, and of the hosts its proxy permitted (D-R11-06).
  if (target.kind === 'role') used ||= d.nightlyRoles.has(target.role);
  if (target.kind === 'station' && target.station === 'review') used ||= d.nightlyRoles.has(target.role);
  if (target.kind === 'egress-host') used ||= d.nightlyHosts.get(target.role)?.has(target.host) ?? false;
  if (target.kind === 'install-registry') used ||= [...d.nightlyHosts.values()].some((s) => s.has(target.host));
  if (used) return { kind: 'lapsed', reason: 'used' };
  if (host && unclosed > 0) return { kind: 'not-measured', cause: 'sandbox-never-closed', count: unclosed };
  if (reused > 0) return { kind: 'not-measured', cause: 'install-reused', count: reused };
  if (sample.length < input.leastSample) return { kind: 'lapsed', reason: 'below-least-sample' };
  return {
    kind: 'proposed',
    proposal: { id: proposalId('remove-grant', target), kind: 'remove-grant', target, sample: sample.length, evidence: evidenceOf(sample.map((r) => r.admission)) },
  };
}

/** Every grant the firing's policy holds that a record could show used, in a fixed order. */
function grantTargets(policy: Policy): GrantTarget[] {
  const targets: GrantTarget[] = [];
  for (const role of Object.keys(policy.roles).sort() as RoleId[]) {
    const scope = policy.roles[role];
    if (scope === undefined) continue;
    targets.push({ kind: 'role', role });
    for (const station of [...new Set(scope.stations)].sort()) targets.push({ kind: 'station', role, station });
    if (scope.network.egress !== 'none') {
      for (const host of [...new Set(scope.network.egress.map(lower))].sort()) targets.push({ kind: 'egress-host', role, host });
    }
    if (!isNoEscalation(scope.escalation)) targets.push({ kind: 'escalation', role });
  }
  for (const host of [...new Set(policy.installRegistries.map(lower))].sort()) targets.push({ kind: 'install-registry', host });
  return targets;
}

/** How a task is counted against a denial: failed, passed, left out, or unsettled (D-R11-12). */
type Settled = 'failed' | 'passed' | 'unsettled' | 'left-out';

function settledAs(status: TaskStatus, runSettled: boolean): Settled {
  if (status === 'parked' || (status === 'failed' && runSettled)) return 'failed';
  if (status === 'passed') return 'passed';
  if (status === 'cancelled') return 'left-out';
  return 'unsettled';
}

interface GroupTask {
  readonly run: RunId;
  /** The policy the task's run was admitted with. */
  readonly policy: Policy;
  /** Sandboxes on the task whose verdicts are not in the record, so a denial it met may be missing (D-R11-22). */
  readonly unread: number;
  readonly task: string;
  readonly settled: Settled;
  /** Each denial key the task met, with the decisions that met it. */
  readonly met: ReadonlyMap<string, readonly string[]>;
}

function denialKey(target: DenialTarget): string {
  return target.kind === 'refused-connection' ? `connection\u0000${target.host ?? ''}` : `relay\u0000${target.bound}`;
}

function denialTarget(role: RoleId, station: StationId, key: string): DenialTarget {
  const [kind, value = ''] = key.split('\u0000');
  if (kind === 'connection') return { kind: 'refused-connection', role, station, host: value === '' ? null : value };
  const bound = value === 'tokens' || value === 'cost' || value === 'unreadable' ? value : 'none';
  return { kind: 'refused-relay', role, station, bound };
}

/**
 * The roles a task's denials are attributed to: the ones its calls name, and
 * at `review` the one role the run's policy lets act there. Null where that
 * is more than one: `rolesByTask` counts each as a use, which errs towards
 * proposing nothing, and naming each here would claim failures no record
 * gives it (D-R11-22).
 */
function denialRoles(run: LearningRun, task: string): ReadonlySet<RoleId> | null {
  const reviewing = Object.entries(run.policy.roles).flatMap(([role, scope]) => (scope.stations.includes('review') ? [role as RoleId] : []));
  const roles = new Set<RoleId>();
  for (const { record } of run.usage) {
    if (record.taskId !== task) continue;
    if (record.station !== 'review') roles.add(record.role.id);
    else if (reviewing.length === 1) for (const role of reviewing) roles.add(role);
    else return null;
  }
  return roles;
}

/** Sandboxes on each task whose verdicts never reached the record: a proxy opened and never closed, or a call whose teardown was lost. */
function unreadByTask(run: LearningRun): Map<string, number> {
  const out = new Map<string, number>();
  const add = (task: string): void => {
    out.set(task, (out.get(task) ?? 0) + 1);
  };
  const closed = new Set(run.decisions.flatMap(({ record }) => (record.decision.cause === 'egress-closed' ? [record.decision.sandbox] : [])));
  for (const { record } of run.decisions) {
    if (record.taskId !== null && record.decision.cause === 'egress-opened' && !closed.has(record.decision.sandbox)) add(record.taskId);
  }
  for (const { record } of run.usage) if (record.reading.kind === 'lost' && !out.has(record.taskId)) add(record.taskId);
  return out;
}

interface Groups {
  readonly byRole: Map<string, GroupTask[]>;
  /** Tasks no call names, of no known role or station. */
  readonly unattributed: number;
  /** Tasks that met a denial at `review` where no record says which role's scope they ran under. */
  readonly ambiguous: number;
}

/** Tasks by role and station, each with the denials it met there (D-R11-05, D-R11-11). */
function groups(runs: readonly LearningRun[]): Groups {
  const out = new Map<string, GroupTask[]>();
  let unattributed = 0;
  let ambiguous = 0;
  for (const run of runs) {
    const unread = unreadByTask(run);
    const met = new Map<string, Map<string, string[]>>();
    for (const { record, sha256 } of run.decisions) {
      // A refusal at another station of the task is a check's or a scanner's sandbox, and no call of the role's.
      if (record.taskId === null || record.station !== stationOf(run, record.taskId)) continue;
      const d = record.decision;
      let key: string | undefined;
      if (d.cause === 'egress-connection' && d.connection.verdict === 'refused') key = `connection\u0000${namedHost(d.connection.host) ?? ''}`;
      else if (d.cause === 'relay-refused') key = `relay\u0000${d.exhausted}`;
      if (key === undefined) continue;
      const own = met.get(record.taskId) ?? new Map<string, string[]>();
      own.set(key, [...(own.get(key) ?? []), sha256]);
      met.set(record.taskId, own);
    }
    for (const { taskId, status } of run.tasks) {
      const station = stationOf(run, taskId);
      if (station === null) {
        unattributed += 1;
        continue;
      }
      const roles = denialRoles(run, taskId);
      if (roles === null) {
        if (met.has(taskId)) ambiguous += 1;
        continue;
      }
      for (const role of roles) {
        const k = stationKey(role, station);
        out.set(k, [...(out.get(k) ?? []), {
          run: run.runId, policy: run.policy, task: taskId, unread: unread.get(taskId) ?? 0, settled: settledAs(status, run.settled), met: met.get(taskId) ?? new Map(),
        }]);
      }
    }
  }
  return { byRole: out, unattributed, ambiguous };
}

function runsOf(tasks: readonly GroupTask[]): number {
  return new Set(tasks.map((t) => t.run)).size;
}

function side(tasks: readonly GroupTask[], unsettledAs: 'passed' | 'failed', bound: 'lower' | 'upper'): DenialSide {
  let failed = 0;
  let passed = 0;
  let unsettled = 0;
  for (const t of tasks) {
    if (t.settled === 'failed') failed += 1;
    else if (t.settled === 'passed') passed += 1;
    else if (t.settled === 'unsettled') unsettled += 1;
  }
  const counted = unsettledAs === 'failed' ? failed + unsettled : failed;
  const rate: Proportion = rateBound(counted, failed + passed + unsettled, bound);
  return { runs: runsOf(tasks), failed, passed, unsettled, rate };
}

function differ(met: DenialSide, notMet: DenialSide): boolean {
  return met.rate.kind === 'rate' && notMet.rate.kind === 'rate' && met.rate.bound.value > notMet.rate.bound.value;
}

/** Whether a policy lets the role reach the host a refusal named: its own egress, or the registries its install reaches. */
function reaches(policy: Policy, target: DenialTarget): boolean {
  if (target.kind !== 'refused-connection' || target.host === null) return false;
  const egress = Object.hasOwn(policy.roles, target.role) ? policy.roles[target.role]?.network.egress ?? 'none' : 'none';
  return [...(egress === 'none' ? [] : egress), ...policy.installRegistries].some((h) => lower(h) === target.host);
}

/** A denial's verdict among one role's tasks at one station (D-R11-12). */
function denialVerdict(input: LearningInput, tasks: readonly GroupTask[] | undefined, target: DenialTarget): Verdict {
  if (!holds(input.policy, target)) return { kind: 'lapsed', reason: 'applied' };
  const key = denialKey(target);
  const all = (tasks ?? []).filter((t) => t.settled !== 'left-out');
  const met = all.filter((t) => t.met.has(key));
  const notMet = all.filter((t) => !t.met.has(key));
  // A person granted the host since: every refusal on record is from before the edit (D-R11-23). One refused
  // under a policy that held the host already is a denial the grant did not end, and is still proposed.
  if (reaches(input.policy, target) && !met.some((t) => reaches(t.policy, target))) return { kind: 'lapsed', reason: 'applied' };
  const runs = runsOf(met);
  if (runs < input.leastSample) return { kind: 'lapsed', reason: 'below-least-sample' };
  // A task whose verdicts were never read may belong on the other side, so the two rates are not known (I5, D-R11-22).
  const unread = notMet.reduce((n, t) => n + t.unread, 0);
  if (unread > 0) return { kind: 'not-measured', cause: 'sandbox-never-closed', count: unread };
  // Both sides are the comparison: a rate over one run's tasks is one run's, however many tasks it holds (D-R11-22).
  if (runsOf(notMet) < input.leastSample) return { kind: 'lapsed', reason: 'below-least-sample' };
  // Counted against the proposal: unsettled tasks that met the denial as passed, the rest as failed.
  const withDenial = side(met, 'passed', 'lower');
  const without = side(notMet, 'failed', 'upper');
  if (!differ(withDenial, without)) return { kind: 'lapsed', reason: 'rates-no-longer-differ' };
  return {
    kind: 'proposed',
    proposal: {
      id: proposalId('review-denial', target), kind: 'review-denial', target, runs, met: withDenial, notMet: without,
      evidence: evidenceOf(met.flatMap((t) => t.met.get(key) ?? [])),
    },
  };
}

/** What could not be measured tonight, and why (I5): the policy's kinds no record shows, then the gaps the verdicts found. */
function unmeasured(policy: Policy, gaps: Gaps): UnmeasuredEntry[] {
  const out: UnmeasuredEntry[] = [];
  for (const role of Object.keys(policy.roles).sort() as RoleId[]) {
    const scope = policy.roles[role];
    if (scope === undefined) continue;
    if (scope.tools.length > 0) out.push({ grant: 'tools', role, cause: 'no-use-record', count: 0 });
    if (scope.writableGlobs.length > 0) out.push({ grant: 'writable-globs', role, cause: 'not-in-scope', count: 0 });
    if (scope.sensitiveGrants.length > 0) out.push({ grant: 'sensitive-grants', role, cause: 'not-in-scope', count: 0 });
    if (scope.triggerKinds.length > 0) out.push({ grant: 'trigger-kinds', role, cause: 'not-in-scope', count: 0 });
  }
  if ((policy.triggers.subscriptions ?? []).length > 0) out.push({ grant: 'subscriptions', role: null, cause: 'not-in-scope', count: 0 });
  return [...out, ...gaps.entries()];
}

/** The gaps the verdicts found, one entry for each kind, role and cause, in the order first found. */
class Gaps {
  readonly #found = new Map<string, UnmeasuredEntry>();

  /** `combine` is how a second gap of the same kind counts: the same sandboxes seen again, or one more grant or denial. */
  add(entry: UnmeasuredEntry, combine: 'most' | 'sum'): void {
    const key = `${entry.grant}\u0000${entry.role ?? ''}\u0000${entry.cause}`;
    const before = this.#found.get(key)?.count ?? 0;
    this.#found.set(key, { ...entry, count: combine === 'sum' ? before + entry.count : Math.max(before, entry.count) });
  }

  /** What a target's verdict leaves unmeasured, if anything. */
  note(target: ProposalTarget, verdict: Verdict): void {
    const denial = target.kind === 'refused-connection' || target.kind === 'refused-relay';
    const grant = denial ? 'denial' : target.kind;
    const role = target.kind === 'install-registry' ? null : target.role;
    if (verdict.kind === 'not-measured') this.add({ grant, role, cause: verdict.cause, count: verdict.count }, 'most');
    if (verdict.kind === 'lapsed' && verdict.reason === 'below-least-sample') this.add({ grant, role, cause: 'below-least-sample', count: 1 }, 'sum');
  }

  entries(): UnmeasuredEntry[] {
    return [...this.#found.values()];
  }
}

/** The firing's `learning` part: every proposal, every lapse against the firing before, and every gap (R11). */
export function deriveLearning(input: LearningInput): LearningCoverage {
  const uses = new Map<RunId, RunUses>(input.runs.map((r) => [r.runId, usesOf(r)]));
  const nightlyRoles = new Set<RoleId>(input.nightly.seats.map((s) => s.role));
  const nightlyHosts = new Map<RoleId, Set<string>>();
  for (const seat of input.nightly.seats) nightlyHosts.set(seat.role, new Set([...(nightlyHosts.get(seat.role) ?? []), ...seat.hosts.map(lower)]));
  const d: Derivation = { input, uses, nightlyRoles, nightlyHosts };

  const proposals: LearningProposal[] = [];
  const gaps = new Gaps();
  for (const target of grantTargets(input.policy)) {
    const verdict = grantVerdict(d, target);
    if (verdict.kind === 'proposed') proposals.push(verdict.proposal);
    gaps.note(target, verdict);
  }

  const { byRole: byGroup, unattributed, ambiguous } = groups(input.runs);
  if (ambiguous > 0) gaps.add({ grant: 'denial', role: null, cause: 'role-not-recorded', count: ambiguous }, 'sum');
  let unsettledTasks = 0;
  for (const [k, tasks] of [...byGroup.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const [role = '', station = ''] = k.split('\u0000');
    const keys = new Set(tasks.flatMap((t) => [...t.met.keys()]));
    if (keys.size === 0) continue;
    unsettledTasks += tasks.filter((t) => t.settled === 'unsettled').length;
    for (const key of [...keys].sort()) {
      const target = denialTarget(role as RoleId, station as StationId, key);
      const verdict = denialVerdict(input, tasks, target);
      if (verdict.kind === 'proposed') proposals.push(verdict.proposal);
      gaps.note(target, verdict);
    }
  }

  // What lapsed: each proposal the firing before derived and this one does not, with the reason this firing reads (I2).
  const ids = new Set(proposals.map((p) => p.id));
  const lapsed: Array<{ id: string; target: ProposalTarget; reason: LapseReason }> = [];
  for (const prior of input.prior?.learning.proposals ?? []) {
    if (ids.has(prior.id)) continue;
    const verdict = prior.kind === 'remove-grant'
      ? grantVerdict(d, prior.target)
      : denialVerdict(input, byGroup.get(stationKey(prior.target.role, prior.target.station)), prior.target);
    const reason: LapseReason = verdict.kind === 'lapsed' ? verdict.reason : 'not-measured';
    lapsed.push({ id: prior.id, target: prior.target, reason });
  }

  return {
    window: input.window,
    leastSample: input.leastSample,
    policySha256: input.policySha256,
    read: { runs: input.listed, admitted: input.runs.length, nightly: input.nightly.read },
    proposals: proposals.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    lapsed: lapsed.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    notMeasured: unmeasured(input.policy, gaps),
    unsettledTasks,
    unattributedTasks: unattributed,
    comparedWith: input.prior === null ? 'none' : { record: input.prior.record },
    collectedBy: 'runtime',
  };
}

