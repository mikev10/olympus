/**
 * The one package the release publishes (R46a, A-R46-02). The npm scope the
 * workspace packages are named under belongs to someone else, so none of
 * them can be published, and a published manifest that named one would have
 * every install resolve it from a scope a third party controls. So the CLI's
 * package carries the others:
 *
 * - every released package is built and packed as before;
 * - the CLI's tarball is unpacked, and each other package is put, whole,
 *   under `dist/node_modules/<its name>`, where Node resolves it for the
 *   code beside it and for nothing outside the package;
 * - every third-party package the released packages run is carried under
 *   `dist/node_modules/<its name>` too, at the version and with the bytes
 *   `pnpm-lock.yaml` holds, so the manifest names no dependency
 *   (`scripts/release-tree.ts`, R126);
 * - the manifest is written from a fixed list of fields, with every carried
 *   `bin`;
 * - `npm pack` makes one tarball, which is then unpacked again and checked:
 *   the manifest it holds, that it holds every file that was staged, and
 *   that the third-party packages it carries are the lockfile's tree.
 *
 *     node scripts/release-pack.ts <directory> [--repository <url>] [--version <version>]
 *     node scripts/release-pack.ts --check-manifest <package.json>
 *     node scripts/release-pack.ts --check-tag <tag>
 *     node scripts/release-pack.ts --check-tree <install directory>
 *
 * Nothing here publishes. `.github/workflows/release.yml` does, from the
 * tarball this makes.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertCarriedTree, assertInstalledTree, ROOT_ENTRIES, carryTree, expectedTree, filesUnder, npmFetch, run, type Fetcher, type LockedEntry, type TreeRoots, type Workspace } from './release-tree.ts';

export { run } from './release-tree.ts';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The scope the workspace packages are named under, and no published manifest may name. */
export const SCOPE = '@olympus-ai/';

export interface ReleasedPackage {
  readonly name: string;
  readonly dir: string;
}

/** Every workspace package with a `build` script: the packages the release ships. */
export function releasedPackages(root: string = ROOT): ReleasedPackage[] {
  const out: ReleasedPackage[] = [];
  for (const parent of [join(root, 'packages'), join(root, 'packages', 'drivers')]) {
    for (const entry of readdirSync(parent, { withFileTypes: true })) {
      const file = join(parent, entry.name, 'package.json');
      if (!entry.isDirectory() || !existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as { name?: unknown; scripts?: Record<string, unknown> };
      if (typeof pkg.name === 'string' && typeof pkg.scripts?.build === 'string') out.push({ name: pkg.name, dir: join(parent, entry.name) });
    }
  }
  return out;
}

/** The workspace's scope, and the released packages in it: what the one package carries of the workspace's own. */
export function workspace(root: string = ROOT): Workspace {
  return { scope: SCOPE, released: releasedPackages(root).map((p) => p.name).filter((name) => name.startsWith(SCOPE)).sort() };
}

/** One exact version: no range, no tag, no alias, no path, no URL. */
const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;

/** Every field through which a manifest can make an install fetch or keep another package. */
const OTHER_DEPENDENCY_FIELDS = ['devDependencies', 'peerDependencies', 'peerDependenciesMeta', 'optionalDependencies', 'bundleDependencies', 'bundledDependencies', 'overrides', 'resolutions'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The fields of the CLI's packed manifest the published one keeps. Everything else is written here or left out. */
const KEPT_FIELDS = ['name', 'version', 'description', 'license', 'type', 'main', 'types', 'sideEffects', 'engines'];

/** Every field a published manifest may have: the kept ones, and the four this script writes. */
const WRITTEN_FIELDS = new Set([...KEPT_FIELDS, 'bin', 'files', 'repository', 'dependencies']);

/** A file of the package's own build: under `dist`, and not climbing out of it. */
function insideDist(path: unknown): path is string {
  return typeof path === 'string' && path.startsWith('./dist/') && !path.split(/[\\/]/u).includes('..');
}

/**
 * What a published manifest must be, checked on the manifest read back out
 * of the tarball. A name in the workspace's scope, in any dependency field
 * or behind an alias, is refused: it would be fetched from a scope this
 * project does not own. So is anything this script does not write: a second
 * kind of dependency, a range, a script that would run on install, any other
 * field, and a `main`, `types` or command outside `dist`. npm packs the file
 * `main` or a command names whatever `files` says, and builds a `binding.gyp`
 * at a package's root on install with no script asking it to.
 */
export function assertPublishedManifest(manifest: unknown): void {
  if (!isRecord(manifest)) throw new Error('release: the published manifest is not an object');
  const { name, version, dependencies } = manifest;
  if (typeof name !== 'string' || name === '' || name.startsWith('@')) throw new Error(`release: the published manifest is named ${JSON.stringify(name)}, and only an unscoped name is this project's to publish`);
  if (typeof version !== 'string' || !EXACT.test(version)) throw new Error(`release: the published manifest's version is ${JSON.stringify(version)}`);
  if (manifest.private !== undefined) throw new Error('release: the published manifest is marked private');
  if (manifest.scripts !== undefined) throw new Error('release: the published manifest has scripts, and one could run on the host that installs it');
  for (const field of OTHER_DEPENDENCY_FIELDS) {
    if (manifest[field] !== undefined) throw new Error(`release: the published manifest has ${field}; it may have dependencies and no other kind`);
  }
  for (const field of Object.keys(manifest)) {
    if (!WRITTEN_FIELDS.has(field)) throw new Error(`release: the published manifest has ${field}, which the release does not write`);
  }
  for (const field of ['main', 'types']) {
    if (manifest[field] !== undefined && !insideDist(manifest[field])) throw new Error(`release: the published manifest's ${field} is ${JSON.stringify(manifest[field])}, which is not a file under ./dist/`);
  }
  if (!isRecord(manifest.bin)) throw new Error('release: the published manifest has no bin, and the one package is its two commands');
  for (const [command, target] of Object.entries(manifest.bin)) {
    if (!insideDist(target)) throw new Error(`release: the published manifest's bin.${command} is ${JSON.stringify(target)}, which is not a file under ./dist/`);
  }
  if (JSON.stringify(manifest.files) !== JSON.stringify(['dist'])) throw new Error(`release: the published manifest's files are ${JSON.stringify(manifest.files)}, and the one package ships dist and nothing else`);
  if (dependencies === undefined) return;
  if (!isRecord(dependencies)) throw new Error('release: the published manifest\'s dependencies are not an object');
  for (const [dependency, spec] of Object.entries(dependencies)) {
    // npm folds a name's case when it resolves one, so the scope is refused however it is spelled.
    if (dependency.toLowerCase().startsWith(SCOPE)) throw new Error(`release: the published manifest depends on ${dependency}, which an install would fetch from a scope this project does not own`);
    if (typeof spec !== 'string' || !EXACT.test(spec)) throw new Error(`release: the published manifest depends on ${dependency} at ${JSON.stringify(spec)}, which is not one exact version`);
  }
}

interface PackedManifest {
  readonly name: string;
  readonly version: string;
  readonly dependencies: Readonly<Record<string, string>>;
  readonly bin: Readonly<Record<string, string>>;
  readonly raw: Readonly<Record<string, unknown>>;
}

function strings(value: unknown, what: string): Record<string, string> {
  if (value === undefined) return {};
  if (!isRecord(value)) throw new Error(`release: ${what} is not an object`);
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string') throw new Error(`release: ${what}.${key} is not a string`);
    out[key] = item;
  }
  return out;
}

export function readPacked(file: string): PackedManifest {
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(raw) || typeof raw.name !== 'string' || typeof raw.version !== 'string') throw new Error(`release: ${file} has no name or no version`);
  for (const field of ['peerDependencies', 'optionalDependencies', 'bundleDependencies', 'bundledDependencies']) {
    if (raw[field] !== undefined) throw new Error(`release: ${raw.name} declares ${field}, which the one package has no way to carry`);
  }
  return { name: raw.name, version: raw.version, dependencies: strings(raw.dependencies, `${raw.name}'s dependencies`), bin: strings(raw.bin, `${raw.name}'s bin`), raw };
}

/** Where a carried package sits inside the one package. */
function carriedAt(name: string): string {
  return `dist/node_modules/${name}`;
}

/**
 * The manifest of the one package: the CLI's own fields and every `bin` of
 * every carried package. It names no dependency: the third-party packages
 * are carried too (R126). A carried package that depends on a scoped one not
 * carried, a third-party dependency at anything but one exact version, two
 * packages that want different versions of one name, or two that name the
 * same command, each refuse. Where `options.version` is given, so does any
 * package, the CLI or a carried one, packed at another version: packing runs
 * each package's own scripts, so what was packed is compared with what the
 * tag was checked against, after the packing. A pack that is not a release
 * is given none, and the workspace's packages need not agree before the
 * first release writes their versions.
 */
export function publishedManifest(cli: PackedManifest, carried: readonly PackedManifest[], options: { readonly repository?: string; readonly version?: string } = {}): Record<string, unknown> & { readonly bin: Readonly<Record<string, string>> } {
  const { repository } = options;
  const names = new Set([cli.name, ...carried.map((p) => p.name)]);
  const dependencies: Record<string, string> = {};
  const bin: Record<string, string> = {};
  for (const pkg of [cli, ...carried]) {
    if (pkg !== cli && !pkg.name.startsWith(SCOPE)) throw new Error(`release: ${pkg.name} is not in the workspace's scope, so it has no place to be carried`);
    if (options.version !== undefined && pkg.version !== options.version) throw new Error(`release: ${pkg.name} was packed at ${pkg.version}, and ${options.version} was asked for`);
    for (const [dependency, spec] of Object.entries(pkg.dependencies)) {
      if (dependency.startsWith(SCOPE)) {
        if (!names.has(dependency)) throw new Error(`release: ${pkg.name} depends on ${dependency}, which is not a released package and would not be in the tarball`);
        continue;
      }
      if (!EXACT.test(spec)) throw new Error(`release: ${pkg.name} depends on ${dependency} at ${JSON.stringify(spec)}, which is not one exact version`);
      const held = dependencies[dependency];
      if (held !== undefined && held !== spec) throw new Error(`release: ${dependency} is wanted at ${held} and at ${spec}; the one package installs one version`);
      dependencies[dependency] = spec;
    }
    for (const [command, target] of Object.entries(pkg.bin)) {
      if (bin[command] !== undefined) throw new Error(`release: two packages name the command ${command}`);
      const inside = target.replace(/^\.\//u, '');
      bin[command] = pkg === cli ? `./${inside}` : `./${carriedAt(pkg.name)}/${inside}`;
    }
  }
  const manifest: Record<string, unknown> = {};
  for (const field of KEPT_FIELDS) {
    if (cli.raw[field] !== undefined) manifest[field] = cli.raw[field];
  }
  manifest.bin = bin;
  manifest.files = ['dist'];
  // npm checks this against the repository a provenance statement names, so only the workflow, which knows it, gives it.
  if (repository !== undefined) manifest.repository = { type: 'git', url: repository };
  assertPublishedManifest(manifest);
  return { ...manifest, bin };
}


/**
 * The tarball is what was staged: the same files, each with the same bytes,
 * and nothing at its root but what the release put there. Each argument maps
 * a path to the SHA-256 of the file's contents.
 */
export function assertSamePackage(staged: ReadonlyMap<string, string>, held: ReadonlyMap<string, string>): void {
  const stray = [...new Set([...staged.keys(), ...held.keys()].map((file) => file.split('/')[0] ?? file))].filter((entry) => !ROOT_ENTRIES.has(entry));
  if (stray.length > 0) throw new Error(`release: the one package would hold ${stray.join(', ')} at its root, where only ${[...ROOT_ENTRIES].join(', ')} belong`);
  const lost = [...staged.keys()].filter((file) => !held.has(file));
  const added = [...held.keys()].filter((file) => !staged.has(file));
  const changed = [...staged.keys()].filter((file) => held.has(file) && held.get(file) !== staged.get(file));
  if (lost.length > 0 || added.length > 0 || changed.length > 0) {
    throw new Error(`release: the tarball is not what was staged; ${String(lost.length)} missing (${lost.slice(0, 5).join(', ')}), ${String(added.length)} unexpected (${added.slice(0, 5).join(', ')}), ${String(changed.length)} changed (${changed.slice(0, 5).join(', ')})`);
  }
}

/** Unpacks a tarball named relative to `work` into a new directory under it, and returns the `package` directory npm tarballs hold. */
function unpack(work: string, tarball: string, into: string): string {
  mkdirSync(join(work, into), { recursive: true });
  // Relative names only: a tar that reads `C:` as a remote host never sees a drive letter.
  run('tar', ['-xzf', tarball, '-C', into], work);
  const unpacked = join(work, into, 'package');
  if (!existsSync(join(unpacked, 'package.json'))) throw new Error(`release: ${tarball} holds no package/package.json`);
  return unpacked;
}

export interface PackedRelease {
  /** The tarball, inside the directory it was asked for in. */
  readonly file: string;
  readonly name: string;
  readonly version: string;
  /** The names of the packages carried inside it. */
  readonly carried: readonly string[];
  /** The third-party packages it carries, as read back out of the tarball and held to `pnpm-lock.yaml`. */
  readonly tree: readonly LockedEntry[];
}

/** Each released package's lockfile importer, and the third-party packages its manifest names, each at its exact version. */
export function treeRoots(root: string = ROOT): TreeRoots {
  const roots = new Map<string, Record<string, string>>();
  for (const pkg of releasedPackages(root)) {
    const { dependencies } = readPacked(join(pkg.dir, 'package.json'));
    const thirdParty = Object.fromEntries(Object.entries(dependencies).filter(([name]) => !name.startsWith(SCOPE)));
    roots.set(relative(root, pkg.dir).split(/[\\/]/u).join('/'), thirdParty);
  }
  return roots;
}

/**
 * The third-party dependencies each packed manifest names are the ones its
 * source manifest names, which the tree is read for. Packing runs a
 * package's own scripts, so a dependency added or changed there would be
 * carried by no one.
 */
export function assertRootsAgree(source: TreeRoots, packed: TreeRoots): void {
  const canonical = (deps: Readonly<Record<string, string>> | undefined): string => JSON.stringify(Object.fromEntries(Object.entries(deps ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))));
  for (const importer of new Set([...source.keys(), ...packed.keys()])) {
    if (canonical(source.get(importer)) !== canonical(packed.get(importer))) {
      throw new Error(`release: ${importer} was packed depending on ${canonical(packed.get(importer))}, and its manifest names ${canonical(source.get(importer))}`);
    }
  }
}

/**
 * Builds every released package and writes the one tarball into `directory`.
 * `repository` is the URL the manifest names as its source; without it the
 * tarball installs and runs the same and cannot be published with provenance.
 * `version` is the version it must come out at, and it refuses at any other.
 */
export function packRelease(directory: string, options: { readonly root?: string; readonly repository?: string; readonly version?: string; readonly fetch?: Fetcher } = {}): PackedRelease {
  const root = options.root ?? ROOT;
  const dest = resolve(directory);
  const packages = releasedPackages(root);
  const unscoped = packages.filter((p) => !p.name.startsWith(SCOPE));
  const [cliPackage] = unscoped;
  if (unscoped.length !== 1 || cliPackage === undefined) throw new Error(`release: ${String(unscoped.length)} released packages are outside the workspace's scope; exactly one is published`);
  mkdirSync(dest, { recursive: true });
  const work = join(dest, 'work');
  if (existsSync(work)) throw new Error(`release: ${work} exists; it is this script's own and is removed when it finishes`);
  // A file deleted from src/ must not survive in dist/ from an earlier build.
  for (const pkg of packages) rmSync(join(pkg.dir, 'dist'), { recursive: true, force: true });
  run('pnpm', ['build'], root);
  try {
    mkdirSync(join(work, 'tarballs'), { recursive: true });
    const packed = new Map<string, string>();
    for (const pkg of packages) {
      const before = new Set(readdirSync(join(work, 'tarballs')));
      run('pnpm', ['pack', '--pack-destination', join(work, 'tarballs')], pkg.dir);
      const made = readdirSync(join(work, 'tarballs')).filter((f) => !before.has(f));
      if (made.length !== 1 || made[0] === undefined) throw new Error(`release: packing ${pkg.name} made ${String(made.length)} tarballs`);
      packed.set(pkg.name, `tarballs/${made[0]}`);
    }
    const tarballOf = (name: string): string => {
      const tarball = packed.get(name);
      if (tarball === undefined) throw new Error(`release: ${name} was not packed`);
      return tarball;
    };
    const stage = unpack(work, tarballOf(cliPackage.name), 'stage');
    const cli = readPacked(join(stage, 'package.json'));
    const carried: PackedManifest[] = [];
    packages.filter((p) => p !== cliPackage).forEach((pkg, index) => {
      const unpacked = unpack(work, tarballOf(pkg.name), `carried-${String(index)}`);
      const manifest = readPacked(join(unpacked, 'package.json'));
      if (manifest.name !== pkg.name) throw new Error(`release: ${pkg.name}'s tarball holds ${manifest.name}`);
      const target = join(stage, ...carriedAt(pkg.name).split('/'));
      if (existsSync(target)) throw new Error(`release: ${carriedAt(pkg.name)} is already in the CLI's tarball`);
      mkdirSync(dirname(target), { recursive: true });
      renameSync(unpacked, target);
      carried.push(manifest);
    });
    // The third-party tree, from the lockfile, each tarball held to its integrity before a byte is carried (R126).
    const roots = treeRoots(root);
    const byName = new Map([cli, ...carried].map((p) => [p.name, p]));
    assertRootsAgree(roots, new Map(packages.map((pkg) => [relative(root, pkg.dir).split(/[\\/]/u).join('/'), Object.fromEntries(Object.entries(byName.get(pkg.name)?.dependencies ?? {}).filter(([name]) => !name.startsWith(SCOPE)))])));
    const tree = expectedTree(root, roots, join(work, 'tree'), options.fetch ?? npmFetch);
    carryTree(stage, tree);
    const manifest = publishedManifest(cli, carried, { ...(options.repository === undefined ? {} : { repository: options.repository }), ...(options.version === undefined ? {} : { version: options.version }) });
    writeFileSync(join(stage, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    // What the registry shows beside the package, and the terms it is offered under.
    for (const file of ['README.md', 'LICENSE']) copyFileSync(join(root, file), join(stage, file));
    const staged = filesUnder(stage);
    for (const bin of Object.values(manifest.bin)) {
      if (!staged.has(bin.replace(/^\.\//u, ''))) throw new Error(`release: the manifest's bin names ${bin}, which is not staged`);
    }
    const before = new Set(readdirSync(dest));
    run('npm', ['pack', '--pack-destination', dest, '--loglevel=error'], stage);
    const made = readdirSync(dest).filter((f) => !before.has(f));
    if (made.length !== 1 || made[0] === undefined) throw new Error(`release: packing the one package made ${String(made.length)} tarballs`);
    // What was made is what is trusted: the manifest and the file list are read back out of the tarball.
    copyFileSync(join(dest, made[0]), join(work, 'made.tgz'));
    const verify = unpack(work, 'made.tgz', 'verify');
    const verified: unknown = JSON.parse(readFileSync(join(verify, 'package.json'), 'utf8'));
    assertPublishedManifest(verified);
    if (JSON.stringify(verified) !== JSON.stringify(manifest)) throw new Error('release: the tarball\'s manifest is not the one that was written');
    assertSamePackage(staged, filesUnder(verify));
    const carriedTree = assertCarriedTree(verify, tree, { scope: SCOPE, released: carried.map((p) => p.name) });
    return { file: join(dest, made[0]), name: cli.name, version: cli.version, carried: carried.map((p) => p.name), tree: carriedTree };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export interface ReleaseTag {
  readonly version: string;
  /** The dist-tag the version is published under: a prerelease's own identifier, or `latest`. */
  readonly distTag: string;
}

const TAG = /^v(\d+\.\d+\.\d+)(?:-([a-z]+)\.\d+)?$/u;

/**
 * What a pushed tag releases. The tag must be `v` and the version every
 * released package's manifest already carries: the workflow publishes a
 * version a pull request wrote, never one a tag's name supplied.
 */
export function releaseTag(tag: string, root: string = ROOT): ReleaseTag {
  const match = TAG.exec(tag);
  if (match === null) throw new Error(`release: ${JSON.stringify(tag)} is not v<major>.<minor>.<patch> or v<major>.<minor>.<patch>-<name>.<n>`);
  if (match[2] === 'latest') throw new Error('release: a prerelease cannot be named latest');
  const version = tag.slice(1);
  const packages = releasedPackages(root);
  if (packages.length === 0) throw new Error('release: no workspace package has a build script');
  for (const pkg of packages) {
    const held = (JSON.parse(readFileSync(join(pkg.dir, 'package.json'), 'utf8')) as { version?: unknown }).version;
    if (held !== version) throw new Error(`release: the tag is ${tag} and ${pkg.name} is at ${JSON.stringify(held)}; the version is written by a pull request before it is tagged`);
  }
  return { version, distTag: match[2] ?? 'latest' };
}

/** `--repository <url>` and `--version <version>`, each once at most and with a value; anything else is not a flag of the pack. */
function packFlags(args: readonly string[]): { repository?: string; version?: string } | undefined {
  const out: { repository?: string; version?: string } = {};
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (value === undefined || value === '') return undefined;
    if (flag === '--repository' && out.repository === undefined) out.repository = value;
    else if (flag === '--version' && out.version === undefined) out.version = value;
    else return undefined;
  }
  return out;
}

/**
 * The install at `install` holds the one package and the tree
 * `pnpm-lock.yaml` at `root` holds for it, and nothing else. The tree's
 * tarballs are fetched into a directory of their own, removed after.
 */
export function checkInstalledTree(install: string, root: string = ROOT, fetch: Fetcher = npmFetch): LockedEntry[] {
  const unscoped = releasedPackages(root).filter((p) => !p.name.startsWith(SCOPE));
  const [one] = unscoped;
  if (unscoped.length !== 1 || one === undefined) throw new Error(`release: ${String(unscoped.length)} released packages are outside the workspace's scope; exactly one is published`);
  const work = mkdtempSync(join(tmpdir(), 'release-tree-'));
  try {
    return assertInstalledTree(resolve(install), one.name, expectedTree(root, treeRoots(root), work, fetch), workspace(root));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** One line per carried third-party package, as the pack and the install check print them. */
function carries(tree: readonly LockedEntry[]): string {
  return tree.map((e) => `carries ${e.name}@${e.version} ${e.integrity}\n`).join('');
}

function main(args: readonly string[]): void {
  const [first, second, third] = args;
  if (first === '--check-manifest' && second !== undefined && third === undefined) {
    assertPublishedManifest(JSON.parse(readFileSync(second, 'utf8')));
    process.stdout.write(`${second} names no dependency in the workspace's scope\n`);
    return;
  }
  if (first === '--check-tag' && second !== undefined && third === undefined) {
    const { version, distTag } = releaseTag(second);
    process.stdout.write(`version=${version}\ndist-tag=${distTag}\n`);
    return;
  }
  if (first === '--check-tree' && second !== undefined && third === undefined) {
    process.stdout.write(carries(checkInstalledTree(second)));
    return;
  }
  const flags = packFlags(args.slice(1));
  if (first !== undefined && first !== '' && !first.startsWith('--') && flags !== undefined) {
    const packed = packRelease(first, flags);
    // The tarball's path is the last line: the release workflow reads it with `tail -n 1`.
    process.stdout.write(`${carries(packed.tree)}${packed.file}\n`);
    return;
  }
  process.stderr.write('usage: node scripts/release-pack.ts <directory> [--repository <url>] [--version <version>]\n       node scripts/release-pack.ts --check-manifest <package.json>\n       node scripts/release-pack.ts --check-tag <tag>\n       node scripts/release-pack.ts --check-tree <install directory>\n');
  process.exitCode = 2;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
