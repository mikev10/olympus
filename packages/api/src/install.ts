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
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  dependencyTrees, frameworkPackage, frameworkPackagesDiffer, inputFiles, isDependencyTree, linksOf, lockedPackages, ownProcessInputs, placeDependencyTrees, planInstall,
  removeDependencyTrees, runInstall, treeNamer, type DependencyInstaller, type InstallPlan, type LockedPackage, type TestFrameworkAdapter,
} from '@olympus-ai/adapters';
import type { Policy, Run, StationId, TaskId } from '@olympus-ai/core';
import type { InstallRecord } from '@olympus-ai/vault';
import { openEgress, recordEgress } from './decisions.js';
import type { BuiltGraph, SandboxProfile } from './graph.js';
import { installPath, storedInstallPath, treeDigest } from './workspace.js';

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

/**
 * Why no suite check may start over `tree`, or null where one may (A-R50-01):
 * the lockfile entries the base's test framework installs from, with all
 * they depend on and every package its own process is configured to load,
 * are not the same in `tree`'s lockfile as in the base's, by key and hash.
 * A suite check judged by packages the change pinned is judged by an
 * artifact it can write (I3), and no diff shows what another hash installs,
 * so this refuses where a changed own-process file escalates. A base whose
 * lockfile is missing or does not read, and a configuration that cannot be
 * read, hold nothing, and refuse too (I5). A tree that installs nothing, and
 * a framework no lockfile installs (Go's), hold nothing to compare.
 */
export async function frameworkUnheld(
  installers: readonly DependencyInstaller[], tree: string, base: string, runner: TestFrameworkAdapter | null, registries: readonly string[],
): Promise<string | null> {
  const framework = runner === null ? null : frameworkPackage(runner);
  if (runner === null || framework === null) return null;
  const plan = await planInstall(tree, installers, registries);
  if (plan.kind !== 'install') return null;
  const lockfile = plan.installer.lockfile;
  const why = (reason: string): string => `the test framework's packages cannot be held to the base's: ${reason}; a suite check runs the base's framework or nothing`;
  if (!(await isFile(join(base, lockfile)))) return why(`the base has no ${lockfile}`);
  const read = lockedPackages(plan.installer, await readFile(join(base, lockfile), 'utf8'));
  if (!read.ok) return why(`the base's ${lockfile} does not read (${read.reason})`);
  let loaded: readonly string[];
  try {
    loaded = (await ownProcessInputs(base, runner)).packages;
  } catch (error) {
    return why(error instanceof Error ? error.message : String(error));
  }
  const differs = frameworkPackagesDiffer(plan.installer, plan.packages, read.packages, [framework, ...loaded]);
  return differs === null ? null : `the test framework's packages are not the base's: ${differs}; a suite check runs the base's framework or nothing`;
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

/**
 * Whether the dependency trees in `tree` are the ones `install` records, or,
 * where nothing was installed, whether there are none (R32): what verify ran
 * its checks over, held to the bundle that records it.
 */
export async function installedIntact(tree: string, install: Pick<InstallRecord, 'installedTreeSha256'> | null): Promise<boolean> {
  const trees = await dependencyTrees(tree, isDependencyTree);
  if (install === null) return trees.length === 0;
  return (await installedDigest(tree, trees)) === install.installedTreeSha256;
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
  const hash = createHash('sha256');
  hash.update(`${STORE_FORMAT}\0${installer.stack}\0${installer.image}\0${JSON.stringify(installer.steps)}\0${JSON.stringify(installer.env)}\0${JSON.stringify(installer.stripped)}\0${JSON.stringify(installer.kept)}\n`);
  for (const path of inputs) hash.update(`${path}\0${sha256(await readFile(join(tree, ...path.split('/'))))}\n`);
  // The hosts the install may ask are part of what it is: a run granted other hosts does not take an install it could not have made (I4).
  hash.update(`registries\0${JSON.stringify([...ctx.policy.installRegistries].sort())}\n`);
  const key = hash.digest('hex');
  const dir = installPath(ctx.components.workspaces, ctx.run.id, key);

  let record: InstallRecord;
  if (await isFile(join(dir, RECORD))) {
    record = await ownRecord(ctx, dir);
  } else {
    // An install an earlier run published under this key is copied in and checked; anything short of that installs afresh (R62).
    const adopted = await adopt(ctx, plan, key, dir, base, isTree);
    if (adopted !== null) {
      record = adopted;
    } else {
      const made = await install(ctx, plan, inputs, tree, base, dir, taskId, station);
      if (!made.ok) return made;
      record = made.install;
      await publish(ctx, key, dir, record);
    }
  }
  const trees = await dependencyTrees(join(dir, ROOT), isTree);
  await placeDependencyTrees(join(dir, ROOT), trees, tree);
  return { ok: true, install: record, trees };
}

/**
 * Part of every key. An install is reused only under the key it was made
 * under, so a change to what the store holds changes this, and every
 * install published before it stops matching (R62).
 */
const STORE_FORMAT = 'install-store:2';

/** A run id, as the Vault reads one: what a published install must name as its maker to be recorded. */
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * What the store keeps beside an install's trees: the install's own facts,
 * and nothing of the base of the run that made it. A run that takes the
 * install diffs the lockfile against its own base.
 */
type StoredInstall = Pick<InstallRecord, 'stack' | 'lockfile' | 'image' | 'steps' | 'env' | 'lockfileSha256' | 'installedTreeSha256' | 'madeInRun'>;

/** The record of an install this run already holds. One written before installs named their maker was made by this run: nothing was shared then. */
async function ownRecord(ctx: InstallContext, dir: string): Promise<InstallRecord> {
  const read = JSON.parse(await readFile(join(dir, RECORD), 'utf8')) as Omit<InstallRecord, 'madeInRun'> & { readonly madeInRun?: InstallRecord['madeInRun'] };
  return { ...read, madeInRun: read.madeInRun ?? ctx.run.id };
}

/** The lockfile's hash and diff against this run's base, which are the run's and never the store's. */
async function againstBase(plan: Extract<InstallPlan, { kind: 'install' }>, base: string): Promise<Pick<InstallRecord, 'lockfileSha256' | 'baseLockfileSha256' | 'lockfileDiff'>> {
  const { installer } = plan;
  const baseText = (await isFile(join(base, installer.lockfile))) ? await readFile(join(base, installer.lockfile), 'utf8') : null;
  const baseRead = baseText === null ? null : lockedPackages(installer, baseText);
  return {
    lockfileSha256: sha256(plan.lockfileText),
    baseLockfileSha256: baseText === null ? null : sha256(baseText),
    lockfileDiff: lockfileDiff(plan.packages, baseRead?.ok === true ? baseRead.packages : []),
  };
}

/** What a published install recorded, or null when it is not a record of exactly this plan's install. */
function storedFor(text: string, plan: Extract<InstallPlan, { kind: 'install' }>): StoredInstall | null {
  const { installer } = plan;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const read = parsed as Partial<StoredInstall>;
  const { stack, lockfile, image, steps, env, lockfileSha256, installedTreeSha256, madeInRun } = read;
  if (stack !== installer.stack || lockfile !== installer.lockfile || image !== installer.image) return null;
  if (JSON.stringify(steps) !== JSON.stringify(installer.steps) || JSON.stringify(env) !== JSON.stringify(installer.env)) return null;
  if (steps === undefined || env === undefined || lockfileSha256 !== sha256(plan.lockfileText)) return null;
  if (typeof installedTreeSha256 !== 'string' || typeof madeInRun !== 'string' || !RUN_ID.test(madeInRun)) return null;
  return { stack, lockfile, image, steps, env, lockfileSha256, installedTreeSha256, madeInRun };
}

/** The installs published under a key, oldest name first: every directory there but one being built or removed, whose names hold a dot. */
async function publications(entry: string): Promise<string[]> {
  const found = await readdir(entry, { withFileTypes: true }).catch(() => []);
  return found.filter((e) => e.isDirectory() && !e.name.includes('.')).map((e) => join(entry, e.name)).sort();
}

/**
 * Takes an install the store holds under `key` as this run's own: copied
 * into the run's directory, and kept only when the copy's trees hash to the
 * digest the install was published with. The copy is what is checked, so
 * what a check later loads is what was verified, whatever becomes of the
 * store.
 *
 * Each publication has a directory of its own, under a name no other ever
 * has, and is never written after it is renamed in. So the record and the
 * trees read from one such path are one publication's, or the copy fails:
 * a run cannot record one run as the maker of trees another published.
 * A publication that is not exactly this install is removed, by that path,
 * since it would fail every later run the same way, and the next is tried.
 * Null when none verifies, and the caller installs afresh (I5).
 */
async function adopt(
  ctx: InstallContext, plan: Extract<InstallPlan, { kind: 'install' }>, key: string, dir: string, base: string, isTree: (name: string) => boolean,
): Promise<InstallRecord | null> {
  for (const stored of await publications(storedInstallPath(ctx.components.workspaces, key))) {
    const building = `${dir}.${randomUUID()}`;
    const record = await copied(plan, stored, building, base, isTree);
    if (record === null) {
      await rm(building, { recursive: true, force: true });
      await discard(stored);
      continue;
    }
    try {
      await rename(building, dir);
    } catch {
      // Another task of this run took or made the same install first, and the run uses one.
      await rm(building, { recursive: true, force: true });
      if (!(await isFile(join(dir, RECORD)))) throw new Error(`install: ${dir} was neither taken from the store by this task nor made by another`);
      return ownRecord(ctx, dir);
    }
    return record;
  }
  return null;
}

/** Copies one publication to `building` and returns this run's record of it, or null when its record or the copy does not verify. */
async function copied(
  plan: Extract<InstallPlan, { kind: 'install' }>, stored: string, building: string, base: string, isTree: (name: string) => boolean,
): Promise<InstallRecord | null> {
  try {
    const facts = storedFor(await readFile(join(stored, RECORD), 'utf8'), plan);
    if (facts === null) return null;
    await mkdir(building, { recursive: true, mode: 0o700 });
    await cp(join(stored, ROOT), join(building, ROOT), { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
    const trees = await dependencyTrees(join(building, ROOT), isTree);
    if ((await installedDigest(join(building, ROOT), trees)) !== facts.installedTreeSha256) return null;
    const record: InstallRecord = {
      stack: facts.stack, lockfile: facts.lockfile, image: facts.image, steps: facts.steps, env: facts.env,
      ...(await againstBase(plan, base)),
      installedTreeSha256: facts.installedTreeSha256,
      links: linksOf(plan.packages),
      madeInRun: facts.madeInRun,
      collectedBy: 'runtime',
    };
    await writeFile(join(building, RECORD), JSON.stringify(record));
    return record;
  } catch {
    // A publication that cannot be read or copied whole is one that did not verify.
    return null;
  }
}

/** Removes one publication: renamed first to a name no reader lists, so none finds it half removed. */
async function discard(stored: string): Promise<void> {
  const aside = `${stored}.${randomUUID()}.gone`;
  try {
    await rename(stored, aside);
  } catch {
    // Already gone, or another run is removing it.
    return;
  }
  await rm(aside, { recursive: true, force: true });
}

/**
 * Publishes the install this run made for later runs to take: a copy of its
 * trees and what it recorded of them, built under a name no reader lists and
 * renamed to one no publication has had. A store that cannot be written
 * leaves the run with its own install, which is all it had before there was
 * a store; every record still names the run that made its install, so a
 * store nothing is ever taken from is visible.
 */
async function publish(ctx: InstallContext, key: string, dir: string, record: InstallRecord): Promise<void> {
  // An install taken from the store is already there.
  if (record.madeInRun !== ctx.run.id) return;
  const entry = storedInstallPath(ctx.components.workspaces, key);
  if ((await publications(entry)).length > 0) return;
  const name = randomUUID();
  const building = join(entry, `${name}.building`);
  const facts: StoredInstall = {
    stack: record.stack, lockfile: record.lockfile, image: record.image, steps: record.steps, env: record.env,
    lockfileSha256: record.lockfileSha256, installedTreeSha256: record.installedTreeSha256, madeInRun: record.madeInRun,
  };
  try {
    await mkdir(building, { recursive: true, mode: 0o700 });
    await cp(join(dir, ROOT), join(building, ROOT), { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
    await writeFile(join(building, RECORD), JSON.stringify(facts));
    await rename(building, join(entry, name));
  } catch {
    await rm(building, { recursive: true, force: true }).catch(() => undefined);
  }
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
  const record: InstallRecord = {
    stack: installer.stack,
    lockfile: installer.lockfile,
    image: installer.image,
    steps: installer.steps.map((step) => [...step]),
    env: { ...installer.env },
    ...(await againstBase(plan, base)),
    installedTreeSha256: await installedDigest(work, trees),
    links: [...links],
    madeInRun: ctx.run.id,
    collectedBy: 'runtime',
  };
  await writeFile(join(building, RECORD), JSON.stringify(record));
  try {
    await rename(building, dir);
  } catch {
    // Another task installed the same inputs first; its install is the same lockfile's, so it is used.
    await rm(building, { recursive: true, force: true });
    if (!(await isFile(join(dir, RECORD)))) throw new Error(`install: ${dir} was neither made by this install nor by another`);
    return { ok: true, install: await ownRecord(ctx, dir) };
  }
  return { ok: true, install: record };
}
