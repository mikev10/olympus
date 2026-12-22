/**
 * R97 (#369): admission reads a run's artifacts only from inside the
 * workspace. Each file a request names is resolved through the file system
 * and refused when it leaves the workspace, when it is not a regular file,
 * and when it is over a stated size, before anything is provisioned, any
 * model called, or anything recorded. The pre-check reads its manifest by
 * the same function. Each assertion fails when its check is deleted (I8).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { cp, mkdir, open, readFile, stat, symlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { RunOutcome, RunRequest } from '@olympus-ai/api';
import type { AdmissionRecord } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { recordingSandbox } from './first-run-ready.js';
import { ARTIFACTS, readRecord, stubDriver, withLine, type LineRig } from './line.js';

const api = async () => import('@olympus-ai/api');

type Artifacts = RunRequest['artifacts'];

/**
 * A directory beside the workspace, inside neither it nor the Vault, holding
 * a copy of each of the fixture's artifacts. Its path begins with the
 * workspace's own, so a containment check that compared the two as text
 * would take it for inside (review, gemini-3).
 */
async function outsideOf(rig: LineRig): Promise<string> {
  const outside = `${rig.dirs.artifacts}-outside`;
  await mkdir(outside, { recursive: true });
  for (const name of ['spec.md', 'acceptance.md', 'verify.json', 'graph.json', 'security.json']) await cp(join(rig.dirs.artifacts, name), join(outside, name));
  return outside;
}

export interface Started {
  readonly outcome: RunOutcome;
  /** Sandboxes provisioned and tasks handed to a driver while the run was started. */
  readonly provisioned: number;
  readonly asked: number;
}

/**
 * Starts a run, not only admits it, over the workspace as it stands with
 * `artifacts` in place of the fixture's: a run that is not refused goes on
 * to provision and to call its drivers, so a count of zero is the refusal's.
 * The fixture is committed before `arrange` adds anything, as a person's
 * uncommitted artifacts are.
 */
export async function started(rig: LineRig, arrange: () => Promise<void>, artifacts: Artifacts): Promise<Started> {
  const { startRun } = await api();
  const recording = await recordingSandbox(null);
  const driver = await stubDriver();
  const req = await rig.request(await rig.components({ sandbox: recording.sandbox, driver }));
  await arrange();
  const outcome = await startRun({ ...req, artifacts });
  return { outcome, provisioned: recording.specs.length, asked: driver.requests.length };
}

async function recorded(rig: LineRig): Promise<boolean> {
  try {
    await rig.state();
    return true;
  } catch (error) {
    // Loaded here, not at the top: the registry's evaluation loads this module and no application code (D-R81-02).
    const { isNoRunState } = await import('@olympus-ai/vault');
    if (isNoRunState(error)) return false;
    throw error;
  }
}

/** Throws unless the run was refused as a request with `code` at `at`, with nothing provisioned, no driver asked, no state, and no base left. */
export async function refusedBeforeAnySpend(rig: LineRig, what: string, run: Started, at: string, code: string, unit = 'R97'): Promise<string> {
  const { basePath } = await api();
  const { outcome } = run;
  if (outcome.ok || outcome.reason !== 'invalid-request') throw new Error(`${unit}: ${what} was ${outcome.ok ? 'admitted and run' : `refused as ${outcome.reason}`}, not refused as a request`);
  const problem = outcome.problems.find((p) => p.path === at && p.code === code);
  if (problem === undefined) throw new Error(`${unit}: ${what} was refused with ${JSON.stringify(outcome.problems)}, not ${code} at ${at}`);
  if (run.provisioned !== 0 || run.asked !== 0) throw new Error(`${unit}: ${what} was refused after ${String(run.provisioned)} sandboxes were provisioned and ${String(run.asked)} tasks handed to a driver`);
  if (await recorded(rig)) throw new Error(`${unit}: ${what} was refused and left run state behind`);
  // Only "no such directory" says there is no base; any other failure to look is thrown (review, codex-4).
  const base = await stat(basePath(rig.workspaces, rig.runId)).catch((error: unknown) => {
    if ((error as { code?: unknown }).code === 'ENOENT') return null;
    throw error;
  });
  if (base !== null) throw new Error(`${unit}: ${what} was refused and left a base behind`);
  return problem.message;
}

/**
 * `work`, or a failure when it has not ended in ten seconds over a named
 * pipe. A reader that waits on the pipe is released by opening it for
 * writing, so the assertion fails and the process can still end, where a
 * blocked open would otherwise hold a thread until the run was killed
 * (review, codex-1 and gemini-2).
 */
async function withoutWaitingOn<T>(pipe: string, what: string, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => {
      resolve('late');
    }, 10_000);
  });
  const first = await Promise.race([work, late]);
  clearTimeout(timer);
  if (first !== 'late') return first;
  const writer = await open(pipe, constants.O_WRONLY | constants.O_NONBLOCK).catch(() => null);
  await writer?.close();
  throw new Error(`R97: ${what} waited on a named pipe nobody writes to`);
}

export const ADMISSION_REFUSES_AN_ARTIFACT_THAT_LEAVES_THE_WORKSPACE: LocalAssertion = runtime({
  id: 'I5.admission-refuses-an-artifact-that-leaves-the-workspace',
  title:
    "a run whose spec, acceptance test, verification manifest, task graph, acceptance manifest, observation plan, or spec part is a link that leads out of the workspace, or is reached through a linked directory that does, is refused at admission as escaping, with no sandbox provisioned, no task handed to a driver, no run state and no base left, though the file it points at is the fixture's own bytes and the directory it leads to has a path that begins with the workspace's; a path relative to a drive's own directory is refused as absolute; and an artifact that is a link staying inside the workspace is admitted with the hash of the bytes it points at (R97, #369)",
  run: async () => {
    const cases: ReadonlyArray<readonly [string, string, Artifacts]> = [
      ['a spec that is a link out of the workspace', 'artifacts.spec[0]', { ...ARTIFACTS, spec: ['linked.md'] }],
      ['a spec under a linked directory', 'artifacts.spec[0]', { ...ARTIFACTS, spec: ['linked/spec.md'] }],
      ['an acceptance test under a linked directory', 'artifacts.acceptanceTests[0]', { ...ARTIFACTS, acceptanceTests: ['linked/acceptance.md'] }],
      ['a verification manifest under a linked directory', 'artifacts.verificationManifest', { ...ARTIFACTS, verificationManifest: 'linked/verify.json' }],
      ['a task graph under a linked directory', 'artifacts.taskGraph', { ...ARTIFACTS, taskGraph: 'linked/graph.json' }],
      ['a security part under a linked directory', 'artifacts.specParts.security', { ...ARTIFACTS, specParts: { security: 'linked/security.json' } }],
      // The optional files, each read by the same function (review, gemini-4).
      ['an acceptance manifest under a linked directory', 'artifacts.acceptanceManifest', { ...ARTIFACTS, acceptanceManifest: 'linked/verify.json' }],
      ['an observation plan under a linked directory', 'artifacts.observationPlan', { ...ARTIFACTS, observationPlan: 'linked/verify.json' }],
      ['a run-requirements part under a linked directory', 'artifacts.specParts.runRequirements', { ...ARTIFACTS, specParts: { ...ARTIFACTS.specParts, runRequirements: 'linked/graph.json' } }],
      ['a questions part under a linked directory', 'artifacts.specParts.questions', { ...ARTIFACTS, specParts: { ...ARTIFACTS.specParts, questions: 'linked/graph.json' } }],
    ];
    for (const [index, [what, at, artifacts]] of cases.entries()) {
      await withLine(`r97-out-${String(index)}-`, async (rig) => {
        const run = await started(rig, async () => {
          // The same bytes as the fixture's own, so nothing but where they are refuses them.
          const outside = await outsideOf(rig);
          await symlink(join(outside, 'spec.md'), join(rig.dirs.artifacts, 'linked.md'), 'file');
          await symlink(outside, join(rig.dirs.artifacts, 'linked'), 'junction');
        }, artifacts);
        await refusedBeforeAnySpend(rig, what, run, at, 'escapes');
      });
    }
    await withLine('r97-drive-', async (rig) => {
      const run = await started(rig, () => Promise.resolve(), { ...ARTIFACTS, spec: ['C:spec.md'] });
      await refusedBeforeAnySpend(rig, 'a spec named relative to a drive', run, 'artifacts.spec[0]', 'absolute');
    });
    // The control: a link is not what is refused. One that stays inside is read, and what is admitted is what it points at.
    // Two files, one through each kind of link: two names for one file are a duplicate (R103, D-R103-07).
    await withLine('r97-inside-', async (rig) => {
      const { admitRun } = await api();
      const req = await rig.request(await rig.components());
      await mkdir(join(rig.dirs.artifacts, 'real'));
      await writeFile(join(rig.dirs.artifacts, 'real', 'spec.md'), 'the spec, reached through a file link\n');
      await writeFile(join(rig.dirs.artifacts, 'real', 'other.md'), 'the spec, reached through a linked directory\n');
      await symlink(join(rig.dirs.artifacts, 'real'), join(rig.dirs.artifacts, 'alias'), 'junction');
      await symlink(join(rig.dirs.artifacts, 'real', 'spec.md'), join(rig.dirs.artifacts, 'alias.md'), 'file');
      const outcome = await admitRun({ ...req, artifacts: { ...ARTIFACTS, spec: ['alias.md', 'alias/other.md'] } });
      if (!outcome.ok) throw new Error(`R97 control: a spec linked inside the workspace was refused: ${JSON.stringify(outcome)}`);
      const hashOf = async (name: string): Promise<string> => createHash('sha256').update(await readFile(join(rig.dirs.artifacts, 'real', name))).digest('hex');
      const expected = [await hashOf('spec.md'), await hashOf('other.md')];
      const record = await readRecord<AdmissionRecord>((await rig.components()).vault, (await rig.state()).admission);
      const spec = record.artifacts.spec;
      const hashes = spec.source === 'supplied' ? spec.files.map((f) => f.sha256) : [];
      if (hashes.length !== 2 || hashes.some((h, i) => h !== expected[i])) throw new Error(`R97 control: the spec admitted through links inside the workspace is ${JSON.stringify(spec)}, not the bytes they point at`);
    });
  },
});

export const ADMISSION_REFUSES_AN_ARTIFACT_THAT_IS_NOT_A_BOUNDED_REGULAR_FILE: LocalAssertion = runtime({
  id: 'I5.admission-refuses-an-artifact-that-is-not-a-bounded-regular-file',
  title:
    "a run whose artifact is a directory, a named pipe nobody writes to (where the platform has one), or a file one byte over the stated size, which is 1 MiB, is refused at admission as unreadable, the size refusal naming the limit, with no sandbox provisioned, no task handed to a driver, no run state and no base left, and admission does not wait on the pipe; a spec of exactly the stated size is read (R97, #369)",
  run: async () => {
    const { WORKSPACE_FILE_MAX_BYTES } = await api();
    // The size is stated, so it is held to the figure and not to whatever the code exports (review, codex-2).
    if (WORKSPACE_FILE_MAX_BYTES !== 1024 * 1024) throw new Error(`R97: the stated size is ${String(WORKSPACE_FILE_MAX_BYTES)} bytes, not the 1 MiB the runs guide (docs/guide/runs.md) states`);
    await withLine('r97-dir-', async (rig) => {
      const run = await started(rig, () => mkdir(join(rig.dirs.artifacts, 'folder')), { ...ARTIFACTS, spec: ['folder'] });
      const message = await refusedBeforeAnySpend(rig, 'a spec that is a directory', run, 'artifacts.spec[0]', 'unreadable');
      if (!message.includes('not a regular file')) throw new Error(`R97: a directory was refused with "${message}", which does not say what it is`);
    });
    // Windows has no pipe a directory can hold, so a directory is the only thing but a file a path there can name.
    if (process.platform !== 'win32') {
      await withLine('r97-pipe-', async (rig) => {
        const pipe = join(rig.dirs.artifacts, 'pipe.md');
        const run = await withoutWaitingOn(pipe, 'admission', started(rig, () => Promise.resolve(execFileSync('mkfifo', [pipe])).then(() => undefined), { ...ARTIFACTS, acceptanceTests: ['pipe.md'] }));
        const message = await refusedBeforeAnySpend(rig, 'an acceptance test that is a named pipe', run, 'artifacts.acceptanceTests[0]', 'unreadable');
        if (!message.includes('not a regular file')) throw new Error(`R97: a named pipe was refused with "${message}", which does not say what it is`);
      });
    }
    await withLine('r97-over-', async (rig) => {
      const run = await started(rig, () => writeFile(join(rig.dirs.artifacts, 'huge.md'), new Uint8Array(WORKSPACE_FILE_MAX_BYTES + 1).fill(0x61)), { ...ARTIFACTS, acceptanceTests: ['huge.md'] });
      const message = await refusedBeforeAnySpend(rig, 'an acceptance test over the size', run, 'artifacts.acceptanceTests[0]', 'unreadable');
      if (!message.includes(String(WORKSPACE_FILE_MAX_BYTES)) || !message.includes(String(WORKSPACE_FILE_MAX_BYTES + 1))) throw new Error(`R97: a file over the size was refused with "${message}", which names neither its size nor the limit`);
    });
    // The control: the size is a limit, and a file at it is not refused for its size.
    await withLine('r97-at-', async (rig) => {
      const { admitRun } = await api();
      const req = await rig.request(await rig.components());
      await writeFile(join(rig.dirs.artifacts, 'full.md'), new Uint8Array(WORKSPACE_FILE_MAX_BYTES).fill(0x61));
      const outcome = await admitRun({ ...req, artifacts: { ...ARTIFACTS, spec: ['full.md'] } });
      if (!outcome.ok) throw new Error(`R97 control: a spec of exactly the stated size was refused: ${JSON.stringify(outcome).slice(0, 400)}`);
    });
  },
});

export const ADMISSION_AND_THE_PRE_CHECK_READ_A_MANIFEST_BY_ONE_RULE: LocalAssertion = runtime({
  id: 'I5.admission-and-the-pre-check-read-a-manifest-by-one-rule',
  title:
    "for one verification manifest path, admission and the security pre-check give the same answer: a link out of the workspace, a path under a linked directory, a path with a `..` segment, a drive-relative path, a directory, a named pipe (where the platform has one), a missing file, and a file over the size are each refused by both with the same code and nothing provisioned by either, and a manifest that is a link staying inside the workspace is read by both (R97, #369)",
  run: async () => {
    const { WORKSPACE_FILE_MAX_BYTES, securityPrecheck, startRun, admitRun } = await api();
    await withLine('r97-one-', async (rig) => {
      const first = await rig.request(await rig.components());
      const outside = await outsideOf(rig);
      const at = (name: string): string => join(rig.dirs.artifacts, name);
      await symlink(join(outside, 'verify.json'), at('linked.json'), 'file');
      await symlink(outside, at('linked'), 'junction');
      await symlink(at('verify.json'), at('inside.json'), 'file');
      await mkdir(at('folder'));
      await writeFile(at('huge.json'), `{"checks":[],"pad":"${'x'.repeat(WORKSPACE_FILE_MAX_BYTES)}"}`);
      const refusals: Array<readonly [string, string]> = [
        ['linked.json', 'escapes'], ['linked/verify.json', 'escapes'], [`../${basename(outside)}/verify.json`, 'escapes'], ['C:verify.json', 'absolute'],
        ['folder', 'unreadable'], ['absent.json', 'unreadable'], ['huge.json', 'unreadable'],
      ];
      // Where the platform has one, a named pipe: neither waits on it, and both refuse it.
      if (process.platform !== 'win32') {
        execFileSync('mkfifo', [at('pipe.json')]);
        refusals.push(['pipe.json', 'unreadable']);
      }
      const unwaited = <T>(who: string, work: Promise<T>): Promise<T> => (process.platform === 'win32' ? work : withoutWaitingOn(at('pipe.json'), who, work));
      for (const [path, code] of refusals) {
        const forRun = await recordingSandbox(null);
        const run = await unwaited('admission', startRun({ ...first, components: await rig.components({ sandbox: forRun.sandbox }), artifacts: { ...ARTIFACTS, verificationManifest: path } }));
        const admitted = run.ok || run.reason !== 'invalid-request' ? [] : run.problems.filter((p) => p.path === 'artifacts.verificationManifest').map((p) => p.code);
        const forCheck = await recordingSandbox(null);
        const check = await unwaited('the pre-check', securityPrecheck({ components: await rig.components({ sandbox: forCheck.sandbox }), checkout: rig.dirs.artifacts, commit: first.baseCommit, manifest: path }));
        const checked = check.ok ? [] : check.problems.filter((p) => p.path === 'manifest').map((p) => p.code);
        if (admitted.join(',') !== code || checked.join(',') !== code) {
          throw new Error(`R97: the manifest path ${path} was answered [${admitted.join(',')}] by admission and [${checked.join(',')}] by the pre-check, not ${code} by both`);
        }
        if (forRun.specs.length !== 0 || forCheck.specs.length !== 0) throw new Error(`R97: the manifest path ${path} was refused after a sandbox was provisioned`);
      }
      // The control: both read a manifest through a link that stays inside.
      const check = await securityPrecheck({ components: await rig.components(), checkout: rig.dirs.artifacts, commit: first.baseCommit, manifest: 'inside.json' });
      if (!check.ok) throw new Error(`R97 control: the pre-check refused a manifest linked inside the workspace: ${JSON.stringify(check.problems)}`);
      const outcome = await admitRun({ ...first, artifacts: { ...ARTIFACTS, verificationManifest: 'inside.json' } });
      if (!outcome.ok) throw new Error(`R97 control: admission refused a manifest linked inside the workspace: ${JSON.stringify(outcome).slice(0, 400)}`);
    });
  },
});

export const R97_I5: readonly LocalAssertion[] = [
  ADMISSION_REFUSES_AN_ARTIFACT_THAT_LEAVES_THE_WORKSPACE,
  ADMISSION_REFUSES_AN_ARTIFACT_THAT_IS_NOT_A_BOUNDED_REGULAR_FILE,
  ADMISSION_AND_THE_PRE_CHECK_READ_A_MANIFEST_BY_ONE_RULE,
];
