/**
 * R60: what code can derive from a draft, code writes and checks.
 *
 * - The test drafter writes test files and what it judged of each; the
 *   runtime builds the acceptance manifest, and one the drafter wrote is
 *   not read (#195).
 * - The runtime reads the framework, the test command and the test
 *   directory from the base and writes them into a drafted spec's
 *   run-requirements part (#195).
 * - A test that did not load on the base has not failed there, whatever
 *   its check's exit code says (#210).
 *
 * Each assertion drives the real admission and line over the filesystem
 * Vault and the stub sandbox, with stub drivers in every seat, as R19's do.
 * The stub sandbox runs the rig's stand-in vitest on the host, which writes
 * vitest's own JSON report where the line names, so the outcomes asserted
 * here are read from a report file and not from a check's output.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BaseRunRecord, DraftRecord } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { REPRODUCES, STAND_IN_VITEST, SUITE_ARTIFACTS, withSuite } from './base-run.js';
import {
  admitAndDrive, approveAndResume, artifactsFor, awaiting, decisionsOf, drafting, draftingPolicy, HELLO_CHECK, helloSpec, lastAttempt, RIG_DRAFTED_CHECKS,
} from './drafting.js';
import { baseOf, readRecord, refusalOf, stubDriver, withLine, writeManifest, type LineRig } from './line.js';

const api = async () => import('@olympus-ai/api');

const CHECK = 'checks/hello.check.cjs';
const BEHAVIORAL = { path: CHECK, onBase: 'fails', command: ['node', CHECK] };

export const manifestAt = (runId: string): string => `.drafts/${runId}/acceptance.json`;
export const declarationsAt = (runId: string): string => `.drafts/${runId}/declarations.json`;
export const requirementsAt = (runId: string): string => `.drafts/${runId}/run-requirements.json`;

export function textOf(record: DraftRecord, path: string): string {
  const file = record.files.find((f) => f.path === path);
  if (file === undefined) throw new Error(`R60: the draft holds no ${path}: ${JSON.stringify(record.files.map((f) => f.path))}`);
  return Buffer.from(file.base64, 'base64').toString('utf8');
}

/** Drives a drafted spec to its gate, approves it, and drives on to wherever the test draft stops. */
export async function throughSpec(rig: LineRig, r: Awaited<ReturnType<typeof drafting>>): Promise<Awaited<ReturnType<typeof approveAndResume>>> {
  awaiting(await admitAndDrive(r, { artifacts: artifactsFor(true, true) }), 'spec:1', 'a drafted spec');
  const spec = lastAttempt(await rig.state(), 'spec');
  return approveAndResume(rig, r, 'spec:1', spec.sha256 ?? '');
}

export const DRAFTED_MANIFEST_IS_THE_RUNTIMES: LocalAssertion = runtime({
  id: 'I3.drafted-manifest-is-built-by-the-runtime',
  title:
    "a test drafter writes its test files and what it judged of each, and the runtime builds the acceptance manifest: each check's id, kind, required, timeout and tests are code's, the timeout policy's; a manifest the drafter wrote is discarded unread, so a drafter cannot write itself an optional or vacuous check; the built manifest is a file of the draft, under its hash, in the critic's tree, and locked; and a run that drafts its tests under a policy with no draftedChecks is refused at admission, naming the field (R60, #195)",
  run: async () => {
    await withLine('r60-manifest-', async (rig) => {
      // The drafter's own manifest: one optional check that passes on any tree, which would judge nothing.
      const own = { checks: [{ id: 'mine', kind: 'behavioral', onBase: 'passes', command: ['node', '-e', 'process.exit(0)'], required: false, timeoutMs: 1 }] };
      const r = await drafting(rig, {
        tests: (_, id) => ({ [CHECK]: HELLO_CHECK, [declarationsAt(id)]: JSON.stringify({ tests: [BEHAVIORAL] }), [manifestAt(id)]: JSON.stringify(own) }),
      });
      awaiting(await throughSpec(rig, r), 'test-design:1', 'drafted tests');
      const attempt = lastAttempt(await rig.state(), 'test-design');
      if (attempt.draft === null || attempt.sha256 === null || attempt.attempt !== 1) throw new Error(`R60: the test draft did not reach its gate on its first attempt: ${JSON.stringify(attempt)}`);
      const vault = (await r.components()).vault;
      const record = await readRecord<DraftRecord>(vault, attempt.draft);
      const manifest = manifestAt(rig.runId);
      const paths = record.files.map((f) => f.path);
      if (JSON.stringify(paths) !== JSON.stringify([manifest, CHECK])) throw new Error(`R60: the test draft recorded ${JSON.stringify(paths)}, not the built manifest and the test`);
      const built = JSON.parse(textOf(record, manifest)) as unknown;
      const expected = { checks: [{ id: 'drafted-hello', onBase: 'fails', required: true, timeoutMs: RIG_DRAFTED_CHECKS.timeoutMs, kind: 'behavioral', command: ['node', CHECK], failsWith: 40 }] };
      if (JSON.stringify(built) !== JSON.stringify(expected)) throw new Error(`R60: the recorded manifest is ${JSON.stringify(built)}, not the one the runtime builds from the declarations`);
      if (!record.discarded.includes(manifest)) throw new Error(`R60: the manifest the drafter wrote is not recorded as discarded: ${JSON.stringify(record.discarded)}`);
      if (record.discarded.includes(declarationsAt(rig.runId))) throw new Error('R60: the declarations the runtime read are recorded as discarded');
      // The draft's hash covers the built manifest, and the critic read those bytes.
      const { draftDigest } = await import('@olympus-ai/vault');
      if (draftDigest(record.files) !== attempt.sha256) throw new Error('R60: the draft\'s hash does not cover the files it records');
      const [critic] = r.drivers.testCritic.workspaces;
      if (critic?.[manifest] !== textOf(record, manifest)) throw new Error(`R60: the critic's tree does not hold the built manifest: ${JSON.stringify(critic?.[manifest])}`);
      // The base run ran the built check, not the drafter's.
      if (attempt.baseRun === null) throw new Error('R60: the test draft was not run on the base');
      const base = await readRecord<BaseRunRecord>(vault, attempt.baseRun);
      if (base.checks.some((c) => c.checkId === 'mine') || !base.checks.some((c) => c.checkId === 'drafted-hello')) throw new Error(`R60: the base run ran ${JSON.stringify(base.checks.map((c) => c.checkId))}`);
      // Approved, the lock holds the built manifest's bytes, and so does the artifact root.
      awaiting(await approveAndResume(rig, r, 'test-design:1', attempt.sha256), 'integrate:1', 'the run after its drafted tests were approved');
      const locked = (await vault.readLocks(rig.runId))?.entries.find((e) => e.path === manifest);
      if (locked?.sha256 !== record.files.find((f) => f.path === manifest)?.sha256 || locked?.lockedBy !== 'test-design') throw new Error(`R60: the built manifest is not locked at test-design against the draft's hash: ${JSON.stringify(locked)}`);
      if ((await readFile(join(await baseOf(rig), manifest), 'utf8')) !== textOf(record, manifest)) throw new Error('R60: the artifact root holds other bytes than the built manifest');
    });
    await withLine('r60-manifest-policy-', async (rig) => {
      const { admitRun } = await api();
      const r = await drafting(rig);
      const without = await draftingPolicy({}, {}, { draftedChecks: null });
      const refused = await admitRun(await r.request({ artifacts: artifactsFor(true, true), policy: without }));
      if (refused.ok || refused.reason !== 'invalid-request' || !JSON.stringify(refused).includes('policy.draftedChecks')) {
        throw new Error(`I5: a run drafting its tests under a policy with no draftedChecks was ${refused.ok ? 'admitted' : `refused as ${JSON.stringify(refused)}`}`);
      }
      if (Object.values(r.drivers).some((d) => d.requests.length > 0)) throw new Error('I5: a run refused for want of draftedChecks reached a drafting seat');
      // The field is what a drafted check is built with, so a run that drafts no test needs none.
      const supplied = await admitRun(await r.request({ artifacts: artifactsFor(true, false), policy: without }));
      if (!supplied.ok) throw new Error(`R60: a run that drafts only its spec was refused under a policy with no draftedChecks: ${JSON.stringify(supplied)}`);
    });
  },
});

/** The drafted test of a vitest repository: it loads on any tree, and its one case fails until `hello.txt` is written. */
export const DRAFTED_TEST = 'tests/hello.test.mjs';
export const LOADS = "import { existsSync } from 'node:fs';\ntest('hello.txt is written', () => { if (!existsSync(['hello', 'txt'].join('.'))) throw new Error('hello.txt is not written'); });\n";
/** The same test, reaching for a module no tree holds as it loads: it fails on the base and after any build alike (#210). */
const DOES_NOT_LOAD = `import './not-in-any-tree.mjs';\n${LOADS}`;

/**
 * The fixture as a vitest repository: the manifest, the rig's stand-in
 * runner as the base installed it, and, unless `tests` is false, one suite
 * under `tests/`, which is then the deepest directory holding every suite.
 */
export async function asVitestRepository(rig: LineRig, options: { tests?: boolean } = {}): Promise<void> {
  const root = rig.dirs.artifacts;
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'hello', private: true, devDependencies: { vitest: '4.1.11' } }));
  await mkdir(join(root, 'node_modules', 'vitest'), { recursive: true });
  await writeFile(join(root, 'node_modules', 'vitest', 'vitest.mjs'), STAND_IN_VITEST);
  const { hashedLockfile } = await import('@olympus-ai/adapters');
  await writeFile(join(root, 'package-lock.json'), hashedLockfile('hello', ['node_modules/vitest']));
  if (options.tests === false) return;
  await mkdir(join(root, 'tests'), { recursive: true });
  await writeFile(join(root, 'tests', 'existing.test.mjs'), "test('holds already', () => {});\n");
}

// vitest's own invocation, its configuration loaded in memory so a read-only tree can run it (R50).
const VITEST_COMMAND = ['node', 'node_modules/vitest/vitest.mjs', 'run', '--configLoader', 'runner'];
export const INTERFACE = 'the file hello.txt at the repository root';

export const STACK_FACTS_ARE_READ_FROM_THE_BASE: LocalAssertion = runtime({
  id: 'I3.run-requirements-stack-facts-are-read-from-the-base',
  title:
    "at a drafted spec the runtime reads the framework, the test command and the test directory from the base and writes them into the run-requirements part over whatever the drafter put there, so the test drafter's only view of the repository is code's wherever code can read it; the composed part is what the draft records, the lock covers, and the test drafter is handed; the spec drafter is told which fields it owes, and writes the test directory only where the base holds no suite, and all three where it declares no supported framework (R60, #195)",
  run: async () => {
    // A base with a framework and a suite: all three are the runtime's, and the drafter's wrong ones are written over.
    await withLine('r60-facts-', async (rig) => {
      await asVitestRepository(rig);
      const wrong = { testCommand: ['pnpm', 'jest'], framework: 'jest', testDirectory: 'src', publicInterface: INTERFACE };
      const r = await drafting(rig, {
        spec: (_, id) => helloSpec(id, { [requirementsAt(id)]: JSON.stringify(wrong) }),
        tests: (_, id) => ({ [DRAFTED_TEST]: LOADS, [declarationsAt(id)]: JSON.stringify({ tests: [{ path: DRAFTED_TEST, onBase: 'fails' }] }) }),
      });
      awaiting(await admitAndDrive(r, { artifacts: artifactsFor(true, true) }), 'spec:1', 'a drafted spec');
      const [asked] = r.drivers.specDrafter.requests;
      if (asked?.variableSuffix.includes('[run-requirements] the runtime writes testCommand, framework, testDirectory from the repository; in run-requirements.json write publicInterface alone') !== true) {
        throw new Error(`R60: the spec drafter was not told the runtime writes the stack facts: ${JSON.stringify(asked?.variableSuffix)}`);
      }
      const spec = lastAttempt(await rig.state(), 'spec');
      if (spec.draft === null || spec.sha256 === null || spec.attempt !== 1) throw new Error(`R60: the spec draft did not reach its gate on its first attempt: ${JSON.stringify(spec)}`);
      const vault = (await r.components()).vault;
      const record = await readRecord<DraftRecord>(vault, spec.draft);
      const path = requirementsAt(rig.runId);
      const composed = { testCommand: VITEST_COMMAND, framework: 'vitest@4', testDirectory: 'tests', publicInterface: INTERFACE };
      if (JSON.stringify(JSON.parse(textOf(record, path))) !== JSON.stringify(composed)) throw new Error(`R60: the recorded run-requirements part is ${textOf(record, path)}, not the base's facts with the drafter's interface`);
      // The critic read the composed part, the lock covers it, and the test drafter is handed it.
      const [critic] = r.drivers.specCritic.workspaces;
      if (critic?.[path] !== textOf(record, path)) throw new Error('R60: the spec critic\'s tree does not hold the composed part');
      awaiting(await approveAndResume(rig, r, 'spec:1', spec.sha256), 'test-design:1', 'drafted tests');
      const locked = (await vault.readLocks(rig.runId))?.entries.find((e) => e.path === path);
      if (locked?.sha256 !== record.files.find((f) => f.path === path)?.sha256) throw new Error(`R60: the lock does not cover the composed part: ${JSON.stringify(locked)}`);
      const [drafter] = r.drivers.testDrafter.requests;
      const [tree] = r.drivers.testDrafter.workspaces;
      if (drafter?.variableSuffix.includes('write each test file under tests/') !== true) throw new Error(`R60: the test drafter was not sent to the base's test directory: ${JSON.stringify(drafter?.variableSuffix)}`);
      if (tree?.[path] !== textOf(record, path)) throw new Error('R60: the test drafter was not handed the composed part');
      // The drafted test is an acceptance check the base's framework ran, and the runner's report said it loaded and failed.
      const tests = lastAttempt(await rig.state(), 'test-design');
      if (tests.baseRun === null || tests.attempt !== 1) throw new Error(`R60: the drafted test did not hold over the base: ${JSON.stringify(tests)}`);
      const base = await readRecord<BaseRunRecord>(vault, tests.baseRun);
      const ran = base.checks.find((c) => c.checkId === 'drafted-hello');
      if (JSON.stringify(ran?.tests) !== JSON.stringify([{ path: DRAFTED_TEST, outcome: 'assertion-failed' }])) throw new Error(`R60: the base record holds ${JSON.stringify(ran?.tests)} for the drafted test`);
    });
    // A framework and no suite: the directory is the drafter's, and a draft without one goes back for it.
    await withLine('r60-facts-no-suite-', async (rig) => {
      await asVitestRepository(rig, { tests: false });
      const r = await drafting(rig, {
        spec: (attempt, id) => helloSpec(id, { [requirementsAt(id)]: JSON.stringify(attempt === 1 ? { publicInterface: INTERFACE } : { publicInterface: INTERFACE, testDirectory: 'tests' }) }),
      });
      awaiting(await admitAndDrive(r, { artifacts: artifactsFor(true, true) }), 'spec:1', 'a drafted spec');
      const [asked] = r.drivers.specDrafter.requests;
      if (asked?.variableSuffix.includes('in run-requirements.json write publicInterface and testDirectory, which the repository gives the runtime nothing to derive') !== true) {
        throw new Error(`R60: the spec drafter was not told it owes the test directory: ${JSON.stringify(asked?.variableSuffix)}`);
      }
      const [first, second] = (await rig.state()).drafts.spec?.attempts ?? [];
      const back = first?.sentBack?.by === 'runtime' ? first.sentBack.problems : [];
      if (!back.some((p) => p.path.endsWith('#runRequirements.testDirectory'))) throw new Error(`R60: a part with no test directory, on a base that gives none, went back for ${JSON.stringify(first?.sentBack)}`);
      if (second?.draft == null) throw new Error('R60: the spec drafter was not asked again');
      const record = await readRecord<DraftRecord>((await r.components()).vault, second.draft);
      const part = JSON.parse(textOf(record, requirementsAt(rig.runId))) as Record<string, unknown>;
      if (part.framework !== 'vitest@4' || part.testDirectory !== 'tests') throw new Error(`R60: the part is ${JSON.stringify(part)}, not the base's framework with the drafter's directory`);
    });
    // No supported framework: all three are the drafter's, as they were.
    await withLine('r60-facts-none-', async (rig) => {
      const r = await drafting(rig);
      awaiting(await admitAndDrive(r, { artifacts: artifactsFor(true, true) }), 'spec:1', 'a drafted spec');
      const [asked] = r.drivers.specDrafter.requests;
      if (asked?.variableSuffix.includes('declares no test framework the runtime supports, so write testCommand, framework, testDirectory and publicInterface') !== true) {
        throw new Error(`R60: the spec drafter was not told it owes every field: ${JSON.stringify(asked?.variableSuffix)}`);
      }
      const spec = lastAttempt(await rig.state(), 'spec');
      if (spec.draft === null) throw new Error('R60: no spec draft');
      const record = await readRecord<DraftRecord>((await r.components()).vault, spec.draft);
      const part = JSON.parse(textOf(record, requirementsAt(rig.runId))) as Record<string, unknown>;
      if (part.framework !== 'node' || part.testDirectory !== 'checks') throw new Error(`R60: the part is ${JSON.stringify(part)}, not the drafter's own on a base with no framework`);
    });
  },
});

export const UNLOADED_TEST_IS_NOT_A_FAILURE: LocalAssertion = runtime({
  id: 'I5.test-that-did-not-load-is-not-a-failure-on-the-base',
  title:
    "an acceptance check declared 'fails' whose test did not load on the base, as when an import does not resolve, exits non-zero and is still refused: the runner's own report shows no case of it ran, so the cause is did-not-load, for a manifest a run was admitted with and for a drafted one alike; one declared 'passes' that exits 0 with no report the runtime could read is refused too; the drafted one is sent back before a critic or a person sees it, its cause in the decision record and in status, and the drafter's retry is told only that its draft did not hold over the repository (R60, #210)",
  run: async () => {
    // A manifest the run was admitted with: the exit code alone would read this as a reproduction.
    await withLine('r60-load-admitted-', async (rig) => {
      const { startRun } = await api();
      await withSuite(rig);
      const unloadable = 'unloadable.test.mjs';
      await writeFile(join(rig.dirs.artifacts, unloadable), DOES_NOT_LOAD);
      await writeManifest(rig.dirs, [{ ...REPRODUCES, tests: [unloadable] }]);
      const driver = await stubDriver();
      const components = await rig.components({ driver, reviewer: driver });
      const artifacts = { ...SUITE_ARTIFACTS, acceptanceTests: [...SUITE_ARTIFACTS.acceptanceTests, unloadable] };
      const refusal = refusalOf(await startRun(await rig.request(components, { artifacts })), 'R60 admitted');
      if (refusal.at !== 'test-design' || refusal.transition.reason !== 'base-mismatch') throw new Error(`R60: the run stopped at ${refusal.at} as '${refusal.transition.reason}', not at the test-design exit as base-mismatch`);
      const named = refusal.transition.mismatched.map((m) => `${m.checkId}:${String(m.declared)}:${String(m.exitCode)}:${m.cause}`);
      if (JSON.stringify(named) !== '["hello-written:fails:1:did-not-load"]') throw new Error(`R60: a test that did not load was refused as ${JSON.stringify(named)}`);
      if (!refusal.transition.message.includes('did not load')) throw new Error(`R60: the refusal does not say why: ${refusal.transition.message}`);
      if (driver.requests.length !== 0) throw new Error('R60: a driver was invoked before the base was judged');
      const ref = await components.vault.readBaseRun(rig.runId, null);
      const base = ref === null ? null : await readRecord<BaseRunRecord>(components.vault, ref);
      if (JSON.stringify(base?.checks[0]?.tests) !== JSON.stringify([{ path: unloadable, outcome: 'did-not-load' }])) throw new Error(`R60: the base record holds ${JSON.stringify(base?.checks[0]?.tests)}`);
    });
    // Declared to pass, a check is held to the same report: a guard that ends the runner's process with exit code 0
    // before any case ran wrote no report, and an exit code of 0 with no report shows no test passed (codex-4).
    await withLine('r60-load-guard-', async (rig) => {
      const { startRun } = await api();
      await withSuite(rig);
      const exits = 'exits.test.mjs';
      await writeFile(join(rig.dirs.artifacts, exits), "process.exit(0);\ntest('never reached', () => {});\n");
      await writeManifest(rig.dirs, [REPRODUCES, { ...REPRODUCES, id: 'guard', onBase: 'passes', tests: [exits] }]);
      const driver = await stubDriver();
      const components = await rig.components({ driver, reviewer: driver });
      const artifacts = { ...SUITE_ARTIFACTS, acceptanceTests: [...SUITE_ARTIFACTS.acceptanceTests, exits] };
      const refusal = refusalOf(await startRun(await rig.request(components, { artifacts })), 'R60 guard');
      if (refusal.at !== 'test-design' || refusal.transition.reason !== 'base-mismatch') throw new Error(`R60: the run stopped at ${refusal.at} as '${refusal.transition.reason}', not at the test-design exit as base-mismatch`);
      const named = refusal.transition.mismatched.map((m) => `${m.checkId}:${String(m.declared)}:${String(m.exitCode)}:${m.cause}`);
      if (JSON.stringify(named) !== '["guard:passes:0:suite-count"]') throw new Error(`R60: a guard that exited 0 with no report was refused as ${JSON.stringify(named)}`);
    });
    // A drafted one: attempt 1 does not load, attempt 2 does.
    await withLine('r60-load-drafted-', async (rig) => {
      const { runStanding } = await api();
      await asVitestRepository(rig);
      const facts = { testCommand: ['x'], framework: 'x', testDirectory: 'x', publicInterface: INTERFACE };
      const r = await drafting(rig, {
        spec: (_, id) => helloSpec(id, { [requirementsAt(id)]: JSON.stringify(facts) }),
        tests: (attempt, id) => ({ [DRAFTED_TEST]: attempt === 1 ? DOES_NOT_LOAD : LOADS, [declarationsAt(id)]: JSON.stringify({ tests: [{ path: DRAFTED_TEST, onBase: 'fails' }] }) }),
      });
      awaiting(await throughSpec(rig, r), 'test-design:1', 'drafted tests');
      const vault = (await r.components()).vault;
      const [first, second] = (await rig.state()).drafts['test-design']?.attempts ?? [];
      if (first?.sentBack?.by !== 'base-run' || first.baseRun === null) throw new Error(`R60: a drafted test that did not load was not sent back by its base run: ${JSON.stringify(first?.sentBack)}`);
      const base = await readRecord<BaseRunRecord>(vault, first.baseRun);
      const ran = base.checks.find((c) => c.checkId === 'drafted-hello');
      if (ran?.exitCode === 0 || JSON.stringify(ran?.tests) !== JSON.stringify([{ path: DRAFTED_TEST, outcome: 'did-not-load' }])) throw new Error(`R60: the base record of the first draft holds ${JSON.stringify(ran)}`);
      const decided = (await decisionsOf(vault, rig.runId)).map((d) => d.decision).find((d) => d.cause === 'draft-sent-back' && d.sentBack.by === 'base-run');
      const sent = decided?.cause === 'draft-sent-back' && decided.sentBack.by === 'base-run' ? decided.sentBack.checks : [];
      if (JSON.stringify(sent) !== JSON.stringify([{ checkId: 'drafted-hello', declared: 'fails', cause: 'did-not-load' }])) throw new Error(`R60: the decision record holds ${JSON.stringify(sent)} for the draft sent back`);
      // The retry learns one fact, as bare as for any other base refusal (A-R19-11).
      const [, retry] = r.drivers.testDrafter.requests;
      if (retry?.variableSuffix.includes('[base-refusal]') !== true) throw new Error(`R60: the retry was not told its draft did not hold: ${JSON.stringify(retry?.variableSuffix)}`);
      // Everything after the attempt's number is that one part, whole: no cause, no check, no path.
      const told = retry.variableSuffix.slice(retry.variableSuffix.indexOf('attempt 2'));
      if (told !== 'attempt 2\n[base-refusal]\n- the draft did not hold over the repository; nothing more about the repository is told') {
        throw new Error(`R60: the retry was told more than that its draft did not hold: ${JSON.stringify(told)}`);
      }
      if (r.drivers.testCritic.requests.length !== 1) throw new Error('R60: the critic read a draft the base run had already refused');
      if (second?.baseRun == null || second.failed?.includes('base-run-passed') === true) throw new Error(`R60: the draft that loads did not hold over the base: ${JSON.stringify(second)}`);
      const standing = (await runStanding(vault, rig.workspaces, rig.runId)).standing;
      if (standing.standing !== 'awaiting-approval' || standing.draft?.base.length !== 0) throw new Error(`R60: status shows ${JSON.stringify(standing)} for a draft that held over the base`);
    });
    // The last attempt goes to a person, who is shown the cause in status.
    await withLine('r60-load-status-', async (rig) => {
      const { runStanding } = await api();
      await asVitestRepository(rig);
      const r = await drafting(rig, {
        spec: (_, id) => helloSpec(id, { [requirementsAt(id)]: JSON.stringify({ publicInterface: INTERFACE }) }),
        tests: (_, id) => ({ [DRAFTED_TEST]: DOES_NOT_LOAD, [declarationsAt(id)]: JSON.stringify({ tests: [{ path: DRAFTED_TEST, onBase: 'fails' }] }) }),
      });
      awaiting(await throughSpec(rig, r), 'test-design:1', 'the last test draft');
      const standing = (await runStanding((await r.components()).vault, rig.workspaces, rig.runId)).standing;
      if (standing.standing !== 'awaiting-approval' || standing.draft === null) throw new Error(`R60: the run stands ${JSON.stringify(standing)}`);
      if (!standing.draft.failed.includes('base-run-passed')) throw new Error(`R60: status does not show the base run failed: ${JSON.stringify(standing.draft.failed)}`);
      if (JSON.stringify(standing.draft.base) !== JSON.stringify([{ checkId: 'drafted-hello', declared: 'fails', cause: 'did-not-load' }])) throw new Error(`R60: status shows ${JSON.stringify(standing.draft.base)} of the base run`);
    });
  },
});

export const R60_ASSERTIONS = {
  I3: [DRAFTED_MANIFEST_IS_THE_RUNTIMES, STACK_FACTS_ARE_READ_FROM_THE_BASE],
  I5: [UNLOADED_TEST_IS_NOT_A_FAILURE],
} as const;
