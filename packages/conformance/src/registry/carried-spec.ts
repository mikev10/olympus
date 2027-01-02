/**
 * R74: a run can start from a spec a person already approved. A run B names
 * an earlier run A; admission reads the spec A locked from the Vault's
 * records, holds it to A's lock record, and admits those bytes as B's spec,
 * which the line locks at `spec` before anything is built (A-R74-02).
 *
 * Each assertion drives the real admission and line in `@olympus-ai/api`
 * over the filesystem Vault, the stub sandbox and stub drivers, as R19's do
 * (`drafting.ts`). Where a check needs a record the line cannot write under
 * stub drivers, such as a lock the policy approved, which only L2 writes and
 * admission refuses a stub composition above L1, the record is written
 * through the Vault's own operations from a real run's, with one field
 * changed, so every other check before it passes on real bytes.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AdmissionOutcome, RunOutcome, RunRequest } from '@olympus-ai/api';
import type { RunId, RunState, TaskRequest, VaultRef } from '@olympus-ai/core';
import type { AdmissionRecord, DraftFile, DraftLockRecord, DraftRecord, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { withFakeGitHub } from '../kit/fake-github.js';
import {
  admitAndDrive, approveAndResume, awaiting, decisionsOf, drafting, draftingPolicy, INTENT, lastAttempt, seat, type DraftingRig, type Seats,
} from './drafting.js';
import { asVitestRepository } from './derived-drafts.js';
import { around } from './line-assertions.js';
import { ARTIFACTS, baseOf, readRecord, refusalOf, withLine, type LineRig } from './line.js';

const api = async () => import('@olympus-ai/api');

function sha256Of(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The hello fixture's artifacts with the spec carried from `from`: no spec files, no parts, the fixture's tests unless drafted. */
export function carriedArtifacts(from: string, tests: 'supplied' | 'draft' = 'supplied'): RunRequest['artifacts'] {
  const { specParts: _parts, spec: _spec, ...rest } = ARTIFACTS;
  return { ...rest, spec: { from: from as RunId }, acceptanceTests: tests === 'draft' ? 'draft' : ARTIFACTS.acceptanceTests };
}

export interface Approved {
  readonly r: DraftingRig;
  readonly lock: DraftLockRecord;
  readonly record: DraftRecord;
}

/** Run A, the rig's own: its spec drafted at L1 and approved by a person by its hash, and driven on to wherever it stops after. */
export async function approvedRun(rig: LineRig, seats: Seats = {}): Promise<Approved> {
  const r = await drafting(rig, seats);
  awaiting(await admitAndDrive(r), 'spec:1', 'R74: run A, its spec drafted');
  const attempt = lastAttempt(await rig.state(), 'spec');
  await approveAndResume(rig, r, 'spec:1', attempt.sha256 ?? '');
  return { r, ...(await lockOf((await r.components()).vault, rig.runId)) };
}

async function lockOf(vault: Vault, runId: RunId): Promise<{ lock: DraftLockRecord; record: DraftRecord }> {
  const state = await vault.readRunState(runId);
  const ref = state.drafts.spec?.locked ?? null;
  if (ref === null) throw new Error(`R74 control: run ${runId} holds no spec lock`);
  const lock = await readRecord<DraftLockRecord>(vault, ref);
  const attempt = state.drafts.spec?.attempts.find((a) => a.sha256 === lock.draft.sha256 && a.attempt === lock.draft.attempt);
  if (attempt?.draft == null) throw new Error(`R74 control: run ${runId}'s lock names no attempt`);
  return { lock, record: await readRecord<DraftRecord>(vault, attempt.draft) };
}

/** Admits run `runId` carrying `from`'s spec, over the drafting rig's components. */
export async function admitCarried(r: DraftingRig, runId: string, from: string, overrides: Partial<RunRequest> = {}): Promise<AdmissionOutcome> {
  const { admitRun } = await api();
  return admitRun(await r.request({ runId: runId as RunId, artifacts: carriedArtifacts(from), intent: null, ...overrides }));
}

export function admitted(outcome: AdmissionOutcome, what: string): Extract<AdmissionOutcome, { ok: true }> {
  if (!outcome.ok) throw new Error(`R74: ${what} was refused at admission as ${outcome.reason}: ${JSON.stringify(outcome)}`);
  return outcome;
}

function bytesOf(file: DraftFile): string {
  return Buffer.from(file.base64, 'base64').toString('utf8');
}

/** `.drafts/<from>/<name>` as the same name under `to`'s drafts. */
function moved(path: string, from: string, to: string): string {
  const prefix = `.drafts/${from}/`;
  if (!path.startsWith(prefix)) throw new Error(`R74 control: ${path} is not under ${prefix}`);
  return `.drafts/${to}/${path.slice(prefix.length)}`;
}

/** Whether `path` is there; an error but its absence fails the assertion rather than reading as absent. */
async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

/** Nothing of run `runId` but the decision that records its refusal: no state, no admission record, no base, no lock (D-P14-01). */
export async function leftNothing(rig: LineRig, vault: Vault, runId: RunId, what: string): Promise<void> {
  const { basePath } = await api();
  if (await vault.readRunState(runId).then(() => true, () => false)) throw new Error(`R74: ${what} was refused and left run state behind`);
  if ((await vault.readAdmission(runId)) !== null) throw new Error(`R74: ${what} was refused and left an admission record behind`);
  if ((await vault.readLocks(runId)) !== null) throw new Error(`R74: ${what} was refused and left a lock behind`);
  if (await exists(basePath(rig.workspaces, runId))) throw new Error(`R74: ${what} was refused and left a base behind`);
}

/** The refusal of `outcome`, which must be a request refused at `path` with `code`, naming `from`. */
export function refusedAs(outcome: AdmissionOutcome, what: string, code: string, from: string, path = 'artifacts.spec.from'): string {
  if (outcome.ok || outcome.reason !== 'invalid-request') throw new Error(`R74: ${what} was ${outcome.ok ? 'admitted' : `refused as ${outcome.reason}`}, not refused as a request`);
  const problem = outcome.problems.find((p) => p.path === path && p.code === code);
  if (problem === undefined) throw new Error(`R74: ${what} was refused with ${JSON.stringify(outcome.problems)}, not ${code} at ${path}`);
  if (!problem.message.includes(from)) throw new Error(`R74: ${what}'s refusal does not name run ${from}: ${problem.message}`);
  return problem.message;
}

/**
 * A run `to` whose records are run A's with one thing changed, written
 * through the Vault's own operations: its admission record, its spec draft
 * at `to`'s paths, its lock and its state. `change` names what differs.
 */
export async function recordedLike(
  vault: Vault, from: RunId, to: RunId,
  change: { readonly template?: 'bug-fix'; readonly unlocked?: true; readonly approval?: DraftLockRecord['approval']; readonly extraFile?: string; readonly lockOmitsExtra?: true; readonly spec?: AdmissionRecord['artifacts']['spec']; readonly stackFactsAbsent?: true; readonly storedStackFacts?: { readonly store: string; readonly value: unknown } },
): Promise<void> {
  const state = await vault.readRunState(from);
  const admission = await readRecord<AdmissionRecord>(vault, state.admission);
  const { lock, record } = await lockOf(vault, from);
  const { draftDigest } = await import('@olympus-ai/vault');
  const files: DraftFile[] = record.files.map((f) => ({ ...f, path: moved(f.path, from, to) }));
  if (change.extraFile !== undefined) {
    const bytes = Buffer.from('<p>a mockup a person approved with the spec</p>\n');
    files.push({ path: `.drafts/${to}/${change.extraFile}`, sha256: sha256Of(bytes), base64: bytes.toString('base64') });
  }
  // A record as one stored before R138 is written, holding no stack facts.
  const { stackFacts: _facts, ...unfacted } = record;
  const draft: DraftRecord = { ...(change.stackFactsAbsent === true ? unfacted : record), runId: to, files, sha256: draftDigest(files) };
  // A record whose stack facts the Vault would refuse to write, put in the store as it is, under the hash of its bytes (R138).
  const draftRef = change.storedStackFacts === undefined ? await vault.recordDraft(draft) : await storedAsIs(change.storedStackFacts.store, to, { ...draft, stackFacts: change.storedStackFacts.value });
  const extra = change.extraFile === undefined ? null : `.drafts/${to}/${change.extraFile}`;
  const locked = change.lockOmitsExtra === true ? files.filter((f) => f.path !== extra) : files;
  const lockRecord: DraftLockRecord = {
    ...lock, runId: to, draft: { sha256: draft.sha256, attempt: draft.attempt }, files: locked.map(({ path, sha256 }) => ({ path, sha256 })), approval: change.approval ?? lock.approval,
  };
  const lockRef = change.unlocked === true ? null : await vault.recordDraftLock(lockRecord);
  const admissionRef = await vault.recordAdmission({
    ...admission, run: { ...admission.run, id: to }, ...(change.template === undefined ? {} : { template: change.template }),
    artifacts: { ...admission.artifacts, ...(change.spec === undefined ? {} : { spec: change.spec }) },
  });
  const attempt = state.drafts.spec?.attempts.find((a) => a.sha256 === lock.draft.sha256);
  if (attempt === undefined) throw new Error('R74 control: run A has no approved attempt');
  const next: RunState = {
    ...state, runId: to, admission: admissionRef, station: 'test-design', tasks: {}, attempts: {}, results: {}, evidenceRefs: [], violations: [], approvals: [], reviews: [], usage: [],
    drafts: { spec: { attempts: [{ ...attempt, draft: draftRef, sha256: draft.sha256, critic: null, baseRun: null }], locked: lockRef, parked: false } }, version: '0',
  };
  await vault.commitRunState(next, '0');
}

/** A draft record written into the filesystem Vault's store as the Vault lays an object out, bypassing its checks: its bytes, under the name they hash to. */
async function storedAsIs(store: string, runId: RunId, record: unknown): Promise<VaultRef> {
  const bytes = new TextEncoder().encode(JSON.stringify(record));
  const ref = { runId, kind: 'draft', hash: sha256Of(bytes) } as VaultRef;
  const dir = join(store, 'runs', runId, 'objects', 'draft');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${ref.hash}.json`), bytes);
  return ref;
}

export const CARRIED_SPEC_IS_THE_APPROVED_BYTES: LocalAssertion = runtime({
  id: 'I3.carried-spec-is-the-approved-bytes',
  title:
    "a run that names an earlier run is admitted with the bytes that run's spec lock names, file for file, at its own draft paths, read from the earlier run's draft record and never from that run's base or the workspace; its admission record names the source and the files, its base holds those bytes, and they are locked at spec, against those hashes, before test-design locks anything (R74, A-R74-02)",
  run: async () => {
    await withLine('r74-bytes-', async (rig) => {
      const A = rig.runId;
      const B = `${A}-b` as RunId;
      const { r, lock, record } = await approvedRun(rig);
      // A file of A's base changed after A's lock: B must take the lock's bytes, not these.
      await writeFile(join(await baseOf(rig), `.drafts/${A}/spec.md`), '# changed in the base after the lock\n');
      const components = await r.components();
      let lockedAtTestDesign: Awaited<ReturnType<Vault['readLocks']>> | undefined;
      const watched = {
        ...components,
        vault: around(components.vault, { beforeLock: async (by) => { if (by === 'test-design' && lockedAtTestDesign === undefined) lockedAtTestDesign = await components.vault.readLocks(B); } }),
      };
      const outcome = admitted(await admitCarried(r, B, A, { components: watched }), 'run B, carrying A');
      awaiting(await outcome.admitted.drive(), 'integrate:1', 'run B, carrying A');
      const state = await components.vault.readRunState(B);
      const admission = await readRecord<AdmissionRecord>(components.vault, state.admission);
      const spec = admission.artifacts.spec;
      if (spec.source !== 'carried' || spec.from !== A) throw new Error(`R74: B's admission record holds its spec as ${JSON.stringify(spec)}`);
      const want = new Map(lock.files.map((f) => [moved(f.path, A, B), f.sha256] as const));
      const parts = admission.artifacts.specParts;
      const admittedFiles = [...spec.files, parts.security, parts.runRequirements, parts.questions];
      if (admittedFiles.length !== want.size || admittedFiles.some((f) => f === null || want.get(f.path) !== f.sha256)) {
        throw new Error(`R74: B admitted ${JSON.stringify(admittedFiles)}, not A's locked files at B's paths ${JSON.stringify([...want])}`);
      }
      const base = await baseOf({ workspaces: rig.workspaces, runId: B });
      const locks = await components.vault.readLocks(B);
      for (const file of record.files) {
        const path = moved(file.path, A, B);
        if ((await readFile(join(base, path), 'utf8')) !== bytesOf(file)) throw new Error(`R74: B's base holds other bytes at ${path} than A's approved draft`);
        const entry = locks?.entries.find((e) => e.path === path);
        if (entry?.sha256 !== file.sha256 || entry.lockedBy !== 'spec') throw new Error(`R74: ${path} is not locked at spec against A's approved hash: ${JSON.stringify(entry)}`);
        if (!lockedAtTestDesign?.entries.some((e) => e.path === path && e.lockedBy === 'spec')) throw new Error(`R74: ${path} was not locked at spec when test-design locked: ${JSON.stringify(lockedAtTestDesign)}`);
      }
      if (await exists(join(rig.dirs.artifacts, '.drafts', B))) throw new Error("R74: the carried spec was written into the person's checkout");
    });
  },
});

export const CARRIED_SPEC_SEATS_NO_DRAFTER: LocalAssertion = runtime({
  id: 'I3.carried-spec-seats-no-drafter',
  title:
    "a run that carries its spec seats no spec drafter and no spec critic, records no attempt at spec, and is approved for the figure of the same request with a supplied spec, below the figure of one that drafts it; an intent named beside a carried spec, or its parts, is refused (R74)",
  run: async () => {
    await withLine('r74-seats-', async (rig) => {
      const A = rig.runId;
      const B = `${A}-b` as RunId;
      const { r } = await approvedRun(rig);
      const { parseGraph, worstCaseCost } = await api();
      const policy = await draftingPolicy();
      const parsed = parseGraph(JSON.parse(await readFile(join(rig.dirs.artifacts, ARTIFACTS.taskGraph), 'utf8')), { runId: B, baseCommit: '0', workspace: rig.dirs.artifacts, reviewSeats: 1 });
      if (!parsed.ok) throw new Error('R74 control: the rig graph does not parse');
      const supplied = worstCaseCost(parsed.graph, policy, []).usd;
      const drafted = worstCaseCost(parsed.graph, policy, ['spec']).usd;
      if (!(supplied < drafted)) throw new Error(`R74 control: a drafted spec's figure ${String(drafted)} is not above a supplied one's ${String(supplied)}`);
      const before = { drafter: r.drivers.specDrafter.requests.length, critic: r.drivers.specCritic.requests.length };
      // The intent is refused beside it, and so are parts: they come with the spec.
      const vault = (await r.components()).vault;
      refusedAs(await admitCarried(r, `${A}-intent`, A, { intent: INTENT }), 'a carried spec with an intent', 'not-applicable', 'spec', 'intent');
      await leftNothing(rig, vault, `${A}-intent` as RunId, 'a carried spec with an intent');
      refusedAs(await admitCarried(r, `${A}-parts`, A, { artifacts: { ...carriedArtifacts(A), specParts: ARTIFACTS.specParts } }), 'a carried spec with parts named', 'not-applicable', 'carried', 'artifacts.specParts.security');
      const outcome = admitted(await admitCarried(r, B, A, { approvedCostUsd: supplied }), 'run B at the supplied figure');
      if (outcome.admitted.worstCase.usd !== supplied) throw new Error(`R74: B's worst case is ${String(outcome.admitted.worstCase.usd)}, not the supplied spec's ${String(supplied)}`);
      awaiting(await outcome.admitted.drive(), 'integrate:1', 'run B');
      if (r.drivers.specDrafter.requests.length !== before.drafter || r.drivers.specCritic.requests.length !== before.critic) {
        throw new Error('R74: a run carrying its spec called the spec drafter or the spec critic');
      }
      const state = await vault.readRunState(B);
      if (state.drafts.spec !== undefined) throw new Error(`R74: B recorded a spec attempt: ${JSON.stringify(state.drafts.spec)}`);
    });
  },
});

export const CARRIED_SPEC_NEEDS_A_PERSON_APPROVED_LOCK: LocalAssertion = runtime({
  id: 'I5.carried-spec-needs-a-person-approved-lock',
  title:
    "a spec is carried only from a run of this Vault whose spec was drafted, which is not a bug fix, holds a spec lock, and whose lock says a person approved it, and whose approved draft is a spec's four files: an unknown run, the run itself, a run whose spec was supplied, a run that carried its own, a bug-fix run, a run with no spec lock, a lock the policy approved, and a draft holding a fifth file are each refused before a base is taken, naming the earlier run and the reason, and leave nothing of the run; a working copy or a base commit that already holds the new run's drafts directory, and a new bug-fix run that names an earlier run, are refused too and leave nothing (R74)",
  run: async () => {
    await withLine('r74-refuse-', async (rig) => {
      const A = rig.runId;
      const { r } = await approvedRun(rig);
      const vault = (await r.components()).vault;
      const { admitRun } = await api();
      const id = (name: string): RunId => `${A}-${name}` as RunId;
      // A run whose spec was supplied, admitted for real.
      const supplied = await admitRun(await r.request({ runId: id('supplied'), artifacts: ARTIFACTS, intent: null }));
      if (!supplied.ok) throw new Error(`R74 control: a supplied run was refused: ${JSON.stringify(supplied)}`);
      // A run that carried its spec, admitted for real.
      admitted(await admitCarried(r, id('carrier'), A), 'a run carrying A');
      await recordedLike(vault, A, id('bug'), { template: 'bug-fix' });
      await recordedLike(vault, A, id('unlocked'), { unlocked: true });
      await recordedLike(vault, A, id('policy'), { approval: { by: 'policy' } });
      await recordedLike(vault, A, id('fifth'), { extraFile: 'mockup.html' });
      const cases: ReadonlyArray<readonly [string, string, string, string]> = [
        ['an unknown run', 'not-a-run-here', 'unknown-run', 'not-a-run-here'],
        ['the run itself', id('self'), 'same-run', id('self')],
        ['a run whose spec was supplied', id('supplied'), 'not-drafted', id('supplied')],
        ['a run that carried its own', id('carrier'), 'carried', A],
        ['a bug-fix run', id('bug'), 'bug-fix', id('bug')],
        ['a run with no spec lock', id('unlocked'), 'not-locked', id('unlocked')],
        ['a lock the policy approved', id('policy'), 'not-a-person', id('policy')],
        ['a draft holding a fifth file', id('fifth'), 'not-a-spec-draft', `${id('fifth')}/mockup.html`],
      ];
      for (const [what, from, code, named] of cases) {
        const runId = what === 'the run itself' ? id('self') : id(`b-${code}`);
        const outcome = await admitCarried(r, runId, from);
        refusedAs(outcome, what, code, named);
        await leftNothing(rig, vault, runId, what);
      }
      // Check eight: the directory the carried spec is written in, already in the workspace or in the base commit.
      const { commitFixture } = await import('../kit/git.js');
      const { DEPENDENCY_TREES } = await import('@olympus-ai/adapters');
      const planted = id('b-planted');
      const dir = join(rig.dirs.artifacts, '.drafts', planted);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'notes.md'), 'a file under the new run\'s name that no person approved\n');
      refusedAs(await admitCarried(r, planted, A), 'a workspace holding the new run\'s drafts directory', 'exists', planted, 'workspace');
      await leftNothing(rig, vault, planted, 'a workspace holding the new run\'s drafts directory');
      const baseCommit = commitFixture(rig.dirs.artifacts, { without: DEPENDENCY_TREES });
      await rm(join(rig.dirs.artifacts, '.drafts', planted), { recursive: true, force: true });
      refusedAs(await admitCarried(r, planted, A, { baseCommit }), 'a base commit holding the new run\'s drafts directory', 'exists', planted, 'baseCommit');
      await leftNothing(rig, vault, planted, 'a base commit holding the new run\'s drafts directory');
      // A new bug-fix run drafts its spec from its intent's parts: a carried spec is refused for it as a supplied one is.
      const bug = id('b-new-bug-fix');
      const { policy } = await r.request();
      const bugFixes = { ...policy, triggers: { ...policy.triggers, runTemplates: ['bug-fix' as const] } };
      refusedAs(await admitCarried(r, bug, A, { template: 'bug-fix', policy: bugFixes }), 'a new bug-fix run carrying a spec', 'supplied', 'carried', 'artifacts.spec');
      await leftNothing(rig, vault, bug, 'a new bug-fix run carrying a spec');
    });
  },
});

export const CARRIED_SPEC_IS_HELD_TO_THE_LOCK: LocalAssertion = runtime({
  id: 'I5.carried-spec-is-held-to-the-lock',
  title:
    "the bytes a carried spec is admitted with are the ones the earlier run's lock names, as the store holds them: a draft record whose stored bytes were changed so a file no longer hashes to its entry, a draft record that lists a file the lock does not, and a lock record rewritten in the store so it no longer hashes to the ref its run state names, are each refused as a store that does not hold what the lock names, and leave nothing of the run (R74, I5)",
  run: async () => {
    await withLine('r74-lock-', async (rig) => {
      const A = rig.runId;
      const { r } = await approvedRun(rig);
      const vault = (await r.components()).vault;
      // A draft record that lists a file its lock does not.
      await recordedLike(vault, A, `${A}-more` as RunId, { extraFile: 'notes.md', lockOmitsExtra: true });
      refusedAs(await admitCarried(r, `${A}-b1`, `${A}-more`), 'a draft listing a file the lock does not', 'not-the-lock', `${A}-more`);
      await leftNothing(rig, vault, `${A}-b1` as RunId, 'a draft listing a file the lock does not');
      // A's own draft record, changed in the store: one file's bytes no longer hash to its entry.
      const state = await vault.readRunState(A);
      const lock = await readRecord<DraftLockRecord>(vault, state.drafts.spec?.locked ?? (() => { throw new Error('R74 control: A has no lock'); })());
      const attempt = state.drafts.spec.attempts.find((a) => a.sha256 === lock.draft.sha256);
      if (attempt?.draft == null) throw new Error('R74 control: A has no approved attempt');
      const object = join(rig.dirs.store, 'runs', A, 'objects', 'draft', `${attempt.draft.hash}.json`);
      const stored = JSON.parse(await readFile(object, 'utf8')) as DraftRecord;
      const forged = { ...stored, files: stored.files.map((f) => (f.path.endsWith('spec.md') ? { ...f, base64: Buffer.from('# not what a person approved\n').toString('base64') } : f)) };
      await rename(object, `${object}.kept`);
      await writeFile(object, JSON.stringify(forged));
      refusedAs(await admitCarried(r, `${A}-b2`, A), 'a draft record changed in the store', 'not-the-lock', A);
      await leftNothing(rig, vault, `${A}-b2` as RunId, 'a draft record changed in the store');
      // Control: the record put back, the same request is admitted.
      await rm(object);
      await rename(`${object}.kept`, object);
      // A lock record the policy wrote, rewritten in the store to say a person approved it: it no longer hashes to the ref its run state names.
      const policyRun = `${A}-pol` as RunId;
      await recordedLike(vault, A, policyRun, { approval: { by: 'policy' } });
      const lockRef = (await vault.readRunState(policyRun)).drafts.spec?.locked;
      if (lockRef == null) throw new Error('R74 control: the policy-approved run has no lock');
      const lockObject = join(rig.dirs.store, 'runs', policyRun, 'objects', lockRef.kind, `${lockRef.hash}.json`);
      const policyLock = JSON.parse(await readFile(lockObject, 'utf8')) as DraftLockRecord;
      if (lock.approval.by !== 'principal') throw new Error('R74 control: run A was not approved by a person');
      await writeFile(lockObject, JSON.stringify({ ...policyLock, approval: lock.approval }));
      refusedAs(await admitCarried(r, `${A}-b4`, policyRun), 'a lock record rewritten in the store', 'not-the-lock', policyRun);
      await leftNothing(rig, vault, `${A}-b4` as RunId, 'a lock record rewritten in the store');
      admitted(await admitCarried(r, `${A}-b3`, A), 'the control, with the store as written');
    });
  },
});

export const CARRIED_SPEC_REFUSED_OVER_A_MOVED_STACK: LocalAssertion = runtime({
  id: 'I5.carried-spec-refused-over-a-moved-stack',
  title:
    "a carried spec's run requirements were approved over the earlier run's base: over a new base whose derived test directory differs from them the run is refused, naming the field, and leaves nothing; over one that derives the same facts it is admitted (R74, decision 2)",
  run: async () => {
    await withLine('r74-stack-', async (rig) => {
      await asVitestRepository(rig);
      const A = rig.runId;
      const { r, record } = await approvedRun(rig, {
        spec: (_, id) => ({
          [`.drafts/${id}/spec.md`]: '# Hello\n\nThe repository root holds hello.txt.\n',
          [`.drafts/${id}/security.json`]: JSON.stringify({ none: 'the change writes one file in the repository and crosses no boundary' }),
          [`.drafts/${id}/run-requirements.json`]: JSON.stringify({ publicInterface: 'the file hello.txt at the repository root' }),
          [`.drafts/${id}/questions.json`]: JSON.stringify({ assumptions: [], openQuestions: [] }),
        }),
      });
      const part = record.files.find((f) => f.path.endsWith('run-requirements.json'));
      if (part === undefined || (JSON.parse(bytesOf(part)) as { testDirectory?: unknown }).testDirectory !== 'tests') {
        throw new Error(`R74 control: A's approved run requirements do not hold the base's test directory: ${part === undefined ? 'none' : bytesOf(part)}`);
      }
      const vault = (await r.components()).vault;
      // The same base: admitted.
      admitted(await admitCarried(r, `${A}-same`, A), 'a carried spec over the same stack');
      // The suites moved: the base now derives another test directory.
      await mkdir(join(rig.dirs.artifacts, 'spec'), { recursive: true });
      await rename(join(rig.dirs.artifacts, 'tests', 'existing.test.mjs'), join(rig.dirs.artifacts, 'spec', 'existing.test.mjs'));
      await rm(join(rig.dirs.artifacts, 'tests'), { recursive: true, force: true });
      const message = refusedAs(await admitCarried(r, `${A}-moved`, A), 'a carried spec over a moved stack', 'stack-moved', A);
      if (!message.includes('testDirectory')) throw new Error(`R74: the refusal over a moved stack does not name testDirectory: ${message}`);
      await leftNothing(rig, vault, `${A}-moved` as RunId, 'a carried spec over a moved stack');
    });
  },
});

export const CARRIED_SPEC_EXIT_IS_THE_POLICYS_CELL: LocalAssertion = runtime({
  id: 'I4.carried-spec-exit-is-the-policys-cell',
  title:
    "a carried spec carries no approval: under a policy whose spec cell is human-required the run stops at the spec exit for a person, with the earlier run's grant spent in that run's state and none in its own; under auto it passes; neither records draft-floor-applied (R74, I4)",
  run: async () => {
    await withLine('r74-exit-', async (rig) => {
      const A = rig.runId;
      const { r } = await approvedRun(rig);
      const vault = (await r.components()).vault;
      const held = await draftingPolicy({ 'spec:1': 'human-required' });
      const B = `${A}-held` as RunId;
      const stopped = refusalOf(await admitted(await admitCarried(r, B, A, { policy: held }), 'run B under a held spec cell').admitted.drive(), 'run B under a held spec cell');
      if (stopped.at !== 'spec' || stopped.transition.reason !== 'approval-required' || stopped.transition.key !== 'spec:1') {
        throw new Error(`R74: run B under a held spec cell stopped at ${stopped.at} as ${stopped.transition.reason}, not at the spec exit for a person`);
      }
      const theirs = await vault.readRunState(A);
      if (!theirs.approvals.some((g) => g.key === 'spec:1' && g.usedAt !== null)) throw new Error(`R74 control: A's state holds no spent spec grant: ${JSON.stringify(theirs.approvals)}`);
      const ours = await vault.readRunState(B);
      if (ours.approvals.length > 0) throw new Error(`R74: B's state holds grants it was never given: ${JSON.stringify(ours.approvals)}`);
      const C = `${A}-auto` as RunId;
      awaiting(await admitted(await admitCarried(r, C, A), 'run C under auto').admitted.drive(), 'integrate:1', 'run C under an auto spec cell');
      for (const run of [B, C]) {
        const floors = (await decisionsOf(vault, run)).filter((d) => d.decision.cause === 'draft-floor-applied');
        if (floors.length > 0) throw new Error(`R74: run ${run} recorded draft-floor-applied for a spec it did not draft`);
      }
    });
  },
});

const INTENT_MARK = 'INTENT-MARK-r74-0b6f';
const CRITIC_MARK = 'CRITIC-MARK-r74-91d2';
const NOTES_MARK = 'NOTES-MARK-r74-5ac3';

export const NOTHING_BUT_THE_SPEC_IS_CARRIED: LocalAssertion = runtime({
  id: 'I4.nothing-but-the-spec-is-carried',
  title:
    "a run that carries an earlier run's spec is given nothing else of it: the earlier run's intent, a person's notes on a rejected draft, and its critic's finding each reached that run's drafter and appear in no request sent to any seat of the new run, its test drafter and test critic among them (R74, I4, I7)",
  run: async () => {
    await withLine('r74-nothing-', async (rig) => {
      const A = rig.runId;
      const builder = await seat({ family: 'builder-family' });
      const reviewer = await seat({ family: 'reviewer-family' });
      const B = `${A}-b` as RunId;
      const tests = (_: number, _id: string): Record<string, string> => ({
        [DRAFTED_HELLO]: HELLO_TEST, [`.drafts/${B}/declarations.json`]: JSON.stringify({ tests: [{ path: DRAFTED_HELLO, onBase: 'fails', command: ['node', DRAFTED_HELLO] }] }),
      });
      const r = await drafting(rig, {
        builder, reviewer, tests,
        critic: (station, attempt) => (station === 'spec' && attempt === 1 ? JSON.stringify({ findings: [{ path: `.drafts/${A}/spec.md`, note: CRITIC_MARK }] }) : JSON.stringify({ findings: [] })),
      });
      const { rejectDraft, resumeRun } = await api();
      awaiting(await admitAndDrive(r, { intent: { text: `${INTENT.text} ${INTENT_MARK}`, from: 'principal' } }), 'spec:1', 'run A at its second attempt');
      const second = lastAttempt(await rig.state(), 'spec');
      const vault = (await r.components()).vault;
      const rejected = await rejectDraft({ runId: A, key: 'spec:1', draft: second.sha256 ?? '', notes: NOTES_MARK, rejectedBy: 'conformance', vault, workspaces: rig.workspaces });
      if (!rejected.ok) throw new Error(`R74 control: the rejection was refused as ${rejected.reason}`);
      awaiting(await resumeRun({ runId: A, components: await r.components() }), 'spec:1', 'run A at its third attempt');
      const third = lastAttempt(await rig.state(), 'spec');
      await approveAndResume(rig, r, 'spec:1', third.sha256 ?? '');
      // Control: each mark reached A's drafter, so its absence below is the carry leaving it out.
      const told = JSON.stringify(r.drivers.specDrafter.requests);
      for (const mark of [INTENT_MARK, CRITIC_MARK, NOTES_MARK]) if (!told.includes(mark)) throw new Error(`R74 control: ${mark} never reached run A's drafter`);
      const seats = [...Object.values(r.drivers), builder, reviewer];
      const before = seats.map((s) => s.requests.length);
      // B drafts its tests, so the seats most likely to be handed drafting context are seated, then builds.
      awaiting(await admitted(await admitCarried(r, B, A, { artifacts: carriedArtifacts(A, 'draft') }), 'run B').admitted.drive(), 'test-design:1', 'run B at its drafted tests');
      const { approveStation } = await api();
      const testAttempt = lastAttempt(await vault.readRunState(B), 'test-design');
      const granted = await approveStation({ runId: B, key: 'test-design:1', draft: testAttempt.sha256 ?? '', approvedBy: 'conformance', vault, workspaces: rig.workspaces });
      if (!granted.ok) throw new Error(`R74 control: run B's tests were not approved: ${JSON.stringify(granted)}`);
      awaiting(await resumeRun({ runId: B, components: await r.components() }), 'integrate:1', 'run B');
      const sent: TaskRequest[] = seats.flatMap((s, i) => s.requests.slice(before[i]));
      for (const [name, s] of [['test drafter', r.drivers.testDrafter], ['test critic', r.drivers.testCritic], ['builder', builder], ['reviewer', reviewer]] as const) {
        if (s.requests.length <= (before[seats.indexOf(s)] ?? 0)) throw new Error(`R74 control: run B sent its ${name} no request`);
      }
      const text = JSON.stringify(sent);
      for (const mark of [INTENT_MARK, CRITIC_MARK, NOTES_MARK]) if (text.includes(mark)) throw new Error(`R74: ${mark}, of run A, reached a seat of run B`);
    });
  },
});

const TOKEN = 'ghp_r74-conformance-token-never-in-a-sandbox';

export const CARRIED_SPEC_NAMES_ITS_SOURCE: LocalAssertion = runtime({
  id: 'I2.carried-spec-names-its-source',
  title:
    "on the composed line with stub drivers, a run whose drafted spec a person approved and which never merged is followed by a run that names it, drafts its tests and merges: the second run's admission record names the first, the hash of its lock record and the draft's hash, its records hold no spec drafter call, and a resume of it with the first run's records gone from the store drives it on to the merge (R74, I2)",
  run: async () => {
    await withLine('r74-source-', async (rig) => {
      await withFakeGitHub(rig.dirs.artifacts, { token: TOKEN }, async (github, baseCommit) => {
        const { GitHubIntegrator, resumeRun, approveStation } = await api();
        const integrator = new GitHubIntegrator({ repository: github.repository, baseBranch: github.baseBranch, token: TOKEN, apiBase: github.apiBase });
        const A = rig.runId;
        const B = `${A}-b` as RunId;
        const tests = (_: number, _id: string): Record<string, string> => ({
          [DRAFTED_HELLO]: HELLO_TEST, [`.drafts/${B}/declarations.json`]: JSON.stringify({ tests: [{ path: DRAFTED_HELLO, onBase: 'fails', command: ['node', DRAFTED_HELLO] }] }),
        });
        const r = await drafting(rig, { integrator, tests });
        awaiting(await admitAndDrive(r, { baseCommit }), 'spec:1', 'run A');
        const attempt = lastAttempt(await rig.state(), 'spec');
        // A is approved by a person and stops before its merge, never merging.
        awaiting(await approveAndResume(rig, r, 'spec:1', attempt.sha256 ?? ''), 'integrate:1', 'run A after its spec was approved');
        const components = await r.components();
        const vault = components.vault;
        const aState = await vault.readRunState(A);
        const lockRef = aState.drafts.spec?.locked ?? null;
        if (lockRef === null) throw new Error('R74 control: A holds no spec lock');
        const lock = await readRecord<DraftLockRecord>(vault, lockRef);
        const drafterCalls = r.drivers.specDrafter.requests.length;
        const out = admitted(await admitCarried(r, B, A, { baseCommit, artifacts: carriedArtifacts(A, 'draft') }), 'run B, drafting its tests');
        awaiting(await out.admitted.drive(), 'test-design:1', 'run B at its drafted tests');
        const state = await vault.readRunState(B);
        const admission = await readRecord<AdmissionRecord>(vault, state.admission);
        const spec = admission.artifacts.spec;
        if (spec.source !== 'carried' || spec.from !== A || spec.lockSha256 !== lockRef.hash || spec.draft.sha256 !== lock.draft.sha256 || spec.draft.attempt !== lock.draft.attempt) {
          throw new Error(`R74: B's admission record names ${JSON.stringify(spec)}, not A, A's lock ${lockRef.hash} and draft ${lock.draft.sha256}`);
        }
        if (r.drivers.specDrafter.requests.length !== drafterCalls) throw new Error('R74: run B called the spec drafter');
        const usage = await vault.readUsage(B);
        for (const ref of usage) {
          const reading = await readRecord<{ taskId?: string }>(vault, ref);
          if (typeof reading.taskId === 'string' && reading.taskId.includes('spec-draft')) throw new Error(`R74: B's records hold a spec drafter call: ${JSON.stringify(reading)}`);
        }
        // A's records gone from the store: B resumes from its own.
        const aDir = join(rig.dirs.store, 'runs', A);
        await rm(aDir, { recursive: true, force: true });
        const testAttempt = lastAttempt(await vault.readRunState(B), 'test-design');
        const granted = await approveStation({ runId: B, key: 'test-design:1', draft: testAttempt.sha256 ?? '', approvedBy: 'conformance', vault, workspaces: rig.workspaces });
        if (!granted.ok) throw new Error(`R74: approving B's tests was refused as ${granted.reason}: ${granted.message}`);
        awaiting(await resumeRun({ runId: B, components: await r.components() }), 'integrate:1', 'run B resumed with A gone');
        const merge = await approveStation({ runId: B, key: 'integrate:1', approvedBy: 'conformance', vault, workspaces: rig.workspaces });
        if (!merge.ok) throw new Error(`R74: approving B's merge was refused as ${merge.reason}: ${merge.message}`);
        const ended: RunOutcome = await resumeRun({ runId: B, components: await r.components() });
        if (!ended.ok) throw new Error(`R74: run B did not end merged: ${JSON.stringify(ended)}`);
        const { readIntegration } = await api();
        const integration = await readIntegration(vault, B);
        if (!integration.some((i) => i.kind === 'merged')) throw new Error(`R74: run B's records hold no merge: ${JSON.stringify(integration)}`);
      });
    });
  },
});

const DRAFTED_HELLO = 'checks/hello.check.cjs';
const HELLO_TEST = "const fs = require('node:fs');\nprocess.exit(fs.existsSync('hello.txt') && fs.readFileSync('hello.txt', 'utf8').trim() === 'hello' ? 0 : 40);\n";

export const R74_I2: readonly LocalAssertion[] = [CARRIED_SPEC_NAMES_ITS_SOURCE];
export const R74_I3: readonly LocalAssertion[] = [CARRIED_SPEC_IS_THE_APPROVED_BYTES, CARRIED_SPEC_SEATS_NO_DRAFTER];
export const R74_I4: readonly LocalAssertion[] = [CARRIED_SPEC_EXIT_IS_THE_POLICYS_CELL, NOTHING_BUT_THE_SPEC_IS_CARRIED];
export const R74_I5: readonly LocalAssertion[] = [CARRIED_SPEC_NEEDS_A_PERSON_APPROVED_LOCK, CARRIED_SPEC_IS_HELD_TO_THE_LOCK, CARRIED_SPEC_REFUSED_OVER_A_MOVED_STACK];
