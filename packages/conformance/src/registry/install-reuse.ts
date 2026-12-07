/**
 * R62: an install is made once for each key and reused by every later run
 * of the same workspace store, read by copy and never mounted.
 *
 * Each assertion runs two runs over one store. The rig's stand-in installer
 * is recognised by its image, so an install sandbox provisioned for a run
 * is an install that run made.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunId } from '@olympus-ai/core';
import type { BaseRunRecord, EvidenceBundle, InstallRecord } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { EXTRA, recording, withDependencies, type Recording } from './install.js';
import { HELLO_TASK, readRecord, vaultOf, withLine, type LineRig } from './line.js';

const api = async () => import('@olympus-ai/api');
const adapters = async () => import('@olympus-ai/adapters');

const SECOND = 'r62second' as RunId;

interface Ran {
  readonly sandbox: Recording;
  /** The install sandboxes the run provisioned. */
  readonly installs: number;
  /** The install the base's checks ran over, and the one the task's last checks ran over. */
  readonly base: InstallRecord | null;
  readonly verified: InstallRecord | null;
  readonly status: string | undefined;
}

/** Runs the rig's line as `runId` over the rig's one store, and returns what it installed and recorded. */
async function ran(rig: LineRig, runId: RunId): Promise<Ran> {
  const { startRun } = await api();
  const { STAND_IN_INSTALL_IMAGE } = await adapters();
  const sandbox = await recording();
  const components = await rig.components({ sandbox });
  await startRun(await rig.request(components, { runId }));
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

/** The one install the store holds, as a directory. */
async function storedInstall(rig: LineRig): Promise<string> {
  const { installStorePath } = await api();
  const root = installStorePath(rig.workspaces);
  const entries = await readdir(root).catch(() => [] as string[]);
  if (entries.length !== 1 || entries[0] === undefined) throw new Error(`R62: the install store holds ${JSON.stringify(entries)}, not one install`);
  return join(root, entries[0]);
}

function madeIn(record: InstallRecord | null): string {
  return record === null ? 'no install' : record.madeInRun;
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

export const INSTALL_STORE_IS_NEVER_MOUNTED: LocalAssertion = runtime({
  id: 'I3.install-store-is-read-by-copy-and-never-mounted',
  title:
    'no sandbox of either run mounts the install store or anything under it, the install sandbox included, and the stored install is byte for byte what it was before the second run read it: no task can write what a later run installs from (R62)',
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
    });
  },
});

export const INSTALL_KEY_MISMATCH_INSTALLS_AFRESH: LocalAssertion = runtime({
  id: 'I5.install-with-another-key-installs-afresh',
  title: "a second run whose lockfile pins one package more than the stored install's is installed in a sandbox of its own and records itself as the run that made it; the stored install of the other lockfile is not used (R62)",
  run: async () => {
    await withLine('r62-key-', async (rig) => {
      await pinning(rig, []);
      const first = await ran(rig, rig.runId);
      await pinning(rig, [EXTRA]);
      const second = await ran(rig, SECOND);
      if (second.installs === 0) throw new Error('R62: a run with another lockfile provisioned no install sandbox');
      if (second.base?.madeInRun !== SECOND) throw new Error(`R62: a run with another lockfile names ${madeIn(second.base)} as the run that made its install`);
      if (first.base === null || second.base.lockfileSha256 === first.base.lockfileSha256 || second.base.installedTreeSha256 === first.base.installedTreeSha256) {
        throw new Error("R62: the second run's install is the first's, under another lockfile");
      }
    });
  },
});

/** Runs twice over one store, damaging the stored install in between, and requires the second run to have installed for itself. */
async function damaged(prefix: string, damage: (stored: string) => Promise<void>): Promise<void> {
  await withLine(prefix, async (rig) => {
    await pinning(rig, [EXTRA]);
    const first = await ran(rig, rig.runId);
    await damage(await storedInstall(rig));
    const second = await ran(rig, SECOND);
    if (second.installs === 0) throw new Error('R62: a stored install that did not verify was used: no install sandbox was provisioned');
    for (const record of [second.base, second.verified]) {
      if (record?.madeInRun !== SECOND) throw new Error(`R62: over a damaged store the run names ${madeIn(record)} as the run that made its install`);
      if (record.installedTreeSha256 !== first.base?.installedTreeSha256) throw new Error('R62: over a damaged store the run did not record the trees a fresh install writes');
    }
    if (second.status !== 'passed') throw new Error(`R62: over a damaged store the task was ${String(second.status)}, not passed`);
    // The entry that failed is replaced, so the next run does not pay for it again.
    const held = await readFile(join(await storedInstall(rig), 'root', ...EXTRA.split('/'), 'index.js'), 'utf8');
    if (held !== "module.exports = 'extra';\n") throw new Error(`R62: the store still holds the damaged install: ${JSON.stringify(held)}`);
  });
}

export const STORED_INSTALL_THAT_DOES_NOT_VERIFY_IS_REPLACED: LocalAssertion = runtime({
  id: 'I5.stored-install-that-does-not-verify-installs-afresh',
  title:
    'a stored install whose trees no longer hash to the digest it was published with, or whose record names another lockfile, is not used: the run installs in a sandbox of its own, records itself as the maker, and the store holds the fresh install after (R62)',
  run: async () => {
    await damaged('r62-tree-', async (stored) => {
      await writeFile(join(stored, 'root', ...EXTRA.split('/'), 'index.js'), "module.exports = 'not what was installed';\n");
    });
    await damaged('r62-record-', async (stored) => {
      const path = join(stored, 'install.json');
      const record = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
      await writeFile(path, JSON.stringify({ ...record, lockfileSha256: '0'.repeat(64) }));
    });
  },
});

export const R62_I3: readonly LocalAssertion[] = [INSTALL_IS_REUSED_ACROSS_RUNS, INSTALL_STORE_IS_NEVER_MOUNTED];
export const R62_I5: readonly LocalAssertion[] = [INSTALL_KEY_MISMATCH_INSTALLS_AFRESH, STORED_INSTALL_THAT_DOES_NOT_VERIFY_IS_REPLACED];
