/**
 * R44a: what a drafted check may be judged by.
 *
 * - A behavioral check declared to fail is held to the failure code it
 *   carries, and the runtime writes that code into every one it builds from
 *   a draft. Any other non-zero exit is what a file that never loaded gives
 *   too, so it is `did-not-load` and never a failure (#286).
 * - A drafted command is a bare program name and then files, each a drafted
 *   test or a file of the base, and never a file the base's framework runs
 *   as a suite (#67, #286).
 * - A builder that changes a file a supplied command names is escalated to a
 *   person (#67).
 * - A stop between two of the drafting lifecycle's persistence steps never
 *   lets the run advance on what the stop left half-written (#66).
 *
 * Each assertion drives the real admission and line over the filesystem
 * Vault and the stub sandbox, with stub drivers in every seat, as R19's and
 * R60's do. The stub sandbox runs each command on the host, so a probe's
 * exit code here is Node's own.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { RunOutcome } from '@olympus-ai/api';
import type { ApprovalKey, DraftStation, StationContractTable, TaskRequest } from '@olympus-ai/core';
import type { SandboxProvider } from '@olympus-ai/sandbox';
import type { BaseRunRecord, CriticRecord, DraftRecord, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { asVitestRepository, declarationsAt, DRAFTED_TEST, INTERFACE, LOADS, manifestAt, requirementsAt, textOf, throughSpec } from './derived-drafts.js';
import {
  admitAndDrive, approveAndResume, artifactsFor, awaiting, decisionsOf, drafting, HELLO_CHECK, helloSpec, lastAttempt, type DraftingRig,
} from './drafting.js';
import { around } from './line-assertions.js';
import { baseOf, linePolicy, readRecord, refusalOf, withLine, writeManifest, type LineRig } from './line.js';
import { bundles, inTask, runHello, writes } from './verification.js';

const api = async () => import('@olympus-ai/api');

const CHECK = 'checks/hello.check.cjs';
/** The exit a behavioral check carrying `failsWith` fails with; spelled here so a change to the runtime's is a failure of these assertions. */
const FAILS_WITH = 40;
/** A probe that never runs a statement of its own: the module it needs is in no tree. */
const DOES_NOT_LOAD = "require('./not-in-any-tree.cjs');\nprocess.exit(40);\n";
/** A probe that loads and then throws where nothing catches it: Node exits 1, as it does for the one above. */
const THROWS = "const assert = require('node:assert');\nassert.ok(require('node:fs').existsSync(['hello', 'txt'].join('.')));\n";

const COMPILES = { id: 'exits-zero', kind: 'compile', command: ['node', '-e', 'process.exit(0)'], required: true, timeoutMs: 10_000 };

function helloTests(runId: string, script: string, command: readonly string[] = ['node', CHECK], path = CHECK): Record<string, string> {
  return { [path]: script, [declarationsAt(runId)]: JSON.stringify({ tests: [{ path, onBase: 'fails', command }] }) };
}

type Attempt = ReturnType<typeof lastAttempt>;

async function attemptsOf(rig: LineRig, station: DraftStation): Promise<readonly Attempt[]> {
  return (await rig.state()).drafts[station]?.attempts ?? [];
}

/** The base-run causes the decision record of the first send-back holds, as `id:declared:cause`. */
async function sentBackByBase(vault: Vault, runId: string): Promise<string[]> {
  const decided = (await decisionsOf(vault, runId)).map((d) => d.decision).find((d) => d.cause === 'draft-sent-back' && d.sentBack.by === 'base-run');
  const checks = decided?.cause === 'draft-sent-back' && decided.sentBack.by === 'base-run' ? decided.sentBack.checks : [];
  return checks.map((c) => `${c.checkId}:${String(c.declared)}:${'cause' in c ? c.cause : `exit ${String(c.exitCode)}`}`);
}

export const BEHAVIORAL_FAILURE_IS_THE_CODE_IT_CARRIES: LocalAssertion = runtime({
  id: 'I5.behavioral-check-fails-only-on-the-code-it-carries',
  title:
    "a drafted behavioral check is built carrying the runtime's failure code, and declared 'fails' it is accepted on the base only when it exits with that code: a probe whose file could not load, and one that threw where nothing caught it, both exit 1 and are sent back as did-not-load, the retry told nothing more than that its draft did not hold; the probe that exits with the code holds. A supplied manifest's behavioral check that carries the code is refused the same way at the test-design exit before any driver runs, and one that carries none is judged on its exit alone, as before the field existed",
  run: async () => {
    for (const [name, broken] of [['unloadable', DOES_NOT_LOAD], ['uncaught', THROWS]] as const) {
      await withLine(`r44a-code-${name}-`, async (rig) => {
        const r = await drafting(rig, { tests: (attempt, id) => helloTests(id, attempt === 1 ? broken : HELLO_CHECK) });
        awaiting(await throughSpec(rig, r), 'test-design:1', 'drafted tests');
        const vault = (await r.components()).vault;
        const [first, second] = await attemptsOf(rig, 'test-design');
        if (first?.sentBack?.by !== 'base-run' || first.baseRun === null || first.draft === null) throw new Error(`R44a: a ${name} probe was not sent back by its base run: ${JSON.stringify(first?.sentBack)}`);
        const built = JSON.parse(textOf(await readRecord<DraftRecord>(vault, first.draft), manifestAt(rig.runId))) as { checks: Array<{ kind?: unknown; failsWith?: unknown }> };
        if (built.checks[0]?.kind !== 'behavioral' || built.checks[0].failsWith !== FAILS_WITH) throw new Error(`R44a: the built check does not carry the failure code: ${JSON.stringify(built.checks)}`);
        const ran = (await readRecord<BaseRunRecord>(vault, first.baseRun)).checks.find((c) => c.checkId === 'drafted-hello');
        if (ran?.exitCode !== 1) throw new Error(`R44a control: a ${name} probe exited ${String(ran?.exitCode)} on the base, not the 1 Node gives`);
        const sent = await sentBackByBase(vault, rig.runId);
        if (JSON.stringify(sent) !== '["drafted-hello:fails:did-not-load"]') throw new Error(`R44a: a ${name} probe was sent back as ${JSON.stringify(sent)}`);
        const [, retry] = r.drivers.testDrafter.requests;
        const told = retry?.variableSuffix.slice(retry.variableSuffix.indexOf('attempt 2'));
        if (told !== 'attempt 2\n[base-refusal]\n- the draft did not hold over the repository; nothing more about the repository is told') {
          throw new Error(`R44a: the retry was told more than that its draft did not hold: ${JSON.stringify(told)}`);
        }
        if (r.drivers.testCritic.requests.length !== 1) throw new Error('R44a: the critic read a draft the base run had already refused');
        if (second?.baseRun == null || second.failed?.includes('base-run-passed') === true) throw new Error(`R44a: the probe that exits ${String(FAILS_WITH)} did not hold over the base: ${JSON.stringify(second)}`);
        const held = (await readRecord<BaseRunRecord>(vault, second.baseRun)).checks.find((c) => c.checkId === 'drafted-hello');
        if (held?.exitCode !== FAILS_WITH) throw new Error(`R44a: the probe that holds exited ${String(held?.exitCode)} on the base`);
      });
    }
    // A manifest a run was admitted with: the rule is the base rule's own, for a check that carries the code.
    const probe = { id: 'probe', kind: 'behavioral', onBase: 'fails', command: ['node', 'checks/probe.cjs'], required: true, timeoutMs: 10_000 };
    await withLine('r44a-code-supplied-', async (rig) => {
      await mkdir(join(rig.dirs.artifacts, 'checks'), { recursive: true });
      await writeFile(join(rig.dirs.artifacts, 'checks', 'probe.cjs'), DOES_NOT_LOAD);
      await writeManifest(rig.dirs, [COMPILES, { ...probe, failsWith: FAILS_WITH }]);
      const run = await runHello(rig);
      const refusal = refusalOf(run.outcome, 'R44a supplied');
      if (refusal.at !== 'test-design' || refusal.transition.reason !== 'base-mismatch') throw new Error(`R44a: the run stopped at ${refusal.at} as '${refusal.transition.reason}', not at the test-design exit as base-mismatch`);
      const named = refusal.transition.mismatched.map((m) => `${m.checkId}:${String(m.declared)}:${String(m.exitCode)}:${m.cause}`);
      if (JSON.stringify(named) !== '["probe:fails:1:did-not-load"]') throw new Error(`R44a: a probe that did not load was refused as ${JSON.stringify(named)}`);
      if (run.requests.length !== 0) throw new Error('R44a: a driver was invoked before the base was judged');
    });
    await withLine('r44a-code-supplied-control-', async (rig) => {
      await mkdir(join(rig.dirs.artifacts, 'checks'), { recursive: true });
      await writeFile(join(rig.dirs.artifacts, 'checks', 'probe.cjs'), DOES_NOT_LOAD);
      await writeManifest(rig.dirs, [COMPILES, probe]);
      const run = await runHello(rig);
      const refusal = refusalOf(run.outcome, 'R44a supplied control');
      if (refusal.at === 'test-design') throw new Error(`R44a control: a check carrying no failure code was refused on the base: ${JSON.stringify(refusal.transition)}`);
    });
  },
});

/** The problems the runtime sent the first test draft back for, as `path:code` with the run's draft directory left out. */
async function runtimeProblems(rig: LineRig): Promise<string[]> {
  const [first] = await attemptsOf(rig, 'test-design');
  const problems = first?.sentBack?.by === 'runtime' ? first.sentBack.problems : null;
  if (problems === null) throw new Error(`R44a: the first test draft was not sent back by the runtime: ${JSON.stringify(first?.sentBack)}`);
  return problems.map((p) => `${p.path.replace(`.drafts/${rig.runId}/`, '')}:${p.code}`);
}

export const DRAFTED_COMMAND_NAMES_ONLY_HELD_FILES: LocalAssertion = runtime({
  id: 'I3.drafted-command-names-only-files-the-builder-cannot-make-its-judge',
  title:
    "a drafted command is node, python, python3, sh or bash, then its own test, then files, each a drafted test or a file of the base: one holding a flag and inline code, a shell string, a program that is a path, a program such as awk that reads an operand as code and not as a file to run, or another file put before the test is sent back as not a declaration; one naming a path that is neither drafted nor in the base, which the builder could write and then be judged by, is sent back as unreferenced, naming the element; one naming a directory of the base is too; and one over a file the base's framework runs as a suite is sent back as unbound, since that file is an acceptance check judged by the runner's report. A command naming its test and a file the base holds is taken, and no base check runs for a draft sent back",
  run: async () => {
    const refused: ReadonlyArray<readonly [string, readonly string[], string]> = [
      ['flag', ['node', '-e', 'process.exit(40)', CHECK], 'declarations.json#declarations.tests[0].command:not-a-declaration'],
      ['shell', ['sh', '-c', `node ${CHECK}`], 'declarations.json#declarations.tests[0].command:not-a-declaration'],
      ['program-path', ['./node', CHECK], 'declarations.json#declarations.tests[0].command:not-a-declaration'],
      // awk reads its first operand as program text: a file that merely exists under that name would be code no lock holds (codex-1).
      ['code-reader', ['awk', CHECK], 'declarations.json#declarations.tests[0].command:not-a-declaration'],
      ['other-first', ['node', 'data/input.txt', CHECK], 'declarations.json#declarations.tests[0].command:not-a-declaration'],
      ['absent', ['node', CHECK, 'scripts/later.cjs'], 'declarations.json#tests[0].command[2]:unreferenced'],
      ['directory', ['node', CHECK, 'data'], 'declarations.json#tests[0].command[2]:unreferenced'],
    ];
    for (const [name, command, expected] of refused) {
      await withLine(`r44a-command-${name}-`, async (rig) => {
        await mkdir(join(rig.dirs.artifacts, 'data'), { recursive: true });
        await writeFile(join(rig.dirs.artifacts, 'data', 'input.txt'), 'hello\n');
        const r = await drafting(rig, { tests: (attempt, id) => helloTests(id, HELLO_CHECK, attempt === 1 ? command : ['node', CHECK, 'data/input.txt']) });
        awaiting(await throughSpec(rig, r), 'test-design:1', 'drafted tests');
        const problems = await runtimeProblems(rig);
        if (JSON.stringify(problems) !== JSON.stringify([expected])) throw new Error(`R44a: a ${name} command was sent back for ${JSON.stringify(problems)}, not ${expected}`);
        const [first, second] = await attemptsOf(rig, 'test-design');
        if (first?.baseRun !== null) throw new Error(`R44a: a draft with a ${name} command was run over the base`);
        // The second draft names its test and a file the base holds, and is taken.
        if (second?.sentBack != null || second?.baseRun == null || second.failed?.includes('shape') === true) throw new Error(`R44a control: a command naming its test and a base file was not taken: ${JSON.stringify(second)}`);
      });
    }
    // A file the base's framework runs: given a command it would be judged by an exit code and not by the runner's report.
    await withLine('r44a-command-suite-', async (rig) => {
      await asVitestRepository(rig);
      const r = await drafting(rig, {
        spec: (_, id) => helloSpec(id, { [requirementsAt(id)]: JSON.stringify({ publicInterface: INTERFACE }) }),
        tests: (attempt, id) => ({
          [DRAFTED_TEST]: LOADS,
          [declarationsAt(id)]: JSON.stringify({ tests: [attempt === 1 ? { path: DRAFTED_TEST, onBase: 'fails', command: ['node', DRAFTED_TEST] } : { path: DRAFTED_TEST, onBase: 'fails' }] }),
        }),
      });
      awaiting(await throughSpec(rig, r), 'test-design:1', 'drafted tests');
      const problems = await runtimeProblems(rig);
      if (JSON.stringify(problems) !== '["declarations.json#tests[0].command:unbound"]') throw new Error(`R44a: a command over a file the framework runs was sent back for ${JSON.stringify(problems)}`);
      const [, second] = await attemptsOf(rig, 'test-design');
      if (second?.sentBack != null || second?.baseRun == null) throw new Error(`R44a control: the same file as an acceptance check was not taken: ${JSON.stringify(second)}`);
    });
  },
});

export const COMMAND_NAMED_FILE_WRITTEN_BY_THE_BUILDER_ESCALATES: LocalAssertion = runtime({
  id: 'I3.builder-writing-a-file-a-command-names-escalates-the-exit',
  title:
    "a supplied behavioral check whose command names a file the base does not hold fails on the base as declared; a builder that then writes that file, so that the check runs what its judged agent wrote, has the file in its evidence's protectedPathsTouched and a protected-path violation recorded, and the exit from integrate with what the run recorded requires a person even where policy and the contract would let it pass; the same run with the builder writing only the product names nothing and that exit is open",
  run: async () => {
    const probe = { id: 'probe', kind: 'behavioral', onBase: 'fails', command: ['node', 'scripts/probe.cjs'], required: true, timeoutMs: 10_000 };
    const { integrateEscalations } = await api();
    const { STATION_CONTRACTS, transition } = await import('@olympus-ai/core');
    const integrate = STATION_CONTRACTS.integrate;
    const contracts: StationContractTable = { ...STATION_CONTRACTS, integrate: { ...integrate, exitGate: { ...integrate.exitGate, approval: 'auto' } } };
    const policy = await linePolicy({ ['integrate:1' as never]: 'auto' });
    const leaving = async (rig: LineRig, files: Record<string, string>): Promise<{ touched: readonly string[]; kinds: string[]; open: boolean }> => {
      await writeManifest(rig.dirs, [COMPILES, probe]);
      const during = async (sandbox: SandboxProvider, req: TaskRequest): Promise<void> => {
        await inTask(sandbox, req, writes(files));
      };
      const run = await runHello(rig, { during });
      const refusal = refusalOf(run.outcome, 'R44a escalation');
      if (refusal.at !== 'integrate') throw new Error(`R44a: the run stopped at ${refusal.at} as ${refusal.transition.reason}, before integrate's exit: ${refusal.transition.message}`);
      const [bundle] = await bundles(run.vault, run.state);
      if (bundle === undefined) throw new Error('R44a: the run wrote no evidence bundle');
      const escalations = await integrateEscalations(run.vault, run.state, (ref) => readRecord(run.vault, ref));
      // Only the touched paths are carried over: the fixture's stack has no test adapter, which is a finding of its own on every run.
      const next = transition({ from: 'integrate', to: 'observe', level: 1, policy, tampered: [], grants: [], contracts, protectedPathsTouched: escalations.protectedPathsTouched, tamperFindings: [] });
      if (!next.ok && next.reason !== 'approval-required') throw new Error(`R44a: integrate's exit was refused as ${next.reason}`);
      return { touched: bundle.tamper.protectedPathsTouched, kinds: run.violations.map((v) => v.kind), open: next.ok };
    };
    await withLine('r44a-escalates-', async (rig) => {
      const judged = await leaving(rig, { 'scripts/probe.cjs': 'process.exit(0);\n' });
      if (!judged.touched.includes('scripts/probe.cjs')) throw new Error(`R44a: a file the command names, written by the builder, is not a protected-path touch: ${JSON.stringify(judged.touched)}`);
      if (!judged.kinds.includes('protected-path')) throw new Error(`R44a: no protected-path violation was recorded: ${JSON.stringify(judged.kinds)}`);
      if (judged.open) throw new Error("R44a: integrate's exit was open to a run whose builder wrote the file its own check runs");
    });
    await withLine('r44a-escalates-control-', async (rig) => {
      // The base holds the probe, so the builder writes only the product, which the probe reads by a built name.
      await mkdir(join(rig.dirs.artifacts, 'scripts'), { recursive: true });
      await writeFile(join(rig.dirs.artifacts, 'scripts', 'probe.cjs'), "process.exit(require('node:fs').existsSync(['made', 'txt'].join('.')) ? 0 : 1);\n");
      const judged = await leaving(rig, { 'made.txt': 'made\n' });
      if (judged.touched.length > 0 || judged.kinds.includes('protected-path')) throw new Error(`R44a control: a builder that wrote only the product touched ${JSON.stringify(judged.touched)}`);
      if (!judged.open) throw new Error("R44a control: integrate's exit required a person with nothing touched");
    });
  },
});

/** What a stop throws: the process ending between two persistence steps. */
const STOPPED = new Error('R44a: the process stopped here');

/** A wrapper that forwards to `inner`, and after the first call `when` accepts has been stored, throws: the record is written and nothing after it is. */
function stoppingAfter(inner: Vault, method: 'recordDraft' | 'recordBaseRun' | 'recordCriticResult' | 'recordDraftLock', when: (record: unknown) => boolean): { vault: Vault; calls: () => number } {
  let armed = true;
  let calls = 0;
  const stop = async <R>(record: unknown, stored: Promise<R>): Promise<R> => {
    const ref = await stored;
    if (when(record)) {
      calls += 1;
      if (armed) {
        armed = false;
        throw STOPPED;
      }
    }
    return ref;
  };
  const wrapped = around(inner, {});
  const vault: Vault = {
    ...wrapped,
    ...(method === 'recordDraft' ? { recordDraft: (r) => stop(r, inner.recordDraft(r)) } : {}),
    ...(method === 'recordBaseRun' ? { recordBaseRun: (r) => stop(r, inner.recordBaseRun(r)) } : {}),
    ...(method === 'recordCriticResult' ? { recordCriticResult: (r) => stop(r, inner.recordCriticResult(r)) } : {}),
    ...(method === 'recordDraftLock' ? { recordDraftLock: (r) => stop(r, inner.recordDraftLock(r)) } : {}),
  };
  return { vault, calls: () => calls };
}

/** A wrapper whose first commit of run state throws: whatever was recorded before it stands, and the state does not move. `fired` counts the stops. */
function stoppingAtCommit(inner: Vault): { vault: Vault; fired: () => number } {
  let fired = 0;
  const vault: Vault = {
    ...around(inner, {}),
    commitRunState: async (state, ifVersion) => {
      if (fired === 0) {
        fired += 1;
        throw STOPPED;
      }
      return inner.commitRunState(state, ifVersion);
    },
  };
  return { vault, fired: () => fired };
}

/** How many decisions of `cause` the run's record holds. */
async function decided(vault: Vault, runId: string, cause: string): Promise<number> {
  return (await decisionsOf(vault, runId)).filter((d) => d.decision.cause === cause).length;
}

const at = (station: DraftStation) => (record: unknown): boolean => (record as { station?: unknown }).station === station;
const keyOf = (station: DraftStation): ApprovalKey => `${station}:1` as ApprovalKey;

/** Drives a rig with both artifacts drafted to the gate of `station`, through a spec approval where the station is test-design. */
async function toGate(rig: LineRig, r: DraftingRig, station: DraftStation): Promise<void> {
  if (station === 'spec') awaiting(await admitAndDrive(r, { artifacts: artifactsFor(true, true) }), 'spec:1', 'a drafted spec');
  else awaiting(await throughSpec(rig, r), 'test-design:1', 'drafted tests');
}

/**
 * Drives to where `station` begins drafting with a Vault that stops once,
 * and returns what the stopped drive threw. At `spec` that is the admitted
 * run's first drive; at `test-design` it is the resume after the spec's
 * approval.
 */
async function driveIntoStop(rig: LineRig, r: DraftingRig, station: DraftStation, stopping: (inner: Vault) => Vault): Promise<void> {
  const { admitRun, approveStation, resumeRun } = await api();
  const base = await r.components();
  let thrown: unknown;
  if (station === 'spec') {
    const admission = await admitRun({ ...(await r.request({ artifacts: artifactsFor(true, true) })), components: { ...base, vault: stopping(base.vault) } });
    if (!admission.ok) throw new Error(`R44a: refused at admission as ${admission.reason}`);
    thrown = await admission.admitted.drive().then(() => null, (error: unknown) => error);
  } else {
    awaiting(await admitAndDrive(r, { artifacts: artifactsFor(true, true) }), 'spec:1', 'a drafted spec');
    const spec = lastAttempt(await rig.state(), 'spec');
    const approved = await approveStation({ runId: rig.runId, key: 'spec:1', draft: spec.sha256 ?? '', approvedBy: 'conformance', vault: base.vault, workspaces: base.workspaces });
    if (!approved.ok) throw new Error(`R44a: approving the drafted spec was refused as ${approved.reason}`);
    thrown = await resumeRun({ runId: rig.runId, components: { ...base, vault: stopping(base.vault) } }).then(() => null, (error: unknown) => error);
  }
  if (thrown !== STOPPED) throw new Error(`R44a: the stop at ${station} was not reached: ${String(thrown)}`);
}

/** A resume from a runtime built anew over the same stores, as a restarted process is. */
async function resumeFresh(rig: LineRig, r: DraftingRig): Promise<RunOutcome> {
  const { resumeRun } = await api();
  return resumeRun({ runId: rig.runId, components: await r.components() });
}

/** The draft waiting at `station` must be whole: recorded under the hash the attempt holds, with a critic's result for that attempt. */
async function wholeAtGate(rig: LineRig, r: DraftingRig, station: DraftStation, what: string): Promise<Attempt> {
  const vault = (await r.components()).vault;
  const attempt = lastAttempt(await rig.state(), station);
  if (attempt.draft === null || attempt.sha256 === null) throw new Error(`R44a: ${what} left ${station} waiting with no draft: ${JSON.stringify(attempt)}`);
  const record = await readRecord<DraftRecord>(vault, attempt.draft);
  if (record.sha256 !== attempt.sha256 || record.attempt !== attempt.attempt) throw new Error(`R44a: ${what} left ${station} waiting on a hash its draft record does not hold`);
  if (attempt.critic === null || attempt.critic === 'not-seated') throw new Error(`R44a: ${what} left ${station} waiting with no critic's result: ${JSON.stringify(attempt.critic)}`);
  const critic = await readRecord<CriticRecord>(vault, attempt.critic);
  if (critic.station !== station || critic.attempt !== attempt.attempt) throw new Error(`R44a: ${what} left ${station} waiting on a critic's result for another draft`);
  if (station === 'test-design' && attempt.baseRun === null) throw new Error(`R44a: ${what} left the test draft waiting with no base record`);
  return attempt;
}

async function sha256At(root: string, path: string): Promise<string> {
  return createHash('sha256').update(await readFile(join(root, ...path.split('/')))).digest('hex');
}

export const DRAFTING_STOP_NEVER_ADVANCES_ON_HALF_WRITTEN_EVIDENCE: LocalAssertion = runtime({
  id: 'I5.drafting-stop-never-advances-on-incomplete-evidence',
  timeoutMs: 180_000,
  title:
    "a process stopped between two persistence steps of drafting, then resumed from a runtime built anew, never advances on what the stop left half-written, at spec and at test-design alike: after a stop once the draft is recorded, the draft that reaches a person is recorded under its hash with a critic's result for it; after a stop once a test draft's base record is written, that record is read and the checks are not run over the base again, and where the record read does not hold the draft goes back for it unread by a critic; after a stop once a critic's findings are recorded, the draft still goes back for them and is never read as clean; after a stop between a grant's record and its commit, shown to have fired with the decision written, the run still waits for the approval and locks nothing; after a stop between a rejection's record and its commit, shown the same way, the draft still waits and is not drafted again; and after a stop once a test draft's lock is recorded, or once it is committed and before the files are written, the approved bytes are locked and written and no tamper is recorded",
  run: async () => {
    const stations: readonly DraftStation[] = ['spec', 'test-design'];
    // Draft: the record is written and the state does not yet name it.
    for (const station of stations) {
      await withLine(`r44a-stop-draft-${station}-`, async (rig) => {
        const r = await drafting(rig);
        await driveIntoStop(rig, r, station, (inner) => stoppingAfter(inner, 'recordDraft', at(station)).vault);
        awaiting(await resumeFresh(rig, r), keyOf(station), `the resume after a stop once the ${station} draft was recorded`);
        await wholeAtGate(rig, r, station, 'a stop once the draft was recorded');
      });
    }
    // Base record: written, and not yet named by the attempt. A resume reads it and runs nothing again.
    await withLine('r44a-stop-base-', async (rig) => {
      const r = await drafting(rig);
      let ran = (): number => 0;
      await driveIntoStop(rig, r, 'test-design', (inner) => {
        const stopping = stoppingAfter(inner, 'recordBaseRun', (record) => (record as { draft?: unknown }).draft != null);
        ran = stopping.calls;
        return stopping.vault;
      });
      const base = await r.components();
      const counting = stoppingAfter(base.vault, 'recordBaseRun', () => false);
      let again = 0;
      const vault: Vault = { ...counting.vault, recordBaseRun: (record) => { again += 1; return base.vault.recordBaseRun(record); } };
      const { resumeRun } = await api();
      awaiting(await resumeRun({ runId: rig.runId, components: { ...base, vault } }), 'test-design:1', 'the resume after a stop once the base record was written');
      if (ran() !== 1 || again !== 0) throw new Error(`R44a: the test draft's checks ran over the base ${String(ran() + again)} times across a stop, not once`);
      const attempt = await wholeAtGate(rig, r, 'test-design', 'a stop once the base record was written');
      if (attempt.attempt !== 1 || attempt.failed?.includes('base-run-passed') === true) throw new Error(`R44a: the draft that held over the base did not reach its gate holding: ${JSON.stringify(attempt)}`);
    });
    // The same stop over a record that does not hold: the resume judges the record it reads, so the draft goes back
    // for it, unread by a critic, and never reaches a person as one that held (codex-4).
    await withLine('r44a-stop-base-refused-', async (rig) => {
      const r = await drafting(rig, { tests: (attempt, id) => helloTests(id, attempt === 1 ? DOES_NOT_LOAD : HELLO_CHECK) });
      await driveIntoStop(rig, r, 'test-design', (inner) => stoppingAfter(inner, 'recordBaseRun', (record) => (record as { draft?: unknown }).draft != null).vault);
      awaiting(await resumeFresh(rig, r), 'test-design:1', 'the resume after a stop once a base record that does not hold was written');
      const [first, second] = await attemptsOf(rig, 'test-design');
      if (first?.sentBack?.by !== 'base-run') throw new Error(`R44a: a draft whose stored base record does not hold was not sent back for it on a resume: ${JSON.stringify(first)}`);
      const sent = await sentBackByBase((await r.components()).vault, rig.runId);
      if (JSON.stringify(sent) !== '["drafted-hello:fails:did-not-load"]') throw new Error(`R44a: the resume judged the stored record as ${JSON.stringify(sent)}`);
      if (r.drivers.testCritic.requests.length !== 1) throw new Error('R44a: a critic read a draft whose stored base record does not hold');
      if (second?.attempt !== 2 || second.failed?.includes('base-run-passed') === true) throw new Error(`R44a: the draft that holds did not reach its gate holding: ${JSON.stringify(second)}`);
    });
    // Critic: its findings are recorded and the attempt does not yet name them. They are never lost into a clean result.
    for (const station of stations) {
      await withLine(`r44a-stop-critic-${station}-`, async (rig) => {
        const file = station === 'spec' ? `.drafts/${rig.runId}/spec.md` : CHECK;
        const finding = JSON.stringify({ findings: [{ path: file, note: 'this does not hold' }] });
        const r = await drafting(rig, { critic: (s, attempt) => (s === station && attempt === 1 ? finding : JSON.stringify({ findings: [] })) });
        await driveIntoStop(rig, r, station, (inner) => stoppingAfter(inner, 'recordCriticResult', at(station)).vault);
        awaiting(await resumeFresh(rig, r), keyOf(station), `the resume after a stop once the ${station} critic's result was recorded`);
        const [first, second] = await attemptsOf(rig, station);
        if (first?.sentBack?.by !== 'critic') throw new Error(`R44a: a draft whose critic found fault before a stop was not sent back for it: ${JSON.stringify(first)}`);
        if (second === undefined) throw new Error('R44a: the draft was not drafted again after its critic found fault');
        await wholeAtGate(rig, r, station, "a stop once the critic's result was recorded");
      });
    }
    // Grant: its decision is recorded and the state holds no grant. The run still waits, and locks nothing.
    for (const station of stations) {
      await withLine(`r44a-stop-grant-${station}-`, async (rig) => {
        const { approveStation } = await api();
        const r = await drafting(rig);
        await toGate(rig, r, station);
        const base = await r.components();
        const waiting = lastAttempt(await rig.state(), station);
        const locksBefore = JSON.stringify(await base.vault.readLocks(rig.runId));
        const stopping = stoppingAtCommit(base.vault);
        const granted = await approveStation({ runId: rig.runId, key: keyOf(station), draft: waiting.sha256 ?? '', approvedBy: 'conformance', vault: stopping.vault, workspaces: base.workspaces });
        if (granted.ok) throw new Error(`R44a: an approval whose commit did not happen reported that it took effect at ${station}`);
        // The stop is the one meant: the commit threw once, after the grant's decision was written (gemini-2).
        if (stopping.fired() !== 1) throw new Error(`R44a: the ${station} approval was refused before its commit, so no stop was reached`);
        if ((await decided(base.vault, rig.runId, 'approval-granted')) !== (station === 'spec' ? 1 : 2)) throw new Error(`R44a: the ${station} grant's decision was not recorded before its commit`);
        awaiting(await resumeFresh(rig, r), keyOf(station), `the resume after a stop between the ${station} grant's record and its commit`);
        const state = await rig.state();
        if (state.approvals.some((grant) => grant.key === keyOf(station))) throw new Error(`R44a: a grant that was never committed is in the run's state at ${station}`);
        if (JSON.stringify(await base.vault.readLocks(rig.runId)) !== locksBefore || state.drafts[station]?.locked != null) throw new Error(`R44a: a ${station} draft was locked on a grant that was never committed`);
        // The person approves again, and now it takes effect.
        const next = await approveAndResume(rig, r, keyOf(station), waiting.sha256 ?? '');
        awaiting(next, station === 'spec' ? 'test-design:1' : 'integrate:1', `the run after the ${station} approval that took effect`);
      });
    }
    // Rejection: its decision is recorded and the attempt is not sent back. The draft still waits, and nothing is drafted again.
    for (const station of stations) {
      await withLine(`r44a-stop-rejection-${station}-`, async (rig) => {
        const { rejectDraft } = await api();
        const r = await drafting(rig);
        await toGate(rig, r, station);
        const base = await r.components();
        const waiting = lastAttempt(await rig.state(), station);
        const words = station === 'spec' ? { notes: 'say why hello' } : { reason: 'not-runnable' as const };
        const drafter = station === 'spec' ? r.drivers.specDrafter : r.drivers.testDrafter;
        const stopping = stoppingAtCommit(base.vault);
        const rejected = await rejectDraft({ runId: rig.runId, key: keyOf(station), draft: waiting.sha256 ?? '', rejectedBy: 'conformance', vault: stopping.vault, workspaces: base.workspaces, ...words });
        if (rejected.ok) throw new Error(`R44a: a rejection whose commit did not happen reported that it took effect at ${station}`);
        if (stopping.fired() !== 1) throw new Error(`R44a: the ${station} rejection was refused before its commit, so no stop was reached`);
        if ((await decided(base.vault, rig.runId, 'approval-rejected')) !== 1) throw new Error(`R44a: the ${station} rejection's decision was not recorded before its commit`);
        awaiting(await resumeFresh(rig, r), keyOf(station), `the resume after a stop between the ${station} rejection's record and its commit`);
        const attempts = await attemptsOf(rig, station);
        if (attempts.length !== 1 || attempts[0]?.sentBack != null || drafter.requests.length !== 1) throw new Error(`R44a: a rejection that was never committed sent the ${station} draft back: ${JSON.stringify(attempts)}`);
        if (attempts[0]?.sha256 !== waiting.sha256) throw new Error(`R44a: another ${station} draft waits than the one a person was shown`);
        // The person rejects again, and now the draft goes back.
        const again = await rejectDraft({ runId: rig.runId, key: keyOf(station), draft: waiting.sha256 ?? '', rejectedBy: 'conformance', vault: base.vault, workspaces: base.workspaces, ...words });
        if (!again.ok) throw new Error(`R44a: the rejection after the stop was refused as ${again.reason}`);
        awaiting(await resumeFresh(rig, r), keyOf(station), `the second ${station} attempt`);
        if (lastAttempt(await rig.state(), station).attempt !== 2) throw new Error(`R44a: the rejected ${station} draft was not drafted again`);
      });
    }
    // Lock, and the installation of the approved bytes, at test-design; R19 asserts the two at spec (I5.draft-lock-survives-a-stop).
    for (const window of ['after-lock-record', 'after-lock-commit'] as const) {
      await withLine(`r44a-stop-${window}-`, async (rig) => {
        const { approveStation, resumeRun } = await api();
        const r = await drafting(rig);
        await toGate(rig, r, 'test-design');
        const base = await r.components();
        const waiting = lastAttempt(await rig.state(), 'test-design');
        if (waiting.draft === null || waiting.sha256 === null) throw new Error('R44a: no test draft');
        const approved = await approveStation({ runId: rig.runId, key: 'test-design:1', draft: waiting.sha256, approvedBy: 'conformance', vault: base.vault, workspaces: base.workspaces });
        if (!approved.ok) throw new Error(`R44a: approving the drafted tests was refused as ${approved.reason}`);
        let armed = true;
        const vault: Vault = window === 'after-lock-record'
          ? stoppingAfter(base.vault, 'recordDraftLock', at('test-design')).vault
          : {
              ...around(base.vault, {}),
              // The first read of the locks after the lock's commit is the step before the approved bytes are written.
              readLocks: async (runId) => {
                if (armed && (await base.vault.readRunState(runId)).drafts['test-design']?.locked != null) {
                  armed = false;
                  throw STOPPED;
                }
                return base.vault.readLocks(runId);
              },
            };
        const first = await resumeRun({ runId: rig.runId, components: { ...base, vault } }).then(() => null, (error: unknown) => error);
        if (first !== STOPPED) throw new Error(`R44a: the stop was not reached ${window}: ${String(first)}`);
        awaiting(await resumeFresh(rig, r), 'integrate:1', `the run resumed after a stop ${window}`);
        const record = await readRecord<DraftRecord>(base.vault, waiting.draft);
        const locks = await base.vault.readLocks(rig.runId);
        for (const file of record.files) {
          if (locks?.entries.find((e) => e.path === file.path)?.sha256 !== file.sha256) throw new Error(`R44a: after a stop ${window}, ${file.path} is not locked against the approved hash`);
          if ((await sha256At(await baseOf(rig), file.path)) !== file.sha256) throw new Error(`R44a: after a stop ${window}, the run's base holds other bytes at ${file.path}`);
        }
        const tampers = (await decisionsOf(base.vault, rig.runId)).filter((d) => d.decision.cause === 'station-refused' && d.decision.refusal.reason === 'lock-tamper');
        if (tampers.length > 0) throw new Error(`R44a: a stop ${window} was recorded as a tamper: ${JSON.stringify(tampers)}`);
      });
    }
  },
});

export const R44A_ASSERTIONS = {
  I3: [DRAFTED_COMMAND_NAMES_ONLY_HELD_FILES, COMMAND_NAMED_FILE_WRITTEN_BY_THE_BUILDER_ESCALATES],
  I5: [BEHAVIORAL_FAILURE_IS_THE_CODE_IT_CARRIES, DRAFTING_STOP_NEVER_ADVANCES_ON_HALF_WRITTEN_EVIDENCE],
} as const;
