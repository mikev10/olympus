/**
 * The trees a run is built over, owned by the runtime and by nothing else
 * (D-P6-02). A task never runs over `run.repo`, the author's working copy:
 *
 * - at admission the tree of the run's base commit is read from git's object
 *   store as the run's **base**, and its digest is recorded in the admission
 *   record. Never the working folder: what is untracked or ignored there
 *   (`.env`, `node_modules/`) never reaches a model, and the bytes are the
 *   commit's own, whatever line endings the checkout wrote (#148, #154);
 * - each build attempt gets a pristine **start** tree, base plus the diff
 *   accepted so far, and a **work** copy of it, which is what is mounted;
 * - when the task has ended its **own diff** is `work` against `start`,
 *   compared in process by the adapters' `diffTrees` — never by `git`, whose
 *   repository config an agent can write (D-P8-04);
 * - verification runs over a **tree** built from base and the cumulative
 *   diff, content-addressed by that diff's digest, and the next task starts
 *   from the latest one that passed.
 *
 * The diff is the only channel from a task to anything after it. A write it
 * does not carry does not propagate, whatever a driver reports. A base holds
 * no `.git`, and `.git` is excluded from every diff, so nothing a task
 * writes under one outlives the task.
 *
 * Nothing here is mounted except a `work` copy (rw, to one task) and a tree or
 * a review view (ro). The base, the start copies, and the store's root are
 * never mounted anywhere.
 */
import { createHash } from 'node:crypto';
import { copyFile, cp, lstat, mkdir, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { diffTrees, hashRegularFile, isDependencyTree, isToolCache, walkTree, type WalkOptions } from '@olympus-ai/adapters';
import type { DraftSeat, DraftStation, RunId, TaskId } from '@olympus-ai/core';
import { materialize as materializeCommit, resolveCommit } from '@olympus-ai/readiness';
import type { DiffEntry } from '@olympus-ai/vault';

/** Who a container runs as, and so who every workspace the store hands out must be writable by. */
export interface ContainerUser {
  readonly uid: number;
  readonly gid: number;
}

export interface WorkspaceStore {
  /** Absolute. Outside every mount, outside the Vault, and outside every run's workspace. */
  readonly root: string;
  readonly user: ContainerUser;
}

/** The directory names no diff enters. What is under one is copied into a workspace and never leaves it. */
const EXCLUDED = '.git';

const WALK: WalkOptions = { skipDirectory: () => false };
const DIFF_WALK: WalkOptions = { skipDirectory: (name) => name === EXCLUDED };

function excluded(path: string): boolean {
  return path === EXCLUDED || path.startsWith(`${EXCLUDED}/`) || path.includes(`/${EXCLUDED}/`) || path.endsWith(`/${EXCLUDED}`);
}

/**
 * A store over a directory the runtime owns. On a host with uids the user is
 * the runtime's own, because that is who the copies it makes are writable
 * by; naming any other is refused, since making a tree writable by another
 * uid takes either root or a world-write bit. On a host without uids there is
 * nothing to derive it from, so it must be given (I5).
 */
export function localWorkspaceStore(options: { readonly root: string; readonly user?: ContainerUser }): WorkspaceStore {
  if (!isAbsolute(options.root)) throw new Error(`workspace store: root must be an absolute path, not ${options.root}`);
  const own = process.getuid !== undefined && process.getgid !== undefined ? { uid: process.getuid(), gid: process.getgid() } : undefined;
  const user = options.user ?? own;
  if (user === undefined) {
    throw new Error('workspace store: this host has no uids to derive a container user from, so one must be given');
  }
  if (own !== undefined && (user.uid !== own.uid || user.gid !== own.gid)) {
    throw new Error(
      `workspace store: copies are made by uid ${String(own.uid)} gid ${String(own.gid)}, so a container running as ` +
        `${String(user.uid)}:${String(user.gid)} could not write them; refused rather than made world-writable`,
    );
  }
  return { root: resolve(options.root), user: { uid: user.uid, gid: user.gid } };
}

/** Whether `inner` is `outer` or lies beneath it. */
export function within(outer: string, inner: string): boolean {
  const path = relative(resolve(outer), resolve(inner));
  return path === '' || (!isAbsolute(path) && path.split(sep)[0] !== '..');
}

function runDir(store: WorkspaceStore, runId: RunId): string {
  return join(store.root, runId);
}

export function basePath(store: WorkspaceStore, runId: RunId): string {
  return join(runDir(store, runId), 'base');
}

/**
 * Where each run's locked artifacts are held and verified: its base (R63).
 * Admission writes every supplied artifact there with the bytes it hashed,
 * and a lock writes every approved draft there, so the tree a lock is
 * verified in is the tree every workspace is built from. It is what a host
 * gives its Vault as the artifact root; the checkout a person works in is
 * read at admission and never written.
 */
export function artifactRoots(store: WorkspaceStore): (runId: RunId) => string {
  return (runId) => basePath(store, runId);
}

/** Where the acceptance checks run over the base: a copy of it, so a check never runs over the snapshot every later tree is built from (D-A-BF-01). */
export function baseRunPath(store: WorkspaceStore, runId: RunId): string {
  return join(runDir(store, runId), 'base-run');
}

/**
 * Where one security check scans: a copy of the tree it judges, from which
 * the runtime removes the scanner's in-tree ignore files, and its rules,
 * which the sandbox mounts read-only beside the copy (D-R17-03). `label` is
 * the tree's: `base`, or the digest of the diff the tree was built from;
 * `index` the check's place in the manifest, since an id may hold any character.
 */
export function scanPaths(store: WorkspaceStore, runId: RunId, label: string, index: number): { dir: string; tree: string; config: string } {
  const dir = join(runDir(store, runId), 'scans', label, String(index));
  return { dir, tree: join(dir, 'tree'), config: join(dir, 'config') };
}

/** Where one property check's preload is written for one run of it: under the run's directory, never the Vault (R25). */
export function propertyPaths(store: WorkspaceStore, runId: RunId, label: string, index: number): string {
  return join(runDir(store, runId), 'properties', label, String(index));
}

export function attemptPaths(store: WorkspaceStore, runId: RunId, task: TaskId, iteration: number): { start: string; work: string } {
  const dir = join(runDir(store, runId), 'tasks', `${task}.${String(iteration)}`);
  return { start: join(dir, 'start'), work: join(dir, 'work') };
}

export function treePath(store: WorkspaceStore, runId: RunId, diffSha256: string): string {
  return join(runDir(store, runId), 'trees', diffSha256);
}

/** Where one drafting seat's attempt runs: the tree it was handed, and the copy it works in (R19). */
export function draftPaths(store: WorkspaceStore, runId: RunId, station: DraftStation, seat: DraftSeat, attempt: number): { start: string; work: string } {
  const dir = join(runDir(store, runId), 'drafts', `${station}.${seat}.${String(attempt)}`);
  return { start: join(dir, 'start'), work: join(dir, 'work') };
}

/** Where a test draft's checks run over the base: a copy of it with the draft's files written in (R19). */
/**
 * Where the runtime's install of one set of lockfile inputs lives, keyed by
 * their digest (R34, D-R34-08). Mounted by the install's own sandbox alone,
 * and copied from into a tree the checks run over, never mounted by one.
 */
export function installPath(store: WorkspaceStore, runId: RunId, key: string): string {
  return join(runDir(store, runId), 'installs', key);
}

/**
 * Where the installs every run of this store may reuse are kept (R62). The
 * name opens with a dot, which no run id does, so it is never a run's
 * directory. Read by copy alone: no sandbox mounts it or anything in it.
 */
export function installStorePath(store: WorkspaceStore): string {
  return join(store.root, '.installs');
}

/** Where the store keeps the installs published under one key, each in a directory of its own: the trees a run published, and what it recorded of them. */
export function storedInstallPath(store: WorkspaceStore, key: string): string {
  return join(installStorePath(store), key);
}

export function draftBaseRunPath(store: WorkspaceStore, runId: RunId, draft: string): string {
  return join(runDir(store, runId), 'base-runs', draft);
}

/** Scratch space for one computation over the base, discarded after (R19). */
export function scratchPath(store: WorkspaceStore, runId: RunId, name: string): string {
  return join(runDir(store, runId), 'scratch', name);
}

export function reviewPath(store: WorkspaceStore, runId: RunId, task: TaskId, iteration: number): string {
  return join(runDir(store, runId), 'review', `${task}.${String(iteration)}`);
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** What a diff entry records for an entry's content: a file's bytes, or a link's text. */
async function contentHash(absolute: string): Promise<string> {
  const facts = await lstat(absolute);
  if (facts.isSymbolicLink()) return sha256(`symlink:${await readlink(absolute)}`);
  if (facts.isFile()) return hashRegularFile(absolute);
  throw new Error(`workspace: ${absolute} is neither a file nor a link, and a special file cannot be carried by a diff`);
}

async function present(absolute: string): Promise<boolean> {
  try {
    await lstat(absolute);
    return true;
  } catch {
    return false;
  }
}

/**
 * The first parent of `path` under `root` that is a link, or undefined. A
 * diff path names an entry *in* the tree, and a path beneath a link names
 * whatever the link points at, which may be anywhere on the host. The walk
 * that collects a diff never follows a link, so no honest entry lies beneath
 * one (codex-1).
 */
async function linkedParent(root: string, path: string): Promise<string | undefined> {
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) {
    const facts = await lstat(join(root, ...parts.slice(0, i))).catch(() => null);
    // An absent parent has nothing beneath it, through a link or otherwise.
    if (facts === null) return undefined;
    if (facts.isSymbolicLink()) return parts.slice(0, i).join('/');
  }
  return undefined;
}

/**
 * Whether `path` names a regular file of `root`, reached through no link
 * (R44a, gemini-1). A directory or a link is not one, and neither is a file
 * beneath a linked directory: that path names whatever the link points at,
 * and a change to it is reported under its real spelling, not this one.
 * `lstat` declines to follow the last component alone, so each parent is
 * read on its own.
 */
export async function regularFileIn(root: string, path: string): Promise<boolean> {
  try {
    if ((await linkedParent(root, path)) !== undefined) return false;
    return (await lstat(join(root, ...path.split('/')))).isFile();
  } catch {
    return false;
  }
}

/** Refuses an operation on `path` in `root` that would pass through a link to reach it (I5). */
async function refuseLinkedParent(root: string, path: string, doing: string): Promise<void> {
  const link = await linkedParent(root, path);
  if (link !== undefined) {
    throw new Error(`workspace: refusing to ${doing} ${path}, because its parent ${link} is a link and the path would resolve outside the tree`);
  }
}

/** The content hash of `path` in `root`, or null when it is absent there. A path beneath a link is absent: what it reaches is not in the tree. */
async function hashIn(root: string, path: string): Promise<string | null> {
  if ((await linkedParent(root, path)) !== undefined) return null;
  const absolute = join(root, ...path.split('/'));
  return (await present(absolute)) ? contentHash(absolute) : null;
}

/** A digest of every entry under `root`: its path, its kind, and its content. */
export async function treeDigest(root: string): Promise<string> {
  const entries = await walkTree(root, WALK);
  const hash = createHash('sha256');
  for (const path of [...entries.keys()].sort()) {
    const entry = entries.get(path);
    // Every key came from the map just walked.
    if (entry === undefined) continue;
    if (entry.kind === 'other') throw new Error(`workspace: ${path} is a special file, which cannot be hashed and so cannot be part of a base`);
    hash.update(`${entry.kind}\0${path}\0${await contentHash(entry.absolute)}\n`);
  }
  return hash.digest('hex');
}

/** The digest a bundle records for a diff: over its entries, sorted by path. */
export function diffDigest(diff: readonly DiffEntry[]): string {
  const sorted = [...diff].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return sha256(JSON.stringify(sorted.map(({ path, change, sha256: content }) => [path, change, content])));
}

/**
 * Writes the tree of `commit`, read from the object store of the repository
 * at `checkout`, in as the run's base and returns its digest (D-R36a-04).
 * Blobs are read raw, so no attribute, filter, or `core.autocrlf` of the
 * repository applies. `commit` must be the full object name of a commit; a
 * tree holding a submodule, which a base cannot hold, or a link that could
 * leave the tree, is refused (I5). A run that already has a base is refused:
 * a second snapshot would replace the tree the admission record's digest
 * names. A refusal may leave a partial base, which the caller discards with
 * the run.
 */
export async function snapshotBase(store: WorkspaceStore, runId: RunId, checkout: string, commit: string): Promise<string> {
  const base = basePath(store, runId);
  if (await present(base)) {
    throw new BaseExists(`run ${runId} already has a base at ${base}; refusing to replace it`);
  }
  let resolved: string;
  try {
    resolved = await resolveCommit(checkout, commit);
  } catch (error) {
    throw new BaseRefusal(`${checkout} holds no commit ${commit}: ${reasonOf(error)}`);
  }
  if (resolved !== commit) {
    throw new BaseRefusal(`${commit} names the commit ${resolved}; the base commit is given as its full object name`);
  }
  await mkdir(dirname(base), { recursive: true, mode: 0o700 });
  let skipped: readonly string[];
  try {
    ({ skipped } = await materializeCommit(checkout, resolved, base));
  } catch (error) {
    throw new BaseRefusal(`the tree of ${commit} could not be written as the base: ${reasonOf(error)}`);
  }
  if (skipped.length > 0) {
    throw new BaseRefusal(`the tree of ${commit} holds what a base cannot: ${skipped.join('; ')}`);
  }
  return treeDigest(base);
}

/** Why the base commit could not become the run's base: the request's fault, so admission refuses it (I5). */
export class BaseRefusal extends Error {
  override readonly name: string = 'BaseRefusal';
  constructor(reason: string) {
    super(`workspace: ${reason}`);
  }
}

/**
 * The run already has a base. Refused like any other base, but the base is not this admission's to discard: it may be
 * another admission's of the same id, still running, and one left by an admission that stopped is refused rather than
 * guessed at (gemini-3).
 */
export class BaseExists extends BaseRefusal {
  override readonly name: string = 'BaseExists';
}

function reasonOf(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).replace(/^readiness: /u, '');
}

/** Removes everything the store holds for a run. For a run refused after its base was taken, so a refusal leaves nothing behind. */
export async function discardRun(store: WorkspaceStore, runId: RunId): Promise<void> {
  await rm(runDir(store, runId), { recursive: true, force: true });
}

/**
 * Whether a path lies in a dependency tree: under a `node_modules`, `.venv`,
 * `site-packages`, or `__pycache__` directory at any depth, whatever the
 * run's stack (D-R29-10). Every check runs over the runtime's install of the tree's
 * lockfile (R34), so the runner a suite check starts is no task's; a task's
 * writes there are recorded and escalated, and never carried into the tree
 * the checks judge, or the change could replace its own judge (D-R15-05).
 * Matched in any case: on a case-insensitive filesystem `Node_Modules`
 * written over the base's tree lands in its `node_modules` (D-R15-07).
 */
export function inDependencyTree(path: string): boolean {
  return dependencyIndex(path.split('/')) !== -1;
}

function dependencyIndex(parts: readonly string[]): number {
  return parts.findIndex((part) => isDependencyTree(part));
}

/**
 * The entry a dependency-tree path is recorded under: the package directory
 * it belongs to, `node_modules/vitest` or `node_modules/@scope/pkg`, or the
 * file itself when it sits directly in `node_modules`. One install writes
 * thousands of files; the package is what a person reading the escalation
 * can act on.
 */
export function dependencyEntry(path: string): string {
  const parts = path.split('/');
  const at = dependencyIndex(parts);
  const name = parts[at + 1];
  const scoped = name?.startsWith('@') === true && parts.length > at + 3;
  return parts.slice(0, Math.min(parts.length, at + (scoped ? 3 : 2))).join('/');
}

/**
 * The entries a task's writes in a dependency tree are recorded under
 * (D-R15-05), sorted and each once, leaving out a tool's own cache: a builder
 * that runs its tests writes one on every build, and nothing in it reaches a
 * check (D-R57-03).
 */
export function notCarriedEntries(paths: readonly string[]): string[] {
  return [...new Set(paths.filter(inDependencyTree).map(dependencyEntry))].filter((entry) => !isToolCache(entry)).sort();
}

/** A task's own diff: every path outside `.git` whose content differs between the tree it was handed and the tree it left. */
export async function ownDiff(start: string, work: string): Promise<DiffEntry[]> {
  const changes = await diffTrees(start, work, (path) => !excluded(path), DIFF_WALK);
  const entries: DiffEntry[] = [];
  for (const { path, change } of changes) {
    entries.push({ path, change, sha256: change === 'removed' ? null : await contentHash(join(work, ...path.split('/'))) });
  }
  return entries;
}

/**
 * Folds a task's own diff into the cumulative diff accepted before it, both
 * relative to base. A path the task returned to its base content leaves the
 * cumulative diff, so a tree built from base and the result is the tree the
 * task left.
 */
export async function composeDiff(base: string, accepted: readonly DiffEntry[], own: readonly DiffEntry[]): Promise<DiffEntry[]> {
  const byPath = new Map(accepted.map((entry) => [entry.path, entry]));
  for (const entry of own) {
    const atBase = await hashIn(base, entry.path);
    if (entry.sha256 === null) {
      if (atBase === null) byPath.delete(entry.path);
      else byPath.set(entry.path, { path: entry.path, change: 'removed', sha256: null });
    } else if (atBase === entry.sha256) {
      byPath.delete(entry.path);
    } else {
      byPath.set(entry.path, { path: entry.path, change: atBase === null ? 'added' : 'modified', sha256: entry.sha256 });
    }
  }
  return [...byPath.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * Builds `target` from base and a cumulative diff. The bytes for each changed
 * path come from `sourceOf(path)`, and each is hashed where it lands and held
 * to the diff: a source that changed after the diff was taken is refused,
 * never copied as if it had not.
 *
 * The tree is built beside `target` and moved into place only when it is
 * whole, because a source may be `target` itself: a task that changed
 * nothing has the cumulative diff of the task before it, and so the same
 * content-addressed tree.
 */
export async function materialize(
  store: WorkspaceStore, runId: RunId, target: string, diff: readonly DiffEntry[], sourceOf: (path: string) => string,
): Promise<void> {
  const building = `${target}.building`;
  await rm(building, { recursive: true, force: true });
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  await cp(basePath(store, runId), building, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
  await apply(building, diff, sourceOf);
  await rm(target, { recursive: true, force: true });
  await rename(building, target);
}

async function apply(target: string, diff: readonly DiffEntry[], sourceOf: (path: string) => string): Promise<void> {
  // Each operation is checked where it lands, at the moment it runs: an earlier entry can put a
  // link where a later entry's parent is.
  for (const entry of diff) {
    if (entry.sha256 !== null) continue;
    await refuseLinkedParent(target, entry.path, 'remove');
    await rm(join(target, ...entry.path.split('/')), { recursive: true, force: true });
  }
  for (const entry of diff) {
    if (entry.sha256 === null) continue;
    await refuseLinkedParent(target, entry.path, 'write');
    await refuseLinkedParent(sourceOf(entry.path), entry.path, 'read');
    const destination = join(target, ...entry.path.split('/'));
    const source = join(sourceOf(entry.path), ...entry.path.split('/'));
    await rm(destination, { recursive: true, force: true });
    await mkdir(dirname(destination), { recursive: true });
    const facts = await lstat(source);
    if (facts.isSymbolicLink()) await symlink(await readlink(source), destination);
    else if (facts.isFile()) await copyFile(source, destination);
    else throw new Error(`workspace: ${entry.path} is neither a file nor a link in its source, so it cannot be carried`);
    const landed = await contentHash(destination);
    if (landed !== entry.sha256) {
      throw new Error(`workspace: ${entry.path} is ${landed} where it landed and ${entry.sha256} in the diff; its source changed after the diff was taken`);
    }
  }
}

/** A fresh copy of `source` at `target`. */
export async function copyTree(source: string, target: string): Promise<void> {
  await rm(target, { recursive: true, force: true });
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  await cp(source, target, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
}

/** The content hash of one path in a tree, or null when it is absent. */
export async function hashAt(tree: string, path: string): Promise<string | null> {
  return hashIn(tree, path);
}

/**
 * A fresh tree at `target` holding only `paths`, each copied from `source`
 * and skipped where `source` does not have it.
 */
export async function copyOnly(source: string, target: string, paths: readonly string[]): Promise<void> {
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true, mode: 0o700 });
  for (const path of paths) {
    await refuseLinkedParent(source, path, 'read');
    await refuseLinkedParent(target, path, 'write');
    const from = join(source, ...path.split('/'));
    if (!(await present(from))) continue;
    const to = join(target, ...path.split('/'));
    await mkdir(dirname(to), { recursive: true });
    const facts = await lstat(from);
    if (facts.isSymbolicLink()) await symlink(await readlink(from), to);
    else if (facts.isFile()) await copyFile(from, to);
    else throw new Error(`workspace: ${path} is neither a file nor a link, so it cannot be put in a view`);
  }
}

/**
 * Writes each file's bytes at its path under `root`, replacing what is
 * there, and refuses a path whose parent is a link: the runtime writes
 * approved draft bytes into the trees it owns and nowhere through them (R19).
 */
export async function writeFiles(root: string, files: ReadonlyArray<{ readonly path: string; readonly bytes: Uint8Array }>): Promise<void> {
  for (const file of files) {
    await refuseLinkedParent(root, file.path, 'write');
    const destination = join(root, ...file.path.split('/'));
    await rm(destination, { recursive: true, force: true });
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.bytes);
  }
}

/** Every regular file and link under `root`, as tree-relative paths with `/`, outside `.git`, sorted. */
export async function filesIn(root: string): Promise<string[]> {
  const entries = await walkTree(root, DIFF_WALK);
  return [...entries.entries()].filter(([, entry]) => entry.kind !== 'other').map(([path]) => path).sort();
}

/** Whether `path` names anything under `root`, a link included. */
export async function existsIn(root: string, path: string): Promise<boolean> {
  return present(join(root, ...path.split('/')));
}

/**
 * Whether `path` names anything under `root`, read strictly (R104, review
 * gemini-1). Absent only where the file system says the path, or one of its
 * parents, is absent; a parent that is a file or a link, or a lookup that
 * fails any other way, throws. `existsIn` answers false to all of those, so a
 * tree holding a file where the path's directory would be reads as not
 * holding the path, where nothing could be written under it either.
 */
export async function entryIn(root: string, path: string): Promise<boolean> {
  const parts = path.split('/');
  for (const [i] of parts.entries()) {
    const at = parts.slice(0, i + 1);
    let facts;
    try {
      facts = await lstat(join(root, ...at));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
    if (i < parts.length - 1 && !facts.isDirectory()) {
      throw new Error(`workspace: ${at.join('/')} is ${facts.isSymbolicLink() ? 'a link' : 'not a directory'}, so whether ${path} is under it cannot be read`);
    }
  }
  return true;
}

/**
 * Removes from `root` every entry whose tree-relative path `withheld` matches
 * (D-A-TR-04). For a tree a model is handed: what is removed is never there
 * to read, and since a task's change is its work copy against its start copy,
 * a path removed from both is never in it, as a deletion or otherwise.
 */
export async function omitPaths(root: string, withheld: (path: string) => boolean): Promise<void> {
  const entries = await walkTree(root, WALK);
  for (const path of [...entries.keys()].sort()) {
    if (!withheld(path)) continue;
    await refuseLinkedParent(root, path, 'remove');
    await rm(join(root, ...path.split('/')), { recursive: true, force: true });
  }
}
