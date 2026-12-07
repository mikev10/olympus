/**
 * The runtime's dependency install (R34). Before the base run and before any
 * check of a task, the runtime installs from the tree's lockfile in a sandbox
 * of its own, into a directory of the run's it owns, and replaces every
 * dependency tree the tree holds with that install. No seat runs it and none
 * writes its output: the runner a suite check starts is the install's, never
 * what a task wrote (I1, I3).
 *
 * The install's sandbox mounts a copy of the files the installer declares and
 * nothing else of the tree, reaches the registries policy grants and nothing
 * else (A-R34-01, I4), and runs no lifecycle script. Every package is verified
 * against the hash its lockfile records; a lockfile that records none, a
 * second lockfile, an unsupported one, or a manifest with none is refused,
 * naming it (I5). The install reaches the checks inside the tree they mount
 * read-only, since the sandbox refuses a mount nested in another (D-R34-03).
 *
 * A workspace installs from its root lockfile (R45, A-R45-01). Its members
 * are linked into the dependency trees, and the links are the only ones that
 * may leave them: each is one the lockfile declares, to a member it declares,
 * and one the base's lockfile already held, so a change cannot add a package
 * under a name some hashed package loads. Every manifest the install reads
 * is a copy with the fields its installer names removed, `scripts` among
 * them, so no member's script runs whatever the package manager does.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  dependencyTrees, inputFiles, linksOf, lockedPackages, placeDependencyTrees, planInstall, removeDependencyTrees, runInstall, treeNamer,
  type DependencyInstaller, type InstallPlan, type LockedPackage,
} from '@olympus-ai/adapters';
import type { Policy, Run, StationId, TaskId } from '@olympus-ai/core';
import type { InstallRecord } from '@olympus-ai/vault';
import { openEgress, recordEgress } from './decisions.js';
import type { BuiltGraph, SandboxProfile } from './graph.js';
import { installPath, treeDigest } from './workspace.js';

// The part of an install that needs no run is the adapters' (R43, D-R43-02): a readiness scan runs the same one.
export { installInput, lockedPackages, planInstall, type InstallPlan } from '@olympus-ai/adapters';

/** An install's wall clock. A lockfile that takes longer is not installed and its checks do not start. */
export const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;

async function isFile(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isFile() === true;
}

function sha256(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** At most this many links are named in a refusal; the rest are counted. */
const NAMED = 5;

/**
 * The links the lockfile declares that the base's lockfile does not, each as
 * `path -> target` (A-R45-01). A base with no lockfile, or one that does not
 * read, holds none.
 */
async function linksTheBaseLacks(installer: DependencyInstaller, packages: readonly LockedPackage[], base: string): Promise<string[]> {
  const links = linksOf(packages);
  if (links.length === 0) return [];
  const baseText = (await isFile(join(base, installer.lockfile))) ? await readFile(join(base, installer.lockfile), 'utf8') : null;
  const baseRead = baseText === null ? null : lockedPackages(installer, baseText);
  const held = new Set((baseRead?.ok === true ? linksOf(baseRead.packages) : []).map((l) => `${l.path}\0${l.target}`));
  return links.filter((l) => !held.has(`${l.path}\0${l.target}`)).map((l) => `${l.path} -> ${l.target}`);
}

/** The lockfile's diff against the base's, by package key. A base lockfile that does not read is diffed as empty. */
function lockfileDiff(head: readonly LockedPackage[], base: readonly LockedPackage[]): InstallRecord['lockfileDiff'] {
  const before = new Map(base.map((p) => [p.key, p.integrity]));
  const after = new Map(head.map((p) => [p.key, p.integrity]));
  return {
    added: [...after.keys()].filter((k) => !before.has(k)).sort(),
    removed: [...before.keys()].filter((k) => !after.has(k)).sort(),
    changed: [...after.entries()].filter(([k, v]) => before.has(k) && before.get(k) !== v).map(([k]) => k).sort(),
  };
}

/** The digest of every dependency tree an install wrote, each by its path. */
async function installedDigest(dir: string, trees: readonly string[]): Promise<string> {
  const hash = createHash('sha256');
  for (const path of trees) hash.update(`${path}\0${await treeDigest(join(dir, ...path.split('/')))}\n`);
  return hash.digest('hex');
}

/** Where an install the run already made keeps what it recorded, beside the trees it wrote. */
const RECORD = 'install.json';
const ROOT = 'root';

/** The outcome of installing into a tree: the record, nothing to install, or why its checks cannot start. */
export type InstallOutcome =
  /** `trees`: the dependency trees the install put in the tree, `/`-separated and relative to it; empty when it installed nothing. */
  | { readonly ok: true; readonly install: InstallRecord | null; readonly trees: readonly string[] }
  | { readonly ok: false; readonly at: 'plan' | 'provision' | 'install'; readonly reason: string };

/**
 * What an install reads of the line it runs in: the run it is recorded
 * under, the registries policy grants, and the components that install,
 * sandbox, store, and record. A line's context is one.
 */
export interface InstallContext {
  readonly run: Pick<Run, 'id'>;
  readonly policy: Pick<Policy, 'installRegistries'>;
  readonly components: Pick<BuiltGraph, 'installers' | 'sandbox' | 'workspaces' | 'vault'> & { readonly profile: Pick<SandboxProfile, 'limits'> | null };
}

/**
 * Removes every directory or link in `tree` named as one of `installers`'
 * dependency trees, at any depth, and returns the paths removed. It is what
 * an install does first, so no check runs over a tree the base or a task
 * left; and it is all of an install a security scan reads, since the trees
 * an install then puts in are left out of the scan's copy (D-R36b-10). The
 * readiness pre-check calls it in an install's place (R64).
 */
export async function removeDependencyTrees(tree: string, installers: readonly DependencyInstaller[]): Promise<string[]> {
  const removed = await dependencyTrees(tree, treeNamer(installers));
  for (const path of removed) await rm(join(tree, ...path.split('/')), { recursive: true, force: true });
  return removed;
}

/**
 * Replaces every dependency tree in `tree` with the runtime's install of its
 * lockfile, made once per run for each set of inputs (D-R34-08). `tree` is a
 * tree the runtime built for checks to run over. A tree that declares
 * nothing to install keeps no dependency tree at all, so what the base
 * installed never decides a check (D-R34-04).
 */
export async function installInto(ctx: InstallContext, tree: string, base: string, taskId: TaskId | null, station: StationId): Promise<InstallOutcome> {
  const { installers } = ctx.components;
  const isTree = treeNamer(installers);
  await removeDependencyTrees(tree, installers);
  const plan = await planInstall(tree, installers, ctx.policy.installRegistries);
  if (plan.kind === 'none') return { ok: true, install: null, trees: [] };
  if (plan.kind === 'refused') return { ok: false, at: 'plan', reason: `no dependency was installed: ${plan.reason}` };
  const { installer } = plan;
  // A link the base did not hold is a package the change added, under a name the base's install never placed (A-R45-01).
  const added = await linksTheBaseLacks(installer, plan.packages, base);
  if (added.length > 0) {
    const named = added.slice(0, NAMED).join('; ');
    const more = added.length > NAMED ? `; and ${String(added.length - NAMED)} more` : '';
    return { ok: false, at: 'plan', reason: `no dependency was installed: ${installer.lockfile} links ${named}${more}, which the base's ${installer.lockfile} does not, and a change may not add a workspace package where a check loads its dependencies` };
  }

  const inputs = await inputFiles(tree, installer, isTree);
  const key = createHash('sha256');
  key.update(`${installer.stack}\0${installer.image}\0${JSON.stringify(installer.steps)}\0${JSON.stringify(installer.env)}\0${JSON.stringify(installer.stripped)}\0${JSON.stringify(installer.kept)}\n`);
  for (const path of inputs) key.update(`${path}\0${sha256(await readFile(join(tree, ...path.split('/'))))}\n`);
  const dir = installPath(ctx.components.workspaces, ctx.run.id, key.digest('hex'));

  let record: InstallRecord;
  if (await isFile(join(dir, RECORD))) {
    record = JSON.parse(await readFile(join(dir, RECORD), 'utf8')) as InstallRecord;
  } else {
    const made = await install(ctx, plan, inputs, tree, base, dir, taskId, station);
    if (!made.ok) return made;
    record = made.install;
  }
  const trees = await dependencyTrees(join(dir, ROOT), isTree);
  await placeDependencyTrees(join(dir, ROOT), trees, tree);
  return { ok: true, install: record, trees };
}

async function install(
  ctx: InstallContext, plan: Extract<InstallPlan, { kind: 'install' }>, inputs: readonly string[], tree: string, base: string, dir: string, taskId: TaskId | null, station: StationId,
): Promise<{ ok: true; install: InstallRecord } | { ok: false; at: 'provision' | 'install'; reason: string }> {
  const { installer } = plan;
  const { sandbox, workspaces, profile, vault } = ctx.components;
  const site = { vault, runId: ctx.run.id, taskId, station };
  // Built beside its final place and renamed in, so two tasks installing the same inputs at once never share a directory.
  const building = `${dir}.${randomUUID()}`;
  const work = join(building, ROOT);
  let opened: string | null = null;
  let ran: Awaited<ReturnType<typeof runInstall>>;
  try {
    ran = await runInstall({
      plan, tree, inputs, work, sandbox,
      registries: ctx.policy.installRegistries,
      limits: profile === null ? { cpus: 0, memoryMb: 0, pids: 0, wallClockMs: INSTALL_TIMEOUT_MS } : { ...profile.limits, wallClockMs: INSTALL_TIMEOUT_MS },
      user: workspaces.user,
      // The install's sandbox has a proxy: opened in the record before a step runs in it (A-R41-01).
      opened: async (spec) => {
        opened = await openEgress(site, spec);
      },
      // Whatever the install's proxy decided is recorded, as every sandbox's is (D-P14-04).
      closed: (egress) => recordEgress(site, egress, opened),
    });
  } catch (error) {
    await rm(building, { recursive: true, force: true });
    throw error;
  }
  if (!ran.ok) {
    await rm(building, { recursive: true, force: true });
    return { ok: false, at: ran.at, reason: ran.reason };
  }
  const { trees, links } = ran;
  const baseText = (await isFile(join(base, installer.lockfile))) ? await readFile(join(base, installer.lockfile), 'utf8') : null;
  const baseRead = baseText === null ? null : lockedPackages(installer, baseText);
  const record: InstallRecord = {
    stack: installer.stack,
    lockfile: installer.lockfile,
    image: installer.image,
    steps: installer.steps.map((step) => [...step]),
    env: { ...installer.env },
    lockfileSha256: sha256(plan.lockfileText),
    baseLockfileSha256: baseText === null ? null : sha256(baseText),
    lockfileDiff: lockfileDiff(plan.packages, baseRead?.ok === true ? baseRead.packages : []),
    installedTreeSha256: await installedDigest(work, trees),
    links: [...links],
    collectedBy: 'runtime',
  };
  await writeFile(join(building, RECORD), JSON.stringify(record));
  try {
    await rename(building, dir);
  } catch {
    // Another task installed the same inputs first; its install is the same lockfile's, so it is used.
    await rm(building, { recursive: true, force: true });
    if (!(await isFile(join(dir, RECORD)))) throw new Error(`install: ${dir} was neither made by this install nor by another`);
    return { ok: true, install: JSON.parse(await readFile(join(dir, RECORD), 'utf8')) as InstallRecord };
  }
  return { ok: true, install: record };
}
