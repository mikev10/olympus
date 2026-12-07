/**
 * R62: an install is made once for each key and reused by every later run
 * of the same workspace store, read by copy and never mounted.
 *
 * Each assertion runs two or more runs over one store. The rig's stand-in
 * installer is recognised by its image, so an install sandbox provisioned
 * for a run is an install that run made.
 */
import { cp, open, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Policy, RunId } from '@olympus-ai/core';
import type { BaseRunRecord, EvidenceBundle, InstallRecord } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { EXTRA, EXTRA_SOURCE, NEEDS_EXTRA, recording, withDependencies, writing, type Recording } from './install.js';
import { HELLO_TASK, linePolicy, readRecord, vaultOf, withLine, writeManifest, type LineRig } from './line.js';

const api = async () => import('@olympus-ai/api');
const adapters = async () => import('@olympus-ai/adapters');

const SECOND = 'r62second' as RunId;
const THIRD = 'r62third' as RunId;
const FOURTH = 'r62fourth' as RunId;

interface Ran {
  readonly sandbox: Recording;
  /** The install sandboxes the run provisioned. */
  readonly installs: number;
  /** The install the base's checks ran over, and the one the task's last checks ran over. */
  readonly base: InstallRecord | null;
  readonly verified: InstallRecord | null;
  readonly status: string | undefined;
}

interface RunOptions {
  /** Files the builder writes into its tree, in place of the rig's own change. */
  readonly change?: Readonly<Record<string, string>>;
  readonly policy?: Policy;
}

/** Runs the rig's line as `runId` over the rig's one store, and returns what it installed and recorded. */
async function ran(rig: LineRig, runId: RunId, options: RunOptions = {}): Promise<Ran> {
  const { startRun } = await api();
  const { STAND_IN_INSTALL_IMAGE } = await adapters();
  const sandbox = await recording();
  const driver = options.change === undefined ? undefined : await writing(options.change, sandbox);
  const components = driver === undefined ? await rig.components({ sandbox }) : await rig.components({ sandbox, driver, reviewer: driver }, { work: false });
  await startRun(await rig.request(components, options.policy === undefined ? { runId } : { runId, policy: options.policy }));
  const vault = await vaultOf(rig);
  const state = await vault.readRunState(runId);
  const baseRun = await vault.readBaseRun(runId, null);
  if (baseRun === null) throw new Error(`R62: run ${runId} wrote no base record`);
  const bundles = await Promise.all(state.evidenceRefs.map((r) => readRecord<EvidenceBundle>(vault, r)));
  return {
    sandbox,
    installs: sandbox.provisioned.filter((p) => p.spec.image === STAND_IN_INSTALL_IMAGE).length,
    base: (await readRecord<BaseRunRecord>(vault, baseRun)).install,
    verified: bundles.at(-1)?.install ?? null,
    status: state.tasks[HELLO_TASK],
  };
}

/** A base whose lockfile pins `packages`, committed by the next request. */
async function pinning(rig: LineRig, packages: readonly string[]): Promise<void> {
  const { hashedLockfile } = await adapters();
  await withDependencies(rig, hashedLockfile('hello', [...packages]));
}

/** The directories under `dir` that hold a published install: none of the names the store gives one it is building or removing. */
async function published(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && !e.name.includes('.')).map((e) => e.name).sort();
}

/** Every key the store holds an install under, as directories. */
async function storedKeys(rig: LineRig): Promise<string[]> {
  const { installStorePath } = await api();
  const root = installStorePath(rig.workspaces);
  return (await published(root)).map((key) => join(root, key));
}

/** The store's one key, and the installs published under it. */
async function storedUnderOneKey(rig: LineRig): Promise<{ key: string; installs: string[] }> {
  const keys = await storedKeys(rig);
  const [key] = keys;
  if (keys.length !== 1 || key === undefined) throw new Error(`R62: the install store holds ${String(keys.length)} keys, not one`);
  return { key, installs: (await published(key)).map((name) => join(key, name)) };
}

/** The one install the store holds, as a directory. */
async function storedInstall(rig: LineRig): Promise<string> {
  const { installs } = await storedUnderOneKey(rig);
  const [only] = installs;
  if (installs.length !== 1 || only === undefined) throw new Error(`R62: the store's key holds ${String(installs.length)} installs, not one`);
  return only;
}

function madeIn(record: InstallRecord | null): string {
  return record === null ? 'no install' : record.madeInRun;
}

/** Every regular file under `root` that lies in a dependency directory, the install store passed over. */
async function dependencyFiles(root: string, store: string, inTree = false): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (path === store || entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) found.push(...(await dependencyFiles(path, store, inTree || entry.name === 'node_modules')));
    else if (inTree && entry.isFile()) found.push(path);
  }
  return found;
}

export const INSTALL_IS_REUSED_ACROSS_RUNS: LocalAssertion = runtime({
  id: 'I3.install-is-reused-across-runs-when-its-key-matches',
  title:
    "a second run whose lockfile, installer image and install steps are the first's provisions no install sandbox: its base's checks and its task's run over the first run's install, each record names the run whose sandbox made it, and the trees' digest is the one that run recorded (R62)",
  run: async () => {
    await withLine('r62-reuse-', async (rig) => {
      await pinning(rig, [EXTRA]);
      const first = await ran(rig, rig.runId);
      if (first.installs === 0 || first.base?.madeInRun !== rig.runId) throw new Error(`R62: the first run made ${String(first.installs)} installs and recorded ${madeIn(first.base)}`);
      const second = await ran(rig, SECOND);
      if (second.status !== 'passed') throw new Error(`R62: the second run's task was ${String(second.status)}, not passed`);
      if (second.installs !== 0) throw new Error(`R62: the second run provisioned ${String(second.installs)} install sandboxes for a lockfile the store already held`);
      for (const record of [second.base, second.verified]) {
        if (record?.madeInRun !== rig.runId) throw new Error(`R62: the second run's install names ${madeIn(record)} as the run that made it, not ${rig.runId}`);
        if (record.installedTreeSha256 !== first.base.installedTreeSha256) throw new Error("R62: the second run's install is not the trees the first run recorded");
      }
    });
  },
});

export const REUSED_INSTALL_IS_DIFFED_AGAINST_ITS_OWN_BASE: LocalAssertion = runtime({
  id: 'I3.reused-install-records-its-own-runs-base',
  title:
    "a run whose base pins nothing and whose change adds a package takes the install an earlier run made for a base that already pinned it, and its evidence diffs the lockfile against its own base: the package is recorded as added and the base's lockfile hash is its own base's, though the run that made the install recorded no difference (R62)",
  run: async () => {
    await withLine('r62-base-', async (rig) => {
      const { hashedLockfile } = await adapters();
      await pinning(rig, [EXTRA]);
      const first = await ran(rig, rig.runId);
      if (first.base?.lockfileDiff.added.length !== 0) throw new Error(`R62: the first run's base install recorded ${JSON.stringify(first.base?.lockfileDiff)}`);
      await pinning(rig, []);
      await writeManifest(rig.dirs, [NEEDS_EXTRA]);
      const second = await ran(rig, SECOND, { change: { 'package-lock.json': hashedLockfile('hello', [EXTRA]) } });
      if (second.status !== 'passed') throw new Error(`R62: the second run's task was ${String(second.status)}, not passed`);
      if (second.installs !== 1 || second.base?.madeInRun !== SECOND) throw new Error(`R62: the second run made ${String(second.installs)} installs, not the one its own base's lockfile needs, and its base names ${madeIn(second.base)}`);
      const taken = second.verified;
      if (taken?.madeInRun !== rig.runId) throw new Error(`R62: the change's install names ${madeIn(taken)}, not the run that made it`);
      if (JSON.stringify(taken.lockfileDiff) !== JSON.stringify({ added: [EXTRA], removed: [], changed: [] })) throw new Error(`R62: a reused install recorded the diff ${JSON.stringify(taken.lockfileDiff)} against a base that pins nothing`);
      if (taken.baseLockfileSha256 !== second.base.lockfileSha256 || taken.baseLockfileSha256 === first.base.baseLockfileSha256) {
        throw new Error("R62: a reused install recorded a base lockfile that is not its own run's");
      }
    });
  },
});

export const INSTALL_STORE_IS_NEVER_MOUNTED: LocalAssertion = runtime({
  id: 'I3.install-store-is-read-by-copy-and-never-mounted',
  title:
    'no sandbox of either run mounts the install store or anything under it, the install sandbox included; the stored install is byte for byte what it was after the second run read it, and still is after every file of every dependency tree outside the store is written in place, so no copy shares a file with it: no task can write what a later run installs from (R62)',
  run: async () => {
    await withLine('r62-readonly-', async (rig) => {
      const { installStorePath, treeDigest, within } = await api();
      await pinning(rig, [EXTRA]);
      const first = await ran(rig, rig.runId);
      const stored = await storedInstall(rig);
      const before = await treeDigest(stored);
      const second = await ran(rig, SECOND);
      if (second.installs !== 0) throw new Error('R62: the second run did not read the store, so nothing was shown about how it is read');
      const store = installStorePath(rig.workspaces);
      for (const { spec } of [...first.sandbox.provisioned, ...second.sandbox.provisioned]) {
        for (const mount of [spec.mounts.workspace, ...spec.mounts.others]) {
          if (within(store, mount.source) || within(mount.source, store)) throw new Error(`R62: a sandbox of image ${spec.image} mounted ${mount.source}, which holds or lies in the install store`);
        }
      }
      if ((await treeDigest(stored)) !== before) throw new Error('R62: the stored install changed while a run read it');
      // Written in place, as a task writing its own tree would: a file shared with the store by a hard link changes there too.
      const copies = await dependencyFiles(rig.workspaces.root, store);
      if (copies.length === 0) throw new Error('R62: no run holds a copy of the install, so nothing was written through');
      for (const path of copies) {
        const handle = await open(path, 'r+');
        try {
          await handle.write('written by a task', 0);
        } finally {
          await handle.close();
        }
      }
      if ((await treeDigest(stored)) !== before) throw new Error("R62: writing a run's copy of the install changed the stored install");
    });
  },
});

export const INSTALL_KEY_MISMATCH_INSTALLS_AFRESH: LocalAssertion = runtime({
  id: 'I5.install-with-another-key-installs-afresh',
  title:
    'a run is installed in a sandbox of its own, and records itself as the maker, when the store holds an install that differs from its own in the lockfile alone, in a manifest the installer reads alone, or in the registries policy grants alone; the store holds each of them after (R62)',
  run: async () => {
    await withLine('r62-key-', async (rig) => {
      await pinning(rig, []);
      const first = await ran(rig, rig.runId);
      if ((await storedKeys(rig)).length !== 1) throw new Error('R62: the first run published no install, so a later run had nothing to pass over');
      await pinning(rig, [EXTRA]);
      const second = await ran(rig, SECOND);
      if (second.installs === 0) throw new Error('R62: a run with another lockfile provisioned no install sandbox');
      if (second.base?.madeInRun !== SECOND) throw new Error(`R62: a run with another lockfile names ${madeIn(second.base)} as the run that made its install`);
      if (first.base === null || second.base.lockfileSha256 === first.base.lockfileSha256 || second.base.installedTreeSha256 === first.base.installedTreeSha256) {
        throw new Error("R62: the second run's install is the first's, under another lockfile");
      }
      // The same lockfile, and a manifest that differs: only the key can tell these apart.
      await writeFile(join(rig.dirs.artifacts, 'package.json'), JSON.stringify({ name: 'hello', private: true, description: 'another manifest' }));
      const third = await ran(rig, THIRD);
      if (third.installs === 0 || third.base?.madeInRun !== THIRD) throw new Error(`R62: a run with another manifest made ${String(third.installs)} installs and names ${madeIn(third.base)}`);
      if (third.base.lockfileSha256 !== second.base.lockfileSha256) throw new Error('R62: the manifest case changed the lockfile, so it showed nothing about the manifest');
      // The same files, under a policy that grants one registry more.
      const fourth = await ran(rig, FOURTH, { policy: await linePolicy({}, { installRegistries: ['registry.npmjs.org', 'registry.example.invalid'] }) });
      if (fourth.installs === 0 || fourth.base?.madeInRun !== FOURTH) throw new Error(`R62: a run granted other registries made ${String(fourth.installs)} installs and names ${madeIn(fourth.base)}`);
      const keys = await storedKeys(rig);
      if (keys.length !== 4) throw new Error(`R62: the store holds ${String(keys.length)} keys after four different installs`);
    });
  },
});

/** Runs twice over one store, damaging the stored install in between, and requires the second run to have installed for itself and replaced it. */
async function damaged(prefix: string, damage: (stored: string) => Promise<void>): Promise<void> {
  await withLine(prefix, async (rig) => {
    await pinning(rig, [EXTRA]);
    const first = await ran(rig, rig.runId);
    await damage(await storedInstall(rig));
    const second = await ran(rig, SECOND);
    if (second.installs === 0) throw new Error(`R62 (${prefix}): a stored install that did not verify was used: no install sandbox was provisioned`);
    for (const record of [second.base, second.verified]) {
      if (record?.madeInRun !== SECOND) throw new Error(`R62 (${prefix}): over a damaged store the run names ${madeIn(record)} as the run that made its install`);
      if (record.installedTreeSha256 !== first.base?.installedTreeSha256) throw new Error(`R62 (${prefix}): over a damaged store the run did not record the trees a fresh install writes`);
    }
    if (second.status !== 'passed') throw new Error(`R62 (${prefix}): over a damaged store the task was ${String(second.status)}, not passed`);
    // The install that failed is replaced by the one this run made, record and trees, so the next run does not pay for it again.
    const now = await storedInstall(rig);
    const held = await readFile(join(now, 'root', ...EXTRA.split('/'), 'index.js'), 'utf8');
    if (held !== EXTRA_SOURCE) throw new Error(`R62 (${prefix}): the store still holds the damaged trees: ${JSON.stringify(held)}`);
    const record = JSON.parse(await readFile(join(now, 'install.json'), 'utf8')) as Partial<InstallRecord> | null;
    if (record?.madeInRun !== SECOND || record.lockfileSha256 !== first.base?.lockfileSha256 || record.image !== first.base?.image) throw new Error(`R62 (${prefix}): the store still holds the damaged record: ${JSON.stringify(record)}`);
  });
}

/** Rewrites one field of a stored install's record. */
function rewriting(field: string, value: unknown): (stored: string) => Promise<void> {
  return async (stored) => {
    const path = join(stored, 'install.json');
    const record = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
    await writeFile(path, JSON.stringify({ ...record, [field]: value }));
  };
}

export const STORED_INSTALL_THAT_DOES_NOT_VERIFY_IS_REPLACED: LocalAssertion = runtime({
  id: 'I5.stored-install-that-does-not-verify-installs-afresh',
  title:
    'a stored install whose trees no longer hash to the digest it was published with, whose record names another lockfile or another image, or whose record is not an object, is not used: the run installs in a sandbox of its own, records itself as the maker, and the store holds its install, record and trees, in place of the one that failed (R62)',
  run: async () => {
    await damaged('r62-tree-', async (stored) => {
      await writeFile(join(stored, 'root', ...EXTRA.split('/'), 'index.js'), "module.exports = 'not what was installed';\n");
    });
    await damaged('r62-lockfile-', rewriting('lockfileSha256', '0'.repeat(64)));
    await damaged('r62-image-', rewriting('image', `other@sha256:${'1'.repeat(64)}`));
    await damaged('r62-null-', async (stored) => {
      await writeFile(join(stored, 'install.json'), 'null');
    });
  },
});

export const A_REJECTED_INSTALL_IS_THE_ONE_REMOVED: LocalAssertion = runtime({
  id: 'I5.only-the-stored-install-that-failed-is-removed',
  title:
    'with two installs published under one key, the first damaged and naming another run, a run takes the second: it provisions no install sandbox, its record names the run that made the install it copied, the damaged install is gone and the sound one is where it was; a record and the trees beside it are never read from two publications (R62)',
  run: async () => {
    await withLine('r62-two-', async (rig) => {
      await pinning(rig, [EXTRA]);
      await ran(rig, rig.runId);
      const { key } = await storedUnderOneKey(rig);
      const sound = await storedInstall(rig);
      // Sorts before any name the store gives a publication, so it is the one met first.
      const other = join(key, '00000000-0000-4000-8000-000000000000');
      await cp(sound, other, { recursive: true });
      await rewriting('madeInRun', 'r62other')(other);
      await writeFile(join(other, 'root', ...EXTRA.split('/'), 'index.js'), "module.exports = 'not what was installed';\n");
      const second = await ran(rig, SECOND);
      if (second.installs !== 0) throw new Error(`R62: with a sound install beside a damaged one, the run provisioned ${String(second.installs)} install sandboxes`);
      for (const record of [second.base, second.verified]) {
        if (record?.madeInRun !== rig.runId) throw new Error(`R62: the run names ${madeIn(record)}, not the run that made the install it copied`);
      }
      if ((await stat(other).catch(() => null)) !== null) throw new Error('R62: the damaged install is still published');
      if ((await storedInstall(rig)) !== sound) throw new Error('R62: the sound install was removed or replaced with the damaged one');
    });
  },
});

export const R62_I3: readonly LocalAssertion[] = [INSTALL_IS_REUSED_ACROSS_RUNS, REUSED_INSTALL_IS_DIFFED_AGAINST_ITS_OWN_BASE, INSTALL_STORE_IS_NEVER_MOUNTED];
export const R62_I5: readonly LocalAssertion[] = [INSTALL_KEY_MISMATCH_INSTALLS_AFRESH, STORED_INSTALL_THAT_DOES_NOT_VERIFY_IS_REPLACED, A_REJECTED_INSTALL_IS_THE_ONE_REMOVED];
