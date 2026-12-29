/**
 * Go's dependency install (R51). `go mod download` over a copy of `go.mod`
 * and `go.sum`, in the check image, reaching the module proxy and nothing
 * else: a download and an extraction, which run no code of any module
 * (run 8). With no checksum host the toolchain writes a module `go.sum`
 * holds no line for (run 9), so what it wrote is held to `go.sum` after the
 * step, on the host, by hashes the runtime computes from the bytes on disk,
 * and nothing the toolchain recorded beside them is trusted (A-R51-04).
 */
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AdapterRefusal } from '../refusal.js';
import { GO_DEPENDENCY_TREES, GO_MOD_CACHE } from '../trees.js';
import type { DependencyInstaller, LockedPackage } from '../types.js';
import { parseGoMod } from './module.js';

/** Go 1.27.5 on Alpine, pinned by digest: where a Go tree is installed and every check over it runs (R51). */
export const GO_IMAGE = 'golang@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa';

/** The toolchain `GO_IMAGE` holds. */
export const GO_RELEASE = '1.27.5';

/** The one host a Go install downloads from. No checksum host is granted: `GOSUMDB=off` asks none (run 10). */
export const GO_PROXY_REGISTRIES: readonly string[] = Object.freeze(['proxy.golang.org']);

/** What the install is started under: the proxy, no checksum host, the toolchain it is, no workspace, and a cache the runtime can remove (run 8). */
const GO_INSTALL_ENV = Object.freeze({
  HOME: '/tmp',
  GOFLAGS: '-mod=readonly -modcacherw',
  GOMODCACHE: `/workspace/${GO_MOD_CACHE}`,
  GOPROXY: 'https://proxy.golang.org',
  GOSUMDB: 'off',
  GOTOOLCHAIN: 'local',
  GOWORK: 'off',
  GOENV: 'off',
  GOCACHE: '/tmp/go-build',
  CGO_ENABLED: '0',
});

/** One line of `go.sum`: a module, its version, whether the hash is of its `go.mod` alone, and the hash. */
interface SumLine { readonly module: string; readonly version: string; readonly goMod: boolean; readonly hash: string }

const H1 = /^h1:[A-Za-z0-9+/]{43}=$/u;

/** Every line of `go.sum`, or why one cannot be read. */
export function readGoSum(text: string): { readonly ok: true; readonly lines: readonly SumLine[] } | { readonly ok: false; readonly reason: string } {
  const lines: SumLine[] = [];
  for (const [index, raw] of text.split('\n').entries()) {
    const line = raw.trim();
    if (line === '') continue;
    const parts = line.split(/\s+/u);
    const [module, version, hash] = parts;
    if (parts.length !== 3 || module === undefined || version === undefined || hash === undefined) {
      return { ok: false, reason: `go.sum line ${String(index + 1)} is not a module, a version and a hash` };
    }
    const goMod = version.endsWith('/go.mod');
    lines.push({ module, version: goMod ? version.slice(0, -'/go.mod'.length) : version, goMod, hash });
  }
  return { ok: true, lines };
}

/** Every module `go.sum` holds a hash of the content of, with that hash. A hash that is not `h1:` cannot be checked. */
function goPackages(document: unknown): ReturnType<DependencyInstaller['packages']> {
  if (typeof document !== 'string') return { ok: false, reason: 'go.sum was not read as text' };
  const read = readGoSum(document);
  if (!read.ok) return read;
  const packages: LockedPackage[] = read.lines.filter((l) => !l.goMod).map((l) => ({
    key: `${l.module}@${l.version}`,
    integrity: l.hash,
    unverifiable: H1.test(l.hash) ? null : 'its hash is not an h1: hash the runtime can compute',
    link: null,
    // go.sum records no edges between modules (A-R50-03).
    dependencies: [],
  }));
  return { ok: true, packages: packages.sort((a, b) => a.key.localeCompare(b.key)) };
}

/** A module path as the cache spells it: each upper-case letter as `!` and its lower case. Undone here. */
export function unescapeModulePath(escaped: string): string | null {
  if (/[A-Z]/u.test(escaped)) return null;
  const path = escaped.replace(/!([a-z])/gu, (_, c: string) => c.toUpperCase());
  return path.includes('!') ? null : path;
}

/** `h1:` over files, as the go command's `dirhash.Hash1`: each file's sha256 and name, sorted by name, then the sha256 of that. */
export function hash1(files: ReadonlyArray<{ readonly name: string; readonly bytes: Buffer }>): string {
  const summary = [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).map((f) => {
    if (f.name.includes('\n')) throw new Error(`a file name holds a newline: ${JSON.stringify(f.name)}`);
    return `${createHash('sha256').update(f.bytes).digest('hex')}  ${f.name}\n`;
  }).join('');
  return `h1:${createHash('sha256').update(summary).digest('base64')}`;
}

/** Every regular file under `dir`, by its `/`-separated path below it; a link or anything else is refused. */
async function filesUnder(dir: string, at = ''): Promise<Array<{ name: string; path: string }> | string> {
  const out: Array<{ name: string; path: string }> = [];
  for (const entry of await readdir(join(dir, ...at.split('/').filter(Boolean)), { withFileTypes: true })) {
    const name = at === '' ? entry.name : `${at}/${entry.name}`;
    if (entry.isDirectory()) {
      const inner = await filesUnder(dir, name);
      if (typeof inner === 'string') return inner;
      out.push(...inner);
    } else if (entry.isFile()) out.push({ name, path: join(dir, ...name.split('/')) });
    else return name;
  }
  return out;
}

/** The metadata the cache keeps beside each download, which no build reads as code. */
const METADATA = /^(?:list|list\.lock|[^/]+\.(?:info|lock|ziphash|partial))$/u;

/**
 * Why the module cache under `work` holds anything `go.sum` does not: an
 * extracted module whose `h1:` is not the zip hash `go.sum` records for it, a
 * downloaded `go.mod` whose `h1:` is not its `/go.mod` line, a zip with no
 * extracted directory, a link, or a file of no module; or a downloaded
 * module that requires a path the root's `go.mod` replaces with a directory
 * of the tree, which a build would compile against the change's own code, as
 * R45 holds of a workspace link (`types.ts`, `dependsOnALink`). Null when
 * every byte a build can read is one `go.sum` hashes (A-R51-04, run 9, run 21).
 * The root's `go.mod` is the copy the install was given, which
 * `-mod=readonly` keeps the toolchain from writing.
 */
async function goWritten(work: string, lockfileText: string): Promise<string | null> {
  const read = readGoSum(lockfileText);
  if (!read.ok) return read.reason;
  const zips = new Map(read.lines.filter((l) => !l.goMod).map((l) => [`${l.module}@${l.version}`, l.hash]));
  const mods = new Map(read.lines.filter((l) => l.goMod).map((l) => [`${l.module}@${l.version}`, l.hash]));
  const root = join(work, GO_MOD_CACHE);
  const top = await lstat(root).catch(() => null);
  if (top === null) return `the install wrote no ${GO_MOD_CACHE}`;
  if (!top.isDirectory()) return `${GO_MOD_CACHE} is not a directory`;
  const all = await filesUnder(root);
  if (typeof all === 'string') return `${GO_MOD_CACHE}/${all} is a link or not a regular file`;
  const extracted = new Map<string, Array<{ name: string; path: string }>>();
  const zipped = new Set<string>();
  const local = await locallyReplaced(work);
  if (typeof local === 'string') return local;
  for (const file of all) {
    if (file.name === 'cache/lock') continue;
    const download = /^cache\/download\/(.+)\/@v\/([^/]+)$/u.exec(file.name);
    if (download !== null) {
      const [, escapedPath = '', leaf = ''] = download;
      const module = unescapeModulePath(escapedPath);
      if (module === null) return `${GO_MOD_CACHE}/${file.name} names a module path the cache never writes`;
      if (METADATA.test(leaf)) continue;
      const version = /^(.+)\.(mod|zip)$/u.exec(leaf);
      if (version?.[1] === undefined) return `${GO_MOD_CACHE}/${file.name} is not a file a module download writes`;
      // The cache escapes a version's capitals as it does a path's (R51 review, gemini-9).
      const unescaped = unescapeModulePath(version[1]);
      if (unescaped === null) return `${GO_MOD_CACHE}/${file.name} names a version the cache never writes`;
      const key = `${module}@${unescaped}`;
      if (version[2] === 'zip') {
        zipped.add(key);
        continue;
      }
      const expected = mods.get(key);
      const bytes = await readFile(file.path);
      const actual = hash1([{ name: 'go.mod', bytes }]);
      if (expected !== actual) return `the install wrote ${key}'s go.mod, and go.sum ${expected === undefined ? 'holds no /go.mod line for it' : `records ${expected}, not ${actual}`}`;
      const leans = dependsOnTree(key, bytes.toString('utf8'), local);
      if (leans !== null) return leans;
      continue;
    }
    if (file.name.startsWith('cache/')) return `${GO_MOD_CACHE}/${file.name} is not a file a module download writes`;
    const at = file.name.split('/').findIndex((part) => part.includes('@'));
    if (at < 0) return `${GO_MOD_CACHE}/${file.name} is in no module's directory`;
    const parts = file.name.split('/');
    const dir = parts.slice(0, at + 1).join('/');
    const list = extracted.get(dir) ?? [];
    list.push({ name: parts.slice(at + 1).join('/'), path: file.path });
    extracted.set(dir, list);
  }
  const verified = new Set<string>();
  for (const [dir, files] of extracted) {
    const sign = dir.lastIndexOf('@');
    const module = unescapeModulePath(dir.slice(0, sign));
    const version = unescapeModulePath(dir.slice(sign + 1));
    if (module === null || version === null) return `${GO_MOD_CACHE}/${dir} names a module the cache never writes`;
    const key = `${module}@${version}`;
    const expected = zips.get(key);
    if (expected === undefined) return `the install wrote ${key}, which go.sum holds no hash for`;
    const contents = await Promise.all(files.map(async (f) => ({ name: `${key}/${f.name}`, bytes: await readFile(f.path) })));
    const actual = hash1(contents);
    if (actual !== expected) return `the install wrote ${key}, whose files hash to ${actual}, and go.sum records ${expected}`;
    verified.add(key);
  }
  for (const key of zipped) if (!verified.has(key)) return `the install downloaded ${key} and extracted none of it`;
  return null;
}

/** The module paths the root's `go.mod` under `work` replaces with a directory, or why it cannot be read. */
async function locallyReplaced(work: string): Promise<ReadonlySet<string> | string> {
  let text: string;
  try {
    text = await readFile(join(work, 'go.mod'), 'utf8');
  } catch {
    return 'the install was given no go.mod, so what it replaces cannot be read';
  }
  try {
    return new Set(parseGoMod(text).replaces.filter((r) => r.to.kind === 'directory').map((r) => r.path));
  } catch (error) {
    if (error instanceof AdapterRefusal) return `the root's go.mod cannot be read: ${error.message}`;
    throw error;
  }
}

/** Why the downloaded module `key`, whose go.mod is `text`, depends on a path the root builds from the tree, or null. */
function dependsOnTree(key: string, text: string, local: ReadonlySet<string>): string | null {
  if (local.size === 0) return null;
  let requires: readonly string[];
  try {
    requires = parseGoMod(text).requires.map((r) => r.path);
  } catch (error) {
    if (!(error instanceof AdapterRefusal)) throw error;
    return `the install wrote ${key}, whose go.mod cannot be read, so whether it depends on a module the tree replaces is not known: ${error.message}`;
  }
  const hit = requires.find((path) => local.has(path));
  return hit === undefined ? null : `the install wrote ${key}, which requires ${hit}, and go.mod replaces ${hit} with a directory of the tree, so the dependency would be built against code no hash covers`;
}

const MISMATCH = /verifying (\S+?): checksum mismatch\s+downloaded:\s+(h1:\S+)\s+go\.sum:\s+(h1:\S+)/u;
const HASH_FAILED = /SECURITY ERROR|checksum mismatch/u;
const NEWER_GO = /requires go >= ([0-9.]+)/u;
const NO_MODULE = /go\.mod file not found|cannot find main module/u;
const UNREACHABLE = /dial tcp|proxyconnect|connection refused|no such host|i\/o timeout|TLS handshake|\b40[37]\b|Forbidden|server misbehaving/u;

function failure(output: string): string | null {
  if (HASH_FAILED.test(output)) {
    // The toolchain names the module and both hashes (run 11); where it does not, the refusal still stands.
    const named = MISMATCH.exec(output);
    return named === null
      ? 'a module failed the hash go.sum records'
      : `${named[1] ?? ''} downloaded with hash ${named[2] ?? ''}, and go.sum records ${named[3] ?? ''}`;
  }
  const newer = NEWER_GO.exec(output);
  if (newer !== null) return `go.mod asks for go ${newer[1] ?? ''}, newer than the install image's go ${GO_RELEASE}`;
  if (NO_MODULE.test(output)) return 'the tree holds go.sum and no go.mod';
  if (UNREACHABLE.test(output)) return 'a granted registry could not be reached';
  return null;
}

/** `go.sum`: the modules `go.mod` requires, downloaded from the proxy into `.gomodcache`, building and running nothing. */
export const GO_INSTALLER: DependencyInstaller = Object.freeze({
  stack: 'go',
  lockfile: 'go.sum',
  format: 'text',
  manifest: 'go.mod',
  files: Object.freeze(['go.mod', 'go.sum']),
  nested: null,
  stripped: Object.freeze([]),
  kept: null,
  trees: GO_DEPENDENCY_TREES,
  image: GO_IMAGE,
  steps: Object.freeze([
    // The cache exists for a module that requires nothing, so a check over it finds what the install wrote.
    Object.freeze(['mkdir', '-p', GO_MOD_CACHE] as const),
    Object.freeze(['go', 'mod', 'download'] as const),
  ] as const),
  env: GO_INSTALL_ENV,
  packages: goPackages,
  failure,
  written: goWritten,
});
