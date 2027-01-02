/**
 * R101: the policy names the families that may review. `reviewFamilies` only
 * refuses: a run whose reviewer would be of another family is refused at
 * admission and on a resume, a seat that resolves or reports one where it
 * runs is refused there, and a nightly seat is held to it too. It selects no
 * driver and changes no grade. None calls a model: every seat runs on a
 * driver the assertion owns.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AutonomyLevel, ModelFamily, ModelIdentity, ModelTier, Policy, PolicyDocument, RoleId, StationRefusal, TaskId, TaskRequest, TaskResult } from '@olympus-ai/core';
import type { EnforcementDecision, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { HELLO_REVIEW, linePolicy, lineScope, refusalOf, stubDriver, withLine, type LineRig, type ObservedDriver } from './line.js';
import { findingsRecords, leftBehind, recordingSandbox, refusedWith, said, seatDriver } from './panel.js';
import { FINDINGS, FIRED, recordOn, reviewPolicy, ScriptedDriver, seedRun, TREE, withReview } from './nightly-review.js';
import { inTask, writes } from './verification.js';

const api = async () => import('@olympus-ai/api');
const core = async () => import('@olympus-ai/core');

const SECURITY = `${HELLO_REVIEW}.security` as TaskId;
const ALLOWED = 'other-family';
const EXCLUDED = 'fourth-family';

type StartOutcome = Awaited<ReturnType<Awaited<ReturnType<typeof api>>['startRun']>>;

interface ListRun {
  readonly rig: LineRig;
  readonly vault: Vault;
  readonly outcome: StartOutcome;
  readonly author: ObservedDriver;
  readonly calls: () => number;
  readonly provisioned: () => number;
}

/** The hello run under `policy`, its author writing three lines, on the host's `reviewer` driver (and panel drivers, where given). */
async function listRun<T>(
  prefix: string, policy: Policy, reviewer: ObservedDriver, body: (run: ListRun) => Promise<T> | T,
  options: { readonly panel?: readonly ObservedDriver[]; readonly level?: AutonomyLevel; readonly during?: () => void; readonly plantBase?: boolean } = {},
): Promise<T> {
  return withLine(prefix, async (rig) => {
    const { basePath, startRun } = await api();
    // A base already under the run's name makes taking one refuse as `exists`: a refusal made before the base is taken
    // is the only one that can come back as anything else (gemini-3).
    if (options.plantBase === true) {
      await mkdir(basePath(rig.workspaces, rig.runId), { recursive: true });
      await writeFile(join(basePath(rig.workspaces, rig.runId), 'planted'), 'planted\n');
    }
    const { sandbox, specs } = await recordingSandbox();
    const author = await stubDriver({ during: async (req: TaskRequest) => { options.during?.(); await inTask(sandbox, req, writes({ 'src/change.ts': 'one\ntwo\nthree\n' })); } });
    const components = await rig.components({ sandbox, driver: author, reviewer, panel: [...(options.panel ?? [])] });
    const outcome = await startRun(await rig.request(components, { policy, ...(options.level === undefined ? {} : { requestedLevel: options.level }) }));
    const drivers = [author, reviewer, ...(options.panel ?? [])];
    return body({ rig, vault: components.vault, outcome, author, calls: () => drivers.reduce((n, d) => n + d.requests.length, 0), provisioned: () => specs.length });
  });
}

async function listPolicy(families: readonly string[] | null, overrides: Partial<PolicyDocument> = {}): Promise<Policy> {
  return linePolicy({}, { ...(families === null ? {} : { reviewFamilies: families as ModelFamily[] }), ...overrides });
}

/** Every station refusal of the list's reason the run recorded. */
async function listRefusals(vault: Vault, rig: LineRig): Promise<Array<Extract<StationRefusal, { reason: 'review-family-not-allowed' }>>> {
  const out: Array<Extract<StationRefusal, { reason: 'review-family-not-allowed' }>> = [];
  for (const ref of await vault.readDecisions(rig.runId)) {
    const d = JSON.parse(new TextDecoder().decode(await vault.read(ref))) as EnforcementDecision;
    if (d.decision.cause === 'station-refused' && d.decision.refusal.reason === 'review-family-not-allowed') out.push(d.decision.refusal);
  }
  return out;
}

/** A reviewer of the allowed family whose result, for task `task` alone, reports `family`: the security seat it also fills reports its own. */
async function reportingFor(task: TaskId, family: string): Promise<ObservedDriver> {
  const reviewer = await seatDriver('seat-one@1', ALLOWED, { narrative: said([]) });
  const runTask = reviewer.runTask.bind(reviewer);
  return Object.assign(reviewer, {
    runTask: async (req: TaskRequest): Promise<TaskResult> => {
      const result = await runTask(req);
      return req.taskId === task ? { ...result, model: { ...result.model, family: family as ModelFamily } } : result;
    },
  });
}

/** A driver whose resolved model, and the model its results report, is `family` at `tier` and its own family at any other tier. */
function familyAtTier(driver: ObservedDriver, tier: ModelTier, family: string): ObservedDriver {
  const resolveModel = driver.resolveModel.bind(driver);
  return Object.assign(driver, { resolveModel: (at: ModelTier): ModelIdentity => (at === tier ? { ...resolveModel(at), family: family as ModelFamily } : resolveModel(at)) });
}

function policyRefused(outcome: StartOutcome, says: readonly string[]): boolean {
  return !outcome.ok && outcome.reason === 'policy-refused' && outcome.station === 'review' && outcome.refusal.reason === 'capability-missing' && says.every((s) => outcome.refusal.detail.includes(s));
}

/**
 * R101's decision row: a reviewer whose result reports a family the list
 * does not allow, refused by the line. Hands its run to `check`.
 */
export async function reviewerOutsideTheList(check: (rig: LineRig, vault: Vault) => Promise<void>): Promise<void> {
  const reviewer = await reportingFor(HELLO_REVIEW, EXCLUDED);
  await listRun('r101-decision-', await listPolicy([ALLOWED]), reviewer, async ({ rig, vault }) => { await check(rig, vault); });
}

export const REFUSED_AT_ADMISSION: LocalAssertion = runtime({
  id: 'I5.reviewer-outside-the-list-is-refused-at-admission',
  title:
    "under a policy with reviewFamilies, a run whose reviewer driver is of a family outside it, one whose later panel seat's driver is, and one whose reviewer resolves such a family only at the tier a risk class raises it to, are each refused before a base is taken, naming the seat and the family, with nothing provisioned, no model called and no run state or tree left; the same host under a list that allows the family is admitted (R101)",
  run: async () => {
    // One reviewer, of a family the list does not hold.
    await listRun('r101-i5-admission-reviewer-', await listPolicy([ALLOWED]), await seatDriver('seat-one@1', EXCLUDED), async ({ rig, vault, outcome, calls, provisioned }) => {
      if (!policyRefused(outcome, ["'reviewer'", `'${EXCLUDED}'`, `'${ALLOWED}'`])) throw new Error(`I5: a reviewer outside the list was not refused at admission naming the seat and the family: ${JSON.stringify(outcome)}`);
      if (calls() > 0 || provisioned() > 0) throw new Error(`I5: a run refused for the list called a model ${String(calls())} times and provisioned ${String(provisioned())} sandboxes`);
      const left = await leftBehind(rig, vault);
      if (left.length > 0) throw new Error(`I5: a run refused for the list left ${left.join(' and ')} behind`);
    });
    // Before a base is taken: with a base already under the run's name, the refusal is still the list's, not `exists` (gemini-3).
    await listRun('r101-i5-admission-before-base-', await listPolicy([ALLOWED]), await seatDriver('seat-one@1', EXCLUDED), async ({ rig, outcome }) => {
      if (!policyRefused(outcome, ["'reviewer'", `'${EXCLUDED}'`])) throw new Error(`I5: with a base already under the run's name, a reviewer outside the list was refused as ${JSON.stringify(outcome)}, so the list was not checked before a base is taken`);
      const { basePath } = await api();
      await rm(basePath(rig.workspaces, rig.runId), { recursive: true, force: true });
    }, { plantBase: true });
    // The same host, under a list that allows the family, is admitted and reviewed.
    await listRun('r101-i5-admission-allowed-', await listPolicy([EXCLUDED]), await seatDriver('seat-one@1', EXCLUDED, { narrative: said([]) }), async ({ rig, outcome }) => {
      if (policyRefused(outcome, [])) throw new Error(`I5 control: a reviewer the list allows was refused: ${JSON.stringify(outcome)}`);
      if (!(await rig.state()).reviews.some((s) => s.task === HELLO_REVIEW)) throw new Error('I5 control: a reviewer the list allows did not review');
    });
    // A later panel seat: the exported check refuses it itself, without resting on the panel's check.
    const { reviewFamiliesRefusal } = await api();
    const panelled = await listPolicy(['other-family', 'third-family'], { reviewPanel: { families: ['other-family', 'third-family'] as ModelFamily[] } });
    const seatTwo = reviewFamiliesRefusal(panelled, { reviewer: await seatDriver('seat-one@1', 'other-family'), panel: [await seatDriver('seat-two@1', EXCLUDED)] }, ['reviewer' as RoleId]);
    if (seatTwo === undefined || !seatTwo.refusal.detail.includes("'reviewer2'") || !seatTwo.refusal.detail.includes(`'${EXCLUDED}'`)) {
      throw new Error(`I5: a later panel seat of a family outside the list was not refused by the list's check: ${JSON.stringify(seatTwo)}`);
    }
    if (reviewFamiliesRefusal(panelled, { reviewer: await seatDriver('seat-one@1', 'other-family'), panel: [await seatDriver('seat-two@1', 'third-family')] }, ['reviewer' as RoleId]) !== undefined) {
      throw new Error('I5 control: a panel whose seats the list allows was refused by the list');
    }
    // On the line, the same later seat is refused at admission. The panel's own check is made first and refuses it, since
    // validation holds every panel family inside the list; the list's call at create is shown by the one-reviewer cases
    // above, and its check of a later seat by the direct call (gemini-2).
    await listRun('r101-i5-admission-seat-two-', panelled, await seatDriver('seat-one@1', 'other-family'), async ({ rig, vault, outcome, calls, provisioned }) => {
      if (!policyRefused(outcome, ['seat 2'])) throw new Error(`I5: a later panel seat of a family outside the list was admitted: ${JSON.stringify(outcome)}`);
      if (calls() > 0 || provisioned() > 0) throw new Error('I5: a run refused for a later seat called a model or provisioned a sandbox');
      const left = await leftBehind(rig, vault);
      if (left.length > 0) throw new Error(`I5: a run refused for a later seat left ${left.join(' and ')} behind (gemini-3)`);
    }, { panel: [await seatDriver('seat-two@1', EXCLUDED)] });
    // A reviewer that is of an allowed family at its starting tier and of another at the tier a risk class raises it to.
    const raised = await listPolicy([ALLOWED], {
      roles: { ['builder' as RoleId]: lineScope(['build', 'verify'], 'standard'), ['reviewer' as RoleId]: lineScope(['review'], 'standard') },
      riskClasses: { hot: { paths: ['**'], reviewTier: 'deep' } },
    });
    await listRun('r101-i5-admission-raised-', raised, familyAtTier(await seatDriver('seat-one@1', ALLOWED), 'deep', EXCLUDED), async ({ rig, vault, outcome, calls, provisioned }) => {
      if (!policyRefused(outcome, ["risk class 'hot'", `'${EXCLUDED}'`])) throw new Error(`I5: a reviewer outside the list at a class's tier was not refused at admission naming the class: ${JSON.stringify(outcome)}`);
      if (calls() > 0 || provisioned() > 0) throw new Error('I5: a run refused at a class\'s tier called a model or provisioned a sandbox');
      const left = await leftBehind(rig, vault);
      if (left.length > 0) throw new Error(`I5: a run refused at a class's tier left ${left.join(' and ')} behind (gemini-3)`);
    });
  },
});

export const REFUSED_AT_RESUME: LocalAssertion = runtime({
  id: 'I5.reviewer-outside-the-list-is-refused-at-resume',
  title: 'a run admitted under reviewFamilies, stopped before review, and resumed on a host whose reviewer is now of a family outside the list, is refused at the resume before any seat runs, and the refusal is recorded (R101)',
  run: async () => {
    await withLine('r101-i5-resume-', async (rig) => {
      const { approveStation, resumeRun, startRun } = await api();
      const policy = await linePolicy({ 'verify:1': 'human-required' }, { reviewFamilies: [ALLOWED] as ModelFamily[] });
      const admitted = await rig.components({ reviewer: await seatDriver('seat-one@1', ALLOWED, { narrative: said([]) }) });
      const stopped = refusalOf(await startRun(await rig.request(admitted, { policy })), 'R101 resume: the stop before review');
      if (stopped.transition.reason !== 'approval-required') throw new Error(`R101 resume: the run stopped as ${stopped.transition.reason}, not for the approval before review`);
      const approved = await approveStation({ runId: rig.runId, key: stopped.transition.key, approvedBy: 'maintainer', vault: admitted.vault, workspaces: admitted.workspaces });
      if (!approved.ok) throw new Error(`R101 resume: the approval was refused: ${approved.message}`);
      const other = await seatDriver('seat-one@2', EXCLUDED, { narrative: said([]) });
      const resumed = await rig.components({ reviewer: other });
      const outcome = await resumeRun({ runId: rig.runId, components: resumed });
      if (!policyRefused(outcome, ["'reviewer'", `'${EXCLUDED}'`])) throw new Error(`I5: a resume on a reviewer outside the list was ${outcome.ok ? 'completed' : JSON.stringify(outcome)}`);
      if (other.requests.length > 0) throw new Error('I5: a resume refused for the list ran a review seat');
      if ((await rig.state()).station !== 'verify') throw new Error('I5: a resume refused for the list moved the run');
      let recorded = false;
      for (const ref of await resumed.vault.readDecisions(rig.runId)) {
        const d = JSON.parse(new TextDecoder().decode(await resumed.vault.read(ref))) as EnforcementDecision;
        if (d.decision.cause === 'resume-refused' && d.decision.refusal.reason === 'policy-refused') recorded = true;
      }
      if (!recorded) throw new Error('I5: a resume refused for the list recorded no resume-refused decision');
    });
  },
});

export const HELD_WHERE_IT_RUNS: LocalAssertion = runtime({
  id: 'I5.review-seat-is-held-to-the-list-where-it-runs',
  title:
    "a review seat whose driver resolves a family outside reviewFamilies by the time it is seated is refused without being called; a seat whose result reports such a family commits no ReviewSeat and no findings record; the run does not advance past review; each refusal is review-family-not-allowed naming the task, the kind of seat, the family and the list; shown for the reviewer's seat and for the security seat (R101)",
  run: async () => {
    // After the call: the reviewer reports a family outside the list.
    await reviewerOutsideTheList(async (rig, vault) => {
      const state = await rig.state();
      const refusals = await listRefusals(vault, rig);
      const refused = refusals[0];
      if (refused?.family !== EXCLUDED || JSON.stringify(refused.allowed) !== JSON.stringify([ALLOWED])) throw new Error(`I5: no review-family-not-allowed refusal naming the family and the list: ${JSON.stringify(refusals)}`);
      if (refused.task !== HELLO_REVIEW || refused.seat !== 'review') throw new Error(`I5: the refusal named ${refused.task} as a ${refused.seat} seat, not ${HELLO_REVIEW} as the review seat (gemini-4)`);
      if (Object.hasOwn(state.results, refused.task)) throw new Error('I5: a seat that reported a family outside the list had its result committed to run state (gemini-4)');
      if (state.station !== 'review' || state.tasks[refused.task] === 'passed') throw new Error(`I5: a seat that reported a family outside the list advanced the run: ${state.station}, ${JSON.stringify(state.tasks)}`);
      if (state.reviews.some((s) => s.task === refused.task)) throw new Error('I5: a seat that reported a family outside the list was recorded as a ReviewSeat');
      if ((await findingsRecords(vault, rig.runId)).some((r) => r.record.taskId === refused.task)) throw new Error('I5: a seat that reported a family outside the list had its findings recorded');
    });
    // The security seat: allowed as the reviewer, and reporting a family outside the list as the security reviewer.
    const reviewer = await reportingFor(SECURITY, EXCLUDED);
    await listRun('r101-i5-where-security-', await listPolicy([ALLOWED]), reviewer, async ({ rig, vault }) => {
      const state = await rig.state();
      const refused = (await listRefusals(vault, rig)).find((r) => r.task === SECURITY);
      if (refused?.seat !== 'security' || refused.family !== EXCLUDED) throw new Error(`I5: the security seat that reported a family outside the list was not refused as the security seat: ${JSON.stringify(refused)}`);
      if (state.station !== 'review' || state.tasks[SECURITY] === 'passed' || state.reviews.some((s) => s.task === SECURITY)) throw new Error(`I5: the security seat outside the list was counted: ${state.station}, ${JSON.stringify(state.tasks)}`);
      if ((await findingsRecords(vault, rig.runId)).some((r) => r.record.taskId === SECURITY)) throw new Error('I5: the security seat outside the list had its findings recorded');
      if (Object.hasOwn(state.results, SECURITY)) throw new Error('I5: the security seat outside the list had its result committed to run state (gemini-4)');
    });
    // Before the call: the driver is of the allowed family at admission and resolves another by the time review seats it.
    let family = ALLOWED;
    const drifting = await seatDriver('seat-one@1', ALLOWED, { narrative: said([]) });
    const resolveModel = drifting.resolveModel.bind(drifting);
    Object.assign(drifting, { resolveModel: (tier: ModelTier) => ({ ...resolveModel(tier), family: family as ModelFamily }) });
    await listRun('r101-i5-where-before-', await listPolicy([ALLOWED]), drifting, async ({ rig, vault }) => {
      const state = await rig.state();
      if (state.station !== 'review' || state.reviews.length > 0) throw new Error(`I5: a seat that resolved a family outside the list before it ran advanced or was recorded: ${state.station}`);
      if (drifting.requests.some((r) => r.taskId === HELLO_REVIEW || r.taskId === SECURITY)) throw new Error('I5: a seat that resolved a family outside the list before it ran was called');
      if (!(await refusedWith(vault, rig.runId, 'review-family-not-allowed'))) throw new Error('I5: no review-family-not-allowed refusal was recorded for a seat refused before it ran');
    }, { during: () => { family = EXCLUDED; } });
  },
});

export const DECLARED_FAMILIES_ONLY: LocalAssertion = runtime({
  id: 'I6.the-list-reads-declared-families-only',
  title: "reviewFamilies is held to the family a driver declares and to nothing else: a reviewer whose driver id and model name spell a family in the list, and which declares another, is refused; one whose id and model name spell a family outside it, and which declares one inside, is admitted and reviews (R101)",
  run: async () => {
    const spelled = async (id: string, spells: string, declares: string): Promise<ObservedDriver> => {
      const driver = await seatDriver(id, declares, { narrative: said([]) });
      const resolveModel = driver.resolveModel.bind(driver);
      return Object.assign(driver, { resolveModel: (tier: ModelTier) => ({ ...resolveModel(tier), provider: spells, model: `${spells}-model` }) });
    };
    await listRun('r101-i6-declared-refused-', await listPolicy([ALLOWED]), await spelled(`${ALLOWED}@1`, ALLOWED, EXCLUDED), ({ outcome }) => {
      if (!policyRefused(outcome, [`'${EXCLUDED}'`])) throw new Error(`I6: a reviewer declaring a family outside the list was admitted on its id and model name: ${JSON.stringify(outcome)}`);
    });
    await listRun('r101-i6-declared-admitted-', await listPolicy([ALLOWED]), await spelled(`${EXCLUDED}@1`, EXCLUDED, ALLOWED), async ({ rig, outcome }) => {
      if (policyRefused(outcome, [])) throw new Error(`I6: a reviewer declaring a family in the list was refused on its id and model name: ${JSON.stringify(outcome)}`);
      if (!(await rig.state()).reviews.some((s) => s.task === HELLO_REVIEW)) throw new Error('I6: a reviewer declaring a family in the list did not review');
    });
  },
});

export const CHANGES_NO_GRADE: LocalAssertion = runtime({
  id: 'I6.the-list-changes-no-grade',
  title: "under a reviewFamilies that allows the builder's family, a reviewer of that family is seated below L3 at the grade it has with no list, and seatReviewer, which the list does not reach, refuses it at L3 as same-family-reviewer (R101)",
  run: async () => {
    const grades: string[] = [];
    for (const families of [null, ['stub']] as const) {
      await listRun(`r101-i6-grade-${families === null ? 'none' : 'list'}-`, await listPolicy(families), await seatDriver('seat-one@1', 'stub', { narrative: said([]) }), async ({ rig }) => {
        const seat = (await rig.state()).reviews.find((s) => s.task === HELLO_REVIEW);
        if (seat === undefined) throw new Error(`I6: a reviewer of the builder's family was not seated ${families === null ? 'with no list' : 'under a list allowing it'}`);
        grades.push(seat.independence);
      });
    }
    if (grades.length !== 2 || grades[0] !== grades[1]) throw new Error(`I6: the list changed the grade of a same-family review: ${JSON.stringify(grades)}`);
    const { seatReviewer } = await core();
    const who = (driver: string): Parameters<typeof seatReviewer>[2][number] => ({ role: { id: 'reviewer' as RoleId, sha256: 'a'.repeat(64) }, driver, model: { provider: 'stub', family: 'stub' as ModelFamily, model: 'stub', version: '0' } });
    const at3 = seatReviewer(HELLO_REVIEW, 'review', [who('author@1')], who('seat-one@1'), 3);
    if (at3.ok || at3.reason !== 'same-family-reviewer') throw new Error(`I6: a reviewer of the builder's family was not refused at L3 as same-family-reviewer: ${JSON.stringify(at3)}`);
  },
});

export const NO_LIST_NO_CHANGE: LocalAssertion = runtime({
  id: 'I4.no-list-no-change',
  title: 'a policy with no reviewFamilies resolves it to null, validates again from its resolved form, and its runs are admitted and seated with a reviewer of any family, with no refusal for the list recorded; the admission check refuses nothing under it (R101)',
  run: async () => {
    const { validatePolicyDocument } = await core();
    const policy = await listPolicy(null);
    if (policy.reviewFamilies !== null) throw new Error(`I4: a policy with no reviewFamilies resolved it to ${JSON.stringify(policy.reviewFamilies)}`);
    if (!validatePolicyDocument(JSON.parse(JSON.stringify(policy))).ok) throw new Error('I4: a resolved policy with reviewFamilies null does not validate as the document it came from');
    const { reviewFamiliesRefusal } = await api();
    for (const family of [ALLOWED, EXCLUDED, 'stub']) {
      if (reviewFamiliesRefusal(policy, { reviewer: await seatDriver('seat-one@1', family) }, ['reviewer' as RoleId]) !== undefined) throw new Error(`I4: with no list, a reviewer of ${family} was refused by the list's check`);
    }
    await listRun('r101-i4-no-list-', policy, await seatDriver('seat-one@1', EXCLUDED, { narrative: said([]) }), async ({ rig, vault, outcome }) => {
      if (policyRefused(outcome, [])) throw new Error(`I4: with no list, a run was refused at admission: ${JSON.stringify(outcome)}`);
      if (!(await rig.state()).reviews.some((s) => s.task === HELLO_REVIEW)) throw new Error('I4: with no list, a reviewer of any family did not review');
      if ((await listRefusals(vault, rig)).length > 0) throw new Error('I4: with no list, a refusal for the list was recorded');
    });
  },
});

export const CONTRADICTION_REFUSED_AT_LOAD: LocalAssertion = runtime({
  id: 'I5.a-list-the-policy-contradicts-is-refused-at-load',
  title: "validation refuses a reviewFamilies that is not a list, is empty, names a family outside the alphabet, names a family twice, or leaves out a family the policy's review panel names, and an unknown key beside it, each with its field named; a list that holds the panel's families validates (R101)",
  run: async () => {
    const { validatePolicyDocument } = await core();
    const document = JSON.parse(JSON.stringify(await linePolicy())) as Record<string, unknown>;
    const cases: Array<[string, Record<string, unknown>, string]> = [
      ['not a list', { reviewFamilies: 'openai' }, 'reviewFamilies'],
      ['empty', { reviewFamilies: [] }, 'reviewFamilies'],
      ['outside the alphabet', { reviewFamilies: ['Open AI'] }, 'reviewFamilies[0]'],
      ['named twice', { reviewFamilies: ['openai', 'openai'] }, 'reviewFamilies[1]'],
      ['a panel seat outside it', { reviewFamilies: ['openai'], reviewPanel: { families: ['openai', 'claude'] } }, 'reviewPanel.families[1]'],
      ['an unknown key beside it', { reviewFamilies: ['openai'], reviewFamily: ['openai'] }, 'reviewFamily'],
    ];
    for (const [name, change, path] of cases) {
      const checked = validatePolicyDocument({ ...document, ...change });
      if (checked.ok || !checked.defects.some((d) => d.path === path)) throw new Error(`I5: a reviewFamilies ${name} was not refused at ${path}: ${JSON.stringify(checked)}`);
    }
    const held = validatePolicyDocument({ ...document, reviewFamilies: ['openai', 'claude'], reviewPanel: { families: ['claude', 'openai'] } });
    if (!held.ok) throw new Error(`I5 control: a list holding the panel's families was refused: ${JSON.stringify(held.defects)}`);
  },
});

/** A scripted reviewer whose result names `reported`, whatever it resolved. */
class ReportingDriver extends ScriptedDriver {
  constructor(family: string, private readonly reported: string) {
    super(family);
  }
  override async runTask(req: TaskRequest): Promise<TaskResult> {
    const result = await super.runTask(req);
    return { ...result, model: { ...result.model, family: this.reported as ModelFamily } };
  }
}

export const NIGHTLY_HELD: LocalAssertion = runtime({
  id: 'I5.nightly-seat-is-held-to-the-list',
  title: "each nightly reviewer whose driver resolves a family outside the policy's reviewFamilies is refused before it is called, and one whose result names such a family is refused after it, each as seat-refused naming the family and the list, and the night's record holds no finding of it; the same seat under a list allowing it completes (R101)",
  run: async () => {
    for (const schedule of [FINDINGS, TREE]) {
      const listed = async (families: readonly string[]): Promise<Policy> => ({ ...(await reviewPolicy(1)), reviewFamilies: families as ModelFamily[] });
      await withReview('r101-nightly-before-', 'gpt', async ({ vault, intake, driver, head }) => {
        await seedRun(vault, head);
        await intake.fire(await listed(['other']), schedule, FIRED);
        const record = await recordOn(vault, schedule.id, FIRED);
        const refusal = record.outcome.kind === 'refused' ? record.outcome.refusals.find((r) => r.cause === 'seat-refused') : undefined;
        if (refusal === undefined || !refusal.detail.includes("'gpt'") || !refusal.detail.includes("'other'")) throw new Error(`I5: ${schedule.template} seated a reviewer outside the list: ${JSON.stringify(record.outcome)}`);
        if (driver.requests.length !== 0) throw new Error(`I5: ${schedule.template} called a seat outside the list`);
      });
      await withReview('r101-nightly-after-', 'gpt', async ({ vault, intake, head }) => {
        await seedRun(vault, head);
        await intake.fire(await listed(['gpt']), schedule, FIRED);
        const record = await recordOn(vault, schedule.id, FIRED);
        const refusal = record.outcome.kind === 'refused' ? record.outcome.refusals.find((r) => r.cause === 'seat-refused') : undefined;
        if (refusal === undefined || !refusal.detail.includes("'other'") || !refusal.detail.includes("'gpt'")) throw new Error(`I5: ${schedule.template} kept a seat whose result named a family outside the list: ${JSON.stringify(record.outcome)}`);
        if ((record.review?.findings ?? []).length > 0) throw new Error(`I5: ${schedule.template} recorded findings of a seat outside the list`);
      }, { driver: new ReportingDriver('gpt', 'other') });
      await withReview('r101-nightly-allowed-', 'gpt', async ({ vault, intake, driver, head }) => {
        await seedRun(vault, head);
        await intake.fire(await listed(['gpt']), schedule, FIRED);
        const record = await recordOn(vault, schedule.id, FIRED);
        if (record.outcome.kind !== 'completed' || driver.requests.length !== 1) throw new Error(`I5 control: ${schedule.template} refused a seat the list allows: ${JSON.stringify(record.outcome)}`);
      });
    }
  },
});

/** R101's assertions, by the invariant each is filed under. */
export const R101_ASSERTIONS = {
  I4: [NO_LIST_NO_CHANGE],
  I5: [REFUSED_AT_ADMISSION, REFUSED_AT_RESUME, HELD_WHERE_IT_RUNS, CONTRADICTION_REFUSED_AT_LOAD, NIGHTLY_HELD],
  I6: [DECLARED_FAMILIES_ONLY, CHANGES_NO_GRADE],
} as const;
