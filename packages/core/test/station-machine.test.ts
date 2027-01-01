/**
 * The station machine's pure functions. The registry holds the invariant
 * assertions, which drive the line end to end; what is here is each rule on
 * its own, including the ones the line cannot reach yet (L3).
 */
import { describe, expect, test } from 'vitest';
import {
  approvalKey,
  MOCKUP_ESCALATION,
  DRAFT_ROLES,
  DRAFT_STATIONS,
  isAgentStation,
  SEAT_TASK_IDS,
  capabilityRefusal,
  contractTableProblems,
  CRITIC_CONTRACTS,
  criticContractProblems,
  DEFAULT_POLICY_DOCUMENT,
  draftsRejected,
  gradeOf,
  grantClears,
  seatTask,
  effectiveApproval,
  grantedContext,
  isBackward,
  locksHeldLeaving,
  M1_STATIONS,
  missingCapability,
  nextStep,
  type StepLimits,
  seatReviewer,
  STATION_CONTRACTS,
  stationCapRefusal,
  StrictPolicyEngine,
  StubDriver,
  successor,
  transition,
  type ApprovalOutcome,
  type AutonomyLevel,
  type ModelFamily,
  type ModelIdentity,
  type Policy,
  type RoleId,
  type RunId,
  type RunState,
  type SeatIdentity,
  type StationContractTable,
  type Task,
  type TaskGraph,
  type TaskId,
  RETRY_MESSAGE_LIMIT,
  retrySuffix,
} from '../src/index.js';

const engine = new StrictPolicyEngine();
const runId = 'run-machine' as RunId;

function policyWith(cells: Record<string, ApprovalOutcome> = {}, stationCaps: Policy['stationCaps'] = {}): Policy {
  return engine.resolvePolicy({ ...DEFAULT_POLICY_DOCUMENT, approvals: cells, stationCaps });
}

function identity(family: string): ModelIdentity {
  return { provider: 'p', family: family as ModelFamily, model: 'm', version: '1' };
}

function task(id: string, station: 'build' | 'review', dependsOn: string[] = []): Task {
  return {
    id: id as TaskId,
    runId,
    station,
    role: (station === 'build' ? 'builder' : 'reviewer') as RoleId,
    dependsOn: dependsOn.map((d) => d as TaskId),
    baseCommit: 'c',
    dependencySet: ['**'],
    worktreePath: '/w',
    attempt: 1,
    objective: null,
  };
}

const ONE_AT_A_TIME: StepLimits = { maxParallelTasks: 1, maxConflictRetries: 0 };

const GRAPH: TaskGraph = { tasks: [task('a', 'build'), task('b', 'build', ['a']), task('r', 'review', ['a', 'b'])], edges: [] };

function state(overrides: Partial<RunState> = {}): RunState {
  return {
    runId,
    admission: { runId, kind: 'admission', hash: '0'.repeat(64) },
    station: 'intake',
    stations: [],
    phase: 'working',
    tasks: {},
    attempts: {},
    results: {},
    evidenceRefs: [],
    violations: [],
    approvals: [],
    reviews: [],
    usage: [],
    cancelled: null,
    halted: null,
    narrowed: null,
    drafts: {},
    version: '1',
    ...overrides,
  };
}

describe('the contract table', () => {
  test('holds its own rules: no problems, every M1 station present, observe and learn never entered', () => {
    expect(contractTableProblems(STATION_CONTRACTS)).toEqual([]);
    expect(M1_STATIONS).toHaveLength(8);
    expect(successor('integrate')).toBe('observe');
  });

  test('is frozen: a caller cannot widen a seat at run time', () => {
    expect(() => {
      (STATION_CONTRACTS.review.allowedContext as string[]).push('author-narrative');
    }).toThrow();
  });

  test('a table widened past the compiler is refused, naming each rule it breaks', () => {
    const widened = {
      ...STATION_CONTRACTS,
      'test-design': { ...STATION_CONTRACTS['test-design'], allowedContext: ['locked-spec', 'plan'] },
      review: { ...STATION_CONTRACTS.review, allowedContext: ['diff', 'author-narrative'] },
      intake: { ...STATION_CONTRACTS.intake, requires: ['hooks'] },
      verify: { ...STATION_CONTRACTS.verify, exitGate: { ...STATION_CONTRACTS.verify.exitGate, requiresPanel: true } },
    } as unknown as StationContractTable;
    const problems = contractTableProblems(widened).map((p) => `${p.station}: ${p.message}`);
    expect(problems).toEqual([
      expect.stringMatching(/^intake: no driver runs/),
      expect.stringMatching(/^test-design: .*locked spec alone/),
      expect.stringMatching(/^verify: requires a review panel/),
      expect.stringMatching(/^review: .*never granted 'author-narrative'/),
    ]);
  });
});

describe('capabilities (I5)', () => {
  const caps = new StubDriver().capabilities();

  test('parallelism is a count: missing below one, present at one', () => {
    expect(missingCapability(STATION_CONTRACTS.build, caps)).toBeUndefined();
    expect(missingCapability(STATION_CONTRACTS.build, { ...caps, parallelism: 0 })).toBe('parallelism');
    expect(missingCapability(STATION_CONTRACTS.build, { ...caps, parallelism: Number.NaN })).toBe('parallelism');
  });

  test('a boolean capability is missing unless it is exactly true, and the refusal names the station and capability', () => {
    const contract = { ...STATION_CONTRACTS.build, requires: ['hooks' as const] };
    expect(capabilityRefusal(contract, caps)).toMatchObject({ ok: false, reason: 'capability-missing', station: 'build', capability: 'hooks' });
    expect(capabilityRefusal(contract, { ...caps, hooks: 'yes' as unknown as boolean })).toMatchObject({ capability: 'hooks' });
    expect(capabilityRefusal(contract, { ...caps, hooks: true })).toBeUndefined();
  });
});

describe('approvals (I4)', () => {
  test('the effective approval is the stricter of the contract floor and the policy cell', () => {
    const auto = policyWith({ 'integrate:2': 'auto', 'build:2': 'auto', 'review:2': 'blocked' });
    expect(effectiveApproval(STATION_CONTRACTS.integrate, auto, 2, [])).toBe('human-required');
    expect(effectiveApproval(STATION_CONTRACTS.build, auto, 2, [])).toBe('auto');
    expect(effectiveApproval(STATION_CONTRACTS.review, auto, 2, [])).toBe('blocked');
    expect(effectiveApproval(STATION_CONTRACTS.build, policyWith(), 2, [])).toBe('human-required');
  });

  test('a touched protected path raises an auto exit to human-required and leaves blocked blocked', () => {
    const cells = policyWith({ 'build:1': 'auto', 'review:1': 'blocked' });
    expect(effectiveApproval(STATION_CONTRACTS.build, cells, 1, ['.github/workflows/ci.yml'])).toBe('human-required');
    expect(effectiveApproval(STATION_CONTRACTS.review, cells, 1, ['.github/workflows/ci.yml'])).toBe('blocked');
  });

  test('a cell that is missing reads human-required, and one that is not an outcome reads blocked', () => {
    const forged = { ...policyWith(), approvals: { 'build:1': 'yes' } } as unknown as Policy;
    expect(effectiveApproval(STATION_CONTRACTS.build, forged, 1, [])).toBe('blocked');
    expect(effectiveApproval(STATION_CONTRACTS.spec, forged, 1, [])).toBe('human-required');
  });
});

describe('the drafted floor (R19)', () => {
  const base = { level: 1 as AutonomyLevel, tampered: [], grants: [], protectedPathsTouched: [], tamperFindings: [] };
  const draft = { sha256: 'a'.repeat(64), attempt: 1 };
  const autoEverywhere = policyWith(Object.fromEntries([0, 1, 2, 3].map((level) => [`spec:${String(level)}`, 'auto'])));

  test('a drafted exit is human-required at L0, L1, and L3 under a cell of auto, and auto at L2 only with nothing failed', () => {
    for (const level of [0, 1, 3] as const) {
      expect(effectiveApproval(STATION_CONTRACTS.spec, autoEverywhere, level, [], { draft, failed: [] })).toBe('human-required');
      // The same cell with the artifact supplied is unaffected.
      expect(effectiveApproval(STATION_CONTRACTS.spec, autoEverywhere, level, [])).toBe('auto');
    }
    expect(effectiveApproval(STATION_CONTRACTS.spec, autoEverywhere, 2, [], { draft, failed: [] })).toBe('auto');
    expect(effectiveApproval(STATION_CONTRACTS.spec, autoEverywhere, 2, [], { draft, failed: ['no-open-question'] })).toBe('human-required');
    // The floor never loosens a cell: human-required and blocked stand.
    expect(effectiveApproval(STATION_CONTRACTS.spec, policyWith({ 'spec:2': 'blocked' }), 2, [], { draft, failed: [] })).toBe('blocked');
    expect(effectiveApproval(STATION_CONTRACTS.spec, policyWith(), 2, [], { draft, failed: [] })).toBe('human-required');
  });

  test('a drafted spec whose mockup was not asked about is raised as though one were owed; told none is, it advances (R75 review, gemini-3)', () => {
    const input = { ...base, level: 2 as const, from: 'spec' as const, to: 'test-design' as const, policy: autoEverywhere, draft: { draft, failed: [] } };
    expect(transition(input)).toMatchObject({ reason: 'approval-required', key: 'spec:2', escalations: [MOCKUP_ESCALATION] });
    expect(transition({ ...input, mockupOwed: true })).toMatchObject({ reason: 'approval-required', escalations: [MOCKUP_ESCALATION] });
    expect(transition({ ...input, mockupOwed: false })).toEqual({ ok: true, next: 'test-design', spends: null });
    // A supplied spec owes none, and no other exit reads the field.
    const { draft: _, ...supplied } = input;
    expect(transition(supplied)).toEqual({ ok: true, next: 'test-design', spends: null });
  });

  test('a grant clears only the draft and attempt it names, and an undrafted grant no draft', () => {
    const grant = { key: approvalKey('spec', 1), approvedBy: 'm', approvedAt: 't', usedAt: null, draft };
    expect(grantClears(grant, 'spec:1', draft)).toBe(true);
    expect(grantClears(grant, 'spec:1', { ...draft, sha256: 'b'.repeat(64) })).toBe(false);
    expect(grantClears(grant, 'spec:1', { ...draft, attempt: 2 })).toBe(false);
    expect(grantClears(grant, 'spec:1', null)).toBe(false);
    expect(grantClears({ ...grant, draft: null }, 'spec:1', draft)).toBe(false);
    const waits = transition({ ...base, from: 'spec', to: 'test-design', policy: autoEverywhere, draft: { draft, failed: [] } });
    expect(waits).toMatchObject({ reason: 'approval-required', key: 'spec:1' });
    expect(transition({ ...base, from: 'spec', to: 'test-design', policy: autoEverywhere, draft: { draft, failed: [] }, grants: [grant] })).toEqual({ ok: true, next: 'test-design', spends: 'spec:1' });
  });

  test('grades: another family, another model of the family, or the same model', () => {
    expect(gradeOf(identity('claude'), identity('gpt'))).toBe('different-family');
    expect(gradeOf(identity('claude'), { ...identity('claude'), model: 'other' })).toBe('different-model');
    expect(gradeOf(identity('claude'), identity('claude'))).toBe('same-model');
  });

  test('the critic table holds its rules, and a test-design critic widened past its three grants is a problem', () => {
    expect(criticContractProblems(CRITIC_CONTRACTS)).toEqual([]);
    const widened = { ...CRITIC_CONTRACTS, 'test-design': { ...CRITIC_CONTRACTS['test-design'], allowedContext: ['locked-spec', 'draft', 'rubric', 'base-repo-readonly'] } } as unknown as typeof CRITIC_CONTRACTS;
    expect(criticContractProblems(widened).map((p) => p.station)).toContain('test-design');
  });

  test('a parked seat and a rejected last draft both refuse the run', () => {
    const graph: TaskGraph = { tasks: [], edges: [] };
    const seat = seatTask(state(), 'spec', 'drafter');
    expect(nextStep(state({ station: 'spec', tasks: { [seat.id]: 'parked' }, attempts: { [seat.id]: { iterations: 1, retries: 3, starts: 3, conflicts: [], parkedFor: 'retries-exhausted' } } }), graph, ONE_AT_A_TIME))
      .toMatchObject({ kind: 'refuse', refusal: { reason: 'parked', task: 'spec.drafter', cause: 'retries-exhausted' } });
    expect(nextStep(state({ station: 'spec', drafts: { spec: { attempts: [], locked: null, parked: true } } }), graph, ONE_AT_A_TIME))
      .toEqual({ kind: 'refuse', refusal: draftsRejected('spec') });
  });
});

describe('transition', () => {
  const base = { level: 1 as AutonomyLevel, tampered: [], grants: [], protectedPathsTouched: [], tamperFindings: [] };

  test('a tampered lock refuses whatever the approval says', () => {
    const t = transition({ ...base, from: 'build', to: 'verify', policy: policyWith({ 'build:1': 'auto' }), tampered: [{ path: 'spec.md', expected: 'a', actual: 'b' }] });
    expect(t).toMatchObject({ ok: false, reason: 'lock-tamper', tampered: [{ path: 'spec.md' }] });
  });

  test('blocked refuses, human-required waits for exactly its key, auto advances', () => {
    expect(transition({ ...base, from: 'spec', to: 'test-design', policy: policyWith({ 'spec:1': 'blocked' }) })).toMatchObject({ reason: 'approval-blocked', key: 'spec:1' });
    const waits = policyWith({ 'spec:1': 'human-required' });
    expect(transition({ ...base, from: 'spec', to: 'test-design', policy: waits })).toMatchObject({ reason: 'approval-required', key: 'spec:1' });
    const wrong = [{ key: approvalKey('spec', 2), approvedBy: 'm', approvedAt: 't', usedAt: null, draft: null }];
    expect(transition({ ...base, from: 'spec', to: 'test-design', policy: waits, grants: wrong })).toMatchObject({ reason: 'approval-required' });
    const right = [{ key: approvalKey('spec', 1), approvedBy: 'm', approvedAt: 't', usedAt: null, draft: null }];
    expect(transition({ ...base, from: 'spec', to: 'test-design', policy: waits, grants: right })).toEqual({ ok: true, next: 'test-design', spends: 'spec:1' });
    // A grant already spent is not a standing approval of the next visit (A-P4-04).
    const spent = [{ key: approvalKey('spec', 1), approvedBy: 'm', approvedAt: 't', usedAt: 't', draft: null }];
    expect(transition({ ...base, from: 'spec', to: 'test-design', policy: waits, grants: spent })).toMatchObject({ reason: 'approval-required', key: 'spec:1' });
    expect(transition({ ...base, from: 'spec', to: 'test-design', policy: policyWith({ 'spec:1': 'auto' }) })).toEqual({ ok: true, next: 'test-design', spends: null });
  });

  test('a review exit handed no classification waits for every class that requires a person; one handed an empty one does not (R73)', () => {
    const riskClasses = { gate: { paths: ['a/**'], approval: 'human-required' }, deep: { paths: ['b/**'], reviewTier: 'deep' } } as Policy['riskClasses'];
    const policy = { ...policyWith({ 'review:1': 'auto', 'verify:1': 'auto' }), riskClasses };
    const exit = { ...base, from: 'review', to: 'integrate', policy } as const;
    const unchecked = transition(exit);
    expect(unchecked).toMatchObject({ ok: false, reason: 'approval-required', key: 'review:1' });
    expect(unchecked.ok || unchecked.reason !== 'approval-required' ? [] : unchecked.escalations).toEqual(['risk class: gate (which classes the change touches was not checked)']);
    expect(transition({ ...exit, riskClasses: [] })).toMatchObject({ ok: true, next: 'integrate' });
    // The classes are the `review` exit's alone.
    expect(transition({ ...base, from: 'verify', to: 'review', policy })).toMatchObject({ ok: true, next: 'review' });
  });

  test('a rebuild is not an advance and needs no approval, but still refuses a tampered lock', () => {
    expect(isBackward('verify', 'build')).toBe(true);
    expect(transition({ ...base, from: 'verify', to: 'build', policy: policyWith({ 'verify:1': 'blocked' }) })).toEqual({ ok: true, next: 'build', spends: null });
  });

  test('locks are re-verified leaving spec and every station after it, and not leaving intake, where nothing is locked yet', () => {
    expect(locksHeldLeaving('intake')).toBe(false);
    for (const station of M1_STATIONS.slice(1)) expect(locksHeldLeaving(station)).toBe(true);
  });
});

describe('the review seat (I6)', () => {
  const as = (model: ReturnType<typeof identity>, role = 'builder', driver = 'stub@1'): SeatIdentity => ({ role: { id: role as RoleId, sha256: 'a'.repeat(64) }, driver, model });
  const authors = [as(identity('claude')), as(identity('gpt'))];
  const reviewer = (family: string): SeatIdentity => as(identity(family), 'reviewer');

  test('at L3 a reviewer sharing any author family is refused', () => {
    expect(seatReviewer('r' as TaskId, 'review', authors, reviewer('gpt'), 3)).toMatchObject({ ok: false, reason: 'same-family-reviewer', task: 'r', family: 'gpt' });
  });

  test.each([0, 1, 2] as const)('at L%i the same family is seated and recorded with its grade and kind', (level) => {
    expect(seatReviewer('r' as TaskId, 'security', authors, reviewer('claude'), level)).toMatchObject({ ok: true, seat: { kind: 'security', independence: 'same-model' } });
  });

  test('a reviewer of another family is independent at every level, and a seat with no author throws', () => {
    for (const level of [0, 1, 2, 3] as const) {
      expect(seatReviewer('r' as TaskId, 'review', authors, reviewer('gemini'), level)).toMatchObject({ ok: true, seat: { independence: 'different-family' } });
    }
    expect(() => seatReviewer('r' as TaskId, 'review', [], reviewer('gemini'), 1)).toThrow(/no author/);
  });

  test("an author's identity never fills the seat, and another role on the same driver and model is graded, not refused (R9)", () => {
    for (const level of [0, 1, 2, 3] as const) {
      expect(() => seatReviewer('r' as TaskId, 'review', authors, as(identity('claude')), level)).toThrow(/an author never reviews its own change/);
    }
    expect(seatReviewer('r' as TaskId, 'review', authors, as(identity('claude'), 'reviewer'), 1)).toMatchObject({ ok: true, seat: { independence: 'same-model' } });
  });

  test('an identity whose role or driver was not recorded is never read as different (A-R9-01)', () => {
    expect(() => seatReviewer('r' as TaskId, 'review', [{ ...as(identity('claude')), driver: null }], reviewer('gemini'), 1)).toThrow(/not recorded/);
    expect(() => seatReviewer('r' as TaskId, 'review', authors, { ...reviewer('gemini'), role: null }, 1)).toThrow(/not recorded/);
  });
});

describe('context', () => {
  const offered = { 'locked-spec': 'SPEC', 'author-narrative': 'NARRATIVE', plan: 'PLAN', 'acceptance-tests': 'TESTS', conversation: 'CHAT' };

  test('a seat receives the offered parts its contract grants and nothing else', () => {
    expect(grantedContext(STATION_CONTRACTS.review, offered).map((p) => p.grant)).toEqual(['locked-spec', 'acceptance-tests']);
    expect(grantedContext(STATION_CONTRACTS['test-design'], offered)).toEqual([{ grant: 'locked-spec', text: 'SPEC' }]);
  });

  test('a contract widened past the compiler throws before anything is assembled', () => {
    const review = { ...STATION_CONTRACTS.review, allowedContext: ['locked-spec', 'author-narrative'] } as unknown as typeof STATION_CONTRACTS.review;
    expect(() => grantedContext(review, offered)).toThrow(/author-narrative/);
    const testDesign = { ...STATION_CONTRACTS['test-design'], allowedContext: ['locked-spec', 'plan'] } as unknown as typeof STATION_CONTRACTS.review;
    expect(() => grantedContext(testDesign, offered)).toThrow(/locked spec alone/);
  });
});

describe('station caps where no role acts (I5)', () => {
  test('refuses above the tighter of the global and station caps, never downgrades, and refuses a value that is not a level', () => {
    const capped = policyWith({}, { integrate: 1 });
    expect(stationCapRefusal(1, 'integrate', capped)).toBeUndefined();
    expect(stationCapRefusal(2, 'integrate', capped)).toMatchObject({ ok: false, reason: 'exceeds-cap' });
    expect(stationCapRefusal(2, 'intake', capped)).toBeUndefined();
    expect(stationCapRefusal(3, 'intake', capped)).toMatchObject({ reason: 'exceeds-cap' });
    expect(() => stationCapRefusal(Number.NaN as AutonomyLevel, 'intake', capped)).toThrow(/not one of/);
  });
});

describe('nextStep', () => {
  test('refuses every step of a cancelled run, before anything else it holds, naming who and when (A-P9-01)', () => {
    const cancelled = { by: 'local', at: '2026-09-28T00:00:00.000Z' };
    for (const s of [state({ cancelled }), state({ cancelled, station: 'build', tasks: { a: 'running' } as RunState['tasks'] }), state({ cancelled, station: 'integrate', phase: 'exiting' })]) {
      expect(nextStep(s, GRAPH, ONE_AT_A_TIME)).toEqual({
        kind: 'refuse',
        refusal: { ok: false, reason: 'cancelled', cancelledBy: 'local', cancelledAt: cancelled.at, message: expect.stringContaining('cancelled by local') as unknown },
      });
    }
  });


  test('refuses every step of a halted run, after a cancellation and before anything else (A-P9-02)', () => {
    const halted = { at: '2026-09-28T00:00:00.000Z', message: 'the result did not match the contract' };
    for (const s of [state({ halted }), state({ halted, station: 'build', tasks: { a: 'running' } as RunState['tasks'] })]) {
      expect(nextStep(s, GRAPH, ONE_AT_A_TIME)).toEqual({
        kind: 'refuse',
        refusal: { ok: false, reason: 'halted', haltedAt: halted.at, message: expect.stringContaining('the result did not match the contract') as unknown },
      });
    }
    const cancelled = { by: 'local', at: '2026-09-28T00:00:01.000Z' };
    expect(nextStep(state({ halted, cancelled }), GRAPH, ONE_AT_A_TIME)).toMatchObject({ kind: 'refuse', refusal: { reason: 'cancelled' } });
  });

  test('the runtime stations work, then exit into their successor', () => {
    expect(nextStep(state(), GRAPH, ONE_AT_A_TIME)).toEqual({ kind: 'work', station: 'intake' });
    expect(nextStep(state({ station: 'plan', phase: 'exiting' }), GRAPH, ONE_AT_A_TIME)).toEqual({ kind: 'exit', from: 'plan', to: 'build' });
  });

  test('build takes tasks in graph order once their dependencies pass; verify takes what build left verifying', () => {
    const tasks = { a: 'pending', b: 'pending', r: 'pending' } as RunState['tasks'];
    expect(nextStep(state({ station: 'build', tasks }), GRAPH, ONE_AT_A_TIME)).toMatchObject({ kind: 'build', tasks: [{ id: 'a' }] });
    const built = { ...tasks, a: 'verifying' } as RunState['tasks'];
    expect(nextStep(state({ station: 'build', tasks: built }), GRAPH, ONE_AT_A_TIME)).toEqual({ kind: 'finish', station: 'build' });
    expect(nextStep(state({ station: 'verify', tasks: built }), GRAPH, ONE_AT_A_TIME)).toMatchObject({ kind: 'verify', task: { id: 'a' } });
    const passed = { ...tasks, a: 'passed' } as RunState['tasks'];
    expect(nextStep(state({ station: 'verify', phase: 'exiting', tasks: passed }), GRAPH, ONE_AT_A_TIME)).toEqual({ kind: 'exit', from: 'verify', to: 'build' });
    expect(nextStep(state({ station: 'build', tasks: passed }), GRAPH, ONE_AT_A_TIME)).toMatchObject({ kind: 'build', tasks: [{ id: 'b' }] });
    const all = { a: 'passed', b: 'passed', r: 'pending' } as RunState['tasks'];
    expect(nextStep(state({ station: 'verify', phase: 'exiting', tasks: all }), GRAPH, ONE_AT_A_TIME)).toEqual({ kind: 'exit', from: 'verify', to: 'review' });
    expect(nextStep(state({ station: 'review', tasks: all }), GRAPH, ONE_AT_A_TIME)).toMatchObject({ kind: 'review', task: { id: 'r' } });
  });

  test('a task running when the run stopped is run again', () => {
    const tasks = { a: 'running', b: 'pending', r: 'pending' } as RunState['tasks'];
    expect(nextStep(state({ station: 'build', tasks }), GRAPH, ONE_AT_A_TIME)).toMatchObject({ kind: 'build', tasks: [{ id: 'a' }] });
  });

  test('a recorded violation or a parked task refuses before anything else, naming the cause from the counts', () => {
    const violation = { runId, kind: 'violation' as const, hash: '1'.repeat(64) };
    expect(nextStep(state({ station: 'build', violations: [violation] }), GRAPH, ONE_AT_A_TIME)).toMatchObject({ kind: 'refuse', refusal: { reason: 'violation', violations: [violation] } });
    const parked = state({
      station: 'verify',
      tasks: { a: 'parked' } as RunState['tasks'],
      attempts: { a: { iterations: 3, retries: 0, starts: 3, conflicts: [] } } as RunState['attempts'],
    });
    expect(nextStep(parked, GRAPH, ONE_AT_A_TIME)).toMatchObject({ kind: 'refuse', refusal: { reason: 'parked', task: 'a', cause: 'iterations-exhausted', limit: 3 } });
    const retried = state({
      station: 'build',
      tasks: { a: 'parked' } as RunState['tasks'],
      attempts: { a: { iterations: 1, retries: 3, starts: 1, conflicts: [] } } as RunState['attempts'],
    });
    expect(nextStep(retried, GRAPH, ONE_AT_A_TIME)).toMatchObject({ kind: 'refuse', refusal: { reason: 'parked', cause: 'retries-exhausted', limit: 2 } });
  });

  test('the cause a park recorded is the cause read back, where the counts alone cannot tell it (A-R4-05, #47)', () => {
    // The last iteration replayed to the start bound, and three iterations each spending every retry, leave the same counts.
    const counts = { iterations: 3, retries: 0, starts: 9, conflicts: [] };
    const parkedWith = (attempts: object): RunState =>
      state({ station: 'build', tasks: { a: 'parked' } as RunState['tasks'], attempts: { a: attempts } as RunState['attempts'] });
    expect(nextStep(parkedWith({ ...counts, parkedFor: 'starts-exhausted' }), GRAPH, ONE_AT_A_TIME)).toMatchObject({
      kind: 'refuse',
      refusal: { reason: 'parked', task: 'a', cause: 'starts-exhausted', limit: 9 },
    });
    expect(nextStep(parkedWith({ ...counts, parkedFor: 'iterations-exhausted' }), GRAPH, ONE_AT_A_TIME)).toMatchObject({
      kind: 'refuse',
      refusal: { reason: 'parked', cause: 'iterations-exhausted', limit: 3 },
    });
    // A park committed before the cause was recorded is read from its counts, as it always was.
    expect(nextStep(parkedWith(counts), GRAPH, ONE_AT_A_TIME)).toMatchObject({ kind: 'refuse', refusal: { reason: 'parked', cause: 'iterations-exhausted' } });
  });

  test('build names every buildable task up to the limit, in graph order, and never zero (R4)', () => {
    const wide: TaskGraph = { tasks: [task('a', 'build'), task('b', 'build'), task('c', 'build'), task('d', 'build', ['a'])], edges: [] };
    const tasks = { a: 'pending', b: 'failed', c: 'running', d: 'pending' } as RunState['tasks'];
    const two = { maxParallelTasks: 2, maxConflictRetries: 0 };
    expect(nextStep(state({ station: 'build', tasks }), wide, two)).toMatchObject({ kind: 'build', tasks: [{ id: 'a' }, { id: 'b' }] });
    const step = nextStep(state({ station: 'build', tasks }), wide, { ...two, maxParallelTasks: 8 });
    expect(step.kind === 'build' ? step.tasks.map((t) => t.id) : step).toEqual(['a', 'b', 'c']);
    expect(() => nextStep(state({ station: 'build', tasks }), wide, { ...two, maxParallelTasks: 0 })).toThrow(/not a positive integer/);
  });

  test('a task parked past the conflict bound names the siblings and paths of its last conflict (A-R4-02)', () => {
    const conflicts = [{ with: ['b'], paths: ['x.txt'] }, { with: ['b', 'c'], paths: ['x.txt', 'y.txt'] }];
    const parked = state({
      station: 'verify',
      tasks: { a: 'parked' } as RunState['tasks'],
      attempts: { a: { iterations: 3, retries: 0, starts: 3, conflicts } } as unknown as RunState['attempts'],
    });
    expect(nextStep(parked, GRAPH, { maxParallelTasks: 2, maxConflictRetries: 1 })).toMatchObject({
      kind: 'refuse',
      refusal: { reason: 'parked', task: 'a', cause: 'conflicts-exhausted', limit: 1, conflictsWith: ['b', 'c'], paths: ['x.txt', 'y.txt'] },
    });
    // Within the bound, the same counts are no conflict park: two of three iterations were conflicts, so one gate was judged.
    expect(nextStep(parked, GRAPH, { maxParallelTasks: 2, maxConflictRetries: 2 })).toMatchObject({ refusal: { cause: 'iterations-exhausted' } });
  });

  test('leaving verify with unpassed tasks none of which can be built is a defect, not a loop', () => {
    const stuck = { a: 'passed', b: 'verifying', r: 'pending' } as RunState['tasks'];
    expect(() => nextStep(state({ station: 'verify', phase: 'exiting', tasks: stuck }), GRAPH, ONE_AT_A_TIME)).toThrow(/cannot finish/);
  });
});

describe('retrySuffix', () => {
  // A-R36b-01: a runtime problem carries the validator's message where one read the draft alone.
  test('a runtime problem with a message is told with it, after its path and code', () => {
    const suffix = retrySuffix('test-design', 2, [
      { kind: 'runtime-problems', problems: [{ path: 'acceptance.json#checks[0].kind', code: 'not-a-kind', message: 'checks[0].kind must be one of acceptance, behavioral' }] },
    ]);
    expect(suffix).toContain('- acceptance.json#checks[0].kind: not-a-kind — checks[0].kind must be one of acceptance, behavioral');
  });

  test('a problem with no message, as every record before A-R36b-01, is told as before', () => {
    const suffix = retrySuffix('spec', 2, [{ kind: 'runtime-problems', problems: [{ path: 'spec.md', code: 'empty' }] }]);
    expect(suffix).toContain('- spec.md: empty');
    expect(suffix).not.toContain('—');
  });

  test("a message longer than the limit is cut, so a drafter's long value cannot flood its retry", () => {
    const long = 'x'.repeat(RETRY_MESSAGE_LIMIT * 3);
    const suffix = retrySuffix('test-design', 2, [{ kind: 'runtime-problems', problems: [{ path: 'a', code: 'b', message: long }] }]);
    const line = suffix.split('\n').find((l) => l.startsWith('- a: b — ')) ?? '';
    expect(line.length).toBe('- a: b — '.length + RETRY_MESSAGE_LIMIT);
    expect(line.endsWith('…')).toBe(true);
  });
});

describe('plan as a drafting station (A-R5a-03)', () => {
  test('is in every drafting table, under the fixed roles planner and plan-critic', () => {
    expect(DRAFT_STATIONS).toEqual(['spec', 'test-design', 'plan']);
    expect(DRAFT_ROLES.plan).toEqual({ drafter: 'planner', critic: 'plan-critic' });
    expect(SEAT_TASK_IDS).toContain('plan.drafter');
    expect(SEAT_TASK_IDS).toContain('plan.critic');
    expect(isAgentStation('plan')).toBe(true);
  });

  test('keeps its three grants, never the intent or the acceptance tests, writes its drafts alone, and allows three attempts', () => {
    const plan = STATION_CONTRACTS.plan;
    expect(plan.allowedContext).toEqual(['repo-instructions', 'locked-spec', 'base-repo-readonly']);
    expect(plan.requires).toEqual(['parallelism']);
    expect(plan.writeBoundary.workspaceGlobs).toEqual(['.drafts/**']);
    expect(plan.maxIterations).toBe(3);
    expect(CRITIC_CONTRACTS.plan.allowedContext).toEqual(['repo-instructions', 'locked-spec', 'base-repo-readonly', 'draft', 'rubric']);
    expect(CRITIC_CONTRACTS.plan.writeBoundary.workspaceGlobs).toEqual([]);
    expect(contractTableProblems(STATION_CONTRACTS)).toEqual([]);
    expect(criticContractProblems(CRITIC_CONTRACTS)).toEqual([]);
  });

  test('a rejection there carries the approver\'s notes, as at spec, and never at test-design', () => {
    expect(retrySuffix('plan', 2, [{ kind: 'notes', notes: 'split the second task' }])).toContain('[approver-notes]\nsplit the second task');
    expect(() => retrySuffix('test-design', 2, [{ kind: 'notes', notes: 'x' }])).toThrow(/no notes/u);
  });

  test('a person\'s rejection of its last draft parks the run, naming plan', () => {
    const refusal = draftsRejected('plan');
    expect(refusal).toMatchObject({ reason: 'parked', cause: 'drafts-rejected', station: 'plan', task: null, limit: 3 });
  });
});
