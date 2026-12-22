/**
 * The third-party packages the one package carries (R126, #475). The
 * published manifest names no dependency: every third-party package the
 * released packages run is carried inside the tarball, under
 * `dist/node_modules/<name>`, at the version and with the bytes
 * `pnpm-lock.yaml` holds for it. So an install by any package manager, by
 * name or by path, holds the tree CI ran, and resolves nothing from a range
 * on the day it runs.
 *
 * - The tree is read from the lockfile at every pack: from each released
 *   package's own entry under `importers`, through `snapshots`, to the
 *   integrity under `packages`. No copy of it is committed.
 * - Each tarball of the tree is fetched by name and version, and refused
 *   unless its SHA-512 is the integrity the lockfile holds.
 * - A package directory is held to the tree: every package under its
 *   `dist/node_modules` outside the workspace's scope is a tree entry, at
 *   the tree's version, holding exactly the files of the tarball the
 *   lockfile's integrity names, and every tree entry is there.
 *
 * Nothing here imports anything but Node's own modules.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Characters cmd.exe gives a meaning inside or around a double-quoted argument. */
const CMD_META = /["%^&|<>!\r\n]/u;

export function run(command: string, args: readonly string[], cwd: string): string {
  let result;
  if (process.platform === 'win32') {
    // pnpm and npm are .cmd shims on Windows, which only a shell starts. An argument cmd.exe would
    // interpret is refused rather than escaped: there is no quoting it honours in every position.
    const bad = [cwd, ...args].find((a) => CMD_META.test(a));
    if (bad !== undefined) throw new Error(`release: ${JSON.stringify(bad)} holds a character the Windows shell interprets; use a path without ${CMD_META.source}`);
    result = spawnSync([command, ...args.map((a) => `"${a}"`)].join(' '), { cwd, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } else {
    // No shell anywhere else: each argument reaches the program as given, so nothing in a path is expanded.
    result = spawnSync(command, [...args], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  }
  if (result.status !== 0) {
    throw new Error(`release: ${command} ${args.join(' ')} exited ${String(result.status)} in ${cwd}\n${result.stdout}${result.stderr}`);
  }
  return result.stdout;
}

/** Every file under `dir`, as a path from it with forward slashes, with the SHA-256 of its bytes. */
export function filesUnder(dir: string, prefix = '', out = new Map<string, string>()): Map<string, string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) filesUnder(join(dir, entry.name), path, out);
    else if (entry.isFile()) out.set(path, createHash('sha256').update(readFileSync(join(dir, entry.name))).digest('hex'));
    else throw new Error(`release: ${path} is neither a file nor a directory, and the one package holds nothing else`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The lockfile, read narrowly
// ---------------------------------------------------------------------------

type LockValue = string | LockValue[] | LockMap;
interface LockMap { [key: string]: LockValue }

function isMap(value: LockValue | undefined): value is LockMap {
  return typeof value === 'object' && !Array.isArray(value);
}

function unquote(text: string, line: number): string {
  if (text.startsWith("'")) {
    if (!text.endsWith("'") || text.length < 2) throw new Error(`release: pnpm-lock.yaml line ${String(line)} has an unclosed quote`);
    return text.slice(1, -1).replaceAll("''", "'");
  }
  if (text.startsWith('"')) {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'string') throw new Error(`release: pnpm-lock.yaml line ${String(line)} has a quoted value that is not a string`);
    return parsed;
  }
  return text;
}

/** A scalar, or a one-level flow map or list (`{integrity: sha512-...}`, `{}`, `[]`). */
function scalar(text: string, line: number): LockValue {
  if (text.startsWith('{') || text.startsWith('[')) {
    const map = text.startsWith('{');
    if (!text.endsWith(map ? '}' : ']')) throw new Error(`release: pnpm-lock.yaml line ${String(line)} has a flow value this reader does not know`);
    const inner = text.slice(1, -1).trim();
    if (/[{}[\]]/u.test(inner)) throw new Error(`release: pnpm-lock.yaml line ${String(line)} nests a flow value, which this reader does not know`);
    const parts = inner === '' ? [] : inner.split(', ');
    if (!map) return parts.map((p) => unquote(p.trim(), line));
    const out: LockMap = {};
    for (const part of parts) {
      const at = part.indexOf(': ');
      if (at <= 0) throw new Error(`release: pnpm-lock.yaml line ${String(line)} has a flow entry with no key`);
      out[unquote(part.slice(0, at).trim(), line)] = unquote(part.slice(at + 2).trim(), line);
    }
    return out;
  }
  if (/^[|>&*!]/u.test(text)) throw new Error(`release: pnpm-lock.yaml line ${String(line)} uses YAML this reader does not know`);
  return unquote(text, line);
}

/** `key: value`, `key:`, or a quoted key. Returns the key and what follows the colon. */
function keyed(content: string, line: number): { key: string; rest: string } {
  if (content.startsWith("'")) {
    let i = 1;
    for (;;) {
      const close = content.indexOf("'", i);
      if (close === -1) throw new Error(`release: pnpm-lock.yaml line ${String(line)} has an unclosed quoted key`);
      if (content[close + 1] === "'") { i = close + 2; continue; }
      if (content[close + 1] !== ':') throw new Error(`release: pnpm-lock.yaml line ${String(line)} has a quoted key with no colon`);
      return { key: content.slice(1, close).replaceAll("''", "'"), rest: content.slice(close + 2).trim() };
    }
  }
  const colon = content.indexOf(': ');
  if (colon > 0) return { key: content.slice(0, colon), rest: content.slice(colon + 2).trim() };
  if (content.endsWith(':')) return { key: content.slice(0, -1), rest: '' };
  throw new Error(`release: pnpm-lock.yaml line ${String(line)} is not a key this reader knows: ${JSON.stringify(content)}`);
}

/**
 * The block YAML pnpm writes, and nothing more: documents split by `---`,
 * maps by two-space indent, lists of scalars, quoted keys and values, and
 * one-level flow values. Any other construct is refused rather than guessed
 * at. pnpm 12 writes two documents, its own install first and the
 * project's second.
 */
export function readLockfile(text: string): LockMap[] {
  const documents: LockMap[] = [];
  interface Frame { readonly indent: number; value: LockMap | LockValue[]; readonly replace?: (value: LockValue[]) => void }
  let stack: Frame[] = [];
  const lines = text.split(/\r?\n/u);
  lines.forEach((raw, index) => {
    const line = index + 1;
    if (raw === '---' || (stack.length === 0 && raw.trim() !== '' && !raw.trimStart().startsWith('#'))) {
      const root: LockMap = {};
      documents.push(root);
      stack = [{ indent: -1, value: root }];
      if (raw === '---') return;
    }
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) return;
    const indent = raw.length - raw.trimStart().length;
    if (raw.slice(0, indent).includes('\t')) throw new Error(`release: pnpm-lock.yaml line ${String(line)} is indented with a tab`);
    const content = raw.slice(indent).trimEnd();
    while ((stack.at(-1)?.indent ?? -1) >= indent) stack.pop();
    const frame = stack.at(-1);
    if (frame === undefined) throw new Error(`release: pnpm-lock.yaml line ${String(line)} is outside the document`);
    if (content.startsWith('- ')) {
      if (isMap(frame.value)) {
        // A key with nothing after it holds a list after all.
        if (Object.keys(frame.value).length > 0 || frame.replace === undefined) throw new Error(`release: pnpm-lock.yaml line ${String(line)} mixes a list into a map`);
        const list: LockValue[] = [];
        frame.replace(list);
        frame.value = list;
      }
      (frame.value).push(scalar(content.slice(2).trim(), line));
      return;
    }
    if (Array.isArray(frame.value)) throw new Error(`release: pnpm-lock.yaml line ${String(line)} mixes a map into a list`);
    const parent = frame.value;
    const { key, rest } = keyed(content, line);
    if (Object.hasOwn(parent, key)) throw new Error(`release: pnpm-lock.yaml line ${String(line)} repeats the key ${key}`);
    if (rest !== '') {
      parent[key] = scalar(rest, line);
      return;
    }
    const child: LockMap = {};
    parent[key] = child;
    stack.push({ indent, value: child, replace: (list) => { parent[key] = list; } });
  });
  return documents;
}

// ---------------------------------------------------------------------------
// The tree
// ---------------------------------------------------------------------------

export interface LockedEntry {
  readonly name: string;
  readonly version: string;
  /** `sha512-<base64>`, as the lockfile holds it. */
  readonly integrity: string;
}

/** Each released package's lockfile importer (its directory from the root, with forward slashes), and the third-party names it depends on, each at the exact version its manifest names. */
export type TreeRoots = ReadonlyMap<string, Readonly<Record<string, string>>>;

const SHA512 = /^sha512-[A-Za-z0-9+/]{86}==$/u;

function section(lock: LockMap, name: string): LockMap {
  const value = lock[name];
  if (!isMap(value)) throw new Error(`release: pnpm-lock.yaml has no ${name} section`);
  return value;
}

/**
 * The tree the lockfile holds for the released packages' third-party
 * dependencies: every package reached from them, once, with its version and
 * integrity. It is carried flat, so two versions of one name are refused.
 */
export function lockedTree(lockText: string, roots: TreeRoots): LockedEntry[] {
  if (roots.size === 0) throw new Error('release: the tree is read for no released package, so there is nothing to hold it to');
  // The project's document is the one whose importers are the released packages; pnpm's own is not.
  const projects = readLockfile(lockText).filter((doc) => [...roots.keys()].every((importer) => isMap(doc.importers) && isMap(doc.importers[importer])));
  const [lock] = projects;
  if (projects.length !== 1 || lock === undefined) throw new Error(`release: pnpm-lock.yaml has ${String(projects.length)} documents that hold every released package as an importer, and the tree is read from exactly one`);
  if (lock.lockfileVersion !== '9.0') throw new Error(`release: pnpm-lock.yaml is version ${JSON.stringify(lock.lockfileVersion)}, and this reader knows 9.0`);
  const importers = section(lock, 'importers');
  const packages = section(lock, 'packages');
  const snapshots = section(lock, 'snapshots');
  const found = new Map<string, LockedEntry>();
  const queue: Array<{ name: string; ref: string; from: string }> = [];
  for (const [importer, wanted] of roots) {
    const entry = importers[importer];
    const dependencies = isMap(entry) ? entry.dependencies : undefined;
    for (const [name, version] of Object.entries(wanted)) {
      const held = isMap(dependencies) ? dependencies[name] : undefined;
      const ref = isMap(held) ? held.version : undefined;
      if (typeof ref !== 'string') throw new Error(`release: pnpm-lock.yaml's importer ${importer} holds no ${name}, which its manifest depends on`);
      if (ref.split('(')[0] !== version) throw new Error(`release: ${importer} depends on ${name} at ${version}, and pnpm-lock.yaml holds ${ref}; the lockfile is not in step with the manifest`);
      queue.push({ name, ref, from: importer });
    }
  }
  const seen = new Set<string>();
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const { name, ref, from } = next;
    if (seen.has(`${name}@${ref}`)) continue;
    seen.add(`${name}@${ref}`);
    const version = ref.split('(')[0] ?? ref;
    if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/u.test(version)) throw new Error(`release: ${from} reaches ${name} at ${JSON.stringify(ref)}, which is not a registry version the one package can carry`);
    const pkg = packages[`${name}@${version}`];
    const resolution = isMap(pkg) ? pkg.resolution : undefined;
    const integrity = isMap(resolution) ? resolution.integrity : undefined;
    if (!isMap(resolution) || Object.keys(resolution).length !== 1 || typeof integrity !== 'string' || !SHA512.test(integrity)) {
      throw new Error(`release: pnpm-lock.yaml holds no SHA-512 integrity alone for ${name}@${version}, so its bytes cannot be held to it`);
    }
    const held = found.get(name);
    if (held !== undefined && held.version !== version) throw new Error(`release: the tree holds ${name} at ${held.version} and at ${version}; the one package carries one version of each name`);
    found.set(name, { name, version, integrity });
    const snapshot = snapshots[`${name}@${ref}`];
    if (!isMap(snapshot)) throw new Error(`release: pnpm-lock.yaml has no snapshot for ${name}@${ref}`);
    for (const field of ['dependencies', 'optionalDependencies']) {
      const deps = snapshot[field];
      if (deps === undefined) continue;
      if (!isMap(deps)) throw new Error(`release: ${name}@${ref}'s ${field} in pnpm-lock.yaml is not a map`);
      for (const [dep, depRef] of Object.entries(deps)) {
        if (typeof depRef !== 'string') throw new Error(`release: ${name}@${ref} reaches ${dep} at a reference that is not a string`);
        queue.push({ name: dep, ref: depRef, from: `${name}@${version}` });
      }
    }
  }
  return [...found.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}

// ---------------------------------------------------------------------------
// Fetching, and holding the bytes to the lockfile
// ---------------------------------------------------------------------------

/** Writes the registry tarball of `name@version` into the empty directory `dir`, and returns its path. */
export type Fetcher = (name: string, version: string, dir: string) => string;

/** npm, from whatever registry it is configured with: the bytes are held to the lockfile's integrity, not to their source. */
export const npmFetch: Fetcher = (name, version, dir) => {
  run('npm', ['pack', `${name}@${version}`, '--pack-destination', dir, '--loglevel=error'], dir);
  const made = readdirSync(dir).filter((f) => f.endsWith('.tgz'));
  if (made.length !== 1 || made[0] === undefined) throw new Error(`release: fetching ${name}@${version} made ${String(made.length)} tarballs`);
  return join(dir, made[0]);
};

/** The workspace's scope (`@name/`), and the names of its packages the release carries. */
export interface Workspace {
  readonly scope: string;
  readonly released: readonly string[];
}

export interface FetchedEntry {
  readonly entry: LockedEntry;
  /** The unpacked package, whose contents are carried. */
  readonly dir: string;
  /** Its files, each with the SHA-256 of its bytes. */
  readonly files: ReadonlyMap<string, string>;
}

/**
 * The tarball of one tree entry, unpacked, once its SHA-512 is the
 * integrity the lockfile holds and its manifest names the entry. Anything
 * else is refused, naming the package.
 */
export function verifiedEntry(entry: LockedEntry, tarball: string, into: string): FetchedEntry {
  const bytes = readFileSync(tarball);
  const digest = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  if (digest !== entry.integrity) throw new Error(`release: the tarball fetched for ${entry.name}@${entry.version} has the integrity ${digest}, and pnpm-lock.yaml holds ${entry.integrity}`);
  // The bytes that were checked are the bytes unpacked, by relative names only: a tar that reads `C:` as a remote host never sees a drive letter.
  mkdirSync(join(into, 'package'), { recursive: true });
  writeFileSync(join(into, 'checked.tgz'), bytes);
  run('tar', ['-xzf', 'checked.tgz', '-C', 'package'], into);
  const top = readdirSync(join(into, 'package'), { withFileTypes: true });
  const [only] = top;
  if (top.length !== 1 || !only?.isDirectory()) throw new Error(`release: the tarball of ${entry.name}@${entry.version} does not hold one directory`);
  const dir = join(into, 'package', only.name);
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: unknown; version?: unknown };
  if (manifest.name !== entry.name || manifest.version !== entry.version) throw new Error(`release: the tarball whose integrity pnpm-lock.yaml holds for ${entry.name}@${entry.version} names ${String(manifest.name)}@${String(manifest.version)}`);
  return { entry, dir, files: filesUnder(dir) };
}

/** Every entry of the tree, fetched into a directory of its own under `work` and held to the lockfile. */
export function fetchTree(tree: readonly LockedEntry[], work: string, fetch: Fetcher = npmFetch): Map<string, FetchedEntry> {
  const out = new Map<string, FetchedEntry>();
  tree.forEach((entry, index) => {
    const into = join(work, String(index));
    mkdirSync(join(into, 'fetched'), { recursive: true });
    out.set(entry.name, verifiedEntry(entry, fetch(entry.name, entry.version, join(into, 'fetched')), join(into, 'unpacked')));
  });
  return out;
}

/** The tree read from `<root>/pnpm-lock.yaml` and fetched under `work`. */
export function expectedTree(root: string, roots: TreeRoots, work: string, fetch: Fetcher = npmFetch): Map<string, FetchedEntry> {
  return fetchTree(lockedTree(readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8'), roots), work, fetch);
}

/** Copies each fetched package to `<packageDir>/dist/node_modules/<name>`, where nothing may be yet. */
export function carryTree(packageDir: string, tree: ReadonlyMap<string, FetchedEntry>): void {
  for (const { entry, dir, files } of tree.values()) {
    const target = join(packageDir, 'dist', 'node_modules', ...entry.name.split('/'));
    if (existsSync(target)) throw new Error(`release: dist/node_modules/${entry.name} is already in the one package`);
    for (const file of files.keys()) {
      const to = join(target, ...file.split('/'));
      mkdirSync(dirname(to), { recursive: true });
      // copyFileSync keeps the mode the tarball gave the file, so a carried command stays executable.
      copyFileSync(join(dir, ...file.split('/')), to);
    }
  }
}

// ---------------------------------------------------------------------------
// The checks
// ---------------------------------------------------------------------------

/** The packages under a `node_modules` directory, by name: `x` and `@scope/x`. */
function packagesIn(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) throw new Error(`release: ${join(dir, entry.name)} is not a package directory`);
    if (!entry.name.startsWith('@')) { out.push(entry.name); continue; }
    for (const inner of readdirSync(join(dir, entry.name), { withFileTypes: true })) {
      if (!inner.isDirectory()) throw new Error(`release: ${join(dir, entry.name, inner.name)} is not a package directory`);
      out.push(`${entry.name}/${inner.name}`);
    }
  }
  return out;
}

/** The first `node_modules` directory anywhere under `dir`, as a path from it, or undefined. */
function nestedModules(dir: string, prefix = ''): string | undefined {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.name === 'node_modules') return path;
    const inner = nestedModules(join(dir, entry.name), path);
    if (inner !== undefined) return inner;
  }
  return undefined;
}

/**
 * The one package at `packageDir` carries the tree and no other third-party
 * package: each entry under `dist/node_modules`, at the lockfile's version,
 * with exactly the files of the tarball whose integrity the lockfile holds.
 * `workspace.scope` is the workspace's (`@name/`), whose packages R46a
 * carries: exactly `workspace.released`, no more and no fewer. Returns what
 * was found, which is the tree.
 */
export function assertCarriedTree(packageDir: string, tree: ReadonlyMap<string, FetchedEntry>, workspace: Workspace): LockedEntry[] {
  const { scope, released } = workspace;
  const modules = join(packageDir, 'dist', 'node_modules');
  const carried = existsSync(modules) ? packagesIn(modules) : [];
  // The workspace's own packages are the released set: one added or one dropped is a package nobody released (R126 review: gemini-2).
  const scoped = carried.filter((name) => name.startsWith(scope));
  const unreleased = scoped.filter((name) => !released.includes(name));
  if (unreleased.length > 0) throw new Error(`release: the one package carries ${unreleased.join(', ')}, in the workspace's scope but not a released package`);
  const dropped = released.filter((name) => !scoped.includes(name));
  if (dropped.length > 0) throw new Error(`release: the one package leaves out ${dropped.join(', ')}, which the release carries`);
  // No carried package, the workspace's own included, holds packages of its own: Node would find them before the tree.
  for (const name of carried) {
    const nested = nestedModules(join(modules, ...name.split('/')));
    if (nested !== undefined) throw new Error(`release: ${name}, carried in the one package, holds a node_modules directory (${nested}), whose packages Node would find before the tree's`);
  }
  const found = carried.filter((name) => !name.startsWith(scope));
  const stray = found.filter((name) => !tree.has(name));
  if (stray.length > 0) throw new Error(`release: the one package carries ${stray.join(', ')}, which pnpm-lock.yaml does not reach from the released packages`);
  const out: LockedEntry[] = [];
  for (const { entry, files } of tree.values()) {
    const dir = join(modules, ...entry.name.split('/'));
    if (!found.includes(entry.name)) throw new Error(`release: the one package leaves out ${entry.name}@${entry.version}, which pnpm-lock.yaml reaches from the released packages`);
    const version = (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version?: unknown }).version;
    if (version !== entry.version) throw new Error(`release: the one package carries ${entry.name} at ${JSON.stringify(version)}, and pnpm-lock.yaml holds ${entry.version}`);
    const held = filesUnder(dir);
    const lost = [...files.keys()].filter((f) => !held.has(f));
    const added = [...held.keys()].filter((f) => !files.has(f));
    const changed = [...files.keys()].filter((f) => held.has(f) && held.get(f) !== files.get(f));
    if (lost.length + added.length + changed.length > 0) {
      throw new Error(`release: the one package carries ${entry.name}@${entry.version} with files other than the tarball whose integrity pnpm-lock.yaml holds (${entry.integrity}): ${String(lost.length)} missing (${lost.slice(0, 3).join(', ')}), ${String(added.length)} unexpected (${added.slice(0, 3).join(', ')}), ${String(changed.length)} changed (${changed.slice(0, 3).join(', ')})`);
    }
    out.push(entry);
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** What the one package holds at its root: its manifest, what the registry shows beside it, and its build. */
export const ROOT_ENTRIES: ReadonlySet<string> = new Set(['package.json', 'README.md', 'LICENSE', 'dist']);

/** What npm writes beside the packages it installs. */
const NPM_BOOKKEEPING = new Set(['.bin', '.package-lock.json']);

/**
 * An install of the one package holds the tree and nothing beside it: its
 * `node_modules` holds the one package and npm's own bookkeeping, the
 * carried tree is the lockfile's, and Node resolves every dependency each
 * carried package declares to the copy carried beside it.
 */
export function assertInstalledTree(install: string, onePackage: string, tree: ReadonlyMap<string, FetchedEntry>, workspace: Workspace): LockedEntry[] {
  const modules = join(install, 'node_modules');
  const beside = readdirSync(modules).filter((name) => name !== onePackage && !NPM_BOOKKEEPING.has(name));
  if (beside.length > 0) throw new Error(`release: the install holds ${beside.join(', ')} beside ${onePackage}, so a package was resolved outside the tree it carries`);
  const packageDir = join(modules, onePackage);
  const extra = readdirSync(packageDir).filter((entry) => !ROOT_ENTRIES.has(entry));
  if (extra.length > 0) throw new Error(`release: the installed ${onePackage} holds ${extra.join(', ')} at its root, where only ${[...ROOT_ENTRIES].join(', ')} belong`);
  const entries = assertCarriedTree(packageDir, tree, workspace);
  const carriedRoot = resolve(packageDir, 'dist', 'node_modules');
  const carried = new Set(packagesIn(carriedRoot));
  const resolvesBeside = (name: string, from: string, dependency: string): void => {
    let resolved: string | undefined;
    try {
      resolved = findPackageJSON(dependency, pathToFileURL(from).href);
    } catch {
      resolved = undefined;
    }
    const expected = join(carriedRoot, ...dependency.split('/'), 'package.json');
    if (resolved === undefined || resolve(resolved) !== expected) {
      throw new Error(`release: ${name}, carried in the one package, resolves ${dependency} to ${String(resolved)}, not to the copy carried beside it`);
    }
  };
  for (const name of carried) {
    const at = join(carriedRoot, ...name.split('/'));
    const manifest = JSON.parse(readFileSync(join(at, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>; peerDependenciesMeta?: Record<string, { optional?: boolean }>;
    };
    const wanted = Object.keys(manifest.dependencies ?? {});
    // An optional dependency or an optional peer may be absent; one that is carried resolves like any other.
    for (const optional of Object.keys(manifest.optionalDependencies ?? {})) if (carried.has(optional)) wanted.push(optional);
    for (const peer of Object.keys(manifest.peerDependencies ?? {})) {
      if (carried.has(peer)) wanted.push(peer);
      else if (manifest.peerDependenciesMeta?.[peer]?.optional !== true) throw new Error(`release: ${name} requires the peer ${peer}, which the one package does not carry`);
    }
    for (const dependency of wanted) resolvesBeside(name, join(at, 'package.json'), dependency);
  }
  // And from the one package's own build: every carried third-party package is the one its code finds.
  for (const { entry } of tree.values()) resolvesBeside(onePackage, join(packageDir, 'dist', 'package.json'), entry.name);
  return entries;
}
