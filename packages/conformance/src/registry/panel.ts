/**
 * R31: the review panel. A policy names each seat's family, the host names
 * the driver that fills it, and admission refuses a panel that cannot be
 * filled as named. Each seat is a task, graded and recorded as one seat is;
 * the runtime combines their findings into one record the Vault holds to its
 * sources, and `review` does not exit without it. None calls a model: the
 * seats run on drivers the assertion owns.
 */
import { access, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AutonomyLevel, ModelFamily, Policy, RoleId, RunId, SeatIdentity, TaskId, TaskRequest, TaskResult, VaultRef } from '@olympus-ai/core';
import type { SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import type { EnforcementDecision, ReviewFindingsRecord, ReviewPanelRecord, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { HELLO_REVIEW, HELLO_TASK, lineScope, linePolicy, refusalOf, stubDriver, withLine, writeManifest, type LineRig, type ObservedDriver } from './line.js';
import { PASSES_ONCE_WRITTEN, builderScope, tieredDriver } from './tier.js';
import { inTask, writes } from './verification.js';

const api = async () => import('@olympus-ai/api');
const core = async () => import('@olympus-ai/core');

const SEAT_TWO = `${HELLO_REVIEW}.panel-2` as TaskId;
const SECURITY = `${HELLO_REVIEW}.security` as TaskId;
const SEAT_ONE_NOTE = 'SEAT-ONE-NOTE-SENTINEL';

/** A finding every seat of the hello run can locate: the author writes three lines to `src/change.ts`. */
const FINDING = { category: 'spec-mismatch', path: 'src/change.ts', line: 2 };

export function said(findings: readonly unknown[]): string {
  return JSON.stringify({ findings });
}

/** A stub driver that names itself `id`, so two drivers of one family are two reviewers. */
export async function seatDriver(id: string, family: string, options: Parameters<typeof stubDriver>[0] = {}): Promise<ObservedDriver> {
  const inner = await stubDriver({ ...options, family });
  return Object.assign(inner, { provenanceId: () => id });
}

/** A driver that resolves `family` and whose result reports `reported`: a seat that ran as another family. */
async function reportingAs(id: string, family: string, reported: string): Promise<ObservedDriver> {
  const inner = await seatDriver(id, family, { narrative: said([]) });
  const runTask = inner.runTask.bind(inner);
  return Object.assign(inner, {
    runTask: async (req: TaskRequest): Promise<TaskResult> => {
      const result = await runTask(req);
      return { ...result, model: { ...result.model, family: reported as ModelFamily } };
    },
  });
}

async function panelPolicy(families: readonly string[]): Promise<Policy> {
  return linePolicy({}, { reviewPanel: { families: families as ModelFamily[] } });
}

/** A stub sandbox that keeps every spec the line provisions. */
export async function recordingSandbox(): Promise<{ sandbox: SandboxProvider; specs: SandboxSpec[] }> {
  const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
  const inner = new StubSandboxProvider();
  const specs: SandboxSpec[] = [];
  const sandbox: SandboxProvider = Object.assign(Object.create(inner) as SandboxProvider, {
    provision: (spec: SandboxSpec) => {
      specs.push(spec);
      return inner.provision(spec);
    },
  });
  return { sandbox, specs };
}

interface PanelRun {
  readonly rig: LineRig;
  readonly vault: Vault;
  readonly outcome: Awaited<ReturnType<Awaited<ReturnType<typeof api>>['startRun']>>;
  readonly author: ObservedDriver;
  readonly specs: readonly SandboxSpec[];
}

/**
 * The hello run under a policy naming `families`, its author writing three
 * lines, seat one on `seats[0]` and each later seat on the next driver.
 * `vault` wraps the store the line writes through.
 */
async function panelRun<T>(
  prefix: string, families: readonly string[], seats: readonly ObservedDriver[], body: (run: PanelRun) => Promise<T> | T,
  options: { readonly vault?: (inner: Vault) => Vault; readonly sandbox?: { sandbox: SandboxProvider; specs: SandboxSpec[] }; readonly level?: AutonomyLevel } = {},
): Promise<T> {
  return withLine(prefix, async (rig) => {
    const { startRun } = await api();
    const { sandbox, specs } = options.sandbox ?? (await recordingSandbox());
    const author = await stubDriver({ during: async (req: TaskRequest) => { await inTask(sandbox, req, writes({ 'src/change.ts': 'one\ntwo\nthree\n' })); } });
    const [reviewer, ...panel] = seats;
    if (reviewer === undefined) throw new Error('panel rig: no seat one');
    const plain = await rig.components({ sandbox, driver: author, reviewer, panel });
    const components = options.vault === undefined ? plain : await rig.components({ sandbox, driver: author, reviewer, panel, vault: options.vault(plain.vault) });
    const outcome = await startRun(await rig.request(components, { policy: await panelPolicy(families), ...(options.level === undefined ? {} : { requestedLevel: options.level }) }));
    return body({ rig, vault: components.vault, outcome, author, specs });
  });
}

export async function findingsRecords(vault: Vault, runId: RunId): Promise<Array<{ ref: VaultRef; record: ReviewFindingsRecord }>> {
  const out: Array<{ ref: VaultRef; record: ReviewFindingsRecord }> = [];
  for (const ref of await vault.readReviewFindings(runId)) out.push({ ref, record: JSON.parse(new TextDecoder().decode(await vault.read(ref))) as ReviewFindingsRecord });
  return out;
}

/** Whether the run's decisions hold a station refusal of `reason`. */
export async function refusedWith(vault: Vault, runId: RunId, reason: string): Promise<boolean> {
  for (const ref of await vault.readDecisions(runId)) {
    const d = JSON.parse(new TextDecoder().decode(await vault.read(ref))) as EnforcementDecision;
    if (d.decision.cause === 'station-refused' && d.decision.refusal.reason === reason) return true;
  }
  return false;
}

/** Whether admission left anything for run `rig.runId`: run state, or a tree in the workspace store. */
export async function leftBehind(rig: LineRig, vault: Vault): Promise<string[]> {
  const left: string[] = [];
  // The refusal's own decision is the one record admission leaves, so run state is asked for, not the run's directory (D-P14-01).
  // Only the store's own "no run state" is an absence; any other failure to read is not evidence of one (codex-7).
  const held = await vault.readRunState(rig.runId).then(() => true, (e: unknown) => {
    if ((e as { code?: unknown } | null)?.code === 'no-run-state') return false;
    throw e;
  });
  if (held) left.push('run state');
  const trees = await readdir(rig.workspaces.root, { recursive: true }).catch((e: unknown) => {
    if ((e as { code?: unknown } | null)?.code === 'ENOENT') return [] as string[];
    throw e;
  });
  if (trees.some((entry) => entry.includes(rig.runId))) left.push('a tree');
  return left;
}

/** A Vault that reads back no findings record of task `hidden`: a seat whose committed result has none to combine. */
export function hidingFindingsOf(hidden: TaskId): (inner: Vault) => Vault {
  return (inner) => new Proxy(inner, {
    get(target, key) {
      if (key === 'readReviewFindings') {
        return async (runId: RunId): Promise<readonly VaultRef[]> => {
          const kept: VaultRef[] = [];
          for (const { ref, record } of await findingsRecords(target, runId)) if (record.taskId !== hidden) kept.push(ref);
          return kept;
        };
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/** R31's decision rows: a panel seat that reported another family, and an exit with a panel record missing. Each hands its run to `check`. */
export async function panelSeatOfAnotherFamily(check: (rig: LineRig, vault: Vault) => Promise<void>): Promise<void> {
  const seats = [await seatDriver('seat-one@1', 'other-family', { narrative: said([]) }), await reportingAs('seat-two@1', 'third-family', 'stub')];
  await panelRun('r31-decision-family-', ['other-family', 'third-family'], seats, async ({ rig, vault }) => { await check(rig, vault); });
}

export async function panelRecordMissing(check: (rig: LineRig, vault: Vault) => Promise<void>): Promise<void> {
  const seats = [await seatDriver('seat-one@1', 'other-family', { narrative: said([FINDING]) }), await seatDriver('seat-two@1', 'third-family', { narrative: said([FINDING]) })];
  await panelRun('r31-decision-missing-', ['other-family', 'third-family'], seats, async ({ rig, vault }) => { await check(rig, vault); }, { vault: hidingFindingsOf(SEAT_TWO) });
}

/**
 * A run admitted with two reviewers of one family, stopped for the approval
 * before review, approved, and resumed with one driver in both seats. Hands
 * the resume's outcome to `check` (R31; codex-6, gemini-1).
 */
export async function panelResumedWithOneReviewer(
  check: (rig: LineRig, vault: Vault, outcome: Awaited<ReturnType<Awaited<ReturnType<typeof api>>['resumeRun']>>, one: ObservedDriver) => Promise<void>,
): Promise<void> {
  await withLine('r31-resume-', async (rig) => {
    const { approveStation, resumeRun, startRun } = await api();
    const policy = await linePolicy({ 'verify:1': 'human-required' }, { reviewPanel: { families: ['other-family', 'other-family'] as ModelFamily[] } });
    const one = await seatDriver('seat-one@1', 'other-family', { narrative: said([]) });
    const admitted = await rig.components({ reviewer: one, panel: [await seatDriver('seat-two@1', 'other-family', { narrative: said([]) })] });
    const stopped = refusalOf(await startRun(await rig.request(admitted, { policy })), 'R31 resume: the stop before review');
    if (stopped.transition.reason !== 'approval-required') throw new Error(`R31 resume: the run stopped as ${stopped.transition.reason}, not for the approval before review`);
    const approved = await approveStation({ runId: rig.runId, key: stopped.transition.key, approvedBy: 'maintainer', vault: admitted.vault, workspaces: admitted.workspaces });
    if (!approved.ok) throw new Error(`R31 resume: the approval was refused: ${approved.message}`);
    const resumed = await rig.components({ reviewer: one, panel: [one] });
    await check(rig, resumed.vault, await resumeRun({ runId: rig.runId, components: resumed }), one);
  });
}

export const PANEL_NOT_FULLY_SEATED_IS_REFUSED: LocalAssertion = runtime({
  id: 'I5.panel-not-fully-seated-is-refused',
  title:
    "a policy naming two review seats on a host that names a driver for one, and one whose second driver declares another family than the policy names, are each refused at admission, naming the seat, with nothing provisioned, no model called and no run state or tree left; seat one's driver of another family and a later seat's driver without the review contract's capability are refused as well; a resume is held to the panel as admission is, against the host it names and every seat that ran before the stop, and is recorded as refused; a host naming more seats than the policy is not refused (R31)",
  run: async () => {
    const cases: Array<[string, () => Promise<ObservedDriver[]>, string, string]> = [
      ['one-driver', async () => [await seatDriver('seat-one@1', 'other-family')], 'seat 2', 'has no driver'],
      ['wrong-family', async () => [await seatDriver('seat-one@1', 'other-family'), await seatDriver('seat-two@1', 'fourth-family')], 'seat 2', "of the family 'fourth-family'"],
      // Seat one is held to its family as every later seat is (gemini-3).
      ['seat-one-family', async () => [await seatDriver('seat-one@1', 'fourth-family'), await seatDriver('seat-two@1', 'third-family')], 'seat 1', "of the family 'fourth-family'"],
    ];
    for (const [name, seats, seat, says] of cases) {
      const drivers = await seats();
      await panelRun(`r31-i5-unseated-${name}-`, ['other-family', 'third-family'], drivers, async ({ rig, vault, outcome, author, specs }) => {
        if (outcome.ok || outcome.reason !== 'policy-refused' || outcome.station !== 'review' || outcome.refusal.reason !== 'capability-missing' || !outcome.refusal.detail.includes(seat) || !outcome.refusal.detail.includes(says)) {
          throw new Error(`I5: a panel the host cannot fill (${name}) was not refused at admission naming ${seat}: ${JSON.stringify(outcome)}`);
        }
        const called = [author, ...drivers].reduce((n, d) => n + d.requests.length, 0);
        if (specs.length > 0 || called > 0) throw new Error(`I5: a refused panel provisioned ${String(specs.length)} sandboxes and called a model ${String(called)} times`);
        const left = await leftBehind(rig, vault);
        if (left.length > 0) throw new Error(`I5: a refused panel left ${left.join(' and ')} behind`);
      });
    }
    // A later seat's driver that lacks what the review contract requires is refused at admission as seat one's would be (gemini-3).
    const incapable = [await seatDriver('seat-one@1', 'other-family'), await seatDriver('seat-two@1', 'third-family', { capabilities: { parallelism: 0 } })];
    await panelRun('r31-i5-unseated-incapable-', ['other-family', 'third-family'], incapable, async ({ rig, vault, outcome, specs }) => {
      if (outcome.ok || outcome.reason !== 'refused' || outcome.at !== 'review' || outcome.transition.reason !== 'capability-missing') {
        throw new Error(`I5: a panel seat's driver without the review contract's capability was not refused at admission: ${JSON.stringify(outcome)}`);
      }
      if (specs.length > 0 || incapable.some((d) => d.requests.length > 0)) throw new Error('I5: a panel refused for a capability provisioned a sandbox or called a model');
      const left = await leftBehind(rig, vault);
      if (left.length > 0) throw new Error(`I5: a panel refused for a capability left ${left.join(' and ')} behind`);
    });
    // A resume is held to the panel as admission is: a run admitted with two reviewers and resumed with one driver in both
    // seats is refused before review runs, and the refusal is recorded (codex-6, gemini-1).
    await panelResumedWithOneReviewer(async (rig, vault, outcome, one) => {
      if (outcome.ok || outcome.reason !== 'policy-refused' || outcome.station !== 'review' || outcome.refusal.reason !== 'capability-missing' || !outcome.refusal.detail.includes('seats 1 and 2 are one reviewer')) {
        throw new Error(`I5: a resume with one driver in both panel seats was ${outcome.ok ? 'completed' : JSON.stringify(outcome)}`);
      }
      if (one.requests.some((r) => r.taskId === HELLO_REVIEW || r.taskId === SEAT_TWO)) throw new Error('I5: a resume refused for its panel ran a review seat');
      const state = await rig.state();
      if (state.station !== 'verify') throw new Error(`I5: a resume refused for its panel moved the run to ${state.station}`);
      let recorded = false;
      for (const ref of await vault.readDecisions(rig.runId)) {
        const d = JSON.parse(new TextDecoder().decode(await vault.read(ref))) as EnforcementDecision;
        if (d.decision.cause === 'resume-refused' && d.decision.refusal.reason === 'policy-refused') recorded = true;
      }
      if (!recorded) throw new Error('I5: a resume refused for its panel recorded no resume-refused decision');
    });
    // Across the stop: seat one ran on a reviewer before it, and the resume names that reviewer for seat two and another
    // for seat one. Neither host alone seats one reviewer twice; the panel would (codex-6).
    await withLine('r31-i5-resume-ran-', async (rig) => {
      const { resumeRun, startRun } = await api();
      const one = await seatDriver('seat-one@1', 'other-family', { narrative: said([]) });
      const admitted = await rig.components({ reviewer: one, panel: [await reportingAs('seat-two@1', 'other-family', 'stub')] });
      await startRun(await rig.request(admitted, { policy: await panelPolicy(['other-family', 'other-family']) }));
      const before = await rig.state();
      if (!before.reviews.some((r) => r.task === HELLO_REVIEW) || before.tasks[SEAT_TWO] === 'passed') throw new Error(`I5 resume control: the run did not stop with seat one run and seat two not: ${JSON.stringify(before.tasks)}`);
      const other = await seatDriver('seat-other@1', 'other-family', { narrative: said([]) });
      const resumed = await rig.components({ reviewer: other, panel: [one] });
      const outcome = await resumeRun({ runId: rig.runId, components: resumed });
      if (outcome.ok || outcome.reason !== 'policy-refused' || outcome.refusal.reason !== 'capability-missing' || !outcome.refusal.detail.includes('before the stop')) {
        throw new Error(`I5: a resume seating seat one's reviewer in seat two was ${outcome.ok ? 'completed' : JSON.stringify(outcome)}`);
      }
      if (one.requests.some((r) => r.taskId === SEAT_TWO)) throw new Error("I5: seat one's reviewer was called for seat two");
    });
    // The control: a third driver the policy does not name is never called, and the run is admitted.
    const extra = await seatDriver('seat-three@1', 'fourth-family', { narrative: said([]) });
    const seats = [await seatDriver('seat-one@1', 'other-family', { narrative: said([]) }), await seatDriver('seat-two@1', 'third-family', { narrative: said([]) }), extra];
    await panelRun('r31-i5-extra-seat-', ['other-family', 'third-family'], seats, ({ outcome }) => {
      if (!outcome.ok && outcome.reason === 'policy-refused') throw new Error(`I5 control: a host naming a seat more than the policy was refused: ${JSON.stringify(outcome)}`);
      if (extra.requests.length > 0) throw new Error('I5: a host seat the policy does not name was called');
    });
  },
});

export const PANEL_SEATS_ARE_DISTINCT_REVIEWERS: LocalAssertion = runtime({
  id: 'I6.panel-seats-are-distinct-reviewers',
  title:
    'two panel seats that resolve to one reviewer, the same role, driver and model, are refused at admission, naming both seats; two driver objects of one provenance at one model are one reviewer; two drivers of one family are two reviewers and are admitted (R31)',
  run: async () => {
    const one = await seatDriver('seat@1', 'other-family', { narrative: said([]) });
    await panelRun('r31-i6-distinct-', ['other-family', 'other-family'], [one, one], ({ outcome }) => {
      if (outcome.ok || outcome.reason !== 'policy-refused' || outcome.refusal.reason !== 'capability-missing' || !outcome.refusal.detail.includes('seats 1 and 2 are one reviewer')) {
        throw new Error(`I6: two panel seats on one driver at one model were not refused as one reviewer: ${JSON.stringify(outcome)}`);
      }
    });
    // Two driver objects that are one reviewer, the same provenance and model, are one reviewer too: identity, not reference (gemini-3).
    const twins = [await seatDriver('seat@1', 'other-family', { narrative: said([]) }), await seatDriver('seat@1', 'other-family', { narrative: said([]) })];
    await panelRun('r31-i6-distinct-twins-', ['other-family', 'other-family'], twins, ({ outcome }) => {
      if (outcome.ok || outcome.reason !== 'policy-refused' || outcome.refusal.reason !== 'capability-missing' || !outcome.refusal.detail.includes('seats 1 and 2 are one reviewer')) {
        throw new Error(`I6: two driver objects of one provenance at one model were not refused as one reviewer: ${JSON.stringify(outcome)}`);
      }
    });
    const two = [await seatDriver('seat-one@1', 'other-family', { narrative: said([]) }), await seatDriver('seat-two@1', 'other-family', { narrative: said([]) })];
    await panelRun('r31-i6-distinct-control-', ['other-family', 'other-family'], two, async ({ outcome, rig }) => {
      if (!outcome.ok && outcome.reason === 'policy-refused') throw new Error(`I6 control: two drivers of one family were refused as one reviewer: ${JSON.stringify(outcome)}`);
      const state = await rig.state();
      if (state.tasks[HELLO_REVIEW] !== 'passed' || state.tasks[SEAT_TWO] !== 'passed') throw new Error(`I6 control: the two seats did not both pass: ${JSON.stringify(state.tasks)}`);
    });
  },
});

function identity(family: string, role: string, driver: string): SeatIdentity {
  return { role: { id: role as RoleId, sha256: 'a'.repeat(64) }, driver, model: { provider: 'conformance', family: family as ModelFamily, model: 'm', version: '1' } };
}

export const PANEL_SEAT_GRADED_AGAINST_EVERY_AUTHOR: LocalAssertion = runtime({
  id: 'I6.panel-seat-graded-against-every-author',
  title:
    "each panel seat's ReviewSeat, of kind review, holds every author and the weakest grade against them: a seat of the author's family records its reduced grade and one of another family records different-family; with a task built by two families, a seat of either family is graded against both; at L3 a panel seat sharing an author's family is refused (R31)",
  run: async () => {
    const seats = [await seatDriver('seat-one@1', 'other-family', { narrative: said([]) }), await seatDriver('seat-two@1', 'stub', { narrative: said([]) })];
    await panelRun('r31-i6-graded-', ['other-family', 'stub'], seats, async ({ rig }) => {
      const state = await rig.state();
      const seated = state.reviews.filter((s) => s.kind === 'review');
      const first = seated.find((s) => s.task === HELLO_REVIEW);
      const second = seated.find((s) => s.task === SEAT_TWO);
      if (seated.length !== 2 || first === undefined || second === undefined) throw new Error(`I6: a panel of two recorded ${JSON.stringify(seated.map((s) => s.task))}`);
      if (first.independence !== 'different-family' || second.independence === 'different-family') {
        throw new Error(`I6: the seats were graded ${first.independence} and ${second.independence}, for seats of another family and of the author's`);
      }
      if (second.reviewer.driver !== 'seat-two@1' || first.reviewer.driver !== 'seat-one@1') throw new Error(`I6: the seats name drivers ${String(first.reviewer.driver)} and ${String(second.reviewer.driver)}`);
      for (const s of [first, second]) if (s.authors.length === 0 || !s.authors.every((a) => a.model.family === 'stub')) throw new Error(`I6: a panel seat holds the authors ${JSON.stringify(s.authors)}`);
    });
    // Two authors of two families, the task built at fast, failed, and escalated to standard: a seat of the first
    // author's family and a seat of the last's are each graded against both, so neither reads as independent (codex-3, gemini-3).
    await withLine('r31-i6-authors-', async (rig) => {
      const { startRun } = await api();
      const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
      const sandbox = new StubSandboxProvider();
      await writeManifest(rig.dirs, PASSES_ONCE_WRITTEN);
      let builds = 0;
      const driver = await tieredDriver({
        families: { fast: 'first-family', standard: 'second-family' },
        during: async (req) => {
          if (req.taskId !== HELLO_TASK) return;
          builds += 1;
          if (builds === 2) await inTask(sandbox, req, writes({ 'pass.txt': 'passed' }));
        },
      });
      const reviewer = await seatDriver('seat-one@1', 'third-family', { narrative: said([]) });
      const later = [await seatDriver('seat-two@1', 'first-family', { narrative: said([]) }), await seatDriver('seat-three@1', 'second-family', { narrative: said([]) })];
      const components = await rig.components({ sandbox, driver, reviewer, panel: later });
      const policy = await linePolicy({}, {
        roles: { ['builder' as RoleId]: builderScope({ tier: 'fast', escalation: { afterFailedGates: 1, ceiling: 'standard' } }), ['reviewer' as RoleId]: lineScope(['review'], 'deep') },
        reviewPanel: { families: ['third-family', 'first-family', 'second-family'] as ModelFamily[] },
      });
      await startRun(await rig.request(components, { policy }));
      const seated = (await rig.state()).reviews.filter((s) => s.kind === 'review');
      const third = `${HELLO_REVIEW}.panel-3` as TaskId;
      for (const [task, expected] of [[HELLO_REVIEW, 'different-family'], [SEAT_TWO, 'different-model'], [third, 'different-model']] as const) {
        const seat = seated.find((s) => s.task === task);
        if (seat === undefined) throw new Error(`I6: no seat was recorded for ${task} after ${String(builds)} builds: ${JSON.stringify(seated.map((s) => s.task))}`);
        const families = [...new Set(seat.authors.map((a) => a.model.family))].sort();
        if (JSON.stringify(families) !== '["first-family","second-family"]') throw new Error(`I6: seat ${task} holds authors of ${JSON.stringify(families)}; both models that built the task are authors`);
        if (seat.independence !== expected) throw new Error(`I6: seat ${task} was graded ${seat.independence}, not ${expected}`);
      }
    });
    const { seatReviewer } = await core();
    const l3 = seatReviewer(SEAT_TWO, 'review', [identity('stub', 'builder', 'author@1')], identity('stub', 'reviewer', 'seat-two@1'), 3);
    if (l3.ok || l3.reason !== 'same-family-reviewer') throw new Error(`I6: at L3 a panel seat of an author's family was ${JSON.stringify(l3)}`);
  },
});

export const PANEL_SEAT_READS_NO_OTHER_SEAT: LocalAssertion = runtime({
  id: 'I6.panel-seat-reads-no-other-seat',
  title:
    "with seat one's result and findings recorded and a file written in its tree, the second seat's context holds neither its narrative nor its findings, its tree is another directory, and the file seat one wrote is not in it (R31)",
  run: async () => {
    const recording = await recordingSandbox();
    const { sandbox, specs: provisioned } = recording;
    let looked = '';
    // Each seat's tree is the read-only workspace the line provisioned for its call: the last one, as seats run one at a time.
    const treeNow = (): string | undefined => provisioned.filter((s) => s.mounts.workspace.mode === 'ro').at(-1)?.mounts.workspace.source;
    const trees: Partial<Record<'one' | 'two', string>> = {};
    let planted = false;
    const one = await seatDriver('seat-one@1', 'other-family', {
      narrative: said([{ ...FINDING, note: SEAT_ONE_NOTE }]),
      // The seat's tree is read-only to it, so the file is put there from outside, where a tree shared with a later
      // seat would carry it; and it is checked to be there, so its absence later is evidence (codex-4).
      during: async (req: TaskRequest) => {
        if (req.taskId !== HELLO_REVIEW) return;
        const tree = treeNow();
        if (tree === undefined) return;
        trees.one = tree;
        await writeFile(join(tree, 'seat-one-was-here.txt'), SEAT_ONE_NOTE);
        planted = await access(join(tree, 'seat-one-was-here.txt')).then(() => true, () => false);
      },
    });
    const two = await seatDriver('seat-two@1', 'third-family', {
      narrative: said([]),
      during: async (req: TaskRequest) => {
        const tree = treeNow();
        if (tree !== undefined) trees.two = tree;
        looked = (await inTask(sandbox, req, "console.log(require('node:fs').existsSync('seat-one-was-here.txt'))")).trim();
      },
    });
    await panelRun('r31-i6-reads-no-other-', ['other-family', 'third-family'], [one, two], async ({ rig, vault }) => {
      if (!planted) throw new Error("I6 control: the file was not put in seat one's tree, so its absence from seat two's proves nothing");
      const state = await rig.state();
      if (state.tasks[SEAT_TWO] !== 'passed') throw new Error(`I6 control: seat two did not run: ${JSON.stringify(state.tasks)}`);
      const records = await findingsRecords(vault, rig.runId);
      const first = records.find((r) => r.record.taskId === HELLO_REVIEW);
      if (first?.record.findings.length !== 1) throw new Error('I6 control: seat one recorded no finding');
      const req = two.requests.find((r) => r.taskId === SEAT_TWO);
      if (req === undefined) throw new Error('I6 control: seat two was never called');
      const context = `${req.stablePrefix}\n${req.variableSuffix}`;
      if (context.includes(SEAT_ONE_NOTE) || context.includes(first.ref.hash) || context.includes(state.results[HELLO_REVIEW]?.hash ?? '\0')) {
        throw new Error("I6: the second panel seat was given the first seat's result or findings");
      }
      if (looked !== 'false') throw new Error(`I6: the second panel seat's tree held what the first seat wrote (${looked})`);
      if (trees.one === undefined || trees.two === undefined || trees.one === trees.two) throw new Error(`I6: the two panel seats' trees were ${String(trees.one)} and ${String(trees.two)}`);
    }, { sandbox: recording });
  },
});

export const PANEL_SEAT_OF_ANOTHER_FAMILY_NOT_COUNTED: LocalAssertion = runtime({
  id: 'I6.panel-seat-of-another-family-is-not-counted',
  title:
    "a panel seat whose result reports a family the policy did not name for it is refused with panel-seat-family, and no ReviewSeat and no findings record is committed for it; the run does not advance past review; a seat whose driver resolves another family by the time it is seated is refused without being called (R31)",
  run: async () => {
    await panelSeatOfAnotherFamily(async (rig, vault) => {
      const state = await rig.state();
      if (state.station !== 'review' || state.tasks[SEAT_TWO] === 'passed') throw new Error(`I6: a seat that ran as another family advanced the run: ${state.station}, ${JSON.stringify(state.tasks)}`);
      if (state.reviews.some((s) => s.task === SEAT_TWO)) throw new Error('I6: a seat that ran as another family was recorded as a ReviewSeat');
      if ((await findingsRecords(vault, rig.runId)).some((r) => r.record.taskId === SEAT_TWO)) throw new Error('I6: a seat that ran as another family had its findings recorded');
      if (!(await refusedWith(vault, rig.runId, 'panel-seat-family'))) throw new Error('I6: no panel-seat-family refusal was recorded');
    });
    // Before it runs: a seat whose driver resolves another family by the time review seats it is refused without
    // being called, so the check made after a seat reports is not the only one (gemini-3).
    let family = 'third-family';
    const drifting = await seatDriver('seat-two@1', 'third-family', { narrative: said([]) });
    const resolveModel = drifting.resolveModel.bind(drifting);
    Object.assign(drifting, { resolveModel: (tier: Parameters<typeof resolveModel>[0]) => ({ ...resolveModel(tier), family: family as ModelFamily }) });
    const first = await seatDriver('seat-one@1', 'other-family', { narrative: said([]) });
    await withLine('r31-i6-family-drift-', async (rig) => {
      const { startRun } = await api();
      const { sandbox } = await recordingSandbox();
      // The author's build runs after admission and before review: the seat's driver moves to another family then.
      const author = await stubDriver({ during: async (req: TaskRequest) => { family = 'fourth-family'; await inTask(sandbox, req, writes({ 'src/change.ts': 'one\ntwo\nthree\n' })); } });
      const components = await rig.components({ sandbox, driver: author, reviewer: first, panel: [drifting] });
      await startRun(await rig.request(components, { policy: await panelPolicy(['other-family', 'third-family']) }));
      const state = await rig.state();
      if (state.station !== 'review' || state.tasks[SEAT_TWO] === 'passed') throw new Error(`I6: a seat that resolved another family before it ran advanced the run: ${state.station}, ${JSON.stringify(state.tasks)}`);
      if (drifting.requests.some((r) => r.taskId === SEAT_TWO)) throw new Error('I6: a seat that resolved another family before it ran was called');
      if (state.reviews.some((s) => s.task === SEAT_TWO)) throw new Error('I6: a seat that resolved another family before it ran was recorded as a ReviewSeat');
      if (!(await refusedWith(components.vault, rig.runId, 'panel-seat-family'))) throw new Error('I6: no panel-seat-family refusal was recorded for a seat refused before it ran');
    });
  },
});

export const PANEL_FINDINGS_RECORDED_BY_SEAT: LocalAssertion = runtime({
  id: 'I2.panel-findings-recorded-by-seat-before-combining',
  title:
    "after a panel of two, the Vault holds one findings record for each seat, each naming its own task and the result run state committed for it, and the panel record names both seats by those records; each seat's task passes as a seat with no finding does (R31, D-P4-07)",
  run: async () => {
    const seats = [await seatDriver('seat-one@1', 'other-family', { narrative: said([FINDING]) }), await seatDriver('seat-two@1', 'third-family', { narrative: said([]) })];
    await panelRun('r31-i2-by-seat-', ['other-family', 'third-family'], seats, async ({ rig, vault }) => {
      const state = await rig.state();
      for (const task of [HELLO_REVIEW, SEAT_TWO, SECURITY]) if (state.tasks[task] !== 'passed') throw new Error(`I2: ${task} did not pass: ${JSON.stringify(state.tasks)}`);
      const records = await findingsRecords(vault, rig.runId);
      const panel = await vault.readReviewPanel(rig.runId, HELLO_REVIEW);
      if (panel === null) throw new Error('I2: no panel record was written for the review task');
      for (const [i, task] of [HELLO_REVIEW, SEAT_TWO].entries()) {
        const own = records.find((r) => r.record.taskId === task && r.record.result.hash === state.results[task]?.hash);
        if (own === undefined) throw new Error(`I2: seat ${task} has no findings record beside its committed result`);
        const seat = panel.seats[i];
        if (seat?.task !== task || seat.findings.hash !== own.ref.hash) throw new Error(`I2: the panel record names seat ${String(i + 1)} as ${JSON.stringify(seat)}, not ${task}'s record`);
      }
    });
  },
});

export const PANEL_RECORD_ADDS_AND_DROPS_NOTHING: LocalAssertion = runtime({
  id: 'I2.panel-record-adds-and-drops-nothing',
  title:
    "the Vault refuses a panel record with an entry no seat raised, one that leaves a located finding unlinked, and one that leaves a refused finding unlisted; on the line, two seats naming one category, path and line are one entry with two links, and a refused finding is listed with its cause; each altered record, later seats out of order and an unreadable seat called readable among them, is refused by the record's own check, and a record changed on disk is refused when read (R31)",
  run: async () => {
    const seats = [
      await seatDriver('seat-one@1', 'other-family', { narrative: said([FINDING, { category: 'spec-mismatch', path: 'src/absent.ts', line: 1 }]) }),
      await seatDriver('seat-two@1', 'third-family', { narrative: said([FINDING]) }),
      await seatDriver('seat-three@1', 'fourth-family', { narrative: 'I looked and it seemed fine.' }),
    ];
    await panelRun('r31-i2-adds-drops-', ['other-family', 'third-family', 'fourth-family'], seats, async ({ rig, vault }) => {
      const panel = await vault.readReviewPanel(rig.runId, HELLO_REVIEW);
      if (panel === null) throw new Error('I2: no panel record was written');
      const [entry, ...more] = panel.entries;
      if (entry === undefined || more.length > 0 || entry.links.length !== 2 || entry.path !== FINDING.path || entry.line !== FINDING.line) {
        throw new Error(`I2: two seats naming one place were combined as ${JSON.stringify(panel.entries)}`);
      }
      if (panel.refused.length !== 1 || panel.refused[0]?.cause !== 'unlocated') throw new Error(`I2: the refused finding was listed as ${JSON.stringify(panel.refused)}`);
      if (panel.seats.length !== 3 || panel.seats[2]?.readable !== false) throw new Error(`I2: a panel of three was recorded with seats ${JSON.stringify(panel.seats)}`);
      // Each altered record is refused by the Vault at write, and the record as written is accepted again.
      const other = { ...panel, taskId: 'other-review' as TaskId, seats: [{ ...panel.seats[0], task: 'other-review' as TaskId }, ...panel.seats.slice(1)] } as ReviewPanelRecord;
      const altered: Array<[string, ReviewPanelRecord]> = [
        ['an entry no seat raised', { ...panel, entries: [...panel.entries, { category: 'spec-mismatch', path: 'src/change.ts', line: 3, links: entry.links.slice(0, 1) }] }],
        ['an entry no finding links', { ...panel, entries: [...panel.entries, { category: 'spec-mismatch', path: 'src/change.ts', line: 3, links: [] }] }],
        ['a located finding left out', { ...panel, entries: [{ ...entry, links: entry.links.slice(0, 1) }] }],
        ['a refused finding unlisted', { ...panel, refused: [] }],
        ['a refused finding under another cause', { ...panel, refused: panel.refused.map((r) => ({ ...r, cause: 'unrecordable' as const })) }],
        ['a seat one that is not the review task', other],
        // Later seats in another order than the policy names them: each is its review task's seat of that number (gemini-2).
        ['seats two and three swapped', { ...panel, seats: [panel.seats[0], panel.seats[2], panel.seats[1]] } as ReviewPanelRecord],
        // An unreadable seat said to be readable (gemini-3).
        ['an unreadable seat called readable', { ...panel, seats: panel.seats.map((s) => ({ ...s, readable: true })) }],
      ];
      // Each is refused by the record's own check, not by the record already held for this task: a write-once refusal
      // would refuse every altered record whatever the check holds them to (codex-2).
      for (const [what, record] of altered) {
        const refusal = await vault.recordReviewPanel(record).then(() => null, (e: unknown) => (e instanceof Error ? e.message : String(e)));
        if (refusal === null) throw new Error(`I2: the Vault accepted a panel record with ${what}`);
        if (!refusal.includes('refusing a review panel record:')) throw new Error(`I2: a panel record with ${what} was refused for another reason than its content: ${refusal}`);
      }
      const again = await vault.recordReviewPanel(panel).then(() => true, () => false);
      if (!again) throw new Error('I2 control: the Vault refused the panel record as the runtime wrote it');
      // A record changed on disk after it was written is refused when read, as it would be at write (gemini-6).
      const file = join(rig.dirs.store, 'runs', rig.runId, 'review-panel', `${HELLO_REVIEW}.json`);
      await writeFile(file, JSON.stringify({ ...panel, entries: [] }));
      const corrupt = await vault.readReviewPanel(rig.runId, HELLO_REVIEW).then(() => false, () => true);
      if (!corrupt) throw new Error('I2: the Vault read back a panel record that drops what its seats found');
      if (JSON.stringify(panel).includes('"note"')) throw new Error("I7: a reviewer's note entered the panel record");
    });
  },
});

export const PANEL_UNREADABLE_SEAT_NAMED: LocalAssertion = runtime({
  id: 'I5.panel-unreadable-seat-is-not-a-clean-seat',
  title: 'a panel seat whose message cannot be read as findings is named unreadable in the panel record, never as a seat that found nothing (R31, I5)',
  run: async () => {
    const seats = [await seatDriver('seat-one@1', 'other-family', { narrative: said([]) }), await seatDriver('seat-two@1', 'third-family', { narrative: 'I looked and it seemed fine.' })];
    await panelRun('r31-i5-unreadable-', ['other-family', 'third-family'], seats, async ({ rig, vault }) => {
      const panel = await vault.readReviewPanel(rig.runId, HELLO_REVIEW);
      if (panel === null) throw new Error('I5: no panel record was written');
      if (panel.seats[0]?.readable !== true || panel.seats[1]?.readable !== false) throw new Error(`I5: the seats were recorded readable as ${JSON.stringify(panel.seats.map((s) => s.readable))}`);
    });
  },
});

export const PANEL_REQUIRED_AND_NOT_NAMED_IS_REFUSED: LocalAssertion = runtime({
  id: 'I5.panel-required-and-not-named-is-refused',
  title:
    "requiresPanel is valid at review alone: with it set there and a policy naming no panel, admission refuses and the exit refuses; with a panel named, review does not exit while a review task lacks its panel record, on the line as in the transition; a transition not told which records are held is refused, and a reader of the run's standing is told what the line was (R31)",
  run: async () => {
    const { contractTableProblems, STATION_CONTRACTS, transition } = await core();
    const { panelRefusal } = await api();
    const table = { ...STATION_CONTRACTS, review: { ...STATION_CONTRACTS.review, exitGate: { ...STATION_CONTRACTS.review.exitGate, requiresPanel: true } } };
    if (contractTableProblems(table).length > 0) throw new Error(`I5: a table requiring a panel at review was refused: ${JSON.stringify(contractTableProblems(table))}`);
    const atVerify = { ...STATION_CONTRACTS, verify: { ...STATION_CONTRACTS.verify, exitGate: { ...STATION_CONTRACTS.verify.exitGate, requiresPanel: true } } };
    if (!contractTableProblems(atVerify).some((p) => p.station === 'verify')) throw new Error('I5: a table requiring a panel at verify was accepted');

    const none = await linePolicy();
    const named = await panelPolicy(['other-family', 'third-family']);
    const components = { reviewer: await seatDriver('seat-one@1', 'other-family'), panel: [await seatDriver('seat-two@1', 'third-family')] };
    const refused = panelRefusal(none, components, ['reviewer' as RoleId], table);
    if (refused?.refusal.reason !== 'capability-missing') throw new Error(`I5: a required panel the policy does not name was ${JSON.stringify(refused)} at admission`);
    if (panelRefusal(named, components, ['reviewer' as RoleId], table) !== undefined) throw new Error('I5 control: a required panel the policy names and the host fills was refused');

    const exit = (policy: Policy, panelsMissing: readonly TaskId[]) => transition({
      from: 'review', to: 'integrate', level: 1, policy, tampered: [], grants: [], protectedPathsTouched: [], tamperFindings: [], panelsMissing, contracts: table,
    });
    const unnamed = exit(none, []);
    if (unnamed.ok || unnamed.reason !== 'panel-missing') throw new Error(`I5: review exited under a required panel the policy names none of: ${JSON.stringify(unnamed)}`);
    const missing = exit(named, [HELLO_REVIEW]);
    if (missing.ok || missing.reason !== 'panel-missing' || !missing.tasks.includes(HELLO_REVIEW)) throw new Error(`I5: review exited with a panel record missing: ${JSON.stringify(missing)}`);
    if (!exit(named, []).ok) throw new Error('I5 control: review did not exit with every panel record held');
    // A caller that does not say which panel records are missing has not checked them, and is refused, not let through (codex-5).
    const unchecked = transition({ from: 'review', to: 'integrate', level: 1, policy: named, tampered: [], grants: [], protectedPathsTouched: [], tamperFindings: [], contracts: table });
    if (unchecked.ok || unchecked.reason !== 'panel-missing') throw new Error(`I5: review exited under a panel with its records unchecked: ${JSON.stringify(unchecked)}`);

    // On the line, under the shipped table: a seat whose findings record cannot be read back leaves its panel unwritten, and review does not exit.
    await panelRecordMissing(async (rig, vault) => {
      const state = await rig.state();
      if (state.station !== 'review' || (await vault.readReviewPanel(rig.runId, HELLO_REVIEW)) !== null) throw new Error(`I5: review exited at ${state.station} with a panel record missing`);
      if (!(await refusedWith(vault, rig.runId, 'panel-missing'))) throw new Error('I5: no panel-missing refusal was recorded');
      // What a reader of the run is told agrees with the line: stopped at review for the record it lacks (codex-5, gemini-5).
      const { runStanding } = await api();
      const { standing } = await runStanding(vault, rig.workspaces, rig.runId);
      if (standing.standing !== 'stopped' || standing.refusal.reason !== 'panel-missing') throw new Error(`I5: a run stopped for a missing panel record stands as ${JSON.stringify(standing)}`);
    });
  },
});

export const PANEL_COST_COUNTED_AT_ADMISSION: LocalAssertion = runtime({
  id: 'I5.panel-cost-is-counted-at-admission',
  title:
    'the worst case for a panel of N holds N review seats for each review task, beside the security seat, each priced at its role\'s ceiling, and admission shows a person that figure: a run approved at the one-reviewer figure under a panel policy is refused as unapproved (R31)',
  run: async () => {
    const { parseGraph, worstCaseCost } = await api();
    const graph = { tasks: [
      { id: HELLO_TASK, station: 'build', role: 'builder', dependsOn: [], dependencySet: ['**'] },
      { id: HELLO_REVIEW, station: 'review', role: 'reviewer', dependsOn: [HELLO_TASK], dependencySet: ['**'] },
    ] };
    const policy = await panelPolicy(['other-family', 'third-family', 'fourth-family']);
    const figures: number[] = [];
    for (const reviewSeats of [1, 3]) {
      const parsed = parseGraph(graph, { runId: 'r31' as RunId, baseCommit: '0', workspace: '/w', reviewSeats });
      if (!parsed.ok) throw new Error(`I5: the graph did not parse: ${JSON.stringify(parsed.problems)}`);
      const cost = worstCaseCost(parsed.graph, policy);
      const atReview = cost.tasks.filter((t) => t.station === 'review').map((t) => t.task).sort();
      const expected = reviewSeats === 1 ? [HELLO_REVIEW, SECURITY] : [HELLO_REVIEW, `${HELLO_REVIEW}.panel-2`, `${HELLO_REVIEW}.panel-3`, SECURITY].sort();
      if (JSON.stringify(atReview) !== JSON.stringify(expected)) throw new Error(`I5: the worst case for ${String(reviewSeats)} seats priced ${JSON.stringify(atReview)}`);
      figures.push(cost.usd);
    }
    const [one = 0, three = 0] = figures;
    if (!(three > one)) throw new Error(`I5: a panel of three cost ${String(three)} at admission, against ${String(one)} for one reviewer`);

    await withLine('r31-i5-cost-', async (rig) => {
      const { startRun } = await api();
      const components = await rig.components({ reviewer: await seatDriver('seat-one@1', 'other-family'), panel: [await seatDriver('seat-two@1', 'third-family')] });
      const single = (await rig.request(components)).approvedCostUsd;
      const outcome = await startRun(await rig.request(components, { policy: await panelPolicy(['other-family', 'third-family']), approvedCostUsd: single }));
      if (outcome.ok || outcome.reason !== 'cost-unapproved' || !outcome.worstCase.tasks.some((t) => t.task === SEAT_TWO)) {
        throw new Error(`I5: a panel run approved at one reviewer's figure was ${outcome.ok ? 'admitted' : JSON.stringify(outcome)}`);
      }
      // Each seat is priced on the driver the host named for it, not on seat one's (gemini-3).
      const startOf = (task: TaskId): string | null | undefined => outcome.worstCase.tasks.find((t) => t.task === task)?.startingModel;
      if (!(startOf(SEAT_TWO)?.includes('/third-family/') ?? false) || !(startOf(HELLO_REVIEW)?.includes('/other-family/') ?? false)) {
        throw new Error(`I5: the worst case priced seat one at ${String(startOf(HELLO_REVIEW))} and seat two at ${String(startOf(SEAT_TWO))}, not each on its own driver`);
      }
    });
  },
});

/** R31's assertions, by the invariant each is filed under. */
export const R31_ASSERTIONS = {
  I2: [PANEL_FINDINGS_RECORDED_BY_SEAT, PANEL_RECORD_ADDS_AND_DROPS_NOTHING],
  I5: [PANEL_NOT_FULLY_SEATED_IS_REFUSED, PANEL_UNREADABLE_SEAT_NAMED, PANEL_REQUIRED_AND_NOT_NAMED_IS_REFUSED, PANEL_COST_COUNTED_AT_ADMISSION],
  I6: [PANEL_SEATS_ARE_DISTINCT_REVIEWERS, PANEL_SEAT_GRADED_AGAINST_EVERY_AUTHOR, PANEL_SEAT_READS_NO_OTHER_SEAT, PANEL_SEAT_OF_ANOTHER_FAMILY_NOT_COUNTED],
} as const;
