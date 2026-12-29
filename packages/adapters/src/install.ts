/**
 * The dependency installs the runtime runs before any check (R34, D-R34-06).
 * Each is declared once, here: the lockfile it reads, the files copied into
 * its sandbox, the image it is pinned to, the arguments, and how its
 * lockfile lists each package and the hash it records. A policy names the
 * registries the install may reach and nothing else about it (A-R34-01).
 *
 * No lifecycle script runs: npm's and pnpm's are disabled by flag, and pnpm's
 * `.pnpmfile.cjs`, which pnpm executes despite `--ignore-scripts`, is
 * disabled by its own flag and is never copied in. Every package must carry
 * an integrity hash and resolve from a registry, so the installer verifies
 * every byte it writes; a lockfile where one does not is refused (I5).
 *
 * A workspace installs from its root lockfile (R45, A-R45-01). Its members
 * are linked, not downloaded, and a link is admitted only where code
 * installed from the registry cannot resolve to it: its target is a member
 * the lockfile declares, and no registry package depends on its name. pnpm
 * is told not to hoist members beside the registry packages, where any of
 * them could load one by name. Every manifest the install reads is a copy
 * with its `scripts` removed, since npm runs a linked package's `prepare`
 * whatever `--ignore-scripts` says.
 *
 * pnpm is 12.3.4, by the hash of its package (R84, A-R84-01). It reads a
 * lockfile of one YAML document and one of two, where the first is the
 * package manager's own record of itself and nothing is installed from it.
 * It ignores `--config.hoist-workspace-packages=false` and
 * `--config.fetch-retries=0`, so both are set in its environment, which it
 * reads and which wins over the workspace file. It refuses a manifest that
 * pins another pnpm, so the copies it reads carry no such pin: the runtime's
 * declaration decides which pnpm runs, never the tree. And of
 * `pnpm-workspace.yaml`, where pnpm reads settings, it is given only the keys
 * a frozen install compares against the lockfile.
 */
import { DEPENDENCY_AUDIT_IMAGE, PNPM_PACKAGE } from './audit.js';
import { PIP_INSTALLER, UV_INSTALLER } from './python/install.js';
import { GO_INSTALLER } from './go/install.js';
import { NODE_DEPENDENCY_TREES } from './trees.js';
import { addEdge, withEdges, type Unlinked } from './lock-edges.js';
import type { DependencyInstaller } from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Why a package resolved from `resolved` cannot be verified as a registry download, or null when it can. */
function notRegistry(resolved: string): string | null {
  return resolved.startsWith('https://') ? null : `it resolves from ${resolved}, not from a registry`;
}

/** An integrity string as both lockfiles write one: `<algorithm>-<base64>`, several separated by spaces. */
const INTEGRITY = /^(?:sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2})(?: sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2})*$/u;

function integrityOf(value: unknown): string | null {
  return typeof value === 'string' && INTEGRITY.test(value) ? value : null;
}

/** The failures a whole install's output can name, by the code npm or pnpm prints. */
const HASH_FAILED = /\bEINTEGRITY\b|ERR_PNPM_TARBALL_INTEGRITY|integrity checksum failed/u;
const NO_LOCKFILE_MATCH = /\bEUSAGE\b|ERR_PNPM_OUTDATED_LOCKFILE|ERR_PNPM_FROZEN_LOCKFILE_WITH_OUTDATED_LOCKFILE|ERR_PNPM_LOCKFILE_CONFIG_MISMATCH|ERR_PNPM_NO_LOCKFILE/u;
const UNREACHABLE = /ECONNREFUSED|ECONNRESET|EAI_AGAIN|ENOTFOUND|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|getaddrinfo|socket hang up|\b40[37]\b|ERR_PNPM_META_FETCH_FAIL|ERR_PNPM_FETCH_40[37]|ERR_PNPM_TARBALL_FETCH_TARBALL|error sending request|dns error/u;

function failure(output: string): string | null {
  if (HASH_FAILED.test(output)) return 'a package failed the integrity hash its lockfile records';
  if (NO_LOCKFILE_MATCH.test(output)) return 'the lockfile does not match the manifest it was installed with';
  if (UNREACHABLE.test(output)) return 'a granted registry could not be reached';
  return null;
}

/** Whether a lockfile key is a path inside a dependency tree. */
function inTree(key: string): boolean {
  return key.startsWith('node_modules/') || key.includes('/node_modules/');
}

/**
 * `path` from the directory `from`, as a `/`-separated path relative to the
 * tree's root, or null when it is absolute, leaves the root, or is the root.
 */
function inside(from: string, path: string): string | null {
  if (path.startsWith('/') || path.includes('\\') || /^[A-Za-z]:/u.test(path)) return null;
  const out: string[] = from === '' || from === '.' ? [] : from.split('/');
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment !== '..') out.push(segment);
    else if (out.pop() === undefined) return null;
  }
  return out.length === 0 ? null : out.join('/');
}

/** The fields by which an installed package names what it loads. */
const DEPENDED = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const;

/** Adds each name `entry` depends on to `names`, against `by`, the first package found depending on it. */
function depends(names: Map<string, string>, by: string, entry: Record<string, unknown>): void {
  for (const field of DEPENDED) {
    const listed = entry[field];
    if (!isRecord(listed)) continue;
    for (const name of Object.keys(listed)) if (!names.has(name)) names.set(name, by);
  }
}

/** Why a link under `name` puts tree code where hashed code loads from, or null (A-R45-01). */
function shadows(names: ReadonlyMap<string, string>, name: string, target: string): string | null {
  const by = names.get(name);
  return by === undefined ? null : `it links ${name} to ${target} in the tree, and ${by}, installed from the registry, depends on ${name}, so hashed code would load code the change can write`;
}

/**
 * `package-lock.json`, lockfile version 2 or 3: `packages` keyed by install
 * path. The root (`""`) is the project, and an `inBundle` package arrives
 * inside its parent's tarball, which is hashed; neither is downloaded on its
 * own. A `link` is a symlink to a directory of the tree, and an entry outside
 * `node_modules` is that directory: a workspace member, admitted only as the
 * target of a link no registry package's dependency names (A-R45-01).
 */
function npmPackages(document: unknown): ReturnType<DependencyInstaller['packages']> {
  if (!isRecord(document)) return { ok: false, reason: 'package-lock.json is not a JSON object' };
  const version = document.lockfileVersion;
  if (version !== 2 && version !== 3) return { ok: false, reason: `package-lock.json is lockfile version ${JSON.stringify(version)}; only versions 2 and 3 record a hash per installed package` };
  if (!isRecord(document.packages)) return { ok: false, reason: 'package-lock.json has no packages map' };
  const entries: Array<[string, Record<string, unknown>]> = [];
  for (const [key, entry] of Object.entries(document.packages)) {
    if (key === '') continue;
    if (!isRecord(entry)) return { ok: false, reason: `package-lock.json's entry ${key} is not an object` };
    entries.push([key, entry]);
  }
  const byKey = new Map(entries);
  // What hashed code loads by name: a link under one of these names would hand it code the change can write.
  const depended = new Map<string, string>();
  for (const [key, entry] of entries) if (inTree(key) && entry.link !== true) depends(depended, key, entry);
  const linkKeys = entries.filter(([, entry]) => entry.link === true).map(([key]) => key);
  const targeted = new Set<string>();
  const packages: Unlinked[] = [];
  for (const [key, entry] of entries) {
    if (entry.link !== true) continue;
    const resolved = typeof entry.resolved === 'string' ? entry.resolved : null;
    const target = resolved === null ? null : inside('', resolved);
    if (target !== null) targeted.add(target);
    const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const member = target === null ? undefined : byKey.get(target);
    let unverifiable: string | null;
    if (!inTree(key)) unverifiable = `it is a link at ${key}, outside every dependency tree`;
    else if (target === null) unverifiable = `it links to ${resolved ?? 'a directory'}, which is not a directory inside the tree`;
    else if (member === undefined || member.link === true || inTree(target)) unverifiable = `it links to ${target} in the tree, which the lockfile does not declare as a workspace member`;
    else unverifiable = shadows(depended, name, target);
    packages.push({ key, integrity: null, unverifiable, link: unverifiable === null && target !== null ? { path: key, target } : null });
  }
  for (const [key, entry] of entries) {
    if (entry.link === true || entry.inBundle === true) continue;
    // A member some link points at is the tree's own directory, as the root is: not a download, and judged with its link.
    if (!inTree(key) && targeted.has(key)) continue;
    const integrity = integrityOf(entry.integrity);
    const through = linkKeys.find((link) => key.startsWith(`${link}/`));
    let unverifiable: string | null;
    // An entry outside node_modules that nothing links is a directory of the tree, and one below a link is written through it into the tree.
    if (!inTree(key)) unverifiable = 'it is a directory of the tree, not a registry download';
    else if (through !== undefined) unverifiable = `it is installed through the link ${through}, into a directory of the tree`;
    else if (integrity === null) unverifiable = 'it records no integrity hash';
    else unverifiable = typeof entry.resolved === 'string' ? notRegistry(entry.resolved) : null;
    packages.push({ key, integrity, unverifiable, link: null });
  }
  const edges = new Map<string, Set<string>>();
  for (const [key, entry] of entries) {
    if (entry.link === true) continue;
    for (const field of DEPENDED) {
      const listed = entry[field];
      if (!isRecord(listed)) continue;
      for (const name of Object.keys(listed)) {
        const found = npmResolve(byKey, key, name);
        if (found !== null) addEdge(edges, key, found);
      }
    }
  }
  return { ok: true, packages: withEdges(packages, edges).sort((a, b) => a.key.localeCompare(b.key)) };
}

/**
 * Where Node finds `name` from the package installed at `from`: in its own
 * `node_modules`, then each enclosing one, up to the root's (A-R50-03). An
 * entry a link put there resolves to the link's key. Null where none is
 * installed, as an optional or a peer dependency may not be.
 */
function npmResolve(byKey: ReadonlyMap<string, Record<string, unknown>>, from: string, name: string): string | null {
  let dir = from;
  for (;;) {
    const candidate = `${dir}/node_modules/${name}`;
    if (byKey.has(candidate)) return candidate;
    const up = dir.lastIndexOf('/node_modules/');
    if (up < 0) break;
    dir = dir.slice(0, up);
  }
  // The root's own tree, or a workspace member's, is the last place looked.
  const root = `node_modules/${name}`;
  return byKey.has(root) ? root : null;
}

/** A pnpm snapshot's key or a resolved version without its peer suffix: `vite@7.0.0(@types/node@22.0.0)` is `vite@7.0.0`. */
function withoutPeers(value: string): string {
  const open = value.indexOf('(');
  return open < 0 ? value : value.slice(0, open);
}

/**
 * The `packages` key a dependency named `dep` resolves to: an alias gives
 * another package's `name@version`, a plain entry a version of `dep`. A
 * version never holds `@`, so a value that does once its peer suffix is
 * removed is an alias, whatever its name starts with (external review, gemini-9).
 */
function boundTo(dep: string, resolved: string): string {
  const plain = withoutPeers(resolved);
  return plain.includes('@') ? plain : `${dep}@${plain}`;
}

/**
 * `pnpm-lock.yaml`, lockfile version 9: `packages` keyed by `name@version`,
 * each with its `resolution`. A registry package's resolution is its
 * integrity alone; a tarball, git, or directory resolution is not a
 * registry download, whatever hash it carries. `importers` are the workspace's
 * members, and an importer's dependency on `link:` is a symlink to another:
 * admitted only where its target is an importer and no registry package's
 * dependency names it (A-R45-01). `file:` copies a directory of the tree into
 * the install and stays refused.
 */
function pnpmProject(document: unknown): ReturnType<DependencyInstaller['packages']> {
  if (!isRecord(document)) return { ok: false, reason: 'pnpm-lock.yaml is not a mapping' };
  if (document.lockfileVersion !== '9.0') return { ok: false, reason: `pnpm-lock.yaml is lockfile version ${JSON.stringify(document.lockfileVersion)}; only 9.0 is read` };
  // A patch changes a package after its tarball's hash is verified, from a file the change can write (external review, codex-2).
  if (document.patchedDependencies !== undefined && document.patchedDependencies !== null) {
    const patched = isRecord(document.patchedDependencies) ? Object.keys(document.patchedDependencies).join(', ') : 'an unreadable set';
    return { ok: false, reason: `pnpm-lock.yaml declares patchedDependencies (${patched}), which change a package's code after its hash is verified` };
  }
  // A config dependency is a package pnpm installs and loads before the install it configures. pnpm 12.3.4 reads none
  // from the project's document (run in the pinned image), and a lockfile that names one there is not one this reader knows (gemini-4).
  const configured = [document, ...(isRecord(document.importers) ? Object.values(document.importers) : [])]
    .flatMap((holder) => (isRecord(holder) && isRecord(holder.configDependencies) ? Object.keys(holder.configDependencies) : isRecord(holder) && holder.configDependencies != null ? ['an unreadable set'] : []));
  if (configured.length > 0) return { ok: false, reason: `pnpm-lock.yaml declares config dependencies (${configured.join(', ')}), packages that configure the install itself` };
  const packages: Unlinked[] = [];
  const edges = new Map<string, Set<string>>();
  const bindings: Array<{ key: string; to: string }> = [];
  // What hashed code loads by name: each registry package's peers, and what each installed copy resolved.
  const depended = new Map<string, string>();
  for (const [section, name] of [[document.packages, 'packages'], [document.snapshots, 'snapshots']] as const) {
    if (section === undefined || section === null) continue;
    if (!isRecord(section)) return { ok: false, reason: `pnpm-lock.yaml's ${name} is not a mapping` };
    for (const [key, entry] of Object.entries(section)) {
      if (!isRecord(entry)) return { ok: false, reason: `pnpm-lock.yaml's ${name} entry ${key} is not a mapping` };
      depends(depended, key, entry);
      // A snapshot is one installed copy of a package; its resolved dependencies are the package's edges (A-R50-03).
      if (name === 'snapshots') {
        for (const field of DEPENDED) {
          const listed = entry[field];
          if (!isRecord(listed)) continue;
          for (const [dep, resolved] of Object.entries(listed)) {
            if (typeof resolved !== 'string' || resolved.startsWith('link:') || resolved.startsWith('file:')) continue;
            addEdge(edges, withoutPeers(key), boundTo(dep, resolved));
          }
        }
      }
      if (Array.isArray(entry.transitivePeerDependencies)) for (const peer of entry.transitivePeerDependencies) if (typeof peer === 'string' && !depended.has(peer)) depended.set(peer, key);
      // A registry package whose own dependency resolved to a directory of the tree: a peer a workspace package satisfied.
      for (const field of DEPENDED) {
        const listed = entry[field];
        if (!isRecord(listed)) continue;
        for (const [dep, resolved] of Object.entries(listed)) {
          if (typeof resolved === 'string' && (resolved.startsWith('link:') || resolved.startsWith('file:'))) {
            packages.push({ key: `${key} > ${dep}`, integrity: null, unverifiable: `it is installed from the registry and resolves ${dep} to ${resolved}, a directory of the tree`, link: null });
          }
        }
      }
    }
  }
  if (document.importers !== undefined && document.importers !== null) {
    if (!isRecord(document.importers)) return { ok: false, reason: "pnpm-lock.yaml's importers is not a mapping" };
    const members = new Set(Object.keys(document.importers).map((importer) => inside('', importer)).filter((dir) => dir !== null));
    for (const [importer, deps] of Object.entries(document.importers)) {
      if (!isRecord(deps)) return { ok: false, reason: `pnpm-lock.yaml's importer ${importer} is not a mapping` };
      // Only `.` is the root: any other key that is not a directory of the tree is refused, never read as the root (external review, gemini-4).
      const from = importer === '.' ? '' : inside('', importer);
      if (from === null) return { ok: false, reason: `pnpm-lock.yaml's importer ${importer} is not a directory of the tree` };
      for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
        const listed = deps[field];
        if (listed === undefined || listed === null) continue;
        if (!isRecord(listed)) return { ok: false, reason: `pnpm-lock.yaml's importer ${importer} ${field} is not a mapping` };
        for (const [name, dep] of Object.entries(listed)) {
          const version = isRecord(dep) ? dep.version : undefined;
          if (typeof version !== 'string') return { ok: false, reason: `pnpm-lock.yaml's importer ${importer} names ${name} with no version` };
          const key = `${importer} > ${name}`;
          // file: copies a directory of the tree into the install, where a hash covers nothing the change cannot rewrite (external review, codex-1).
          if (version.startsWith('file:')) {
            packages.push({ key, integrity: null, unverifiable: `it is ${version}, a directory of the tree, not a registry download`, link: null });
          } else if (version.startsWith('link:')) {
            const target = inside(from, version.slice('link:'.length));
            let unverifiable: string | null;
            if (target === null) unverifiable = `it is ${version}, which is not a directory inside the tree`;
            else if (!members.has(target) || target === from) unverifiable = `it is ${version}, a directory of the tree the lockfile does not declare as a workspace member`;
            else unverifiable = shadows(depended, name, target);
            packages.push({ key, integrity: null, unverifiable, link: unverifiable === null && target !== null ? { path: `${from === '' ? '' : `${from}/`}node_modules/${name}`, target } : null });
          } else {
            // What the name installs: a registry entry is its own package by name, or another by an alias, which a
            // lockfile entry's name alone does not show (external review, gemini-1, codex-3).
            const to = boundTo(name, version);
            bindings.push({ key, to });
            addEdge(edges, key, to);
          }
        }
      }
    }
  }
  // An importer's binding carries the hash of the package it installs, so a change that binds the name elsewhere changes it.
  const hashes = new Map(Object.entries(isRecord(document.packages) ? document.packages : {})
    .map(([key, entry]) => [key, isRecord(entry) && isRecord(entry.resolution) ? integrityOf(entry.resolution.integrity) : null]));
  for (const { key, to } of bindings) packages.push({ key, integrity: hashes.get(to) ?? null, unverifiable: null, link: null });
  if (document.packages === undefined || document.packages === null) return { ok: true, packages: withEdges(packages, edges).sort((a, b) => a.key.localeCompare(b.key)) };
  for (const [key, entry] of Object.entries(document.packages as Record<string, unknown>)) {
    if (!isRecord(entry) || !isRecord(entry.resolution)) return { ok: false, reason: `pnpm-lock.yaml's entry ${key} has no resolution` };
    const resolution = entry.resolution;
    const integrity = integrityOf(resolution.integrity);
    let unverifiable: string | null = integrity === null ? 'it records no integrity hash' : null;
    if (typeof resolution.type === 'string') unverifiable = `it is a ${resolution.type} dependency, not a registry download`;
    else if (typeof resolution.tarball === 'string') unverifiable ??= notRegistry(resolution.tarball);
    packages.push({ key, integrity, unverifiable, link: null });
  }
  return { ok: true, packages: withEdges(packages, edges).sort((a, b) => a.key.localeCompare(b.key)) };
}

/** The keys pnpm 12 writes at the top of the document that records the package manager itself. */
const PACKAGE_MANAGER_KEYS = new Set(['lockfileVersion', 'importers', 'packages', 'snapshots']);

/** A package of that document: pnpm, or one of the platform packages that carry its binary. */
const PACKAGE_MANAGER_PACKAGE = /^(?:pnpm|@pnpm\/exe(?:\.[a-z0-9-]+)?)@/u;

/**
 * Why `document` is not the record pnpm 12 writes of the package manager a
 * manifest pins, or null when it is (A-R84-01). It is the first of a
 * lockfile's two documents: its one importer is the root, naming `pnpm` and
 * no config dependency, and its packages are pnpm's own. The declared install
 * runs under corepack, where pnpm does not switch versions, and installs
 * nothing from it. A config dependency is a registry package that configures
 * the install, hooks included, so one is refused, never left for a flag to
 * disarm. Any other shape is one this reader does not know.
 */
function notThePackageManagers(document: unknown): string | null {
  if (!isRecord(document)) return 'its first document is not a mapping';
  if (document.lockfileVersion !== '9.0') return `its first document is lockfile version ${JSON.stringify(document.lockfileVersion)}; only 9.0 is read`;
  const unknown = Object.keys(document).filter((key) => !PACKAGE_MANAGER_KEYS.has(key));
  if (unknown.length > 0) return `its first document holds ${unknown.join(', ')}, which the package manager's own record does not`;
  if (!isRecord(document.importers)) return 'its first document has no importers';
  const importers = Object.keys(document.importers);
  const root = document.importers['.'];
  if (importers.length !== 1 || !isRecord(root)) return `its first document's importers are ${importers.join(', ') || 'none'}, where the package manager's own record holds the root alone`;
  const fields = Object.keys(root).filter((key) => key !== 'configDependencies' && key !== 'packageManagerDependencies');
  if (fields.length > 0) return `its first document's root declares ${fields.join(', ')}, which the package manager's own record does not`;
  const config = root.configDependencies;
  if (config !== undefined && config !== null && (!isRecord(config) || Object.keys(config).length > 0)) {
    return `it declares config dependencies (${isRecord(config) ? Object.keys(config).join(', ') : 'an unreadable set'}), packages that configure the install itself`;
  }
  const managers = root.packageManagerDependencies;
  if (managers !== undefined && managers !== null) {
    if (!isRecord(managers)) return "its first document's packageManagerDependencies is not a mapping";
    const others = Object.keys(managers).filter((name) => name !== 'pnpm');
    if (others.length > 0) return `its first document pins ${others.join(', ')} as a package manager, where only pnpm is one`;
  }
  for (const section of ['packages', 'snapshots'] as const) {
    const entries = document[section];
    if (entries === undefined || entries === null) continue;
    if (!isRecord(entries)) return `its first document's ${section} is not a mapping`;
    const foreign = Object.keys(entries).filter((key) => !PACKAGE_MANAGER_PACKAGE.test(key));
    if (foreign.length > 0) return `its first document's ${section} hold ${foreign.slice(0, 3).join(', ')}, which is not pnpm`;
  }
  return null;
}

/**
 * `pnpm-lock.yaml` as a stream of YAML documents (A-R84-01): one, the
 * project's, or two, where pnpm 12 has written the package manager's own
 * record before it. Any other count is refused.
 */
function pnpmPackages(documents: unknown): ReturnType<DependencyInstaller['packages']> {
  if (!Array.isArray(documents)) return { ok: false, reason: 'pnpm-lock.yaml was not read as a list of YAML documents' };
  const [first, second] = documents as unknown[];
  if (documents.length === 1) return pnpmProject(first);
  if (documents.length !== 2) return { ok: false, reason: `pnpm-lock.yaml holds ${String(documents.length)} YAML documents; one is read, or two where the first is the package manager's own record` };
  const reason = notThePackageManagers(first);
  if (reason !== null) return { ok: false, reason: `pnpm-lock.yaml holds two YAML documents and ${reason}` };
  return pnpmProject(second);
}

/** The environment both installs run with: no prompt, no script, a home they may write. */
const ENV = Object.freeze({ HOME: '/tmp', COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', npm_config_ignore_scripts: 'true' });

/**
 * pnpm's, with what pnpm 12 reads from its environment and ignores as an
 * argument (A-R84-01): no retry of a failed fetch, and no workspace member
 * hoisted beside the registry packages. Its wrapper downloads the native
 * binary with Node's `fetch`, which reads the sandbox's proxy variables only
 * when told to; without that the install reaches nothing and fails.
 */
const PNPM_ENV = Object.freeze({ ...ENV, NODE_USE_ENV_PROXY: '1', PNPM_CONFIG_FETCH_RETRIES: '0', PNPM_CONFIG_HOIST_WORKSPACE_PACKAGES: 'false' });

/** No install needs a manifest's scripts, and one that reads none can run none (A-R45-01). */
const STRIPPED = Object.freeze(['scripts']);

/** pnpm's also lose the fields that pin a package manager: pnpm 12 refuses a manifest that pins another, and which pnpm runs is declared here (A-R84-01). */
const PNPM_STRIPPED = Object.freeze(['scripts', 'packageManager', 'devEngines']);

/**
 * The keys of `pnpm-workspace.yaml` an install is given (A-R84-01): the
 * workspace's packages, and the settings pnpm records in the lockfile and
 * compares in a frozen install, so one that differs from what was locked
 * fails the install. `excludeLinksFromLockfile` and
 * `injectWorkspacePackages` are compared too and left out, since each changes
 * what an install links; a lockfile locked with either fails on the mismatch.
 */
const PNPM_KEPT = Object.freeze({
  file: 'pnpm-workspace.yaml',
  keys: Object.freeze(['packages', 'catalog', 'catalogs', 'overrides', 'packageExtensions', 'ignoredOptionalDependencies', 'autoInstallPeers', 'peersSuffixMaxLength']),
});

/** `npm ci`: the lockfile exactly, no script, no audit or funding request, no retry. */
export const NPM_INSTALLER: DependencyInstaller = Object.freeze({
  stack: 'npm',
  lockfile: 'package-lock.json',
  format: 'json',
  manifest: 'package.json',
  files: Object.freeze(['package.json', 'package-lock.json']),
  nested: 'package.json',
  stripped: STRIPPED,
  kept: null,
  trees: NODE_DEPENDENCY_TREES,
  image: DEPENDENCY_AUDIT_IMAGE,
  steps: Object.freeze([Object.freeze(['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund', '--fetch-retries=0'] as const)] as const),
  env: ENV,
  packages: npmPackages,
  failure,
  written: null,
});

/**
 * `pnpm install --frozen-lockfile`: the lockfile exactly, no script, no
 * pnpmfile, and from its environment no retry and no workspace member
 * hoisted beside the registry packages.
 */
export const PNPM_INSTALLER: DependencyInstaller = Object.freeze({
  stack: 'pnpm',
  lockfile: 'pnpm-lock.yaml',
  format: 'yaml-documents',
  manifest: 'package.json',
  files: Object.freeze(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']),
  nested: 'package.json',
  stripped: PNPM_STRIPPED,
  kept: PNPM_KEPT,
  trees: NODE_DEPENDENCY_TREES,
  image: DEPENDENCY_AUDIT_IMAGE,
  steps: Object.freeze([Object.freeze([
    'corepack', PNPM_PACKAGE, 'install', '--frozen-lockfile', '--ignore-scripts', '--ignore-pnpmfile',
  ] as const)] as const),
  env: PNPM_ENV,
  packages: pnpmPackages,
  failure,
  written: null,
});

/** Every installer, by the lockfile that selects it. */
export const INSTALLERS: readonly DependencyInstaller[] = Object.freeze([NPM_INSTALLER, PNPM_INSTALLER, UV_INSTALLER, PIP_INSTALLER, GO_INSTALLER]);
