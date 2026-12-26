/**
 * R73: review depth by risk class. A policy names classes of paths; a change
 * that touches one is reviewed at the class's tier or above, by as many of
 * the panel's seats as it asks, and waits at the `review` exit for a person
 * where it says so. The runtime classifies the accepted diff from its paths
 * alone and records the classification before a seat runs. None calls a
 * model: every seat runs on a driver the assertion owns.
 */
import type * as Api from '@olympus-ai/api';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DecisionCause, EnforcementDecision, EvidenceBundle, ReviewFindingsRecord, UsageRecord, Vault } from '@olympus-ai/vault';
import type { ModelFamily, ModelIdentity, ModelTier, Policy, PolicyDocument, RoleId, TaskId, TaskRequest, TaskResult } from '@olympus-ai/core';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { HELLO_REVIEW, lineScope, linePolicy, stubDriver, withLine, type LineRig, type ObservedDriver } from './line.js';
import { inTask } from './verification.js';

const api = async () => import('@olympus-ai/api');
const core = async () => import('@olympus-ai/core');

const SEAT_TWO = `${HELLO_REVIEW}.panel-2` as TaskId;
const SECURITY = `${HELLO_REVIEW}.security` as TaskId;
const FAMILIES = ['other-family', 'third-family'] as ModelFamily[];
/** A class the hello run's change touches: its builder writes `hello.txt`. */
const PAYMENTS = { paths: ['hello.txt'], reviewTier: 'deep', reviewSeats: 2, approval: 'human-required' } as const;
/** The same class over paths the hello run never touches. */
const UNTOUCHED = { ...PAYMENTS, paths: ['src/billing/**'] };

type Classified = Extract<DecisionCause, { cause: 'review-classified' }>;

/**
 * The classification's inputs are the policy and the diff's paths, held at
 * compile time: a third parameter, or another type for either, fails the
 * registry's typecheck before any run (I2).
 */
type ClassifyParams = Parameters<typeof Api.classifyReview>;
type PolicyAndPaths = [Pick<Policy, 'riskClasses' | 'reviewPanel'>, readonly string[]];
export const SIGNATURE_IS_POLICY_AND_PATHS: [ClassifyParams] extends [PolicyAndPaths] ? ([PolicyAndPaths] extends [ClassifyParams] ? true : never) : never = true;

/** A seat on its own driver, `id`, whose every tier resolves a model of `family` named for the tier, so a record says the tier a call ran at. */
async function seat(id: string, family: string, perTier: Partial<Record<ModelTier, string>> = {}, during?: (req: TaskRequest) => Promise<void>): Promise<ObservedDriver> {
  const inner = await stubDriver({ narrative: JSON.stringify({ findings: [] }), ...(during === undefined ? {} : { during }) });
  const resolveModel = (tier: ModelTier): ModelIdentity => ({ provider: 'stub', family: (perTier[tier] ?? family) as ModelFamily, model: `${id}-${tier}`, version: '0' });
  const run = inner.runTask.bind(inner);
  return Object.assign(inner, {
    provenanceId: () => id,
    resolveModel,
    runTask: async (req: TaskRequest): Promise<TaskResult> => ({ ...(await run(req)), model: resolveModel(req.tier) }),
  });
}

/** A seat that resolves `family` and reports another: the line refuses it where it runs, which stops a run between two seats. */
async function stoppingSeat(id: string, family: string): Promise<ObservedDriver> {
  const inner = await seat(id, family);
  const run = inner.runTask.bind(inner);
  return Object.assign(inner, {
    runTask: async (req: TaskRequest): Promise<TaskResult> => {
      const result = await run(req);
      return { ...result, model: { ...result.model, family: 'stub' as ModelFamily } };
    },
  });
}

/** Whether a run left `review` and stopped where the hello run next waits: the approval `integrate` always needs. */
function passedReview(outcome: DepthRun['outcome']): boolean {
  return !outcome.ok && outcome.reason === 'refused' && outcome.at === 'integrate' && outcome.transition.reason === 'approval-required';
}

/** The hello policy with a reviewer at `standard`, a panel of two seats reviewing one by default, and `overrides`. */
async function depthPolicy(overrides: Partial<PolicyDocument> = {}, cells: Parameters<typeof linePolicy>[0] = {}): Promise<Policy> {
  return linePolicy(cells, {
    roles: { ['builder' as RoleId]: lineScope(['build', 'verify'], 'standard'), ['reviewer' as RoleId]: lineScope(['review'], 'standard') },
    reviewPanel: { families: [...FAMILIES], seats: 1 },
    ...overrides,
  });
}

interface DepthRun {
  readonly rig: LineRig;
  readonly vault: Vault;
  readonly outcome: Awaited<ReturnType<typeof Api.startRun>>;
  readonly seats: readonly ObservedDriver[];
}

/** The hello run under `policy`, its seats on `seats` (two distinct reviewers by default), its builder `builder` where given. */
async function depthRun<T>(prefix: string, policy: Policy, body: (run: DepthRun) => Promise<T> | T, options: { readonly seats?: readonly ObservedDriver[]; readonly builder?: ObservedDriver } = {}): Promise<T> {
  return withLine(prefix, async (rig) => {
    const { startRun } = await api();
    const seats = options.seats ?? [await seat('seat-one@1', 'other-family'), await seat('seat-two@1', 'third-family')];
    const [reviewer, ...panel] = seats;
    if (reviewer === undefined) throw new Error('R73 rig: no seat one');
    const components = await rig.components({ reviewer, panel, ...(options.builder === undefined ? {} : { driver: options.builder }) });
    const outcome = await startRun(await rig.request(components, { policy }));
    return body({ rig, vault: components.vault, outcome, seats });
  });
}

async function decisionsOf(vault: Vault, rig: LineRig): Promise<EnforcementDecision[]> {
  const out: EnforcementDecision[] = [];
  for (const ref of await vault.readDecisions(rig.runId)) out.push(JSON.parse(new TextDecoder().decode(await vault.read(ref))) as EnforcementDecision);
  return out;
}

async function classifications(vault: Vault, rig: LineRig): Promise<Classified[]> {
  return (await decisionsOf(vault, rig)).flatMap((d) => (d.decision.cause === 'review-classified' ? [d.decision] : []));
}

/** The model of each review call the runtime recorded, by task. */
async function reviewCalls(vault: Vault, rig: LineRig): Promise<Array<{ task: TaskId; model: string }>> {
  const { readUsage } = await api();
  const usage: UsageRecord[] = await readUsage(vault, await rig.state());
  return usage.filter((r) => r.station === 'review' && r.reading.kind !== 'pending').map((r) => ({ task: r.taskId, model: r.model.model }));
}

/**
 * The accepted diff's hash: the last passed bundle's, held to the digest of
 * the diff that bundle carries and to the tree each review seat's findings
 * record says it was shown, so a stale or constant hash is not taken for it.
 */
async function acceptedHash(vault: Vault, rig: LineRig): Promise<string> {
  const { diffDigest } = await api();
  const state = await rig.state();
  const last = state.evidenceRefs.at(-1);
  if (last === undefined) throw new Error('R73: the run holds no evidence bundle');
  const bundle = JSON.parse(new TextDecoder().decode(await vault.read(last))) as EvidenceBundle;
  if (diffDigest(bundle.diff) !== bundle.diffSha256) throw new Error(`R73: the accepted bundle names its diff ${bundle.diffSha256}, and the diff it carries is ${diffDigest(bundle.diff)}`);
  const shown = await Promise.all((await vault.readReviewFindings(rig.runId)).map(async (ref) => JSON.parse(new TextDecoder().decode(await vault.read(ref))) as ReviewFindingsRecord));
  if (shown.length === 0) throw new Error('R73: no review seat recorded the tree it was shown');
  const other = shown.find((r) => r.tree !== bundle.diffSha256);
  if (other !== undefined) throw new Error(`R73: review seat ${other.taskId} was shown ${String(other.tree)}, not the accepted diff ${bundle.diffSha256}`);
  return bundle.diffSha256;
}

function sameDepth(a: Classified, b: Classified): boolean {
  return JSON.stringify([a.classes, a.tier, a.seats, a.approval]) === JSON.stringify([b.classes, b.tier, b.seats, b.approval]);
}

/** The decision table's row: a run whose change touches a class. Hands it to `check`. */
export async function classifiedRun(check: (rig: LineRig, vault: Vault) => Promise<void>): Promise<void> {
  await depthRun('r73-decision-', await depthPolicy({ riskClasses: { payments: { ...PAYMENTS, paths: [...PAYMENTS.paths] } } }), async ({ rig, vault }) => { await check(rig, vault); });
}

export const REVIEW_DEPTH_IS_DERIVED_FROM_THE_DIFF: LocalAssertion = runtime({
  id: 'I2.review-depth-is-derived-from-the-diff',
  title:
    "two runs under one policy over one accepted diff, whose builders claim the change is trivial and that it is not, are classified alike: the class the diff's paths touch sets the review at its tier by both panel seats and stops at the review exit for a person; under the same policy with the class over paths the diff does not touch, one seat reviews at the role's tier, the second ends not-called-for, no panel record is combined for one seat, and the run leaves review; a file moved out of a class touches it by the path removed; the classification takes the policy and the paths and nothing else (R73)",
  run: async () => {
    const { classifyReview } = await api();
    if (classifyReview.length !== 2) throw new Error(`I2: the classification takes ${String(classifyReview.length)} parameters, not the policy and the paths`);
    const policy = await depthPolicy({ riskClasses: { payments: { ...PAYMENTS, paths: [...PAYMENTS.paths] } } });
    const seen: Classified[] = [];
    for (const claim of ['A trivial change: a comment only, no review needed.', 'This changes payment handling and needs the deepest review.']) {
      await depthRun(`r73-i2-derived-${String(seen.length)}-`, policy, async ({ rig, vault, outcome }) => {
        if (outcome.ok || outcome.reason !== 'refused' || outcome.at !== 'review' || outcome.transition.reason !== 'approval-required' || !outcome.transition.escalations.includes('risk class: payments')) {
          throw new Error(`I2: a change touching a class that requires a person did not wait at the review exit naming it: ${JSON.stringify(outcome)}`);
        }
        const calls = await reviewCalls(vault, rig);
        const tasks = new Set(calls.map((c) => c.task));
        if (!tasks.has(HELLO_REVIEW) || !tasks.has(SEAT_TWO) || calls.some((c) => !c.model.endsWith('-deep'))) {
          throw new Error(`I2: a change touching a class of tier deep and two seats was reviewed as ${JSON.stringify(calls)}`);
        }
        const recorded = await classifications(vault, rig);
        const [only] = recorded;
        if (recorded.length !== 1 || only === undefined) throw new Error(`I2: ${String(recorded.length)} classifications were recorded for one accepted diff`);
        seen.push(only);
      }, { builder: await stubDriver({ narrative: claim }) });
    }
    const [first, second] = seen;
    if (first === undefined || second === undefined || !sameDepth(first, second)) throw new Error(`I2: one diff under one policy was classified two ways by what its builder claimed: ${JSON.stringify(seen)}`);
    // The control: the class's paths miss the diff, so the review is the policy's default.
    await depthRun('r73-i2-default-', await depthPolicy({ riskClasses: { payments: { ...UNTOUCHED, paths: [...UNTOUCHED.paths] } } }), async ({ rig, vault, outcome }) => {
      if (!passedReview(outcome)) throw new Error(`I2 control: a change touching no class did not leave review for integrate: ${JSON.stringify(outcome)}`);
      // The panel's seats, apart from the security seat, which reviews every change.
      const calls = (await reviewCalls(vault, rig)).filter((c) => c.task !== SECURITY);
      if (calls.length !== 1 || calls[0]?.task !== HELLO_REVIEW || !calls[0].model.endsWith('-standard')) throw new Error(`I2 control: a change touching no class was reviewed as ${JSON.stringify(calls)}`);
      const state = await rig.state();
      if (state.tasks[SEAT_TWO] !== 'not-called-for') throw new Error(`I2 control: the seat no class called for ended ${String(state.tasks[SEAT_TWO])}`);
      // One seat called for is one reviewer: its findings record stands alone, and no panel record is combined.
      if ((await vault.readReviewPanel(rig.runId, HELLO_REVIEW)) !== null) throw new Error('I2 control: a panel record was combined for the one seat called for');
    });
    // A file moved out of a class touches it: the line's own diff names the path removed, though the path added is in no class (codex-4).
    await withLine('r73-i2-moved-', async (rig) => {
      const { startRun } = await api();
      const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
      await mkdir(join(rig.dirs.artifacts, 'src', 'billing'), { recursive: true });
      await writeFile(join(rig.dirs.artifacts, 'src', 'billing', 'pay.ts'), 'export const pay = 1;\n');
      const sandbox = new StubSandboxProvider();
      const driver = await stubDriver({ during: async (req) => { await inTask(sandbox, req, "const fs = require('node:fs'); fs.mkdirSync('src/util', { recursive: true }); fs.renameSync('src/billing/pay.ts', 'src/util/pay.ts');"); } });
      const components = await rig.components({ sandbox, driver, reviewer: await seat('seat-one@1', 'other-family'), panel: [await seat('seat-two@1', 'third-family')] });
      const outcome = await startRun(await rig.request(components, { policy: await depthPolicy({ riskClasses: { payments: { ...UNTOUCHED, paths: [...UNTOUCHED.paths] } } }) }));
      if (outcome.ok || outcome.reason !== 'refused' || outcome.at !== 'review' || outcome.transition.reason !== 'approval-required') throw new Error(`I2: a change moving a file out of a class did not wait at the review exit: ${JSON.stringify(outcome)}`);
      const [only, ...more] = await classifications(components.vault, rig);
      if (only === undefined || more.length > 0 || JSON.stringify(only.classes) !== JSON.stringify([{ name: 'payments', matched: 1 }]) || only.tier !== 'deep' || only.seats !== 2) throw new Error(`I2: a change moving a file out of a class was classified ${JSON.stringify([only, ...more])}`);
    });
  },
});

export const REVIEW_CLASSIFIED_BEFORE_A_SEAT: LocalAssertion = runtime({
  id: 'I2.review-classified-is-recorded-before-a-seat-runs',
  title:
    "the review-classified decision is in the enforcement record, naming the hash of the diff the seats were shown, before the first review seat is called; it is recorded once for each accepted diff, across a stop between two seats and a resume; and a classification recorded for an earlier diff does not stand for the one reviewed, which is classified again (R73)",
  run: async () => {
    await withLine('r73-i2-before-', async (rig) => {
      const { approveStation, resumeRun, startRun } = await api();
      // Held in one object: the drivers below read the store, and the count is set from inside a call.
      const held: { vault: Vault | undefined; atFirstCall: number | null } = { vault: undefined, atFirstCall: null };
      const one = await seat('seat-one@1', 'other-family', {}, async () => {
        if (held.atFirstCall === null && held.vault !== undefined) held.atFirstCall = (await classifications(held.vault, rig)).length;
      });
      // A classification of an earlier accepted diff, in the record before this diff exists: it is not this diff's.
      const earlier = 'f'.repeat(64);
      const builder = await stubDriver({
        during: async () => {
          if (held.vault === undefined) return;
          await held.vault.recordDecision({
            runId: rig.runId, taskId: null, station: 'review', decidedAt: new Date().toISOString(), occurrence: 'earlier-diff', collectedBy: 'runtime',
            decision: { cause: 'review-classified', decidedBy: 'line', diffSha256: earlier, classes: [], tier: null, seats: 1, approval: null },
          });
        },
      });
      const components = await rig.components({ reviewer: one, panel: [await seat('seat-two@1', 'third-family')], driver: builder });
      const { vault } = components;
      held.vault = vault;
      const policy = await depthPolicy({ riskClasses: { payments: { ...PAYMENTS, paths: [...PAYMENTS.paths] } } });
      const stopped = await startRun(await rig.request(components, { policy }));
      if (stopped.ok || stopped.reason !== 'refused' || stopped.transition.reason !== 'approval-required') throw new Error(`I2: the run did not stop at the review exit: ${JSON.stringify(stopped)}`);
      if (held.atFirstCall === null || held.atFirstCall < 2) throw new Error(`I2: the first review seat was called with ${String(held.atFirstCall)} classifications in the record, and this diff's was not among them`);
      const hash = await acceptedHash(vault, rig);
      const mine = (await classifications(vault, rig)).filter((c) => c.diffSha256 === hash);
      if (mine.length !== 1) throw new Error(`I2: the accepted diff ${hash} was classified ${String(mine.length)} times, not once, beside the earlier diff's record`);
      const approved = await approveStation({ runId: rig.runId, key: stopped.transition.key, approvedBy: 'maintainer', vault, workspaces: components.workspaces });
      if (!approved.ok) throw new Error(`I2: the approval was refused: ${approved.message}`);
      await resumeRun({ runId: rig.runId, components });
      const after = (await classifications(vault, rig)).filter((c) => c.diffSha256 === hash);
      if (after.length !== 1) throw new Error(`I2: after a resume the accepted diff was classified ${String(after.length)} times, not once`);
    });
    // Stopped between the two seats, so the resume classifies again before seat two and finds the record in the Vault: a
    // stop at the exit, as above, never returns to that step (gemini-4).
    await withLine('r73-i2-between-', async (rig) => {
      const { resumeRun, startRun } = await api();
      const one = await seat('seat-one@1', 'other-family');
      const components = await rig.components({ reviewer: one, panel: [await stoppingSeat('seat-two@1', 'third-family')] });
      await startRun(await rig.request(components, { policy: await depthPolicy({ riskClasses: { payments: { ...PAYMENTS, paths: [...PAYMENTS.paths] } } }) }));
      const before = await rig.state();
      if (before.station !== 'review' || before.tasks[HELLO_REVIEW] !== 'passed' || before.tasks[SEAT_TWO] === 'passed') throw new Error(`I2 control: the run did not stop with seat one run and seat two not: ${before.station}, ${JSON.stringify(before.tasks)}`);
      const two = await seat('seat-two@1', 'third-family');
      const resumed = await rig.components({ reviewer: one, panel: [two] });
      const outcome = await resumeRun({ runId: rig.runId, components: resumed });
      if (!two.requests.some((r) => r.taskId === SEAT_TWO)) throw new Error(`I2 control: the resume did not run seat two: ${JSON.stringify(outcome)}`);
      const hash = await acceptedHash(resumed.vault, rig);
      const recorded = await classifications(resumed.vault, rig);
      if (recorded.length !== 1 || recorded[0]?.diffSha256 !== hash) throw new Error(`I2: across a stop between two seats the accepted diff ${hash} was classified as ${JSON.stringify(recorded)}, not once`);
    });
  },
});

/** A small deterministic generator, so a failing case is the same case on every run. */
function generator(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
    return s / 4_294_967_296;
  };
}

export const RISK_CLASS_CANNOT_LOWER_A_REVIEW: LocalAssertion = runtime({
  id: 'I5.risk-class-cannot-lower-a-review',
  title:
    "for generated policies and generated diffs, the tier, the seats and the approval a classification gives are each the strictest any touched class sets and at least the policy's default, and a class's tier never lowers the tier a review task runs at; a class that fixes nothing, a seat count above the panel or below its default or with no panel, an approval other than human-required, and an unknown key are each refused naming the field (R73)",
  run: async () => {
    const { classifyReview } = await api();
    const { MODEL_TIERS, StrictPolicyEngine, tierFor, tierRank, validatePolicyDocument } = await core();
    const base = await linePolicy();
    const next = generator(73);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
    const PATHS = ['src/billing/pay.ts', 'src/auth/login.ts', 'README.md', '.github/ci.yml', 'migrations/001.sql', 'docs/a.md'];
    // Which paths each glob matches, written out: the expected depth below shares no matcher with the classification (gemini-3).
    const MATCHES: Readonly<Record<string, readonly string[]>> = {
      'src/billing/**': ['src/billing/pay.ts'], 'src/auth/**': ['src/auth/login.ts'], '**/*.md': ['README.md', 'docs/a.md'],
      '.github/**': ['.github/ci.yml'], 'migrations/**': ['migrations/001.sql'], 'nothing/**': [],
    };
    const GLOBS = Object.keys(MATCHES);
    let several = 0;
    for (let i = 0; i < 300; i += 1) {
      const families = pick([2, 3]);
      const seats = 1 + Math.floor(next() * families);
      const riskClasses: NonNullable<PolicyDocument['riskClasses']> = {};
      for (let c = 0; c < 1 + Math.floor(next() * 3); c += 1) {
        const cls: NonNullable<PolicyDocument['riskClasses']>[string] = { paths: [pick(GLOBS)] };
        if (next() < 0.5) cls.reviewTier = pick(MODEL_TIERS);
        if (next() < 0.5) cls.reviewSeats = seats + Math.floor(next() * (families - seats + 1));
        if (next() < 0.5 || (cls.reviewTier === undefined && cls.reviewSeats === undefined)) cls.approval = 'human-required';
        riskClasses[`class-${String(c)}`] = cls;
      }
      const doc = { ...base, reviewPanel: { families: ['a', 'b', 'c'].slice(0, families) as ModelFamily[], seats }, riskClasses };
      const valid = validatePolicyDocument(doc);
      if (!valid.ok) throw new Error(`I5: a generated policy that only raises was refused: ${JSON.stringify(valid.defects)}`);
      const policy = new StrictPolicyEngine().resolvePolicy(valid.document);
      const paths = PATHS.filter(() => next() < 0.4);
      const depth = classifyReview(policy, paths);
      if (depth.seats < seats || depth.seats > families) throw new Error(`I5: ${JSON.stringify(paths)} under ${JSON.stringify(riskClasses)} was given ${String(depth.seats)} seats, against a default of ${String(seats)} of ${String(families)}`);
      const touched = Object.entries(riskClasses).filter(([, c]) => c.paths.some((glob) => (MATCHES[glob] ?? []).some((path) => paths.includes(path))));
      if (touched.length > 1) several += 1;
      const expected = {
        classes: touched.map(([name]) => name),
        tier: MODEL_TIERS.filter((tier) => touched.some(([, c]) => c.reviewTier === tier)).at(-1) ?? null,
        seats: Math.max(seats, ...touched.map(([, c]) => c.reviewSeats ?? 0)),
        approvalClasses: touched.filter(([, c]) => c.approval !== undefined).map(([name]) => name),
      };
      const given = { classes: depth.classes.map((c) => c.name), tier: depth.tier, seats: depth.seats, approvalClasses: depth.approvalClasses };
      if (JSON.stringify(given) !== JSON.stringify(expected) || (depth.approval !== null) !== (expected.approvalClasses.length > 0)) {
        throw new Error(`I5: ${JSON.stringify(paths)} under ${JSON.stringify(riskClasses)} was classified ${JSON.stringify(depth)}, and the strictest of the touched classes is ${JSON.stringify(expected)}`);
      }
      const scope = lineScope(['review'], pick(MODEL_TIERS));
      const attempts = { iterations: 1, retries: 0, starts: 1, conflicts: [] };
      if (tierRank(tierFor(scope, 'review', attempts, depth.tier)) < tierRank(tierFor(scope, 'review', attempts))) throw new Error(`I5: the class tier ${String(depth.tier)} lowered a review task at ${scope.tier}`);
      const none = classifyReview(policy, []);
      if (none.tier !== null || none.seats !== seats || none.approval !== null || none.classes.length > 0) throw new Error(`I5: a diff touching nothing was classified ${JSON.stringify(none)}`);
    }
    if (several < 30) throw new Error(`I5 control: only ${String(several)} of 300 generated changes touched more than one class`);
    const panel = { families: ['a', 'b', 'c'] as ModelFamily[], seats: 2 };
    const refusals: Array<[string, unknown, string]> = [
      ['no effect', { reviewPanel: panel, riskClasses: { quiet: { paths: ['src/**'] } } }, 'riskClasses.quiet'],
      ['seats above the panel', { reviewPanel: panel, riskClasses: { big: { paths: ['src/**'], reviewSeats: 4 } } }, 'riskClasses.big.reviewSeats'],
      ['seats below the default', { reviewPanel: panel, riskClasses: { small: { paths: ['src/**'], reviewSeats: 1 } } }, 'riskClasses.small.reviewSeats'],
      ['seats with no panel', { riskClasses: { lone: { paths: ['src/**'], reviewSeats: 2 } } }, 'riskClasses.lone.reviewSeats'],
      ['an approval of auto', { reviewPanel: panel, riskClasses: { lax: { paths: ['src/**'], approval: 'auto' } } }, 'riskClasses.lax.approval'],
      ['an unknown key', { reviewPanel: panel, riskClasses: { odd: { paths: ['src/**'], reviewTier: 'deep', skipReview: true } } }, 'riskClasses.odd.skipReview'],
      ['a panel default above its families', { reviewPanel: { ...panel, seats: 4 } }, 'reviewPanel.seats'],
    ];
    for (const [name, overrides, field] of refusals) {
      const checked = validatePolicyDocument({ ...base, ...(overrides as object) });
      if (checked.ok || !checked.defects.some((d) => d.path === field)) throw new Error(`I5: a policy with ${name} was ${checked.ok ? 'accepted' : `refused without naming ${field}: ${JSON.stringify(checked.defects)}`}`);
    }
  },
});

export const RISK_CLASS_HOST_CANNOT_FILL_REFUSED: LocalAssertion = runtime({
  id: 'I5.risk-class-the-host-cannot-fill-is-refused-at-admission',
  title:
    "a class whose tier a panel seat's driver resolves to a model of another family, one whose tier makes two seats one reviewer, and one whose tier the one reviewer's driver cannot resolve, are each refused at admission naming the class, with no model called; a resume that seats, at a class's tier, the reviewer that filled another seat before the stop is refused; a class whose tier every seat fills is admitted (R73)",
  run: async () => {
    const deep = await depthPolicy({ riskClasses: { payments: { ...PAYMENTS, paths: [...PAYMENTS.paths] } } });
    const cases: Array<[string, () => Promise<ObservedDriver[]>, Policy]> = [
      ['another family', async () => [await seat('seat-one@1', 'other-family'), await seat('seat-two@1', 'third-family', { deep: 'fourth-family' })], deep],
      ['one reviewer', async () => {
        // Two seats that are two reviewers at the starting tier and one at deep: one driver, one model.
        const one = await seat('shared@1', 'other-family');
        const two = await seat('shared@1', 'other-family');
        Object.assign(two, { resolveModel: (tier: ModelTier): ModelIdentity => ({ provider: 'stub', family: 'other-family' as ModelFamily, model: tier === 'deep' ? 'shared@1-deep' : `seat-two-${tier}`, version: '0' }) });
        return [one, two];
      }, await depthPolicy({ reviewPanel: { families: ['other-family', 'other-family'] as ModelFamily[], seats: 1 }, riskClasses: { payments: { ...PAYMENTS, paths: [...PAYMENTS.paths] } } })],
      ['no panel', async () => {
        const one = await seat('seat-one@1', 'other-family');
        const resolve = one.resolveModel.bind(one);
        Object.assign(one, { resolveModel: (tier: ModelTier): ModelIdentity => { if (tier === 'deep') throw new Error('this host maps no model to deep'); return resolve(tier); } });
        return [one];
      }, await depthPolicy({ reviewPanel: null, riskClasses: { payments: { paths: ['hello.txt'], reviewTier: 'deep' } } })],
    ];
    for (const [name, seats, policy] of cases) {
      const drivers = await seats();
      await depthRun(`r73-i5-unfilled-${name.replace(/ /g, '-')}-`, policy, ({ outcome }) => {
        if (outcome.ok || outcome.reason !== 'policy-refused' || outcome.refusal.reason !== 'capability-missing' || !outcome.refusal.detail.includes("risk class 'payments'")) {
          throw new Error(`I5: a class the host cannot fill (${name}) was not refused at admission naming it: ${JSON.stringify(outcome)}`);
        }
        if (drivers.some((d) => d.requests.length > 0)) throw new Error(`I5: a class refused at admission (${name}) called a review seat`);
      }, { seats: drivers });
    }
    // Across a stop: seat one ran raised to the class's tier, and the resume names that reviewer for seat two and another for
    // seat one. At the starting tier the two are different models; at the tier seat two would run at they are one (gemini-1).
    await withLine('r73-i5-resume-ran-', async (rig) => {
      const { resumeRun, startRun } = await api();
      const one = await seat('seat-one@1', 'other-family');
      const components = await rig.components({ reviewer: one, panel: [await stoppingSeat('seat-two@1', 'other-family')] });
      const policy = await depthPolicy({ reviewPanel: { families: ['other-family', 'other-family'] as ModelFamily[], seats: 1 }, riskClasses: { payments: { ...PAYMENTS, paths: [...PAYMENTS.paths] } } });
      await startRun(await rig.request(components, { policy }));
      const before = await rig.state();
      const ran = before.reviews.find((r) => r.task === HELLO_REVIEW);
      if (ran?.reviewer.model.model !== 'seat-one@1-deep' || before.tasks[SEAT_TWO] === 'passed') throw new Error(`I5 resume control: the run did not stop with seat one run at deep and seat two not: ${JSON.stringify([ran, before.tasks])}`);
      const outcome = await resumeRun({ runId: rig.runId, components: await rig.components({ reviewer: await seat('seat-other@1', 'other-family'), panel: [one] }) });
      if (outcome.ok || outcome.reason !== 'policy-refused' || outcome.refusal.reason !== 'capability-missing' || !outcome.refusal.detail.includes('before the stop')) {
        throw new Error(`I5: a resume seating, at the class's tier, the reviewer that filled seat one before the stop was ${outcome.ok ? 'completed' : JSON.stringify(outcome)}`);
      }
      if (one.requests.some((r) => r.taskId === SEAT_TWO)) throw new Error("I5: seat one's reviewer was called for seat two");
    });
    // The control: every seat fills the class's tier, and the run is admitted.
    await depthRun('r73-i5-filled-', deep, ({ outcome }) => {
      if (!outcome.ok && outcome.reason === 'policy-refused') throw new Error(`I5 control: a class every seat fills was refused: ${JSON.stringify(outcome)}`);
    });
  },
});

export const REVIEW_EXIT_WAITS_FOR_A_CLASS: LocalAssertion = runtime({
  id: 'I5.review-exit-waits-for-a-class-that-requires-a-person',
  title:
    "under a policy whose review cell is auto, a change touching a class that requires a person stops at the review exit as approval-required, naming the class, and the run's standing says the same; an exit asked for without the classification waits as though every such class were touched; a change touching no such class passes the exit (R73)",
  run: async () => {
    const { runStanding } = await api();
    const person = { gate: { paths: ['hello.txt'], approval: 'human-required' as const } };
    await depthRun('r73-i5-waits-', await depthPolicy({ riskClasses: person }, { 'review:1': 'auto' }), async ({ rig, vault, outcome }) => {
      if (outcome.ok || outcome.reason !== 'refused' || outcome.at !== 'review' || outcome.transition.reason !== 'approval-required' || outcome.transition.key !== 'review:1' || !outcome.transition.escalations.includes('risk class: gate')) {
        throw new Error(`I5: a change touching a class that requires a person was not stopped at the review exit naming it: ${JSON.stringify(outcome)}`);
      }
      const standing = (await runStanding(vault, rig.workspaces, rig.runId)).standing;
      if (standing.standing !== 'awaiting-approval' || !standing.escalations.includes('risk class: gate')) throw new Error(`I5: the run's standing disagrees with its drive: ${JSON.stringify(standing)}`);
    });
    await depthRun('r73-i5-passes-', await depthPolicy({ riskClasses: { gate: { ...person.gate, paths: ['src/billing/**'] } } }, { 'review:1': 'auto' }), ({ outcome }) => {
      if (!passedReview(outcome)) throw new Error(`I5 control: a change touching no class that requires a person did not leave review for integrate: ${JSON.stringify(outcome)}`);
    });
    // An exit asked for without the classification waits as though every class that requires a person were touched (codex-5, gemini-2).
    const { transition } = await core();
    const exit = { from: 'review', to: 'integrate', level: 1, tampered: [], grants: [], protectedPathsTouched: [], tamperFindings: [], panelsMissing: [], policy: await depthPolicy({ riskClasses: person }, { 'review:1': 'auto' }) } as const;
    const unchecked = transition(exit);
    if (unchecked.ok || unchecked.reason !== 'approval-required' || !unchecked.escalations.some((e) => e.includes('gate'))) throw new Error(`I5: a review exit whose risk classes were not checked was ${JSON.stringify(unchecked)}`);
    if (!transition({ ...exit, riskClasses: [] }).ok) throw new Error('I5 control: a review exit whose diff touches no class did not pass under a cell of auto');
  },
});

export const NO_CLASS_NO_CHANGE: LocalAssertion = runtime({
  id: 'I4.no-class-no-change',
  title:
    "a policy with no riskClasses and no reviewPanel.seats resolves to every panel seat reviewing and no class, and its run is reviewed by every seat with none ended not-called-for and records no review-classified decision; a policy with no panel resolves to no class either (R73)",
  run: async () => {
    const policy = await linePolicy({}, { reviewPanel: { families: [...FAMILIES] } });
    if (policy.reviewPanel?.seats !== FAMILIES.length || Object.keys(policy.riskClasses).length > 0) throw new Error(`I4: a policy written before R73 resolved to ${JSON.stringify({ reviewPanel: policy.reviewPanel, riskClasses: policy.riskClasses })}`);
    if (Object.keys((await linePolicy()).riskClasses).length > 0) throw new Error('I4: a policy with no panel resolved to a class');
    await depthRun('r73-i4-unchanged-', policy, async ({ rig, vault, seats }) => {
      const state = await rig.state();
      if (state.tasks[HELLO_REVIEW] !== 'passed' || state.tasks[SEAT_TWO] !== 'passed') throw new Error(`I4: a policy written before R73 left its seats ${JSON.stringify(state.tasks)}`);
      if (seats.some((d) => d.requests.length === 0)) throw new Error('I4: a seat of a policy written before R73 was not called');
      if ((await classifications(vault, rig)).length > 0) throw new Error('I4: a policy that names no class recorded a classification');
    });
  },
});

export const CLASS_SEAT_HELD_TO_ITS_FAMILY: LocalAssertion = runtime({
  id: 'I6.class-seat-is-held-to-its-family',
  title:
    "a panel seat raised to a class's tier whose driver resolves that tier to a model of another family by the time it is seated is refused with panel-seat-family where it runs, without being called, though its starting tier is of the named family (R73)",
  run: async () => {
    let deepFamily = 'third-family';
    const drifting = await seat('seat-two@1', 'third-family');
    Object.assign(drifting, { resolveModel: (tier: ModelTier): ModelIdentity => ({ provider: 'stub', family: (tier === 'deep' ? deepFamily : 'third-family') as ModelFamily, model: `seat-two-${tier}`, version: '0' }) });
    // The builder runs after admission and before review: the seat's driver moves its deep model to another family then.
    const builder = await stubDriver({ during: () => { deepFamily = 'fourth-family'; return Promise.resolve(); } });
    await depthRun('r73-i6-family-', await depthPolicy({ riskClasses: { payments: { ...PAYMENTS, paths: [...PAYMENTS.paths] } } }), async ({ rig, vault }) => {
      const state = await rig.state();
      if (state.station !== 'review' || state.tasks[SEAT_TWO] === 'passed') throw new Error(`I6: a seat raised to a tier of another family advanced the run: ${state.station}, ${JSON.stringify(state.tasks)}`);
      if (drifting.requests.some((r) => r.taskId === SEAT_TWO)) throw new Error('I6: a seat raised to a tier of another family was called');
      const refused = (await decisionsOf(vault, rig)).some((d) => d.decision.cause === 'station-refused' && d.decision.refusal.reason === 'panel-seat-family');
      if (!refused) throw new Error('I6: no panel-seat-family refusal was recorded for a seat raised to a tier of another family');
    }, { seats: [await seat('seat-one@1', 'other-family'), drifting], builder });
  },
});

/** R73's assertions, by the invariant each is filed under. */
export const R73_ASSERTIONS = {
  I2: [REVIEW_DEPTH_IS_DERIVED_FROM_THE_DIFF, REVIEW_CLASSIFIED_BEFORE_A_SEAT],
  I4: [NO_CLASS_NO_CHANGE],
  I5: [RISK_CLASS_CANNOT_LOWER_A_REVIEW, RISK_CLASS_HOST_CANNOT_FILL_REFUSED, REVIEW_EXIT_WAITS_FOR_A_CLASS],
  I6: [CLASS_SEAT_HELD_TO_ITS_FAMILY],
} as const;
