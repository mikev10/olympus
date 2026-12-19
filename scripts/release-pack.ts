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
 * - the manifest is written from a fixed list of fields, with the carried
 *   packages' third-party dependencies and every carried `bin`;
 * - `npm pack` makes one tarball, which is then unpacked again and checked:
 *   the manifest it holds, and that it holds every file that was staged.
 *
 *     node scripts/release-pack.ts <directory> [--repository <url>] [--version <version>]
 *     node scripts/release-pack.ts --check-manifest <package.json>
 *     node scripts/release-pack.ts --check-tag <tag>
 *
 * Nothing here publishes. `.github/workflows/release.yml` does, from the
 * tarball this makes.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
 * The manifest of the one package: the CLI's own fields, every `bin` of
 * every carried package, and the third-party dependencies of all of them.
 * A carried package that depends on a scoped one not carried, two packages
 * that want different versions of one name, or two that name the same
 * command, each refuse. So does a carried package at another version than
 * the CLI's, and a version other than `options.version` where one is given:
 * packing runs each package's own scripts, so what was packed is compared
 * with what the tag was checked against, after the packing.
 */
export function publishedManifest(cli: PackedManifest, carried: readonly PackedManifest[], options: { readonly repository?: string; readonly version?: string } = {}): Record<string, unknown> & { readonly bin: Readonly<Record<string, string>> } {
  const { repository } = options;
  if (options.version !== undefined && cli.version !== options.version) throw new Error(`release: ${cli.name} was packed at ${cli.version}, and ${options.version} was asked for`);
  const names = new Set([cli.name, ...carried.map((p) => p.name)]);
  const dependencies: Record<string, string> = {};
  const bin: Record<string, string> = {};
  for (const pkg of [cli, ...carried]) {
    if (pkg !== cli && !pkg.name.startsWith(SCOPE)) throw new Error(`release: ${pkg.name} is not in the workspace's scope, so it has no place to be carried`);
    if (pkg.version !== cli.version) throw new Error(`release: ${pkg.name} is at ${pkg.version} and the one package at ${cli.version}; every package carries one version`);
    for (const [dependency, spec] of Object.entries(pkg.dependencies)) {
      if (dependency.startsWith(SCOPE)) {
        if (!names.has(dependency)) throw new Error(`release: ${pkg.name} depends on ${dependency}, which is not a released package and would not be in the tarball`);
        continue;
      }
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
  manifest.dependencies = Object.fromEntries(Object.entries(dependencies).sort(([a], [b]) => (a < b ? -1 : 1)));
  assertPublishedManifest(manifest);
  return { ...manifest, bin };
}

/** Every file under `dir`, as a path from it with forward slashes, with the SHA-256 of its bytes. */
function filesUnder(dir: string, prefix = '', out = new Map<string, string>()): Map<string, string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) filesUnder(join(dir, entry.name), path, out);
    else if (entry.isFile()) out.set(path, createHash('sha256').update(readFileSync(join(dir, entry.name))).digest('hex'));
    else throw new Error(`release: ${path} is neither a file nor a directory, and the one package holds nothing else`);
  }
  return out;
}

/** What the one package holds at its root: its manifest, what the registry shows beside it, and its build. */
const ROOT_ENTRIES = new Set(['package.json', 'README.md', 'LICENSE', 'dist']);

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
}

/**
 * Builds every released package and writes the one tarball into `directory`.
 * `repository` is the URL the manifest names as its source; without it the
 * tarball installs and runs the same and cannot be published with provenance.
 * `version` is the version it must come out at, and it refuses at any other.
 */
export function packRelease(directory: string, options: { readonly root?: string; readonly repository?: string; readonly version?: string } = {}): PackedRelease {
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
    return { file: join(dest, made[0]), name: cli.name, version: cli.version, carried: carried.map((p) => p.name) };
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
  const flags = packFlags(args.slice(1));
  if (first !== undefined && first !== '' && !first.startsWith('--') && flags !== undefined) {
    const packed = packRelease(first, flags);
    process.stdout.write(`${packed.file}\n`);
    return;
  }
  process.stderr.write('usage: node scripts/release-pack.ts <directory> [--repository <url>] [--version <version>]\n       node scripts/release-pack.ts --check-manifest <package.json>\n       node scripts/release-pack.ts --check-tag <tag>\n');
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
