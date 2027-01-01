/**
 * The ten station contracts, and the table's own rules checked at run time.
 *
 * Two stations are narrower than `StationContract` by type. `test-design` is
 * granted the locked spec and nothing else: acceptance tests written by a seat
 * that has seen the plan, the repository, or the conversation are tests of the
 * implementation it expects, not of the capability (I3). A review seat is never
 * granted `author-narrative` or `plan`: a reviewer handed the author's account
 * of the work grades the account (I6). A table that widens either does not
 * compile, and `contractTableProblems` refuses the same widening in a table
 * that reached the runtime past the compiler.
 *
 * M1 enters stations 1-8. `observe` and `learn` have contracts so the table is
 * total, and the line never enters them.
 */
import type { DriverCapability } from '../driver/contract.js';
import { isApprovalOutcome, isModelTier, STATION_IDS } from '../policy/constants.js';
import type { RoleId, StationId, TaskId } from '../run/types.js';
import type { ContextGrant, CriticContract, DraftSeat, DraftStation, StationContract, WriteBoundary } from './types.js';

/** Grants a review seat may never hold (I6). */
export type ReviewForbiddenGrant = 'author-narrative' | 'plan';

export const REVIEW_FORBIDDEN_GRANTS: readonly ReviewForbiddenGrant[] = Object.freeze(['author-narrative', 'plan']);

/** The one grant `test-design` holds (I3). */
export const TEST_DESIGN_CONTEXT: readonly ['locked-spec'] = Object.freeze(['locked-spec'] as const);

/**
 * The table's shape. Keyed by the closed station union, so a missing station
 * is a compile error; `test-design` and `review` narrow `allowedContext`.
 */
export interface StationContractTable {
  readonly intake: StationContract;
  readonly spec: StationContract;
  readonly 'test-design': StationContract & { readonly allowedContext: ['locked-spec'] };
  readonly plan: StationContract;
  readonly build: StationContract;
  readonly verify: StationContract;
  readonly review: StationContract & { readonly allowedContext: Array<Exclude<ContextGrant, ReviewForbiddenGrant>> };
  readonly integrate: StationContract;
  readonly observe: StationContract;
  readonly learn: StationContract;
}

/** The stations M1 runs, in order. */
export const M1_STATIONS: readonly StationId[] = Object.freeze([
  'intake', 'spec', 'test-design', 'plan', 'build', 'verify', 'review', 'integrate',
]);

/**
 * Where a driver runs a task. `spec`, `test-design` and `plan` seat a drafter
 * when the run was admitted without that station's artifact, and otherwise
 * lock what was admitted with no driver at all (R19, R5a). Every other
 * station is the runtime's own work and requires nothing of a driver.
 */
export type AgentStation = 'spec' | 'test-design' | 'plan' | 'build' | 'review';

export const AGENT_STATIONS: readonly AgentStation[] = Object.freeze(['spec', 'test-design', 'plan', 'build', 'review']);

export function isAgentStation(station: StationId): station is AgentStation {
  return station === 'spec' || station === 'test-design' || station === 'plan' || station === 'build' || station === 'review';
}

/** The stations a drafter may be seated at, in line order (R19, R5a). */
export const DRAFT_STATIONS: readonly DraftStation[] = Object.freeze(['spec', 'test-design', 'plan']);

export function isDraftStation(station: StationId): station is DraftStation {
  return station === 'spec' || station === 'test-design' || station === 'plan';
}

/**
 * The fixed role each drafting seat runs under (D-A-RC-06). Fixed, so a task
 * graph cannot seat a drafter under some other role's instructions, and the
 * policy grants each seat's scope under this name.
 */
export const DRAFT_ROLES: Readonly<Record<DraftStation, Readonly<Record<DraftSeat, RoleId>>>> = Object.freeze({
  spec: Object.freeze({ drafter: 'spec-drafter' as RoleId, critic: 'spec-critic' as RoleId }),
  'test-design': Object.freeze({ drafter: 'test-drafter' as RoleId, critic: 'test-critic' as RoleId }),
  plan: Object.freeze({ drafter: 'planner' as RoleId, critic: 'plan-critic' as RoleId }),
});

/**
 * The task id a drafting seat is counted under in run state: its attempts,
 * retries, starts, result, and usage, exactly as a graph task's are (R19).
 * A graph may not name one (`parseGraph` refuses it).
 */
export function seatTaskId(station: DraftStation, seat: DraftSeat): TaskId {
  return `${station}.${seat}` as TaskId;
}

/** The roles the two review seats run under, whatever role their task names (D-A-RC-06, R9). */
export const REVIEWER_ROLE = 'reviewer' as RoleId;
export const SECURITY_REVIEWER_ROLE = 'security-reviewer' as RoleId;

/** The roles a build task may not name: an author running as a reviewer would be the identity that reviews it (R9). */
export const REVIEWING_ROLES: readonly RoleId[] = Object.freeze([REVIEWER_ROLE, SECURITY_REVIEWER_ROLE]);

/**
 * The suffix of the security seat `parseGraph` derives beside every review
 * task (R9). A graph may not name a task ending in it.
 */
export const SECURITY_SEAT_SUFFIX = '.security';

/** The security seat beside review task `review`. */
export function securitySeatId(review: TaskId): TaskId {
  return `${review}${SECURITY_SEAT_SUFFIX}` as TaskId;
}

/**
 * The infix of a review panel's later seats, which `parseGraph` derives
 * beside a review task as `<review>.panel-<n>`, n from 2 (R31). Seat one
 * keeps the review task's id. A graph may not name an id ending
 * `.panel-` and digits.
 */
export const PANEL_SEAT_INFIX = '.panel-';

const PANEL_SEAT = /^(.+)\.panel-([0-9]+)$/u;

/** Panel seat `seat` (2 or more) beside review task `review`. */
export function panelSeatId(review: TaskId, seat: number): TaskId {
  if (!Number.isSafeInteger(seat) || seat < 2) throw new Error(`station contracts: panel seat ${String(seat)} is not a later seat; seat one is the review task itself`);
  return `${review}${PANEL_SEAT_INFIX}${String(seat)}` as TaskId;
}

/** Whether `id` has the form of a panel seat's id, compared without case as task ids are (D-R106-03). */
export function isPanelSeatId(id: string): boolean {
  return PANEL_SEAT.test(id.toLowerCase());
}

/**
 * Which seat of its panel a review-station task fills, from 1, and the
 * review task the panel belongs to: a derived later seat names both in its
 * id; any other review task is seat one of its own panel.
 */
export function panelSeatOf(task: { readonly id: TaskId; readonly station: StationId }): { readonly review: TaskId; readonly seat: number } | null {
  if (task.station !== 'review' || isSecuritySeat(task)) return null;
  const match = PANEL_SEAT.exec(task.id);
  if (match === null) return { review: task.id, seat: 1 };
  return { review: match[1] as TaskId, seat: Number(match[2]) };
}

/** Whether `task` is a security seat `parseGraph` derived, rather than a review task the graph named. */
export function isSecuritySeat(task: { readonly id: TaskId; readonly station: StationId }): boolean {
  return task.station === 'review' && task.id.endsWith(SECURITY_SEAT_SUFFIX);
}

/**
 * What the security seat may be given: the locked spec, with the spec's
 * security part (R17), the diff, and the evidence bundle, where the security
 * checks' findings arrive (R9). Never the acceptance tests, the narrative, or
 * the plan.
 */
export const SECURITY_SEAT_GRANTS: readonly ContextGrant[] = Object.freeze(['locked-spec', 'diff', 'evidence-bundle']);

/**
 * The security seat's contract: the review contract with its grants cut to
 * `SECURITY_SEAT_GRANTS`. Cut, never added to, so the seat is never given
 * anything the review seat is not.
 */
export function securitySeatContract(review: StationContract): StationContract {
  if (review.id !== 'review') throw new Error(`station contracts: a security seat sits at review, not ${review.id}`);
  return { ...review, allowedContext: review.allowedContext.filter((grant) => SECURITY_SEAT_GRANTS.includes(grant)) };
}

/**
 * The review task the runtime adds to a drafted graph, covering every build
 * task (R5a, D-A-GD-03). A drafted graph may not name it: which work is
 * reviewed is not the planner's to arrange (I3).
 */
export const DERIVED_REVIEW_TASK_ID = 'review' as TaskId;

/** Every seat task id, so a graph that names one is refused and a scan of run state finds them. */
export const SEAT_TASK_IDS: readonly TaskId[] = Object.freeze(
  DRAFT_STATIONS.flatMap((station) => (['drafter', 'critic'] as const).map((seat) => seatTaskId(station, seat))),
);

/** Stations whose own work is to lock artifacts: every transition from the first of them on re-verifies the locks (I3). */
export const LOCKING_STATIONS: readonly StationId[] = Object.freeze(['spec', 'test-design', 'plan']);

function boundary(workspaceGlobs: string[]): WriteBoundary {
  return { workspaceGlobs, vault: 'never', protectedPathPolicy: 'escalate' };
}

/**
 * The runtime's own stations. A driver never runs at one, so it requires no
 * capability and has no iteration budget to spend; `retry` bounds a sandbox
 * that fails to provision where the station uses one.
 */
function runtimeStation(id: StationId, allowedContext: ContextGrant[], approval: 'auto' | 'human-required' = 'auto'): StationContract {
  return {
    id,
    requires: [],
    allowedContext,
    tier: 'fast',
    writeBoundary: boundary([]),
    maxIterations: 1,
    retry: { max: 2, backoffMs: 100 },
    exitGate: { requiredChecks: [], requiresPanel: false, approval },
  };
}

/**
 * `requires: ['parallelism']` at the agent stations is a real requirement,
 * not a placeholder: the line runs a task through the driver, and a driver
 * that declares it can run no task at a time cannot run this one.
 *
 * `spec` and `test-design` are the drafters' (R19). A run admitted with the
 * station's artifact seats no drafter and the station locks it as before, so
 * nothing here applies to it. The spec drafter is granted the intent and the
 * base; the test drafter the locked spec alone (I3). Each may write only its
 * draft's paths: `.drafts/` for the spec, and for the tests the spec's test
 * directory, which no static glob names, so `**` here and the runtime reads
 * the test directory and the manifest alone. Three attempts at each.
 *
 * `plan` is the planner's where the run was admitted to draft its graph
 * (R5a): the locked spec, the base, and the target's instructions, never the
 * intent or the acceptance tests as context (D-A-GD-06, I7), writing
 * `.drafts/` alone. A run admitted with a graph file seats nobody there.
 *
 * `repo-instructions` is first wherever it is allowed, so a granted seat's
 * set renders after its role and before the rest of its context; it is
 * allowed at `spec`, `plan`, `build`, and `review`, and never at
 * `test-design`, whose seat sees the locked spec alone (A-R24-01).
 *
 * `integrate` states `human-required` as its own floor. M1 claims no
 * lights-off autonomy, and the effective approval is the stricter of this and
 * the policy cell, so no policy relaxes it (D-P4-03).
 */
export const STATION_CONTRACTS: StationContractTable = {
  intake: runtimeStation('intake', ['conversation']),
  spec: drafterStation('spec', ['repo-instructions', 'intent', 'base-repo-readonly'], ['.drafts/**']),
  'test-design': { ...drafterStation('test-design', [], ['**']), allowedContext: ['locked-spec'] },
  plan: drafterStation('plan', ['repo-instructions', 'locked-spec', 'base-repo-readonly'], ['.drafts/**']),
  build: {
    id: 'build',
    requires: ['parallelism'],
    // The approved mockup follows the spec it illustrates, under a grant of its own (A-R75-03).
    allowedContext: ['repo-instructions', 'locked-spec', 'mockup', 'acceptance-tests', 'task-graph', 'base-repo-readonly'],
    tier: 'standard',
    writeBoundary: boundary(['**']),
    maxIterations: 3,
    retry: { max: 2, backoffMs: 100 },
    exitGate: { requiredChecks: [], requiresPanel: false, approval: 'auto' },
  },
  verify: runtimeStation('verify', []),
  review: {
    id: 'review',
    requires: ['parallelism'],
    allowedContext: ['repo-instructions', 'locked-spec', 'acceptance-tests', 'diff', 'evidence-bundle'],
    tier: 'deep',
    writeBoundary: boundary([]),
    maxIterations: 1,
    retry: { max: 2, backoffMs: 100 },
    exitGate: { requiredChecks: [], requiresPanel: false, approval: 'auto' },
  },
  integrate: runtimeStation('integrate', ['evidence-bundle', 'diff'], 'human-required'),
  observe: runtimeStation('observe', ['evidence-bundle']),
  learn: runtimeStation('learn', ['evidence-bundle']),
};

deepFreeze(STATION_CONTRACTS);

/** The grants a `test-design` critic holds: the locked spec, the draft, and the rubric, and nothing that has seen the repository (I3). */
export const TEST_CRITIC_CONTEXT: readonly ['locked-spec', 'draft', 'rubric'] = Object.freeze(['locked-spec', 'draft', 'rubric'] as const);

/** The critic seats' table; `test-design`'s is narrowed to its three grants by type. */
export interface CriticContractTable {
  readonly spec: CriticContract;
  readonly 'test-design': CriticContract & { readonly allowedContext: ['locked-spec', 'draft', 'rubric'] };
  readonly plan: CriticContract;
}

/**
 * Each critic is granted what its drafter was, the recorded draft, and the
 * rubric, and writes nothing: its tree is mounted read-only (R19). The
 * locked-spec-alone rule refuses those two extra grants for any other seat at
 * `test-design`.
 */
export const CRITIC_CONTRACTS: CriticContractTable = {
  spec: {
    station: 'spec',
    requires: ['parallelism'],
    allowedContext: ['repo-instructions', 'intent', 'base-repo-readonly', 'draft', 'rubric'],
    writeBoundary: { workspaceGlobs: [], vault: 'never', protectedPathPolicy: 'escalate' },
    retry: { max: 2, backoffMs: 100 },
  },
  'test-design': {
    station: 'test-design',
    requires: ['parallelism'],
    allowedContext: ['locked-spec', 'draft', 'rubric'],
    writeBoundary: { workspaceGlobs: [], vault: 'never', protectedPathPolicy: 'escalate' },
    retry: { max: 2, backoffMs: 100 },
  },
  plan: {
    station: 'plan',
    requires: ['parallelism'],
    allowedContext: ['repo-instructions', 'locked-spec', 'base-repo-readonly', 'draft', 'rubric'],
    writeBoundary: { workspaceGlobs: [], vault: 'never', protectedPathPolicy: 'escalate' },
    retry: { max: 2, backoffMs: 100 },
  },
};

deepFreeze(CRITIC_CONTRACTS);

function drafterStation(id: DraftStation, allowedContext: ContextGrant[], workspaceGlobs: string[]): StationContract {
  return {
    id,
    requires: ['parallelism'],
    allowedContext,
    tier: 'deep',
    writeBoundary: boundary(workspaceGlobs),
    maxIterations: 3,
    retry: { max: 2, backoffMs: 100 },
    exitGate: { requiredChecks: [], requiresPanel: false, approval: 'auto' },
  };
}

function deepFreeze(value: object): void {
  for (const inner of Object.values(value as Record<string, unknown>)) {
    if (typeof inner === 'object' && inner !== null) deepFreeze(inner);
  }
  Object.freeze(value);
}

export interface ContractProblem {
  readonly station: string;
  readonly message: string;
}

const CAPABILITY_KEYS: ReadonlySet<DriverCapability> = new Set<DriverCapability>([
  'subagents', 'hooks', 'mcp', 'parallelism', 'computerUse', 'steering', 'stablePrefixCaching',
]);

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Every way a table breaks the rules its type states, checked on the values.
 * The type is a compiler claim, and a table that reached the runtime through
 * an assertion otherwise carries a widened review seat straight into a prompt
 * (D-P3-14: no type is part of the security argument). Empty when the table
 * holds.
 */
export function contractTableProblems(table: StationContractTable): ContractProblem[] {
  const problems: ContractProblem[] = [];
  const report = (station: string, message: string): void => {
    problems.push({ station, message });
  };
  for (const station of STATION_IDS) {
    const contract: unknown = Object.hasOwn(table, station) ? table[station] : undefined;
    if (typeof contract !== 'object' || contract === null) {
      report(station, 'the table has no contract for this station');
      continue;
    }
    const c = contract as Partial<Record<keyof StationContract, unknown>>;
    if (c.id !== station) report(station, `the contract is filed under '${station}' but names '${String(c.id)}'`);
    const requires: readonly unknown[] = Array.isArray(c.requires) ? c.requires : [];
    if (!Array.isArray(c.requires)) report(station, 'requires is not a list');
    for (const capability of requires) {
      if (typeof capability !== 'string' || !CAPABILITY_KEYS.has(capability as DriverCapability)) {
        report(station, `requires '${String(capability)}', which is not a driver capability`);
      }
    }
    if (!isAgentStation(station) && requires.length > 0) {
      report(station, 'no driver runs at this station, so it cannot require a driver capability');
    }
    const context: readonly unknown[] = Array.isArray(c.allowedContext) ? c.allowedContext : [];
    if (!Array.isArray(c.allowedContext)) report(station, 'allowedContext is not a list');
    if (station === 'test-design' && !(context.length === 1 && context[0] === 'locked-spec')) {
      report(station, `test-design may be granted the locked spec alone; it is granted [${context.map(String).join(', ')}]`);
    }
    // The approved mockup reaches the builder and no other seat (A-R75-03).
    if (station !== 'build' && context.includes('mockup')) report(station, "the mockup is granted at build and nowhere else");
    if (station === 'review') {
      for (const grant of context) {
        if (REVIEW_FORBIDDEN_GRANTS.includes(grant as ReviewForbiddenGrant)) {
          report(station, `a review seat is never granted '${String(grant)}'`);
        }
      }
    }
    if (!isModelTier(c.tier)) report(station, `tier '${String(c.tier)}' is not a model tier`);
    const writes = c.writeBoundary as Partial<Record<keyof WriteBoundary, unknown>> | undefined;
    if (writes?.vault !== 'never') report(station, 'the write boundary must deny the Vault');
    if (writes?.protectedPathPolicy !== 'escalate') report(station, 'protected paths must escalate');
    if (!(isNonNegativeInteger(c.maxIterations) && c.maxIterations >= 1)) {
      report(station, 'maxIterations must be a positive integer; a task that may never be attempted cannot pass');
    }
    const retry = c.retry as { max?: unknown; backoffMs?: unknown } | undefined;
    if (retry === undefined || !isNonNegativeInteger(retry.max) || !isNonNegativeInteger(retry.backoffMs)) {
      report(station, 'retry.max and retry.backoffMs must be non-negative integers');
    }
    const gate = c.exitGate as { requiredChecks?: unknown; requiresPanel?: unknown; approval?: unknown } | undefined;
    if (!Array.isArray(gate?.requiredChecks)) report(station, 'exitGate.requiredChecks is not a list');
    if (!isApprovalOutcome(gate?.approval)) report(station, `exitGate.approval '${String(gate?.approval)}' is not an approval outcome`);
    // A panel is of the review seat (A-R31-03); at any other station the line runs, nothing seats one.
    if (gate?.requiresPanel !== false && !(station === 'review' && gate?.requiresPanel === true) && M1_STATIONS.includes(station)) {
      report(station, 'requires a review panel, and M1 has none; a panel of one reviewer is not a panel');
    }
  }
  return problems;
}

/**
 * Every way the critic table breaks its rules, checked on the values as the
 * station table is: a critic that can write, a critic granted anything its
 * drafter is not beyond the draft and the rubric, or a `test-design` critic
 * granted anything beyond the locked spec, the draft, and the rubric.
 */
export function criticContractProblems(table: CriticContractTable, drafters: StationContractTable = STATION_CONTRACTS): ContractProblem[] {
  const problems: ContractProblem[] = [];
  for (const station of DRAFT_STATIONS) {
    const contract: unknown = Object.hasOwn(table, station) ? table[station] : undefined;
    if (typeof contract !== 'object' || contract === null) {
      problems.push({ station, message: 'the critic table has no contract for this station' });
      continue;
    }
    const c = contract as Partial<Record<keyof CriticContract, unknown>>;
    if (c.station !== station) problems.push({ station, message: `the critic contract is filed under '${station}' but names '${String(c.station)}'` });
    const writes = c.writeBoundary as Partial<Record<keyof WriteBoundary, unknown>> | undefined;
    if (!Array.isArray(writes?.workspaceGlobs) || writes.workspaceGlobs.length > 0) problems.push({ station, message: 'a critic writes nothing' });
    if (writes?.vault !== 'never') problems.push({ station, message: 'the write boundary must deny the Vault' });
    const context: readonly unknown[] = Array.isArray(c.allowedContext) ? c.allowedContext : [];
    const drafter = drafters[station].allowedContext;
    for (const grant of context) {
      if (!drafter.includes(grant as ContextGrant) && grant !== 'draft' && grant !== 'rubric') {
        problems.push({ station, message: `a critic is granted what its drafter is, the draft, and the rubric; not '${String(grant)}'` });
      }
    }
    if (station === 'test-design' && !(context.length === TEST_CRITIC_CONTEXT.length && TEST_CRITIC_CONTEXT.every((g, i) => context[i] === g))) {
      problems.push({ station, message: `the test-design critic may be granted the locked spec, the draft, and the rubric alone; it is granted [${context.map(String).join(', ')}]` });
    }
  }
  return problems;
}
