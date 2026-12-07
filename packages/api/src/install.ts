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
import { cp, mkdir, readdir, readFile, readlink, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { UNSUPPORTED_LOCKFILES, VCS_DIRECTORIES, type DependencyInstaller, type LockedLink, type LockedPackage } from '@olympus-ai/adapters';
import type { Policy, Run, StationId, TaskId } from '@olympus-ai/core';
import type { SandboxHandle, SandboxSpec } from '@olympus-ai/sandbox';
import type { InstallRecord } from '@olympus-ai/vault';
import { parseAllDocuments, stringify as stringifyYaml, visit, type Document } from 'yaml';
import { openEgress, recordEgress } from './decisions.js';
import type { BuiltGraph, SandboxProfile } from './graph.js';
import { installPath, treeDigest } from './workspace.js';

/** An install's wall clock. A lockfile that takes longer is not installed and its checks do not start. */
export const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;

/** What a tree declares to install: nothing, an installer's lockfile, or a reason it cannot be installed. */
export type InstallPlan =
  | { readonly kind: 'none' }
  | { readonly kind: 'install'; readonly installer: DependencyInstaller; readonly lockfileText: string; readonly packages: readonly LockedPackage[] }
  | { readonly kind: 'refused'; readonly reason: string };

async function isFile(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isFile() === true;
}

function sha256(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * What a YAML parser can read into a document that another reads
 * differently: an anchor, an alias, a merge key, an explicit tag. This
 * parser leaves a merge key as a key named `<<`, and pnpm's expands it, so a
 * lockfile could list its packages under one and show the runtime none (run
 * in the pinned image, external review of R84, codex-1, gemini-5). A file
 * the runtime reads for an installer is refused unless it has none of them.
 */
function notPlain(document: Document): string | null {
  let found: string | null = null;
  visit(document, {
    Alias: () => {
      found = 'an alias';
      return visit.BREAK;
    },
    Pair: (_, pair) => {
      if ((pair.key as { value?: unknown } | null)?.value !== '<<') return undefined;
      found = 'a merge key';
      return visit.BREAK;
    },
    Node: (_, node) => {
      if (node.anchor === undefined && node.tag === undefined) return undefined;
      found = node.anchor === undefined ? 'an explicit tag' : 'an anchor';
      return visit.BREAK;
    },
  });
  return found;
}

/** The one plain YAML document `text` holds, as data; a refusal names why there is none. */
function plainYaml(name: string, text: string, count = 0): { ok: true; document: unknown } | { ok: false; reason: string } {
  const documents = parseAllDocuments(text);
  const broken = documents.flatMap((d) => d.errors)[0];
  if (broken !== undefined) return { ok: false, reason: `${name} is not YAML: ${broken.message}` };
  const [document] = documents;
  if (documents.length !== 1 || document === undefined) return { ok: false, reason: `${name} holds ${String(count + documents.length)} YAML documents, and one that is not read is not skipped` };
  const odd = notPlain(document);
  if (odd !== null) return { ok: false, reason: `${name} uses ${odd}, which one YAML parser reads differently from another, so what the runtime read of it is not what is installed from it` };
  return { ok: true, document: document.toJS() as unknown };
}

const DOCUMENT_START = '---\n';
const DOCUMENT_SEPARATOR = '\n---\n';

/**
 * A lockfile's documents, split where pnpm 12 splits them and nowhere else
 * (its `yaml_documents.rs`, read at the pinned version, and run in the
 * pinned image): a file that opens with `---` holds the package manager's
 * document up to the next line that is `---`, and the project's after it;
 * any other file is the project's document whole. Each part is then one
 * plain document or the file is refused, so the runtime and pnpm never
 * disagree on which document is the project's (external review of R84,
 * codex-7).
 */
function lockfileDocuments(name: string, written: string): { ok: true; documents: unknown[] } | { ok: false; reason: string } {
  const text = written.replace(/^\uFEFF/u, '').replaceAll('\r\n', '\n');
  let parts = [text];
  if (text.startsWith(DOCUMENT_START)) {
    const rest = text.slice(DOCUMENT_START.length);
    const at = rest.indexOf(DOCUMENT_SEPARATOR);
    if (at === -1) return { ok: false, reason: `${name} opens with a document marker and holds no second document, which pnpm reads as no lockfile at all` };
    parts = [rest.slice(0, at), rest.slice(at + DOCUMENT_SEPARATOR.length)];
  }
  const documents: unknown[] = [];
  for (const part of parts) {
    const read = plainYaml(name, part, parts.length - 1);
    if (!read.ok) return read;
    documents.push(read.document);
  }
  return { ok: true, documents };
}

/** A lockfile's packages, read by the installer from the document the runtime parsed (D-R34-07). */
export function lockedPackages(installer: DependencyInstaller, text: string): ReturnType<DependencyInstaller['packages']> {
  if (installer.format === 'yaml-documents') {
    const read = lockfileDocuments(installer.lockfile, text);
    return read.ok ? installer.packages(read.documents) : read;
  }
  if (installer.format === 'yaml') {
    const read = plainYaml(installer.lockfile, text);
    return read.ok ? installer.packages(read.document) : read;
  }
  if (installer.format === 'text') return installer.packages(text);
  let document: unknown;
  try {
    document = JSON.parse(text) as unknown;
  } catch (error) {
    return { ok: false, reason: `${installer.lockfile} is not JSON:${error instanceof Error ? error.message : String(error)}` };
  }
  return installer.packages(document);
}

/** At most this many packages are named in a refusal; the rest are counted. */
const NAMED = 5;

/**
 * What `tree` declares to install, read from its root alone (D-R34-04): one
 * lockfile an installer reads, with a registry granted and every package
 * hashed, or nothing to install when the root holds neither a lockfile nor a
 * manifest any installer reads. Anything else is a refusal naming what was
 * found.
 */
export async function planInstall(tree: string, installers: readonly DependencyInstaller[], registries: readonly string[]): Promise<InstallPlan> {
  const names = [...new Set([...installers.map((i) => i.lockfile), ...UNSUPPORTED_LOCKFILES])];
  const found: string[] = [];
  for (const name of names) if (await isFile(join(tree, name))) found.push(name);
  if (found.length > 1) return { kind: 'refused', reason: `the tree holds ${found.join(' and ')}; which one installs it is not decided` };
  const [lockfile] = found;
  if (lockfile === undefined) {
    const manifests = [...new Set(installers.map((i) => i.manifest))];
    for (const manifest of manifests) {
      if (await isFile(join(tree, manifest))) return { kind: 'refused', reason: `the tree holds ${manifest} and no lockfile, so its dependencies cannot be installed as pinned` };
    }
    return { kind: 'none' };
  }
  const installer = installers.find((i) => i.lockfile === lockfile);
  if (installer === undefined) return { kind: 'refused', reason: `${lockfile} is a lockfile no installer reads` };
  if (registries.length === 0) {
    return { kind: 'refused', reason: `the tree holds ${lockfile}, and policy grants no registry the install may reach (installRegistries is empty), so nothing is installed` };
  }
  const lockfileText = await readFile(join(tree, lockfile), 'utf8');
  const read = lockedPackages(installer, lockfileText);
  if (!read.ok) return { kind: 'refused', reason: read.reason };
  const unverifiable = read.packages.filter((p) => p.unverifiable !== null);
  if (unverifiable.length > 0) {
    const named = unverifiable.slice(0, NAMED).map((p) => `${p.key} (${p.unverifiable ?? ''})`).join('; ');
    const more = unverifiable.length > NAMED ? `; and ${String(unverifiable.length - NAMED)} more` : '';
    return { kind: 'refused', reason: `${lockfile} does not pin every package by a hash an install can verify: ${named}${more}` };
  }
  return { kind: 'install', installer, lockfileText, packages: read.packages };
}

/** Whether a directory name is one of the dependency trees `installers` write, in any case (D-R15-07). */
function treeNamer(installers: readonly DependencyInstaller[]): (name: string) => boolean {
  const names = new Set(installers.flatMap((i) => i.trees.map((t) => t.toLowerCase())));
  return (name) => names.has(name.toLowerCase());
}

/**
 * Every dependency tree under `root`, by its path relative to it, outside VCS
 * directories. Not entered. A link named as a tree is one too: Node resolves
 * through it as through a directory, so it is removed with the rest
 * (external review, gemini-1).
 */
async function dependencyTrees(root: string, isTree: (name: string) => boolean, at = ''): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(join(root, ...at.split('/').filter(Boolean)), { withFileTypes: true })) {
    if (VCS_DIRECTORIES.has(entry.name)) continue;
    const path = at === '' ? entry.name : `${at}/${entry.name}`;
    if (isTree(entry.name) && (entry.isDirectory() || entry.isSymbolicLink())) out.push(path);
    else if (entry.isDirectory()) out.push(...(await dependencyTrees(root, isTree, path)));
  }
  return out;
}

/**
 * The first link under the install's trees that is neither inside them nor
 * one `declared`, as `path -> target`, or null. A link out of the install
 * resolves, in the tree the checks run over, to code the change can write,
 * which no lockfile hash covers (external review, codex-1, gemini-2,
 * gemini-3). The links a lockfile declares to its workspace's members are the
 * exception, each at its own path and to its own member (A-R45-01); a link
 * that reaches a member through one of them, as a `.bin` entry for a
 * member's command would, is refused with the rest, so no member's file
 * becomes a command a check runs by name.
 */
async function linkOut(root: string, trees: readonly string[], declared: readonly LockedLink[]): Promise<string | null> {
  const under = (absolute: string, path: string): boolean => {
    const base = resolve(root, ...path.split('/'));
    return absolute === base || absolute.startsWith(`${base}${sep}`);
  };
  const members = new Map(declared.map((link) => [link.path, resolve(root, ...link.target.split('/'))]));
  const inside = (absolute: string): boolean => trees.some((t) => under(absolute, t)) && !declared.some((link) => under(absolute, link.path));
  const walk = async (at: string): Promise<string | null> => {
    for (const entry of await readdir(join(root, ...at.split('/')), { withFileTypes: true })) {
      const path = `${at}/${entry.name}`;
      const absolute = join(root, ...path.split('/'));
      if (entry.isSymbolicLink()) {
        const target = await readlink(absolute);
        const to = isAbsolute(target) ? null : resolve(dirname(absolute), target);
        if (to !== null && members.get(path) === to) continue;
        if (to === null || !inside(to)) return `${path} -> ${target}`;
      } else if (entry.isDirectory()) {
        const found = await walk(path);
        if (found !== null) return found;
      }
    }
    return null;
  };
  for (const tree of trees) {
    const found = await walk(tree);
    if (found !== null) return found;
  }
  return null;
}

/**
 * The first link `declared` that the install did not write, as
 * `path -> target`, or null. The evidence names every declared link, so one
 * the installer left out, or wrote as a directory, would be recorded as
 * installed when it is not (external review, codex-4; D-R45-04).
 */
async function linkUnwritten(root: string, declared: readonly LockedLink[]): Promise<string | null> {
  for (const link of declared) {
    const absolute = join(root, ...link.path.split('/'));
    const target = await readlink(absolute).catch(() => null);
    const to = target === null || isAbsolute(target) ? null : resolve(dirname(absolute), target);
    if (to !== resolve(root, ...link.target.split('/'))) return `${link.path} -> ${link.target}`;
  }
  return null;
}

/** The fields of an installed package's manifest that name what its code loads. */
const DEPENDED = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const;

/**
 * The first installed package whose own manifest depends on a name a
 * `declared` link carries, as `<package> depends on <name>, which <link>
 * links to <member>`, or null. The lockfile's record of what a package
 * depends on is the change's to write, and an installer does not check it
 * against the package: with the name left out there, the package is
 * installed and its code loads the member (external review, codex-1,
 * gemini-2; D-R45-04). The manifest read here is the installed one, whose
 * bytes the lockfile's hash covers. A package is a directory directly under
 * a dependency tree's `node_modules`, or under a scope there; links are not
 * followed, so a member is never read as one. A manifest that does not read
 * is named, never skipped.
 */
async function dependsOnALink(root: string, trees: readonly string[], declared: readonly LockedLink[], manifest: string): Promise<string | null> {
  if (declared.length === 0) return null;
  const linked = new Map<string, LockedLink>();
  for (const link of declared) {
    const at = link.path.lastIndexOf('node_modules/');
    linked.set(at < 0 ? link.path : link.path.slice(at + 'node_modules/'.length), link);
  }
  const packageAt = async (path: string): Promise<string | null> => {
    const bytes = await readFile(join(root, ...path.split('/'), manifest), 'utf8').catch(() => null);
    if (bytes === null) return null;
    let document: unknown;
    try {
      document = JSON.parse(bytes) as unknown;
    } catch {
      document = null;
    }
    if (typeof document !== 'object' || document === null || Array.isArray(document)) return `${path}/${manifest} is not a JSON object, so what ${path} depends on cannot be read`;
    for (const field of DEPENDED) {
      const names = (document as Record<string, unknown>)[field];
      if (typeof names !== 'object' || names === null) continue;
      for (const name of Object.keys(names)) {
        const link = linked.get(name);
        if (link !== undefined) return `${path} depends on ${name}, which ${link.path} links to ${link.target}`;
      }
    }
    return null;
  };
  const walk = async (at: string, holdsPackages: boolean): Promise<string | null> => {
    for (const entry of await readdir(join(root, ...at.split('/')), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const path = `${at}/${entry.name}`;
      const scope = holdsPackages && entry.name.startsWith('@');
      if (holdsPackages && !scope) {
        const found = await packageAt(path);
        if (found !== null) return found;
      }
      const found = await walk(path, scope || entry.name === 'node_modules');
      if (found !== null) return found;
    }
    return null;
  };
  for (const tree of trees) {
    const found = await walk(tree, tree === 'node_modules' || tree.endsWith('/node_modules'));
    if (found !== null) return found;
  }
  return null;
}

/** Every file the installer reads that `tree` holds: its root files, and its nested manifest in every directory outside a dependency tree. */
async function inputFiles(tree: string, installer: DependencyInstaller, isTree: (name: string) => boolean): Promise<string[]> {
  const files: string[] = [];
  for (const name of installer.files) if (await isFile(join(tree, name))) files.push(name);
  const nested = installer.nested;
  if (nested === null) return files;
  const walk = async (at: string): Promise<void> => {
    for (const entry of await readdir(join(tree, ...at.split('/')), { withFileTypes: true })) {
      if (!entry.isDirectory() || VCS_DIRECTORIES.has(entry.name) || isTree(entry.name)) continue;
      const path = at === '' ? entry.name : `${at}/${entry.name}`;
      if (await isFile(join(tree, path, nested))) files.push(`${path}/${nested}`);
      await walk(path);
    }
  };
  await walk('');
  return files.sort();
}

/**
 * The bytes of `path` as the install reads it: a manifest with the fields its
 * installer names removed, anything else as it is (A-R45-01). A manifest that
 * is not a JSON object cannot have a field removed and is refused, never
 * copied as written.
 */
export function installInput(installer: DependencyInstaller, path: string, bytes: Buffer): { readonly ok: true; readonly bytes: Buffer } | { readonly ok: false; readonly reason: string } {
  if (installer.kept !== null && path === installer.kept.file) return keptSettings(installer.kept, bytes);
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (installer.stripped.length === 0 || (name !== installer.manifest && name !== installer.nested)) return { ok: true, bytes };
  let document: unknown;
  try {
    document = JSON.parse(bytes.toString('utf8')) as unknown;
  } catch {
    document = null;
  }
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    return { ok: false, reason: `${path} is not a JSON object, so its ${installer.stripped.join(', ')} cannot be removed before the install reads it` };
  }
  const kept = Object.fromEntries(Object.entries(document).filter(([field]) => !installer.stripped.includes(field)));
  return { ok: true, bytes: Buffer.from(JSON.stringify(kept)) };
}

/**
 * A settings file as the install reads it: a mapping of the keys its
 * installer keeps and nothing else (A-R84-01). Its package manager reads
 * settings there that no lockfile hash covers, so a key the installer does
 * not name never reaches the install's sandbox. A file that does not parse,
 * or is not a mapping, has no keys to choose among and is refused.
 */
function keptSettings(kept: NonNullable<DependencyInstaller['kept']>, bytes: Buffer): ReturnType<typeof installInput> {
  const read = plainYaml(kept.file, bytes.toString('utf8'));
  if (!read.ok) return { ok: false, reason: `${read.reason}; the keys an install keeps cannot be read from it` };
  const { document } = read;
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    return { ok: false, reason: `${kept.file} is not a YAML mapping, so the keys an install keeps cannot be read from it` };
  }
  const held = Object.fromEntries(Object.entries(document).filter(([key]) => kept.keys.includes(key)));
  return { ok: true, bytes: Buffer.from(stringifyYaml(held)) };
}

/** The links `packages` declares to workspace members, by path. */
function linksOf(packages: readonly LockedPackage[]): LockedLink[] {
  return packages.flatMap((p) => (p.link === null ? [] : [{ path: p.link.path, target: p.link.target }])).sort((a, b) => a.path.localeCompare(b.path));
}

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
  for (const path of trees) {
    await cp(join(dir, ROOT, ...path.split('/')), join(tree, ...path.split('/')), { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
  }
  return { ok: true, install: record, trees };
}

async function install(
  ctx: InstallContext, plan: Extract<InstallPlan, { kind: 'install' }>, inputs: readonly string[], tree: string, base: string, dir: string, taskId: TaskId | null, station: StationId,
): Promise<{ ok: true; install: InstallRecord } | { ok: false; at: 'provision' | 'install'; reason: string }> {
  const { installer } = plan;
  const { sandbox, workspaces, profile, vault } = ctx.components;
  // Built beside its final place and renamed in, so two tasks installing the same inputs at once never share a directory.
  const building = `${dir}.${randomUUID()}`;
  const work = join(building, ROOT);
  await mkdir(work, { recursive: true, mode: 0o700 });
  for (const path of inputs) {
    const target = join(work, ...path.split('/'));
    await mkdir(dirname(target), { recursive: true });
    const input = installInput(installer, path, await readFile(join(tree, ...path.split('/'))));
    if (!input.ok) {
      await rm(building, { recursive: true, force: true });
      return { ok: false, at: 'install', reason: `the install from ${installer.lockfile} did not run: ${input.reason}` };
    }
    await writeFile(target, input.bytes);
  }
  const spec: SandboxSpec = {
    image: installer.image,
    mounts: { workspace: { source: work, target: '/workspace', mode: 'rw' }, others: [] },
    // The install's egress is the registries policy grants, and no other sandbox's is (A-R34-01).
    egress: { mode: 'allowlist', allow: [...ctx.policy.installRegistries] },
    limits: profile === null ? { cpus: 0, memoryMb: 0, pids: 0, wallClockMs: INSTALL_TIMEOUT_MS } : { ...profile.limits, wallClockMs: INSTALL_TIMEOUT_MS },
    user: { ...workspaces.user },
  };
  let handle: SandboxHandle;
  try {
    handle = await sandbox.provision(spec);
  } catch (error) {
    await rm(building, { recursive: true, force: true });
    return { ok: false, at: 'provision', reason: `the install's sandbox could not be provisioned: ${error instanceof Error ? error.message : String(error)}` };
  }
  // The install's sandbox has a proxy: opened in the record before a step runs in it (A-R41-01).
  let opened: string | null;
  try {
    opened = await openEgress({ vault, runId: ctx.run.id, taskId, station }, spec);
  } catch (error) {
    await sandbox.destroy(handle).catch(() => undefined);
    await rm(building, { recursive: true, force: true });
    throw error;
  }
  let failed: string | undefined;
  try {
    // Each step in turn, in the one sandbox, stopping at the first that fails (A-R29-02).
    for (const [index, step] of installer.steps.entries()) {
      const exec = await sandbox.exec(handle, [...step], { env: { ...installer.env } });
      if (exec.exitCode === 0) continue;
      const cause = installer.failure(`${exec.stdout}\n${exec.stderr}`) ?? `step ${String(index + 1)} of ${String(installer.steps.length)} (${step[0]}) exited ${String(exec.exitCode)}`;
      failed = `the install from ${installer.lockfile} failed: ${cause}`;
      break;
    }
  } catch (error) {
    failed = `the install from ${installer.lockfile} did not run: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    // Whatever the install's proxy decided is recorded, as every sandbox's is (D-P14-04).
    const { egress } = await sandbox.destroy(handle);
    await recordEgress({ vault, runId: ctx.run.id, taskId, station }, egress, opened);
  }
  if (failed !== undefined) {
    await rm(building, { recursive: true, force: true });
    return { ok: false, at: 'install', reason: failed };
  }

  const trees = await dependencyTrees(work, treeNamer([installer]));
  const links = linksOf(plan.packages);
  const escaped = await linkOut(work, trees, links);
  if (escaped !== null) {
    await rm(building, { recursive: true, force: true });
    return { ok: false, at: 'install', reason: `the install from ${installer.lockfile} wrote ${escaped}, a link out of its dependency trees that the lockfile does not declare to a workspace member, so a check would load code the lockfile's hashes do not cover` };
  }
  const unwritten = await linkUnwritten(work, links);
  if (unwritten !== null) {
    await rm(building, { recursive: true, force: true });
    return { ok: false, at: 'install', reason: `the install from ${installer.lockfile} did not write ${unwritten}, a link its lockfile declares, so its record would name a link that is not there` };
  }
  const shadowed = await dependsOnALink(work, trees, links, installer.manifest);
  if (shadowed !== null) {
    await rm(building, { recursive: true, force: true });
    return { ok: false, at: 'install', reason: `the install from ${installer.lockfile} wrote a package the lockfile does not describe: ${shadowed}, so code installed from the registry would load code the change can write` };
  }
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
    links,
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
