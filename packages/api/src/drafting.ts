/**
 * Drafting at `spec`, `test-design` (R19), and `plan` (R5a). A run admitted
 * without its spec, its acceptance tests, or its task graph drafts them on
 * the line: a drafter writes, the
 * runtime reads exactly the draft's paths and records the bytes it read under
 * one hash, the base run runs a test draft over the base, an independent
 * critic reads the recorded bytes, and the exit's approval carries the
 * drafted floor. What a person or the policy approved is written into the
 * artifact root and the base, and locked against that hash (I3).
 *
 * Every step is recorded before the next reads it, in run state's attempt for
 * the station, so a resume does only what is not recorded. Nothing here takes
 * a status from a model (I2): a draft is a claim until it is approved and
 * locked, and a critic's clean result is one condition among others the
 * runtime checks itself, never sufficient (D-A-DS-07).
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  capabilityRefusal,
  CRITIC_CONTRACTS,
  DRAFT_ROLES,
  DRAFT_STATIONS,
  levelOf,
  gradeAgainst,
  gradeOf,
  grantedContext,
  grantedCriticContext,
  MODEL_TIERS,
  retrySuffix,
  seatTask,
  seatTestDrafter,
  STATION_CONTRACTS,
  stationTier,
  tierFor,
  tierRank,
  weakerGrade,
} from '@olympus-ai/core';
import type {
  BaseMismatch,
  BaseRefusalPart,
  ContextGrant,
  DraftAttempt,
  DraftCondition,
  DraftFloor,
  DraftRef,
  DraftSendBack,
  DraftSeat,
  DraftState,
  DraftStation,
  Driver,
  ModelIdentity,
  RetryPart,
  RunState,
  RoleId,
  RunTemplateId,
  StationRefusal,
  TaskGraph,
  VaultRef,
} from '@olympus-ai/core';
import type { CheckSpec } from '@olympus-ai/integrity';
import { criticFindingsOf, draftDigest } from '@olympus-ai/vault';
import { resolveCriticFindings } from './findings.js';
import type { BaseRunRecord, CriticFinding, CriticRecord, DecisionCause, DraftFile, DraftLockRecord, DraftRecord, Vault } from '@olympus-ai/vault';
import { baseMismatches, baseRefusal } from './base.js';
import { buildManifest, commandOperands, declarationsDraftPath, manifestBytes, parseDeclarations, type TestDeclaration } from './declarations.js';
import { composeRunRequirements, runRequirementsNote, stackFacts, type StackFacts } from './stack-facts.js';
import { recordDecision } from './decisions.js';
import {
  attemptsOf,
  omitWithheld,
  withheldOf,
  commit,
  joinParts,
  pinnedRole,
  readRecord,
  readText,
  repoInstructionsFor,
  withInstructions,
  narrowRun,
  recordTamper,
  runOnBase,
  runTask,
  type WithheldInput,
  roleScope,
  scopeFor,
  spendRetry,
  specArtifacts,
  startAttempt,
  tamperedPaths,
  type LineArtifacts,
  type LineContext,
} from './line.js';
import { denialRefusal, parseSecurityPart, type SecurityPart } from './security.js';
import { parsePlan, planDraftPath, renderReportedChecks, reportedChecks, ungrantedEnvironments, unreportedChecks, type CheckRun } from './observation-plan.js';
import { worstCaseCost } from './cost.js';
import { boundGraph, graphDraftPath, parseDraftedGraph, type GraphBound } from './planning.js';
import { MOCKUP_CHANGES, MOCKUP_KINDS, MOCKUP_MAX_BYTES, MOCKUP_MAX_ELEMENTS, MOCKUP_MAX_NAME, MOCKUP_MAX_SCREENS, MOCKUP_MAX_TEXT, MOCKUP_SCREEN_HEIGHT, MOCKUP_SCREEN_WIDTH, parseMockup } from './mockup.js';
import { DRAFT_DIR, defectBytes, parseQuestions, parseReproduction, parseRunRequirements, type DefectPart, type RunRequirements } from './spec-parts.js';
import { mergedCheckProblems, parseManifest, reproductionProblems, reviewSeatsOf, type GraphBinding } from './validate.js';
import { frameworkSuitesAmong, suiteBindingProblems, taskResultProblems, writesOutsideGrant } from './verification.js';
import { propertyAdmissionProblems } from './property.js';
import { planInstall } from './install.js';
import { basePath, copyOnly, copyTree, draftBaseRunPath, draftPaths, existsIn, omitPaths, ownDiff, regularFileIn, scratchPath, treeDigest, writeFiles } from './workspace.js';

/** The drivers that seat each drafter and each critic (R19), the planner and the plan critic among them (A-R5a-05). A run that drafts is refused without them. */
export interface DraftingDrivers {
  readonly specDrafter: Driver;
  readonly specCritic: Driver;
  readonly testDrafter: Driver;
  readonly testCritic: Driver;
  readonly planner: Driver;
  readonly planCritic: Driver;
}

/** What a run was admitted to draft, with the intent and rubrics it was admitted with (R19). */
export interface DraftingContext {
  readonly drafted: Readonly<Record<DraftStation, boolean>>;
  readonly intent: string | null;
  /** The run's template (A-R16-02); null for a run with none. */
  readonly template: RunTemplateId | null;
  /** A bug fix's three parts, from its intent record, that the runtime writes `defect.json` from; null for any other run (A-R16-03). */
  readonly defect: DefectPart | null;
  readonly rubrics: Readonly<Partial<Record<DraftStation, { readonly text: string; readonly sha256: string }>>>;
  /** What a drafted graph is held to, from the admission record; null for a run admitted with its graph (R5a). */
  readonly graphBound: GraphBound | null;
  /** Whether the drafted spec owes a mockup, from the admission record alone (A-R75-02); false for a run that drafts no spec. */
  readonly mockup: boolean;
}

export const NOT_DRAFTING: DraftingContext = Object.freeze({
  drafted: Object.freeze({ spec: false, 'test-design': false, plan: false }), intent: null, template: null, defect: null, rubrics: Object.freeze({}), graphBound: null, mockup: false,
});

/**
 * Where a drafted spec's files are written, in the drafter's tree and in the
 * artifact root alike. `defect` and `reproduction` are a bug-fix spec's alone
 * (A-R16-03); `mockup` is owed only by a run that asked for one (R75).
 */
export function specDraftPaths(runId: string): {
  readonly spec: string; readonly security: string; readonly runRequirements: string; readonly questions: string; readonly defect: string; readonly reproduction: string;
  readonly mockup: string;
} {
  const dir = `${DRAFT_DIR}/${runId}`;
  return {
    spec: `${dir}/spec.md`, security: `${dir}/security.json`, runRequirements: `${dir}/run-requirements.json`, questions: `${dir}/questions.json`,
    defect: `${dir}/defect.json`, reproduction: `${dir}/reproduction.json`, mockup: `${dir}/mockup.json`,
  };
}

/**
 * What the spec drafter's request says of the mockup it owes: the part's
 * shape and bounds, in runtime text. The shipped role may still say four
 * files, so this line is enough on its own (R75).
 */
export function mockupNote(): string {
  return `[drafts] mockup.json is the layout this spec changes, as data and never markup; the runtime draws it for the person who approves the spec: `
    + `{"screens": [{"name", "width", "height", "elements": [{"kind", "x", "y", "width", "height", "text", "change"}]}]}. `
    + `kind is one of ${MOCKUP_KINDS.join(', ')}; change is one of ${MOCKUP_CHANGES.join(', ')}, and at least one element is not existing. `
    + `${String(MOCKUP_MAX_SCREENS)} screens at most, each ${String(MOCKUP_SCREEN_WIDTH.min)} to ${String(MOCKUP_SCREEN_WIDTH.max)} wide and ${String(MOCKUP_SCREEN_HEIGHT.min)} to ${String(MOCKUP_SCREEN_HEIGHT.max)} high with 1 to ${String(MOCKUP_MAX_ELEMENTS)} elements; `
    + `x, y, width and height are whole numbers and each element lies inside its screen; a name is at most ${String(MOCKUP_MAX_NAME)} characters and a text 1 to ${String(MOCKUP_MAX_TEXT)}; the file is at most ${String(MOCKUP_MAX_BYTES)} bytes, and holds no other key`;
}

/**
 * The line a drafter's request opens with: the directory the runtime made for
 * the run's drafts, and the files the station reads from it. Runtime text
 * only: the run id is the runtime's, and nothing a model wrote is in it. At
 * `spec` it says which fields of the run-requirements part the runtime
 * derived from the base, where `facts` are given (R60).
 */
export function draftDestination(ctx: Pick<LineContext, 'run' | 'drafting' | 'requirements'>, station: DraftStation, facts: StackFacts | null = null): string {
  if (station === 'spec') {
    const files = `[drafts] write the draft under ${DRAFT_DIR}/${ctx.run.id}/: ${specDraftFiles(ctx).join(', ')}`;
    const lines = [files, ...(ctx.drafting.mockup ? [mockupNote()] : []), ...(facts === null ? [] : [runRequirementsNote(facts)])];
    return lines.join('\n');
  }
  if (station === 'plan') {
    // The bound is policy's, so the runtime says it: a planner told neither would learn both from being sent back (R5a).
    const bound = ctx.drafting.graphBound;
    const within = bound === null ? '' : `; at most ${String(bound.maxBuildTasks)} build task(s), each under one of these roles: ${bound.roles.join(', ')}`;
    return `[drafts] write the task graph at ${graphDraftPath(ctx.run.id)}${within}`;
  }
  // A test draft is read from two places; naming only one sent a real drafter's tests under `.drafts/`,
  // where they were discarded on every attempt (D-R36b-11). The directory is the locked spec's. The
  // manifest is the runtime's to build, from one declaration per test file (R60).
  const tests = ctx.requirements === null ? 'the test directory run-requirements.json names' : `${ctx.requirements.testDirectory}/`;
  return `[drafts] write each test file under ${tests}, a path from the root of your working directory, not under ${DRAFT_DIR}/; write the declarations at ${declarationsDraftPath(ctx.run.id)}, one entry per test file: {"tests": [{"path", "onBase"}]}. The runtime builds the manifest from them, and one you write is not read`;
}

/** The files a spec draft holds: four, a bug fix's two more (A-R16-03), and the mockup a run asked for (R75). */
function specDraftFiles(ctx: Pick<LineContext, 'run' | 'drafting'>): string[] {
  const paths = specDraftPaths(ctx.run.id);
  const all = [paths.spec, paths.security, paths.runRequirements, paths.questions];
  const bugFix = ctx.drafting.defect === null ? [] : [paths.defect, paths.reproduction];
  return [...all, ...bugFix, ...(ctx.drafting.mockup ? [paths.mockup] : [])];
}

/** Where a test draft's acceptance manifest is recorded and locked. The runtime builds it; the drafter writes declarations (R60). */
export function manifestDraftPath(runId: string): string {
  return `${DRAFT_DIR}/${runId}/acceptance.json`;
}

export function seatDriver(drivers: DraftingDrivers, station: DraftStation, seat: DraftSeat): Driver {
  switch (station) {
    case 'spec': return seat === 'drafter' ? drivers.specDrafter : drivers.specCritic;
    case 'test-design': return seat === 'drafter' ? drivers.testDrafter : drivers.testCritic;
    case 'plan': return seat === 'drafter' ? drivers.planner : drivers.planCritic;
  }
}

export function isDrafted(ctx: Pick<LineContext, 'drafting'>, station: DraftStation): boolean {
  return ctx.drafting.drafted[station];
}

function draftsOf(state: RunState, station: DraftStation): DraftState {
  return state.drafts[station] ?? { attempts: [], locked: null, parked: false };
}

/** The floor a drafted exit carries: the station's last draft and the conditions found failed for it when it reached the gate. */
export function draftFloorOf(state: RunState, station: DraftStation): DraftFloor {
  const last = draftsOf(state, station).attempts.at(-1);
  if (last?.sha256 == null || last.failed === null) throw new Error(`line: ${station} reached its exit with no draft at the gate`);
  return { draft: { sha256: last.sha256, attempt: last.attempt }, failed: last.failed };
}

/** The draft the locked acceptance tests came from, or null for tests the run was admitted with: which base record `verify` reads. */
export function testDraftOf(ctx: Pick<LineContext, 'drafting' | 'state'>): string | null {
  if (!isDrafted(ctx, 'test-design')) return null;
  return draftsOf(ctx.state, 'test-design').attempts.at(-1)?.sha256 ?? null;
}

function maxAttempts(station: DraftStation): number {
  return STATION_CONTRACTS[station].maxIterations;
}

function emptyAttempt(attempt: number): DraftAttempt {
  return { attempt, draft: null, sha256: null, critic: null, baseRun: null, failed: null, sentBack: null };
}

/** Replaces the station's last attempt with `change` applied, in one commit. */
async function updateAttempt(ctx: LineContext, station: DraftStation, change: Partial<DraftAttempt>, extra: { phase?: RunState['phase'] } = {}): Promise<void> {
  const drafts = draftsOf(ctx.state, station);
  const last = drafts.attempts.at(-1);
  if (last === undefined) throw new Error(`line: ${station} has no attempt to update`);
  await commit(ctx, { ...extra, drafts: { [station]: { ...drafts, attempts: [...drafts.attempts.slice(0, -1), { ...last, ...change }] } } });
}

/**
 * The station's drafting, from what run state records: a new attempt where
 * the last went back, the drafter where it has not drafted, then the base run
 * of a test draft, then the critic, then the gate. Each step is committed
 * before the next, and an attempt sent back is never resumed. Returns a
 * refusal, or undefined once the draft is at the gate and the station is
 * exiting.
 */
export async function draftStation(ctx: LineContext, station: DraftStation): Promise<StationRefusal | undefined> {
  for (;;) {
    const drafts = draftsOf(ctx.state, station);
    const current = drafts.attempts.at(-1);
    if (current?.sentBack !== null) {
      const attempt = (current?.attempt ?? 0) + 1;
      // An attempt goes back only while another is allowed; the last goes to a person, whose rejection parks the run.
      if (attempt > maxAttempts(station)) throw new Error(`line: ${station} ran past its ${String(maxAttempts(station))} attempts`);
      await commit(ctx, { drafts: { [station]: { ...drafts, attempts: [...drafts.attempts, emptyAttempt(attempt)] } } });
      continue;
    }
    if (current.draft === null) {
      const refusal = await draft(ctx, station, current, drafts.attempts.at(-2) ?? null);
      if (refusal !== undefined) return refusal;
      continue;
    }
    const record = await readRecord<DraftRecord>(ctx, current.draft);
    const last = current.attempt >= maxAttempts(station);
    if (record.problems.length > 0) {
      if (!last) {
        await sendBack(ctx, station, current, { by: 'runtime', problems: record.problems });
        continue;
      }
      return toGate(ctx, station, current, record);
    }
    if (station === 'test-design') {
      if (current.baseRun === null) {
        const refusal = await baseRunDraft(ctx, record);
        if (refusal !== undefined) return refusal;
        continue;
      }
      const judged = await judgeBase(ctx, current.baseRun, record);
      if (judged.refusal !== undefined) return judged.refusal;
      if (judged.parts.length > 0 && !last) {
        await sendBack(ctx, station, current, { by: 'base-run' }, { by: 'base-run', baseRun: current.baseRun, checks: judged.parts });
        continue;
      }
    }
    if (current.critic === null) {
      const refusal = await critique(ctx, station, current, record);
      if (refusal !== undefined) return refusal;
      continue;
    }
    if (current.critic !== 'not-seated') {
      const critic = await readRecord<CriticRecord>(ctx, current.critic);
      // A critic of the drafter's family is advisory: its findings are shown to the person and send nothing back (D-A-DS-06).
      if (critic.binding && critic.findings.length > 0 && !last) {
        await sendBack(ctx, station, current, { by: 'critic' }, { by: 'critic', critic: current.critic, findings: critic.findings.length });
        continue;
      }
    }
    return toGate(ctx, station, current, record);
  }
}

/** Records why a draft went back, then ends its attempt: the decision before the state, as a park is (D-P14-07). */
async function sendBack(
  ctx: LineContext, station: DraftStation, current: DraftAttempt, sentBack: DraftSendBack,
  decided?: Extract<DecisionCause, { cause: 'draft-sent-back' }>['sentBack'],
): Promise<void> {
  if (current.sha256 === null) throw new Error(`line: ${station} cannot send back an attempt that drafted nothing`);
  const draft: DraftRef = { sha256: current.sha256, attempt: current.attempt };
  const why = decided ?? (sentBack.by === 'runtime' ? { by: 'runtime' as const, problems: sentBack.problems } : undefined);
  if (why === undefined) throw new Error(`line: a ${sentBack.by} send-back carries what it is decided from`);
  await recordDecision({ vault: ctx.components.vault, runId: ctx.run.id, taskId: null, station }, { cause: 'draft-sent-back', decidedBy: 'line', draft, sentBack: why });
  await updateAttempt(ctx, station, { sentBack });
}

/** The draft at the gate: the runtime's conditions evaluated and recorded with the attempt, and the station exiting. */
async function toGate(ctx: LineContext, station: DraftStation, current: DraftAttempt, record: DraftRecord): Promise<undefined> {
  const failed = await conditionsFailed(ctx, station, current, record);
  await updateAttempt(ctx, station, { failed }, { phase: 'exiting' });
  return undefined;
}

/**
 * Each condition of the drafted floor that does not hold for this draft, by
 * name (D-A-DS-04). A condition the runtime cannot evaluate has failed (I5):
 * a questions part that does not parse has open questions as far as the
 * floor knows, and a critic that was not seated returned no clean result.
 */
async function conditionsFailed(ctx: LineContext, station: DraftStation, current: DraftAttempt, record: DraftRecord): Promise<DraftCondition[]> {
  const failed: DraftCondition[] = [];
  if (record.problems.length > 0) failed.push('shape');
  if (station === 'spec') {
    const questions = fileOf(record, specDraftPaths(ctx.run.id).questions);
    const parsed = questions === undefined ? undefined : parseQuestions(jsonOf(questions), 'questions');
    if (parsed === undefined || !parsed.ok || parsed.part.openQuestions.length > 0) failed.push('no-open-question');
  }
  let clean = false;
  if (current.critic !== null && current.critic !== 'not-seated') {
    const critic = await readRecord<CriticRecord>(ctx, current.critic);
    clean = critic.binding && critic.findings.length === 0;
  }
  if (!clean) failed.push('independent-critic-clean');
  if (station === 'test-design') {
    const passed = current.baseRun !== null && (await judgeBase(ctx, current.baseRun, record)).parts.length === 0;
    if (!passed) failed.push('base-run-passed');
    if (gradeAgainst(record.model, builderModels(ctx)) !== 'different-family') failed.push('drafter-independent-of-builder');
  }
  return failed;
}

/**
 * Every model the build driver can resolve for this run: each build task's
 * station tier, and each tier its escalation grant can raise it to (R14). A
 * test drafter of any of their families is not independent of the builder.
 *
 * A run that drafts its graph has none at `test-design`, so the roles are
 * every role its bound lets a planner seat a builder under: a superset of
 * what the locked graph will name, read the same before and after the lock
 * (R5a).
 */
export function builderModels(ctx: Pick<LineContext, 'graph' | 'policy' | 'components' | 'drafting'>): ModelIdentity[] {
  const models = new Map<string, ModelIdentity>();
  const bound = ctx.drafting.graphBound;
  const roles: readonly RoleId[] = bound !== null
    ? bound.roles
    : (ctx.graph ?? noGraph()).tasks.filter((task) => task.station === 'build').map((task) => task.role);
  for (const role of new Set(roles)) {
    // Tiers and escalation are the role's own whether or not the run is narrowed.
    const scope = roleScope(ctx.policy, { role, station: 'build' });
    const from = tierRank(stationTier(scope, 'build'));
    const to = scope.escalation === 'none' ? from : Math.max(from, tierRank(scope.escalation.ceiling));
    for (let rank = from; rank <= to; rank++) {
      const tier = MODEL_TIERS[rank];
      if (tier === undefined) continue;
      const model = ctx.components.driver.resolveModel(tier);
      models.set(JSON.stringify([model.provider, model.family, model.model, model.version]), model);
    }
  }
  return [...models.values()];
}

function fileOf(record: DraftRecord, path: string): DraftFile | undefined {
  return record.files.find((f) => f.path === path);
}

function bytesOf(file: DraftFile): Uint8Array {
  return Buffer.from(file.base64, 'base64');
}

function jsonOf(file: DraftFile): unknown {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytesOf(file)));
    return parsed;
  } catch {
    return undefined;
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * The runtime problems a test draft can have only because of what the base
 * holds: a drafted path the base already has, and a suite check the base's
 * framework would not run as named (A-R19-11).
 */
const BASE_PROBLEMS: ReadonlySet<string> = new Set(['exists', 'unbound']);

/**
 * What the previous attempt's ending tells the next drafter, typed, and
 * nothing else (D-A-DS-02). At `test-design` every fact the base supplied
 * is one `base-refusal` with nothing in it, so a drafted check cannot read
 * the repository back through its exit code or a path's existence: two
 * retries carry at most two bits of it (A-R19-11).
 */
async function retryParts(ctx: LineContext, station: DraftStation, previous: DraftAttempt | null): Promise<RetryPart[]> {
  const back = previous?.sentBack ?? null;
  if (previous === null || back === null) return [];
  switch (back.by) {
    case 'runtime': {
      if (station !== 'test-design') return [{ kind: 'runtime-problems', problems: back.problems }];
      const own = back.problems.filter((p) => !BASE_PROBLEMS.has(p.code));
      return [
        ...(own.length > 0 ? [{ kind: 'runtime-problems' as const, problems: own }] : []),
        ...(own.length < back.problems.length ? [{ kind: 'base-refusal' as const }] : []),
      ];
    }
    case 'critic': {
      if (previous.critic === null || previous.critic === 'not-seated') return [];
      const critic = await readRecord<CriticRecord>(ctx, previous.critic);
      return [{ kind: 'critic-findings', findings: criticFindingsOf(critic.findings).map(criticNote) }];
    }
    case 'base-run':
      return [{ kind: 'base-refusal' }];
    case 'principal':
      // Notes at `spec` and `plan`; at `test-design` a reason from the fixed set and no text (D-A-DS-02, R5a).
      if (station !== 'test-design') return back.notes === null ? [] : [{ kind: 'notes', notes: back.notes }];
      return back.reason === null ? [] : [{ kind: 'rejection-reason', reason: back.reason }];
  }
}

/**
 * The check runs reported on the base commit, where the run drafts an
 * observation plan; null where it drafts none. The provider's answer is read
 * whole or the run stops: an unreadable provider is never an empty list,
 * which would send back every plan as though no check existed (I5,
 * D-A-OB-14). The names are compared and never prompted (I7, D-A-OB-10).
 */
async function reportedOnBase(ctx: LineContext): Promise<readonly CheckRun[] | null> {
  if (ctx.policy.triggers.observe === undefined) return null;
  const { checks } = ctx.components;
  if (checks === null) throw new Error('line: the run drafts its observation plan and no check reader is seated; admission refuses that');
  try {
    return await checks.checkRuns(ctx.run.baseCommit);
  } catch (error) {
    throw new Error(`line: the check runs on the base commit ${ctx.run.baseCommit} could not be read whole, so a drafted plan cannot be held to them and the test drafter is not run (I5): ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/**
 * Runs the drafter for the station's current attempt and records what it
 * drafted. The spec drafter works over a fresh copy of the base; the test
 * drafter over a tree holding the locked spec and nothing else, so it is
 * black-box by what it can reach, not by its instructions (I3). The planner
 * works over a fresh copy of the base, granted the locked spec and never the
 * intent (R5a, I7).
 */
async function draft(ctx: LineContext, station: DraftStation, current: DraftAttempt, previous: DraftAttempt | null): Promise<StationRefusal | undefined> {
  const drivers = draftingDrivers(ctx);
  const driver = seatDriver(drivers, station, 'drafter');
  const seat = seatTask(ctx.state, station, 'drafter', ctx.run.baseCommit);
  const capability = capabilityRefusal(STATION_CONTRACTS[station], driver.capabilities());
  if (capability !== undefined) return capability;
  if ((await ctx.components.vault.readLocks(ctx.run.id)) !== null) {
    const tampered = await tamperedPaths(ctx);
    if (tampered.length > 0) return recordTamper(ctx, station, null, tampered, { phase: 'before-draft' }, null);
  }
  // At L3 a test drafter of the builder's family is refused, as a same-family reviewer is (R9, R19).
  if (station === 'test-design') {
    const model = driver.resolveModel(tierFor(scopeFor(ctx, seat), station, attemptsOf(ctx.state, seat)));
    const seated = seatTestDrafter(model, builderModels(ctx), levelOf(ctx.run.requestedLevel, ctx.state.narrowed));
    if (!seated.ok) return seated;
  }

  let context: string;
  // The target's instructions, where the drafter is granted them; never at `test-design`, whose contract does not allow them (R24).
  const instructions = await repoInstructionsFor(ctx, seat, STATION_CONTRACTS[station], DRAFT_ROLES[station].drafter);
  if (station === 'spec') {
    context = joinParts(grantedContext(STATION_CONTRACTS.spec, withInstructions({ intent: ctx.drafting.intent ?? undefined } as Partial<Record<ContextGrant, string>>, instructions)));
  } else {
    const spec = await readText(ctx, specArtifacts(ctx));
    if (spec.tampered.length > 0) return recordTamper(ctx, station, null, spec.tampered, { phase: 'context' }, null);
    // The planner is offered the locked spec and the target's instructions, and nothing else: its contract holds no `intent` (D-A-GD-06).
    context = station === 'plan'
      ? joinParts(grantedContext(STATION_CONTRACTS.plan, withInstructions({ 'locked-spec': spec.text }, instructions)))
      : joinParts(grantedContext(STATION_CONTRACTS['test-design'], { 'locked-spec': spec.text }));
  }
  // Where the draft is written, named by the runtime: a drafter granted no listing tool cannot find it otherwise (#151).
  // The stack facts the runtime derives from the base, so a spec drafter is told which fields of the part it owes (R60).
  const facts = station === 'spec' ? await stackFacts(basePath(ctx.components.workspaces, ctx.run.id)) : null;
  // Read before the drafter is paid: a provider that cannot be read stops the run here, never after the call (R44b, I5).
  const reported = station === 'test-design' ? await reportedOnBase(ctx) : null;
  // The names a plan may use, placed as the target's instructions are: in the suffix, and above L2 only as input a
  // narrowing released. By the admitted level, so where they are placed never moves mid-run (A-R44-02, D-A-RI-04, I7).
  const names = reported === null ? null : renderReportedChecks(reportedChecks(reported));
  const released = names === null || ctx.run.requestedLevel <= 2 ? undefined : await narrowRun(ctx, 'reported-checks', names, seat.id);
  const suffix = [
    draftDestination(ctx, station, facts), retrySuffix(station, current.attempt, await retryParts(ctx, station, previous)),
    ...(names === null || released !== undefined ? [] : [names]),
  ].join('\n');

  const started = await startAttempt(ctx, seat);
  if (started !== undefined) return started;
  const { workspaces } = ctx.components;
  const { start, work } = draftPaths(workspaces, ctx.run.id, station, 'drafter', current.attempt);
  const base = basePath(workspaces, ctx.run.id);
  if (station === 'test-design') await copyOnly(base, start, specArtifacts(ctx).map((a) => a.path));
  else await copyTree(base, start);
  // What the drafter is not given is left out of the tree it is handed (D-A-TR-04).
  await omitWithheld(ctx, DRAFT_ROLES[station].drafter, start);
  await omitMockup(ctx, start);
  // A bug fix's defect part is the runtime's, written from the intent record before the drafter runs; the
  // draft must hold these bytes, so the steps the test drafter follows are the person's (A-R16-03, I3).
  if (station === 'spec' && ctx.drafting.defect !== null) {
    await writeFiles(start, [{ path: specDraftPaths(ctx.run.id).defect, bytes: defectBytes(ctx.drafting.defect) }]);
  }
  await copyTree(start, work);
  // The run's drafts directory, so where a drafter writes its draft is in the tree it is handed.
  await mkdir(join(work, DRAFT_DIR, ctx.run.id), { recursive: true });

  const role = pinnedRole(ctx, DRAFT_ROLES[station].drafter);
  const ran = await runTask(ctx, seat, driver, role, context, work, { suffix, inputs: [instructions.input, released].filter((i): i is WithheldInput => i !== undefined) });
  if (!ran.ok) return spendRetry(ctx, seat, ran.error, ran.budgetSpent);
  const problems = taskResultProblems(ran.result);
  if (problems.length > 0) {
    throw new Error(`line: the drafter's result at ${station} does not match the TaskResult contract, so it was not recorded: ${problems.join('; ')}`);
  }
  const result = await ctx.components.vault.recordTaskResult(ctx.run.id, ran.result);
  await commit(ctx, { tasks: { [seat.id]: 'verifying' }, results: { [seat.id]: result } });

  const read = station === 'spec' ? await readSpecDraft(ctx, start, work) : station === 'plan' ? await readGraphDraft(ctx, start, work) : await readTestDraft(ctx, start, work, reported);
  // A drafted path the drafter's policy grant does not cover is a problem, as a build's write outside it is an escape (I4, A-R19-11).
  const entries = read.files.map((f) => ({ path: f.path, change: 'added' as const, sha256: f.sha256 }));
  for (const path of writesOutsideGrant(entries, scopeFor(ctx, seat).writableGlobs, STATION_CONTRACTS[station].writeBoundary.workspaceGlobs)) {
    read.problems.push({ path, code: 'outside-grant' });
  }
  // A drafted path a sensitive class matches goes back too: once locked, a draft is every later seat's context, and the
  // critic is handed its files whatever its own tree omits, so no grant can make one safe to carry (D-R10-09).
  const sensitive = withheldOf(Object.values(ctx.policy.sensitivePaths).flat(), entries.map((e) => e.path));
  for (const path of sensitive) read.problems.push({ path, code: 'sensitive-path' });
  const record: DraftRecord = {
    runId: ctx.run.id,
    station,
    attempt: current.attempt,
    sha256: draftDigest(read.files),
    files: read.files,
    discarded: read.discarded,
    problems: read.problems,
    // The model the runtime resolved for the call, never the driver's account of itself (I2).
    model: ran.model,
    role: { id: role.role, sha256: role.sha256 },
    collectedBy: 'runtime',
  };
  const ref = await ctx.components.vault.recordDraft(record);
  await updateAttempt(ctx, station, { draft: ref, sha256: record.sha256 });
  return undefined;
}

/**
 * A runtime problem with a draft: a path and a code, and the validator's
 * message where the validator read the draft alone, so it can name only what
 * the drafter wrote (A-R36b-01). A problem judged against the base or the
 * verification manifest carries no message (A-R19-11).
 */
type DraftProblem = { path: string; code: string; message?: string };

interface ReadDraft {
  readonly files: DraftFile[];
  readonly discarded: string[];
  readonly problems: DraftProblem[];
}

async function fileAt(root: string, path: string): Promise<DraftFile | undefined> {
  try {
    const bytes = await readFile(join(root, ...path.split('/')));
    return { path, sha256: sha256(bytes), base64: Buffer.from(bytes).toString('base64') };
  } catch {
    return undefined;
  }
}

/**
 * A file a drafter wrote, from the workspace its sandbox mounted. The drafter
 * controls what each entry is, so only a regular file reached through no link
 * is read: a link names whatever it points at on this host, and a pipe or a
 * device reports no size and never ends. Anything else is no file, and the
 * part is missing (R75 review, gemini-1; I5).
 */
async function draftFileAt(work: string, path: string): Promise<DraftFile | undefined> {
  return (await regularFileIn(work, path)) ? fileAt(work, path) : undefined;
}

/** The size of the file at `path`, read without its bytes; undefined where there is none. */
async function sizeAt(root: string, path: string): Promise<number | undefined> {
  try {
    return (await stat(join(root, ...path.split('/')))).size;
  } catch {
    return undefined;
  }
}

/**
 * Leaves the locked mockup out of a tree handed to a seat without the grant,
 * as a builder's tree leaves out the drafted graph (R75, A-R5a-04). Only the
 * builder is granted it; after the spec critic, which reads the draft, no other
 * seat holds the file or its text.
 */
export async function omitMockup(ctx: Pick<LineContext, 'artifacts'>, tree: string): Promise<void> {
  const mockup = ctx.artifacts.mockup ?? null;
  if (mockup !== null) await omitPaths(tree, (path) => path === mockup.path);
}

/** What the drafter wrote outside the paths it drafts, which its workspace takes with it. */
async function discardedOf(start: string, work: string, kept: (path: string) => boolean): Promise<string[]> {
  return (await ownDiff(start, work)).map((entry) => entry.path).filter((path) => !kept(path)).sort();
}

/** A spec draft's files, each read and parsed from the bytes read; anything wrong is a problem, by path and code. */
async function readSpecDraft(ctx: LineContext, start: string, work: string): Promise<ReadDraft> {
  const paths = specDraftPaths(ctx.run.id);
  const all = specDraftFiles(ctx);
  const files: DraftFile[] = [];
  const problems: DraftProblem[] = [];
  // Read again from the base, which is as it was when the drafter was told what the runtime derives.
  const facts = await stackFacts(basePath(ctx.components.workspaces, ctx.run.id));
  for (const path of all) {
    // The mockup brings its own bound, read before its bytes are: a part over it is refused and never recorded (R75).
    if (path === paths.mockup && (await sizeAt(work, path) ?? 0) > MOCKUP_MAX_BYTES) {
      problems.push({ path, code: 'too-large', message: `the mockup part is at most ${String(MOCKUP_MAX_BYTES)} bytes` });
      continue;
    }
    const file = await draftFileAt(work, path);
    if (file === undefined) problems.push({ path, code: 'missing' });
    else files.push(path === paths.runRequirements ? withStackFacts(file, facts) : file);
  }
  const spec = files.find((f) => f.path === paths.spec);
  if (spec !== undefined) {
    let text = '';
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytesOf(spec));
    } catch {
      problems.push({ path: paths.spec, code: 'not-utf8' });
    }
    if (text.trim() === '' && !problems.some((p) => p.path === paths.spec)) problems.push({ path: paths.spec, code: 'empty' });
  }
  const parse = (path: string, parser: (value: unknown) => { ok: boolean; problems?: ReadonlyArray<{ path: string; code: string; message: string }> }): void => {
    const file = files.find((f) => f.path === path);
    if (file === undefined) return;
    const json = jsonOf(file);
    if (json === undefined) {
      problems.push({ path, code: 'not-json' });
      return;
    }
    const parsed = parser(json);
    if (!parsed.ok) for (const p of parsed.problems ?? []) problems.push({ path: `${path}#${p.path}`, code: p.code, message: p.message });
  };
  parse(paths.security, (v) => parseSecurityPart(v));
  parse(paths.runRequirements, (v) => parseRunRequirements(v, 'runRequirements'));
  parse(paths.questions, (v) => parseQuestions(v, 'questions'));
  // Owed only where the run asked; otherwise a mockup the drafter wrote is a stray file, discarded unread (R75).
  if (ctx.drafting.mockup) parse(paths.mockup, (v) => parseMockup(v, 'mockup'));
  if (ctx.drafting.defect !== null) {
    // The defect part is held to the runtime's bytes, never parsed for meaning: a reworded part is not the person's (A-R16-03).
    const defect = files.find((f) => f.path === paths.defect);
    if (defect !== undefined && defect.sha256 !== sha256(defectBytes(ctx.drafting.defect))) problems.push({ path: paths.defect, code: 'not-the-intent' });
    parse(paths.reproduction, (v) => parseReproduction(v, 'reproduction'));
  }
  return { files, discarded: await discardedOf(start, work, (p) => all.includes(p)), problems };
}

/**
 * The run-requirements file as the draft records it: the drafter's, with
 * the stack facts the runtime derived from the base written over it (R60).
 * The composed bytes are what the draft's hash covers, the critic reads, and
 * the lock writes, so the test drafter's view of the repository is code's
 * wherever code could read it (I3). A file that is not JSON is kept as
 * written, for the parser to refuse, and so is every file on a base that
 * gave the runtime no fact.
 */
function withStackFacts(file: DraftFile, facts: StackFacts): DraftFile {
  // Nothing derived, nothing written over: the drafter's bytes are the part, as they were before the runtime read any fact.
  if (facts.framework === null && facts.testCommand === null && facts.testDirectory === null) return file;
  const drafted = jsonOf(file);
  if (drafted === undefined) return file;
  const bytes = new TextEncoder().encode(`${JSON.stringify(composeRunRequirements(drafted, facts), null, 2)}\n`);
  return { path: file.path, sha256: sha256(bytes), base64: Buffer.from(bytes).toString('base64') };
}

/**
 * A graph draft: the one path the planner writes, read and held to the
 * shape, the bound, and the objectives a drafted graph needs (R5a). Anything
 * else the planner wrote stays in its workspace.
 */
async function readGraphDraft(ctx: LineContext, start: string, work: string): Promise<ReadDraft> {
  const path = graphDraftPath(ctx.run.id);
  const file = await draftFileAt(work, path);
  const problems: DraftProblem[] = [];
  if (file === undefined) problems.push({ path, code: 'missing' });
  else {
    const json = jsonOf(file);
    if (json === undefined) problems.push({ path, code: 'not-json' });
    else {
      const parsed = parseDraftedGraph(json, graphBinding(ctx), graphBoundOf(ctx));
      if (!parsed.ok) for (const p of parsed.problems) problems.push({ path: `${path}#${p.path}`, code: p.code, message: p.message });
    }
  }
  return { files: file === undefined ? [] : [file], discarded: await discardedOf(start, work, (p) => p === path), problems };
}

export function graphBinding(ctx: Pick<LineContext, 'run' | 'policy'>): GraphBinding {
  return { runId: ctx.run.id, baseCommit: ctx.run.baseCommit, workspace: ctx.run.repo, reviewSeats: reviewSeatsOf(ctx.policy) };
}

function graphBoundOf(ctx: Pick<LineContext, 'drafting'>): GraphBound {
  const bound = ctx.drafting.graphBound;
  if (bound === null) throw new Error('line: the run drafts its graph and its admission record holds no bound; admission refuses that');
  return bound;
}

function noGraph(): never {
  throw new Error('line: no task graph is locked yet, and this run was not admitted to draft one');
}

/** A path is under `dir` when it is `dir/…`. */
function under(dir: string, path: string): boolean {
  return path.startsWith(`${dir}/`);
}

/**
 * A test draft: every file under the spec's test directory, read from the
 * bytes read, and the manifest the runtime builds from the drafter's
 * declarations of them (R60). The drafter writes what takes judgment, one
 * entry per test file; the runtime writes every check's id, kind,
 * `required`, timeout, tests, seed and case count, and a manifest the
 * drafter wrote is a stray path, discarded unread. The built manifest is a
 * file of the draft, so its hash covers it.
 *
 * Every refusal R15 and R17 make of a manifest at admission is then made of
 * the built one (R19): held to acceptance, property and behavioral checks,
 * to naming every drafted test, beside the verification manifest held to a
 * reproduction and distinct ids, to a check denying each authorization rule,
 * and to a framework that runs each acceptance check's tests exactly, over
 * the base with the draft in it. Problems are paths and codes, never base
 * output, which carries the repository.
 */
async function readTestDraft(ctx: LineContext, start: string, work: string, reported: readonly CheckRun[] | null): Promise<ReadDraft> {
  const requirements = ctx.requirements;
  if (requirements === null) throw new Error('line: drafted tests reached test-design with no run-requirements part locked; admission refuses that');
  const grant = ctx.policy.draftedChecks;
  if (grant === null) throw new Error('line: drafted tests reached test-design under a policy with no draftedChecks; admission refuses that');
  const manifestPath = manifestDraftPath(ctx.run.id);
  const declarationsPath = declarationsDraftPath(ctx.run.id);
  // The plan is part of the draft only while the policy observes; otherwise it is a stray path, discarded unread (R8b, D-R8b-01).
  const planPath = ctx.policy.triggers.observe === undefined ? null : planDraftPath(ctx.run.id);
  const testDir = requirements.testDirectory;
  const specPaths = new Set(specArtifacts(ctx).map((a) => a.path));
  const drafted = (path: string): boolean => path === planPath || (under(testDir, path) && !specPaths.has(path));
  const changed = (await ownDiff(start, work)).filter((e) => e.sha256 !== null).map((e) => e.path);
  const files: DraftFile[] = [];
  const problems: DraftProblem[] = [];
  for (const path of changed.filter(drafted).sort()) {
    const file = await draftFileAt(work, path);
    if (file !== undefined) files.push(file);
    else problems.push({ path, code: 'missing' });
  }
  const tests = files.filter((f) => f.path !== planPath).map((f) => f.path);
  if (planPath !== null) {
    // A drafted plan is held to the shape a supplied one is held to at admission (D-A-OB-11).
    const plan = files.find((f) => f.path === planPath);
    const json = plan === undefined ? undefined : jsonOf(plan);
    if (plan === undefined) problems.push({ path: planPath, code: 'missing' });
    else if (json === undefined) problems.push({ path: planPath, code: 'not-json' });
    else {
      const parsed = parsePlan(json, 'plan');
      if (!parsed.ok) for (const p of parsed.problems) problems.push({ path: `${planPath}#${p.path}`, code: p.code, message: p.message });
      else {
        // A check no run reported on the base commit would read `missing` only after the merge, so the plan goes back now (#103).
        // The drafter was handed every name it may use, so being told which of its own is not among them tells it nothing new.
        if (reported === null) throw new Error('line: a drafted plan was read with no check runs of the base commit to hold it to; the drafter is never run without them');
        for (const u of unreportedChecks(parsed.plan, reported)) problems.push({ path: `${planPath}#plan.${u.role}[${String(u.index)}]`, code: 'unreported' });
        // An environment no enabled subscription lists could never be seen, so the plan goes back naming it (R30, I5).
        for (const u of ungrantedEnvironments(parsed.plan, ctx.policy.triggers)) {
          const at = `plan.${u.role}[${String(u.index)}]`;
          problems.push({ path: `${planPath}#${at}`, code: 'not-subscribed', message: `${at}: no enabled deploy-status subscription lists the environment '${u.environment}'` });
        }
      }
    }
  }
  if (tests.length === 0) problems.push({ path: testDir, code: 'missing' });
  const base = basePath(ctx.components.workspaces, ctx.run.id);
  for (const test of tests) if (await existsIn(base, test)) problems.push({ path: test, code: 'exists' });

  const declarations = await readDeclarations(work, declarationsPath, problems);
  let checks: CheckSpec[] | undefined;
  if (declarations !== undefined) {
    const built = manifestBytes(buildManifest(declarations, testDir, grant, (path) => {
      const file = files.find((f) => f.path === path);
      return file === undefined ? undefined : bytesOf(file);
    }));
    const manifest: DraftFile = { path: manifestPath, sha256: sha256(built), base64: Buffer.from(built).toString('base64') };
    // Recorded in path order with the tests, as a manifest the drafter wrote was.
    files.push(manifest);
    files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    // A check is built from one declaration, in order, so a problem with `checks[i]` is one with `tests[i]`.
    checks = draftedChecks(manifest, problems, (path) => path.replace(manifestPath, declarationsPath).replace(/\bchecks\[/u, 'tests['));
    declarations.forEach((declaration, i) => {
      const at = `${declarationsPath}#tests[${String(i)}]`;
      if (!tests.includes(declaration.path)) problems.push({ path: `${at}.path`, code: 'unreferenced' });
      // A behavioral check runs the product over its test file, so the vector names it; one that did not would lock a file nothing runs.
      else if (declaration.command !== undefined && !declaration.command.includes(declaration.path)) problems.push({ path: `${at}.command`, code: 'unreferenced' });
    });
    // Every file a drafted command names is a drafted test, which the lock holds, or a file of the base, which a change to
    // escalates. A path that is neither is one the builder could write and then be judged by, so it is refused here (#67, I3).
    for (const [i, declaration] of declarations.entries()) {
      if (declaration.command === undefined) continue;
      for (const [j, operand] of commandOperands(declaration.command).entries()) {
        if (tests.includes(operand) || (await regularFileIn(base, operand))) continue;
        problems.push({ path: `${declarationsPath}#tests[${String(i)}].command[${String(j + 1)}]`, code: 'unreferenced' });
      }
    }
    const declared = new Set(declarations.map((d) => d.path));
    for (const test of tests) if (!declared.has(test)) problems.push({ path: test, code: 'unreferenced' });
  }
  if (checks !== undefined) {
    for (const p of mergedCheckProblems(ctx.checks, checks)) problems.push({ path: `${manifestPath}#${p.path}`, code: p.code });
    const undenied = denialRefusal(ctx.securityPart, [...ctx.checks, ...checks], ctx.policy.propertyPerAuthorizationRule);
    if (undenied?.reason === 'denial-check-missing') for (const rule of undenied.rules) problems.push({ path: `${manifestPath}#deniesRule:${rule}`, code: 'denial-check-missing' });
    // A bug fix's draft needs a required check declaring that it reproduces the defect; no other run's may declare one (A-R16-04).
    for (const p of reproductionProblems(checks, ctx.drafting.template === 'bug-fix', manifestPath, false)) problems.push({ path: p.path, code: p.code });
    if (problems.length === 0) {
      // Each acceptance check's tests bound to the base's framework, over the base with the draft written in (D-R15-04).
      const tree = await draftTree(ctx, files);
      const installs = (await planInstall(tree, ctx.components.installers, ctx.policy.installRegistries)).kind === 'install';
      const unbound = await suiteBindingProblems(checks, tree, tests, installs);
      if (unbound.length === 0) unbound.push(...(await propertyAdmissionProblems(checks, tree)));
      for (const p of unbound) problems.push({ path: `${manifestPath}#${p.path}`, code: p.code });
      // A file the base's framework runs is an acceptance check, judged by the runner's report of whether it loaded.
      // Given a command it would be judged by an exit code instead, so the drafter may not choose that (#286, A-R60-01).
      const commanded = (declarations ?? []).flatMap((d, i) => (d.command === undefined ? [] : [{ path: d.path, i }]));
      const run = new Set(await frameworkSuitesAmong(tree, commanded.map((c) => c.path)));
      for (const { path, i } of commanded) {
        if (run.has(path)) problems.push({ path: `${declarationsPath}#tests[${String(i)}].command`, code: 'unbound' });
      }
    }
  }
  // The declarations were read, so they are not a stray path; a manifest the drafter wrote is, and is named as discarded.
  return { files, discarded: await discardedOf(start, work, (p) => drafted(p) || p === declarationsPath), problems };
}

/** The drafter's declarations, read from its workspace and held to their shape; undefined where they are missing or wrong, the problem added. */
async function readDeclarations(work: string, path: string, problems: DraftProblem[]): Promise<TestDeclaration[] | undefined> {
  const file = await draftFileAt(work, path);
  if (file === undefined) {
    problems.push({ path, code: 'missing' });
    return undefined;
  }
  const json = jsonOf(file);
  if (json === undefined) {
    problems.push({ path, code: 'not-json' });
    return undefined;
  }
  const parsed = parseDeclarations(json, 'declarations');
  if (!parsed.ok) {
    for (const p of parsed.problems) problems.push({ path: `${path}#${p.path}`, code: p.code, message: p.message });
    return undefined;
  }
  return parsed.declarations;
}

/**
 * The built manifest's checks, held alone to a manifest's shape; undefined
 * where it is not one, its problems added at the declaration each came
 * from, since that is what the drafter wrote and can change.
 */
function draftedChecks(manifest: DraftFile, problems: DraftProblem[], where: (path: string) => string): CheckSpec[] | undefined {
  const json = jsonOf(manifest);
  if (json === undefined) {
    problems.push({ path: where(manifest.path), code: 'not-json' });
    return undefined;
  }
  const parsed = parseManifest(json, { alone: false });
  if (!parsed.ok) {
    for (const p of parsed.problems) problems.push({ path: where(`${manifest.path}#${p.path}`), code: p.code, message: p.message });
    return undefined;
  }
  return parsed.checks;
}

/** The base with a test draft's files written in: what its checks run over and what its tests are bound against (R19). */
async function draftTree(ctx: LineContext, files: readonly DraftFile[]): Promise<string> {
  const { workspaces } = ctx.components;
  const tree = draftBaseRunPath(workspaces, ctx.run.id, draftDigest(files));
  await copyTree(basePath(workspaces, ctx.run.id), tree);
  await writeFiles(tree, files.map((f) => ({ path: f.path, bytes: bytesOf(f) })));
  return tree;
}

/** The checks a test draft is judged with: the verification manifest's and its own. */
function checksWithDraft(ctx: LineContext, record: DraftRecord): CheckSpec[] {
  const manifest = fileOf(record, manifestDraftPath(ctx.run.id));
  const parsed = manifest === undefined ? undefined : parseManifest(jsonOf(manifest), { alone: false });
  if (parsed?.ok !== true) throw new Error(`line: test draft ${record.sha256} reached its base run without a manifest that parses`);
  return [...ctx.checks, ...parsed.checks];
}

/**
 * Runs the draft's checks, and the verification manifest's, over the base
 * with the draft in it, once per draft hash, and records the result under
 * that hash (R19, D-A-BF-01). A record already written for the hash is the
 * one used: a resume never runs them twice.
 */
async function baseRunDraft(ctx: LineContext, record: DraftRecord): Promise<StationRefusal | undefined> {
  let ref = await ctx.components.vault.readBaseRun(ctx.run.id, record.sha256);
  if (ref === null) {
    const tree = await draftTree(ctx, record.files);
    const ran = await runOnBase(ctx, { tree, checks: checksWithDraft(ctx, record), draft: record.sha256 });
    if (!('hash' in ran)) return ran;
    ref = ran;
  }
  await updateAttempt(ctx, 'test-design', { baseRun: ref });
  return undefined;
}

/**
 * The base record of a test draft, judged: each drafted check that did not do
 * what it declared, as the run's records and a person read it, and a
 * refusal of the run where a check the run was admitted with did not, which
 * no draft caused and no redraft cures.
 */
async function judgeBase(ctx: LineContext, ref: VaultRef, record: DraftRecord): Promise<{ parts: BaseRefusalPart[]; refusal?: StationRefusal }> {
  const base = await readRecord<BaseRunRecord>(ctx, ref);
  const checks = checksWithDraft(ctx, record);
  const admitted = new Set(ctx.checks.map((c) => c.id));
  const mismatched = baseMismatches(checks, base);
  const own = mismatched.filter((m) => admitted.has(m.checkId));
  if (own.length > 0) {
    const refusal = baseRefusal(ctx.checks, base, ref);
    if (refusal !== undefined) return { parts: [], refusal };
  }
  return { parts: mismatched.filter((m) => !admitted.has(m.checkId)).map(baseRefusalPart) };
}

/** A mismatch as the run's records hold it and a person reads it: the exit code where the check ran and did the contrary, else its cause. */
export function baseRefusalPart(m: BaseMismatch): BaseRefusalPart {
  if (m.cause === 'contrary' && m.exitCode !== null) return { checkId: m.checkId, declared: m.declared, exitCode: m.exitCode };
  return { checkId: m.checkId, declared: m.declared, cause: m.cause === 'suite-count' ? 'suite-short' : m.cause === 'did-not-load' ? 'did-not-load' : 'did-not-start' };
}

/**
 * What a recorded test draft's own checks did on the base that they did not
 * declare, from the draft's manifest and its base record alone: what `status`
 * shows a person deciding it, so a test that did not load is named there and
 * not only in a send-back's record (R60). Empty where the manifest does not
 * parse, which the draft's own problems already say.
 */
export function draftBaseParts(runId: string, record: DraftRecord, base: BaseRunRecord): BaseRefusalPart[] {
  const manifest = fileOf(record, manifestDraftPath(runId));
  const parsed = manifest === undefined ? undefined : parseManifest(jsonOf(manifest), { alone: false });
  return parsed?.ok === true ? baseMismatches(parsed.checks, base).map(baseRefusalPart) : [];
}

/** The draft's files as the critic reads them: each path, then its text. */
function renderDraft(record: DraftRecord): string {
  return record.files.map((f) => `--- ${f.path}\n${new TextDecoder().decode(bytesOf(f))}`).join('\n');
}

/** What the runtime says in place of a finding it could not read, as the drafter is told it (D-A-DS-07). */
const UNREADABLE_CRITIC = 'the critic returned no result the runtime could read as a list of findings';
const UNLOCATED_CRITIC = 'the critic named a file the draft does not hold, so its finding could not be located';
const UNRECORDABLE_CRITIC = 'the critic returned a finding that was not a file of the draft and a note';
const RECORDED_BEFORE_CRITIC = 'the critic raised a finding that named no file of the draft';

/**
 * A critic finding as its drafter is sent it: a located one is its file and
 * the critic's note, which D-A-DS-07 lets through; a refused one is the
 * runtime's own text, never the critic's (R28).
 */
export function criticNote(f: CriticFinding): string {
  if (f.kind === 'located') return `${f.path}: ${f.note}`;
  switch (f.cause) {
    case 'unreadable': return UNREADABLE_CRITIC;
    case 'unlocated': return UNLOCATED_CRITIC;
    case 'unrecordable': return UNRECORDABLE_CRITIC;
    case 'recorded-before': return RECORDED_BEFORE_CRITIC;
  }
}

/**
 * The text a critic's answer is read from: the message with no fence in it,
 * or what its one fenced block holds; undefined where the message names no
 * one answer. A fence is a line of its own, three backticks with `json` or
 * nothing after them, and the message holds exactly two. Text outside the
 * block that itself writes the `findings` key is a second answer, or a
 * quotation of one, and is refused: a block quoted from the draft, with the
 * findings after it in no block, would otherwise be read as clean (gemini-1).
 */
function answerOf(narrative: string): string | undefined {
  if (!narrative.includes('```')) return narrative.trim();
  const lines = narrative.split(/\r?\n/u);
  const fences = lines.flatMap((line, index) => (line.startsWith('```') ? [index] : []));
  const [open, close] = fences;
  if (fences.length !== 2 || open === undefined || close === undefined || narrative.split('```').length !== 3) return undefined;
  if (!/^```(?:json)?[ \t]*$/u.test(lines[open] ?? '') || !/^```[ \t]*$/u.test(lines[close] ?? '')) return undefined;
  const outside = [...lines.slice(0, open), ...lines.slice(close + 1)].join('\n');
  if (/["'`]findings["'`]/u.test(outside)) return undefined;
  return lines.slice(open + 1, close).join('\n').trim();
}

/**
 * Whether any object in JSON text that parses writes a key twice. `JSON.parse`
 * keeps the last and says nothing, so `{"findings": [a finding], "findings": []}`
 * would read as clean (codex-3).
 */
function repeatsAKey(text: string): boolean {
  // One entry per open object or array: an object's keys so far, null for an array.
  const open: Array<Set<string> | null> = [];
  let key = false;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      const keys = open[open.length - 1];
      if (key && keys != null) {
        const name = JSON.parse(text.slice(i, end + 1)) as string;
        if (keys.has(name)) return true;
        keys.add(name);
        key = false;
      }
      i = end + 1;
      continue;
    }
    if (c === '{') {
      open.push(new Set());
      key = true;
    } else if (c === '[') {
      open.push(null);
      key = false;
    } else if (c === '}' || c === ']') {
      open.pop();
      key = false;
    } else if (c === ',') {
      key = open[open.length - 1] != null;
    }
    i += 1;
  }
  return false;
}

/**
 * A critic's result is its final message, `{"findings": [{"path", "note"}, …]}`,
 * with no severity, each `path` one of the draft's files (R28). Anything else
 * is one refused finding: a result the runtime cannot read is never a clean
 * one (I5, D-A-DS-07). A finding naming another path is refused `unlocated`,
 * kept, never measured, and still not clean.
 *
 * The object is the whole message, or the message's one fenced block: a
 * model that explains itself first and answers in a block is read by the
 * block, and the text around it is read by nobody (R44b, #73). A message
 * with two blocks, with text around an object in no block, or with the
 * `findings` key written outside its block names no one answer and is
 * unreadable, as is an object that writes a key twice.
 *
 * Clean means the answer holds no finding. It does not mean the text around
 * the answer raised none: a critic that objects in prose and answers with an
 * empty list is read as clean (codex-2), as one that answered with the empty
 * list alone always was.
 */
export function readCriticResult(narrative: string, paths: ReadonlySet<string>): { readable: boolean; findings: CriticFinding[] } {
  const unreadable = { readable: false, findings: [{ kind: 'refused', cause: 'unreadable' } as const] };
  const text = answerOf(narrative);
  if (text === undefined) return unreadable;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return unreadable;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed) || repeatsAKey(text)) return unreadable;
  const keys = Object.keys(parsed);
  const { findings } = parsed as { findings?: unknown };
  if (keys.length !== 1 || !Array.isArray(findings)) return unreadable;
  const out: CriticFinding[] = [];
  for (const element of findings as unknown[]) {
    // One element that is not a path and a note is refused on its own: the located findings beside it are kept,
    // and the draft still goes back, since a refused finding is not a clean one (I5; R28 triage, codex-2).
    if (typeof element !== 'object' || element === null || Array.isArray(element)) {
      out.push({ kind: 'refused', cause: 'unrecordable' });
      continue;
    }
    const { path, note, ...rest } = element as Record<string, unknown>;
    if (Object.keys(rest).length > 0 || typeof path !== 'string' || typeof note !== 'string' || note.trim() === '') {
      out.push({ kind: 'refused', cause: 'unrecordable' });
      continue;
    }
    out.push(paths.has(path) ? { kind: 'located', path, note } : { kind: 'refused', cause: 'unlocated' });
  }
  return { readable: true, findings: out };
}

/**
 * Seats the critic over the recorded bytes, read-only, granted what the
 * drafter was, the draft, and the rubric (R19). Graded against the drafter
 * from the models the runtime resolved, and again from the model its result
 * names, keeping the weaker (I6). Where it would be the drafter's own model,
 * no critic is seated: the condition fails and the draft goes to a person.
 */
async function critique(ctx: LineContext, station: DraftStation, current: DraftAttempt, record: DraftRecord): Promise<StationRefusal | undefined> {
  const driver = seatDriver(draftingDrivers(ctx), station, 'critic');
  const seat = seatTask(ctx.state, station, 'critic', ctx.run.baseCommit);
  const contract = CRITIC_CONTRACTS[station];
  const capability = capabilityRefusal({ ...STATION_CONTRACTS[station], requires: contract.requires }, driver.capabilities());
  if (capability !== undefined) return capability;
  const planned = driver.resolveModel(tierFor(scopeFor(ctx, seat), station, attemptsOf(ctx.state, seat)));
  if (gradeOf(record.model, planned) === 'same-model') {
    await updateAttempt(ctx, station, { critic: 'not-seated' });
    return undefined;
  }
  const rubric = ctx.drafting.rubrics[station];
  if (rubric === undefined) throw new Error(`line: no rubric was admitted for the ${station} critic; admission refuses that`);

  const offered: Partial<Record<ContextGrant, string>> = { draft: renderDraft(record), rubric: rubric.text };
  if (station === 'spec') {
    if (ctx.drafting.intent !== null) offered.intent = ctx.drafting.intent;
  } else {
    const spec = await readText(ctx, specArtifacts(ctx));
    if (spec.tampered.length > 0) return recordTamper(ctx, station, null, spec.tampered, { phase: 'context' }, null);
    offered['locked-spec'] = spec.text;
  }
  // The critic is granted what its drafter was, the target's instructions included (R24).
  const instructions = await repoInstructionsFor(ctx, seat, contract, DRAFT_ROLES[station].critic);
  const context = joinParts(grantedCriticContext(contract, withInstructions(offered, instructions)));

  const started = await startAttempt(ctx, seat);
  if (started !== undefined) return started;
  const { workspaces } = ctx.components;
  const { work } = draftPaths(workspaces, ctx.run.id, station, 'critic', current.attempt);
  const base = basePath(workspaces, ctx.run.id);
  if (station === 'test-design') await copyOnly(base, work, specArtifacts(ctx).map((a) => a.path));
  else await copyTree(base, work);
  await omitWithheld(ctx, DRAFT_ROLES[station].critic, work);
  await omitMockup(ctx, work);
  await writeFiles(work, record.files.map((f) => ({ path: f.path, bytes: bytesOf(f) })));

  const role = pinnedRole(ctx, DRAFT_ROLES[station].critic);
  // Which attempt's draft it reads, and nothing else of the drafter's history.
  const ran = await runTask(ctx, seat, driver, role, context, work, { mode: 'ro', suffix: retrySuffix(station, current.attempt, []), inputs: instructions.input === undefined ? [] : [instructions.input] });
  if (!ran.ok) return spendRetry(ctx, seat, ran.error, ran.budgetSpent);
  const problems = taskResultProblems(ran.result);
  if (problems.length > 0) {
    throw new Error(`line: the critic's result at ${station} does not match the TaskResult contract, so it was not recorded: ${problems.join('; ')}`);
  }
  const result = await ctx.components.vault.recordTaskResult(ctx.run.id, ran.result);
  await commit(ctx, { tasks: { [seat.id]: 'passed' }, results: { [seat.id]: result } });
  const read = readCriticResult(ran.result.claim.narrative, new Set(record.files.map((f) => f.path)));
  // The weaker of the planned seat and the one the result names: what the critic reports never widens it (I2, I6).
  const grade = weakerGrade(gradeOf(record.model, planned), gradeOf(record.model, ran.result.model));
  const critic: CriticRecord = {
    runId: ctx.run.id,
    station,
    attempt: current.attempt,
    draft: record.sha256,
    drafter: record.model,
    critic: ran.model,
    grade,
    binding: grade === 'different-family',
    readable: read.readable,
    findings: read.findings,
    rubric: rubric.sha256,
    role: { id: role.role, sha256: role.sha256 },
    collectedBy: 'runtime',
  };
  const ref = await ctx.components.vault.recordCriticResult(critic);
  await updateAttempt(ctx, station, { critic: ref });
  return undefined;
}

function draftingDrivers(ctx: LineContext): DraftingDrivers {
  const drivers = ctx.components.drafting ?? null;
  if (drivers === null) throw new Error('line: the run drafts and its component graph names no drafting drivers; admission refuses that');
  return drivers;
}

/**
 * The artifacts a locked draft makes of the line's: a spec's file and its
 * three parts, the tests and their manifest (R19), or the task graph (R5a). Pure, from the lock's
 * paths, so a drive and a resume derive the same set.
 */
export function lockedArtifacts(artifacts: LineArtifacts, runId: string, station: DraftStation, files: ReadonlyArray<{ readonly path: string; readonly sha256: string }>): LineArtifacts {
  const at = (path: string): { path: string; sha256: string } | null => files.find((f) => f.path === path) ?? null;
  if (station === 'spec') {
    const paths = specDraftPaths(runId);
    const spec = at(paths.spec);
    return {
      ...artifacts,
      spec: spec === null ? [] : [spec],
      specParts: {
        security: at(paths.security), runRequirements: at(paths.runRequirements), questions: at(paths.questions),
        defect: at(paths.defect), reproduction: at(paths.reproduction),
      },
      // Locked with the spec, and no part of what `locked-spec` reads; the builder is given it under its own grant (R75).
      mockup: at(paths.mockup),
    };
  }
  if (station === 'plan') return { ...artifacts, taskGraph: at(graphDraftPath(runId)) };
  const manifest = manifestDraftPath(runId);
  const plan = planDraftPath(runId);
  return { ...artifacts, acceptanceTests: files.filter((f) => f.path !== manifest && f.path !== plan), acceptanceManifest: at(manifest), observationPlan: at(plan) };
}

/**
 * The approved draft written into the run's base and locked there against
 * its hash (R19). The base is the artifact root: nothing is written into the
 * checkout a person works in (R63). The lock record comes first, with the
 * base digest the draft makes, and is committed before anything is written;
 * then the files, then the Vault's lock of each path not already locked.
 * Every step can be taken again by a resume, and the lock is held to the
 * approved hash: bytes changed in the base after the draft was read are a
 * tamper, never what is locked (I3).
 */
export async function lockApproved(ctx: LineContext, station: DraftStation, approval: DraftLockRecord['approval']): Promise<StationRefusal | undefined> {
  const { vault, workspaces } = ctx.components;
  const drafts = draftsOf(ctx.state, station);
  const current = drafts.attempts.at(-1);
  if (current?.draft == null || current.sha256 === null) throw new Error(`line: ${station} approved no draft`);
  const record = await readRecord<DraftRecord>(ctx, current.draft);
  if (record.problems.length > 0 || record.files.length === 0) throw new Error(`line: ${station}'s draft ${record.sha256} carries problems and cannot be locked; approval refuses it`);
  // The graph's own worst case against the bound's, which is the figure a person approved, before anything is written (R5a, I5).
  if (station === 'plan') graphWithinBound(ctx, record);
  const base = basePath(workspaces, ctx.run.id);
  let lock: DraftLockRecord;
  if (drafts.locked === null) {
    // A path the base holds with other bytes than the draft is refused before the lock is recorded. Once it is
    // recorded a resume finishes the write (`settleBase`), which cannot tell a file a stop left half-written from one
    // that was there first, so a collision found only afterwards would be overwritten by a stop and a resume (R63).
    const collided: Array<{ path: string; expected: string; actual: string }> = [];
    for (const file of record.files) {
      const there = await fileAt(base, file.path);
      if (there !== undefined && there.sha256 !== file.sha256) collided.push({ path: file.path, expected: file.sha256, actual: there.sha256 });
    }
    if (collided.length > 0) return recordTamper(ctx, station, null, collided, { phase: 'draft-lock' }, null);
    // The digest the base will have, computed on a copy, so the base itself is changed only once the lock is recorded.
    const scratch = scratchPath(workspaces, ctx.run.id, `lock.${station}`);
    await copyTree(base, scratch);
    await writeFiles(scratch, record.files.map((f) => ({ path: f.path, bytes: bytesOf(f) })));
    const digest = await treeDigest(scratch);
    await rm(scratch, { recursive: true, force: true });
    lock = {
      runId: ctx.run.id,
      station,
      draft: { sha256: record.sha256, attempt: record.attempt },
      files: record.files.map(({ path, sha256: hash }) => ({ path, sha256: hash })),
      approval,
      baseTreeSha256: digest,
      collectedBy: 'runtime',
    };
    const ref = await vault.recordDraftLock(lock);
    await commit(ctx, { drafts: { [station]: { ...draftsOf(ctx.state, station), locked: ref } } });
  } else {
    lock = await readRecord<DraftLockRecord>(ctx, drafts.locked);
  }

  const held = new Set((await vault.readLocks(ctx.run.id))?.entries.map((e) => e.path) ?? []);
  const unlocked = record.files.filter((f) => !held.has(f.path));
  // A path the base holds with other bytes than the draft is not overwritten: it is a file of the commit or an
  // admitted artifact, and a draft that replaced one would change what the run was admitted over.
  const clobbered: Array<{ path: string; expected: string; actual: string }> = [];
  for (const file of unlocked) {
    const there = await fileAt(base, file.path);
    if (there !== undefined && there.sha256 !== file.sha256) clobbered.push({ path: file.path, expected: file.sha256, actual: there.sha256 });
  }
  if (clobbered.length > 0) return recordTamper(ctx, station, null, clobbered, { phase: 'draft-lock' }, null);
  // Only what is not yet locked: a locked path is never written again, or a rewrite would launder a change to it.
  await writeFiles(base, unlocked.map((f) => ({ path: f.path, bytes: bytesOf(f) })));
  if (unlocked.length > 0) await vault.lock(ctx.run.id, unlocked.map((f) => f.path), station);
  const manifest = await vault.readLocks(ctx.run.id);
  const tampered = record.files.flatMap((file) => {
    const entry = manifest?.entries.find((e) => e.path === file.path);
    return entry?.sha256 === file.sha256 ? [] : [{ path: file.path, expected: file.sha256, actual: entry?.sha256 ?? 'missing' }];
  });
  if (tampered.length > 0) return recordTamper(ctx, station, null, tampered, { phase: 'draft-lock' }, null);
  const digest = await treeDigest(base);
  if (digest !== lock.baseTreeSha256) throw new Error(`line: the base is ${digest} after ${station}'s draft was written, not the ${lock.baseTreeSha256} its lock recorded`);

  // The critic findings the lock resolves, once it holds: derived from the draft records alone, and derived
  // again by a resume, where each outcome already written is refused and nothing more is written (R28).
  const lockRef = draftsOf(ctx.state, station).locked;
  if (lockRef !== null) await resolveCriticFindings(vault, ctx.state, station, lockRef, lock, () => new Date().toISOString());

  applyLock(ctx, station, record);
  ctx.baseTreeSha256 = lock.baseTreeSha256;
  return undefined;
}

/**
 * The graph a recorded draft holds, parsed from its bytes with the review
 * task the runtime adds. A draft that reached its lock parsed when it was
 * read, so a failure here is the validator having changed under the record.
 */
function draftedGraphOf(ctx: LineContext, record: DraftRecord): TaskGraph {
  const file = fileOf(record, graphDraftPath(ctx.run.id));
  const parsed = file === undefined ? undefined : parseDraftedGraph(jsonOf(file), graphBinding(ctx), graphBoundOf(ctx));
  if (parsed?.ok !== true) throw new Error(`line: graph draft ${record.sha256} reached its lock without a graph that parses`);
  return parsed.graph;
}

/**
 * Refuses to lock a drafted graph whose worst case is above the bound's
 * (R5a, I5). The bound's is what admission compared the approved figure
 * with, and a graph the bound's checks passed cannot cost more: no more
 * build tasks, each under a role no costlier than the costliest allowed, and
 * the same one review. This is that argument asserted on the numbers, so a
 * change to either side that breaks it stops the run before anything of the
 * graph is written, rather than spending past an approval.
 */
function graphWithinBound(ctx: LineContext, record: DraftRecord): void {
  const stations = DRAFT_STATIONS.filter((station) => ctx.drafting.drafted[station]);
  const own = worstCaseCost(draftedGraphOf(ctx, record), ctx.policy, stations).usd;
  const approved = worstCaseCost(boundGraph(graphBoundOf(ctx), ctx.policy, graphBinding(ctx)), ctx.policy, stations).usd;
  if (own > approved) throw new Error(`line: graph draft ${record.sha256} could cost ${String(own)} USD, above the ${String(approved)} the run was approved for; refusing to lock it`);
}

/** The line's artifacts, checks, graph, and spec parts once `record` is locked at `station`, parsed from the bytes it holds. */
function applyLock(ctx: LineContext, station: DraftStation, record: DraftRecord): void {
  ctx.artifacts = lockedArtifacts(ctx.artifacts, ctx.run.id, station, record.files);
  if (station === 'plan') {
    ctx.graph = draftedGraphOf(ctx, record);
    return;
  }
  if (station === 'spec') {
    const paths = specDraftPaths(ctx.run.id);
    const security = fileOf(record, paths.security);
    const requirements = fileOf(record, paths.runRequirements);
    const part = security === undefined ? undefined : parseSecurityPart(jsonOf(security));
    const req = requirements === undefined ? undefined : parseRunRequirements(jsonOf(requirements), 'runRequirements');
    ctx.securityPart = part?.ok === true ? part.part : null;
    ctx.requirements = req?.ok === true ? req.part : null;
    return;
  }
  ctx.checks = checksWithDraft(ctx, record);
}

/** The text of each spec part locked or admitted, parsed: what a drive started from the records holds. */
export function parsedParts(texts: { security: unknown; runRequirements: unknown }): { securityPart: SecurityPart | null; requirements: RunRequirements | null } {
  const part = texts.security === undefined ? undefined : parseSecurityPart(texts.security);
  const req = texts.runRequirements === undefined ? undefined : parseRunRequirements(texts.runRequirements, 'runRequirements');
  return { securityPart: part?.ok === true ? part.part : null, requirements: req?.ok === true ? req.part : null };
}

/**
 * Writes the files of each committed draft lock that the Vault has not yet
 * locked into the base again, so a base a stop left half-written is whole
 * before a resume checks its digest (R19). A path the Vault has locked is
 * left as it is: the base is where a lock is verified (R63), so writing a
 * locked file again would replace a changed one with its recorded bytes and
 * the change would never be read as the tamper it is.
 */
export async function settleBase(vault: Vault, base: string, state: RunState): Promise<string | null> {
  let digest: string | null = null;
  const held = new Set((await vault.readLocks(state.runId))?.entries.map((e) => e.path) ?? []);
  for (const station of DRAFT_STATIONS) {
    const lockRef = state.drafts[station]?.locked ?? null;
    if (lockRef === null) continue;
    const lock = JSON.parse(new TextDecoder().decode(await vault.read(lockRef))) as DraftLockRecord;
    const attempt = state.drafts[station]?.attempts.find((a) => a.attempt === lock.draft.attempt);
    if (attempt?.draft == null) throw new Error(`run ${state.runId}: the ${station} lock names an attempt run state does not hold`);
    const record = JSON.parse(new TextDecoder().decode(await vault.read(attempt.draft))) as DraftRecord;
    await writeFiles(base, record.files.filter((f) => !held.has(f.path)).map((f) => ({ path: f.path, bytes: bytesOf(f) })));
    digest = lock.baseTreeSha256;
  }
  return digest;
}
