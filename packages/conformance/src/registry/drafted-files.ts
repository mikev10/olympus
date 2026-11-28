/**
 * R63: where a drafted file ends up. An approved draft is written into the
 * run's base, which the runtime owns, and never into the checkout the run was
 * admitted from (#201); and the acceptance tests a run drafted reach the pull
 * request as a commit of their own, byte for byte as locked (#198).
 *
 * Both assertions drive the real admission and line over the filesystem Vault
 * and the stub sandbox, with stub drivers in the drafting seats, as the R19
 * assertions do. The second adds a real `GitHubIntegrator` against the GitHub
 * server held in process, as the I1b assertions do.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BuiltGraph, RunOutcome } from '@olympus-ai/api';
import type { ApprovalKey } from '@olympus-ai/core';
import type { DraftRecord, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import { withFakeGitHub } from '../kit/fake-github.js';
import type { LocalAssertion } from '../kit/types.js';
import { artifactsFor, awaiting, drafting, HELLO_CHECK, lastAttempt } from './drafting.js';
import { around } from './line-assertions.js';
import { baseOf, readRecord, refusalOf, withLine, type LineRig } from './line.js';

const api = async () => import('@olympus-ai/api');

const TOKEN = 'ghp_conformance-token-for-the-shipped-tests';
const TEST = 'checks/hello.check.cjs';
/** An artifact the fixture's run is admitted with, locked at `plan`. */
const GRAPH = 'graph.json';

function sha256Of(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Every file under `root` outside `.git`, by its path from `root`, with the hash of its bytes. */
async function treeOf(root: string, at = ''): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const entry of await readdir(join(root, at), { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const path = at === '' ? entry.name : `${at}/${entry.name}`;
    if (entry.isDirectory()) for (const [p, hash] of await treeOf(root, path)) out.set(p, hash);
    else out.set(path, sha256Of(await readFile(join(root, path))));
  }
  return out;
}

/** The paths two trees differ at: in one and not the other, or with other bytes. */
function differences(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>): string[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path) !== after.get(path)).sort();
}

/** Approves the draft or the exit waiting at `key` and drives on, over the components given. */
async function approveOver(rig: LineRig, components: () => Promise<BuiltGraph>, key: ApprovalKey, draft: string | null): Promise<RunOutcome> {
  const { approveStation, resumeRun } = await api();
  const built = await components();
  const approved = await approveStation({ runId: rig.runId, key, draft, approvedBy: 'conformance', vault: built.vault, workspaces: built.workspaces });
  if (!approved.ok) throw new Error(`R63: the approval at ${key} was refused as ${approved.reason}: ${approved.message}`);
  return resumeRun({ runId: rig.runId, components: await components() });
}

/** Drives a run that drafts its spec and its tests to the integrate approval, approving each draft by its hash. */
async function toIntegrate(rig: LineRig, components: () => Promise<BuiltGraph>, first: RunOutcome): Promise<void> {
  awaiting(first, 'spec:1', 'a drafted spec');
  const spec = lastAttempt(await rig.state(), 'spec');
  awaiting(await approveOver(rig, components, 'spec:1', spec.sha256), 'test-design:1', 'drafted tests');
  const tests = lastAttempt(await rig.state(), 'test-design');
  awaiting(await approveOver(rig, components, 'test-design:1', tests.sha256), 'integrate:1', 'the run after both drafts were approved');
}

export const RUN_WRITES_NOTHING_INTO_THE_CHECKOUT: LocalAssertion = runtime({
  id: 'I3.run-writes-nothing-into-the-checkout',
  title:
    'a run that drafts its spec and its tests writes nothing into the checkout it was admitted from and leaves nothing there: every approved file is held in the base of the run, where its lock verifies; an admitted artifact edited in the checkout afterwards is not read and is no tamper, and the same edit in the base is one',
  run: async () => {
    await withLine('r63-checkout-', async (rig) => {
      const { admitRun, runStanding } = await api();
      const r = await drafting(rig);
      // The request first: the rig commits the fixture to make one, and the checkout is compared from there.
      const request = await r.request({ artifacts: artifactsFor(true, true) });
      const before = await treeOf(rig.dirs.artifacts);
      const admission = await admitRun(request);
      if (!admission.ok) throw new Error(`R63: the drafting run was refused at admission as ${admission.reason}`);
      await toIntegrate(rig, r.components, await admission.admitted.drive());

      const changed = differences(before, await treeOf(rig.dirs.artifacts));
      if (changed.length > 0) throw new Error(`R63: the run wrote into the checkout it was admitted from: ${changed.join(', ')}`);

      const components = await r.components();
      const base = await baseOf(rig);
      const state = await rig.state();
      for (const station of ['spec', 'test-design'] as const) {
        const attempt = lastAttempt(state, station);
        if (attempt.draft === null) throw new Error(`R63 control: the ${station} draft was not recorded`);
        for (const file of (await readRecord<DraftRecord>(components.vault, attempt.draft)).files) {
          const held = await readFile(join(base, file.path)).then(sha256Of, () => 'missing');
          if (held !== file.sha256) throw new Error(`R63: the base of the run holds ${held} at ${file.path}, not the approved ${file.sha256}`);
        }
      }
      const intact = await components.vault.verifyLocks(rig.runId);
      if (!intact.ok) throw new Error(`R63: the locks of a run whose drafts are in its base do not verify: ${JSON.stringify(intact)}`);

      // The checkout is the person's again once the run is admitted: an edit there reaches nothing the run reads.
      if ((await components.vault.readLocks(rig.runId))?.entries.some((e) => e.path === GRAPH) !== true) throw new Error('R63 control: the admitted graph is not locked');
      const edited = `${await readFile(join(base, GRAPH), 'utf8')}\n`;
      await writeFile(join(rig.dirs.artifacts, GRAPH), edited);
      const afterEdit = await components.vault.verifyLocks(rig.runId);
      const standing = (await runStanding(components.vault, components.workspaces, rig.runId)).standing;
      if (!afterEdit.ok || standing.standing !== 'awaiting-approval') {
        throw new Error(`R63: an admitted artifact edited in the checkout after admission was read: locks ${JSON.stringify(afterEdit)}, standing ${standing.standing}`);
      }
      // The same edit where the run does read it is the tamper it always was.
      await writeFile(join(base, GRAPH), edited);
      const tampered = await components.vault.verifyLocks(rig.runId);
      const stopped = (await runStanding(components.vault, components.workspaces, rig.runId)).standing;
      if (tampered.ok || !tampered.tampered.some((t) => t.path === GRAPH)) throw new Error(`R63: a locked artifact changed in the base verified as ${JSON.stringify(tampered)}`);
      if (stopped.standing !== 'stopped' || stopped.refusal.reason !== 'lock-tamper') throw new Error(`R63: a run whose locked artifact changed in its base stands ${stopped.standing}`);
    });
  },
});

export const DRAFTED_TESTS_SHIP_WITH_THE_CHANGE: LocalAssertion = runtime({
  id: 'I3.drafted-tests-ship-with-the-change',
  title:
    'the pull request of a run that drafted its acceptance tests carries them beside the accepted change: a commit of the runtime\'s own on the base commit holding exactly the locked test files, byte for byte as the lock manifest records them, with the builder\'s change as the one commit over it; the description names that commit and each file with its locked hash; no other drafted file is pushed, and what merges holds both',
  run: async () => {
    await withLine('r63-ships-', async (rig) =>
      withFakeGitHub(rig.dirs.artifacts, { token: TOKEN }, async (github, baseCommit) => {
        const { admitRun, GitHubIntegrator } = await api();
        const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
        const sandbox = new StubSandboxProvider();
        const r = await drafting(rig, { sandbox });
        const integrator = new GitHubIntegrator({ repository: github.repository, baseBranch: github.baseBranch, token: TOKEN, apiBase: github.apiBase });
        const components = async (): Promise<BuiltGraph> => rig.components({ sandbox, drafting: r.drivers, integrator });
        const admission = await admitRun(await r.request({ artifacts: artifactsFor(true, true), baseCommit, components: await components() }));
        if (!admission.ok) throw new Error(`R63: the drafting run was refused at admission as ${admission.reason}`);
        await toIntegrate(rig, components, await admission.admitted.drive());

        const branch = `factory/${rig.runId}`;
        const [pull] = github.pulls();
        if (github.pulls().length !== 1 || pull?.headRef !== branch) throw new Error(`R63: the integrate approval was reached with pull requests ${JSON.stringify(github.pulls())}`);
        const head = github.head(branch);
        const [testsCommit, ...others] = github.parents(head);
        if (testsCommit === undefined || others.length > 0) throw new Error(`R63: the pushed head has parents ${github.parents(head).join(', ')}, not the one commit of tests`);
        if (github.parents(testsCommit).join() !== baseCommit) throw new Error('R63: the commit under the change is not built on the base commit, so the tests are not a commit of their own');

        const atBase = github.files(baseCommit);
        const atTests = github.files(testsCommit);
        const atHead = github.files(head);
        const added = (from: ReadonlyMap<string, unknown>, to: ReadonlyMap<string, unknown>): string[] => [...to.keys()].filter((p) => !from.has(p)).sort();
        if (added(atBase, atTests).join() !== TEST) throw new Error(`R63: the tests commit adds ${added(atBase, atTests).join(', ')}, not exactly the locked test`);
        if (added(atTests, atHead).join() !== 'hello.txt') throw new Error(`R63: the commit over the tests adds ${added(atTests, atHead).join(', ')}, not exactly the accepted change`);
        if ([...atHead.keys()].some((p) => p.startsWith('.drafts/'))) throw new Error('R63: a drafted file that is not a test was pushed');

        const vault = (await components()).vault;
        const locked = (await vault.readLocks(rig.runId))?.entries.find((e) => e.path === TEST);
        const pushed = atHead.get(TEST)?.bytes;
        if (locked?.lockedBy !== 'test-design') throw new Error(`R63 control: the drafted test is not locked at test-design: ${JSON.stringify(locked)}`);
        if (pushed === undefined || sha256Of(pushed) !== locked.sha256 || new TextDecoder().decode(pushed) !== HELLO_CHECK) {
          throw new Error('R63: the test in the pull request is not the bytes the run locked');
        }
        for (const named of [testsCommit, TEST, locked.sha256, 'test-design']) {
          if (!pull.body.includes(named)) throw new Error(`R63: the pull request's description does not name ${named}: ${pull.body}`);
        }

        const outcome = await approveOver(rig, components, 'integrate:1', null);
        if (!outcome.ok) throw new Error(`R63: the approved run did not pass: ${JSON.stringify(outcome)}`);
        const merged = github.pulls()[0]?.mergeCommit ?? null;
        if (merged === null) throw new Error('R63: the approved run passed without its pull request merged');
        const after = github.files(merged);
        if (added(atBase, after).join() !== `${TEST},hello.txt`) throw new Error(`R63: the merge added ${added(atBase, after).join(', ')}, not the change and the tests it was verified against`);
      }),
    );
  },
});

export const DRAFT_OVER_A_BASE_FILE_IS_REFUSED_BEFORE_ITS_LOCK: LocalAssertion = runtime({
  id: 'I3.draft-over-a-base-file-is-refused-before-its-lock',
  title:
    'an approved draft naming a path the base holds with other bytes when the lock begins is refused as a tamper before its lock is recorded, so no stop and resume can finish the write over it: the base keeps the bytes it held, no draft lock is committed for the station, and a resume refuses the base',
  run: async () => {
    await withLine('r63-collision-', async (rig) => {
      const { admitRun, approveStation, resumeRun } = await api();
      const r = await drafting(rig);
      const admission = await admitRun(await r.request());
      if (!admission.ok) throw new Error(`R63: the drafting run was refused at admission as ${admission.reason}`);
      awaiting(await admission.admitted.drive(), 'spec:1', 'a drafted spec');
      const spec = lastAttempt(await rig.state(), 'spec');
      const draft = spec.draft;
      if (draft === null) throw new Error('R63 control: the spec draft was not recorded');
      const real = await r.components();
      const approved = await approveStation({ runId: rig.runId, key: 'spec:1', draft: spec.sha256, approvedBy: 'conformance', vault: real.vault, workspaces: real.workspaces });
      if (!approved.ok) throw new Error(`R63 control: approving the spec draft was refused as ${approved.reason}`);

      // Admission refuses a commit that holds the run's draft directory, and a resume refuses a base that is not
      // the one recorded, so the only way a file is in the way is for it to appear once the lock has begun: here,
      // as the lock reads the approved draft back. Then the process stops at its first step after a draft lock is
      // committed, which is the point from which a resume would finish the write.
      const path = `.drafts/${rig.runId}/spec.md`;
      const inTheWay = '# A file that was there before the draft was written';
      const base = await baseOf(rig);
      const stopped = new Error('R63: the process stopped after the draft lock was committed');
      const placed = { done: false };
      const stopping: Vault = {
        ...around(real.vault, {}),
        read: async (ref) => {
          if (!placed.done && ref.hash === draft.hash) {
            placed.done = true;
            await mkdir(join(base, '.drafts', rig.runId), { recursive: true });
            await writeFile(join(base, ...path.split('/')), inTheWay);
          }
          return real.vault.read(ref);
        },
        readLocks: async (runId) => {
          if ((await real.vault.readRunState(runId)).drafts.spec?.locked != null) throw stopped;
          return real.vault.readLocks(runId);
        },
      };
      const first: unknown = await resumeRun({ runId: rig.runId, components: { ...real, vault: stopping } }).catch((error: unknown) => error);
      if (!placed.done) throw new Error('R63 control: the lock never read the approved draft, so nothing was put in its way');
      if (first === stopped) throw new Error('R63: the draft lock was committed before the collision was checked, so a stop there leaves a resume to overwrite the file');
      if (first instanceof Error) throw first;
      const refusal = refusalOf(first as RunOutcome, 'a draft over a file the base holds');
      if (refusal.transition.reason !== 'lock-tamper' || !refusal.transition.tampered.some((t) => t.path === path)) {
        throw new Error(`R63: a draft over a file the base holds was ${JSON.stringify(refusal.transition)}, not refused as a tamper naming it`);
      }
      if ((await rig.state()).drafts.spec?.locked != null) throw new Error('R63: a draft lock was committed for a draft that was refused');
      if ((await readFile(join(base, ...path.split('/')), 'utf8')) !== inTheWay) throw new Error('R63: the refused draft replaced the file the base held');

      // A resume does not go on: the base is no longer the one the run's records name, and it is refused as such.
      const resumed: unknown = await resumeRun({ runId: rig.runId, components: await r.components() }).catch((error: unknown) => error);
      if (!(resumed instanceof Error) || !resumed.message.includes('refusing to resume')) throw new Error(`R63: a resume after the refused draft was ${JSON.stringify(resumed)}, not a refusal of the base`);
      if ((await readFile(join(base, ...path.split('/')), 'utf8')) !== inTheWay) throw new Error('R63: a resume replaced the file the base held');
    });
  },
});

export const R63_I3: LocalAssertion[] = [RUN_WRITES_NOTHING_INTO_THE_CHECKOUT, DRAFTED_TESTS_SHIP_WITH_THE_CHANGE, DRAFT_OVER_A_BASE_FILE_IS_REFUSED_BEFORE_ITS_LOCK];
