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
 *     node scripts/release-pack.ts <directory> [--repository <url>]
 *     node scripts/release-pack.ts --check-manifest <package.json>
 *     node scripts/release-pack.ts --check-tag <tag>
 *
 * Nothing here publishes. `.github/workflows/release.yml` does, from the
 * tarball this makes.
 */
import { spawnSync } from 'node:child_process';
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

/**
 * What a published manifest must be, checked on the manifest read back out
 * of the tarball. A name in the workspace's scope, in any dependency field
 * or behind an alias, is refused: it would be fetched from a scope this
 * project does not own. So is anything this script does not write: a second
 * kind of dependency, a range, a script that would run on install.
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
  if (dependencies === undefined) return;
  if (!isRecord(dependencies)) throw new Error('release: the published manifest\'s dependencies are not an object');
  for (const [dependency, spec] of Object.entries(dependencies)) {
    if (dependency.startsWith(SCOPE)) throw new Error(`release: the published manifest depends on ${dependency}, which an install would fetch from a scope this project does not own`);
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

function readPacked(file: string): PackedManifest {
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(raw) || typeof raw.name !== 'string' || typeof raw.version !== 'string') throw new Error(`release: ${file} has no name or no version`);
  for (const field of ['peerDependencies', 'optionalDependencies', 'bundleDependencies', 'bundledDependencies']) {
    if (raw[field] !== undefined) throw new Error(`release: ${raw.name} declares ${field}, which the one package has no way to carry`);
  }
  return { name: raw.name, version: raw.version, dependencies: strings(raw.dependencies, `${raw.name}'s dependencies`), bin: strings(raw.bin, `${raw.name}'s bin`), raw };
}

/** The fields of the CLI's packed manifest the published one keeps. Everything else is written here or left out. */
const KEPT_FIELDS = ['name', 'version', 'description', 'license', 'type', 'main', 'types', 'sideEffects', 'engines'];

/** Where a carried package sits inside the one package. */
function carriedAt(name: string): string {
  return `dist/node_modules/${name}`;
}

/**
 * The manifest of the one package: the CLI's own fields, every `bin` of
 * every carried package, and the third-party dependencies of all of them.
 * A carried package that depends on a scoped one not carried, two packages
 * that want different versions of one name, or two that name the same
 * command, each refuse.
 */
export function publishedManifest(cli: PackedManifest, carried: readonly PackedManifest[], repository?: string): Record<string, unknown> {
  const names = new Set([cli.name, ...carried.map((p) => p.name)]);
  const dependencies: Record<string, string> = {};
  const bin: Record<string, string> = {};
  for (const pkg of [cli, ...carried]) {
    if (pkg !== cli && !pkg.name.startsWith(SCOPE)) throw new Error(`release: ${pkg.name} is not in the workspace's scope, so it has no place to be carried`);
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
  return manifest;
}

/** Every file under `dir`, as a path from it with forward slashes. */
function filesUnder(dir: string, prefix = ''): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) out.push(...filesUnder(join(dir, entry.name), path));
    else out.push(path);
  }
  return out;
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
 */
export function packRelease(directory: string, options: { readonly root?: string; readonly repository?: string } = {}): PackedRelease {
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
    const manifest = publishedManifest(cli, carried, options.repository);
    writeFileSync(join(stage, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    // What the registry shows beside the package, and the terms it is offered under.
    for (const file of ['README.md', 'LICENSE']) copyFileSync(join(root, file), join(stage, file));
    const staged = filesUnder(stage).sort();
    for (const bin of Object.values(manifest.bin as Record<string, string>)) {
      if (!staged.includes(bin.replace(/^\.\//u, ''))) throw new Error(`release: the manifest's bin names ${bin}, which is not staged`);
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
    const held = new Set(filesUnder(verify));
    const lost = staged.filter((f) => !held.has(f));
    const added = [...held].filter((f) => !staged.includes(f));
    if (lost.length > 0 || added.length > 0) {
      throw new Error(`release: the tarball is not what was staged; ${String(lost.length)} missing (${lost.slice(0, 5).join(', ')}), ${String(added.length)} unexpected (${added.slice(0, 5).join(', ')})`);
    }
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

function main(args: readonly string[]): void {
  const [first, second, third, fourth] = args;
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
  if (first !== undefined && first !== '' && !first.startsWith('--') && (second === undefined || (second === '--repository' && third !== undefined && third !== '' && fourth === undefined))) {
    const packed = packRelease(first, third === undefined ? {} : { repository: third });
    process.stdout.write(`${packed.file}\n`);
    return;
  }
  process.stderr.write('usage: node scripts/release-pack.ts <directory> [--repository <url>]\n       node scripts/release-pack.ts --check-manifest <package.json>\n       node scripts/release-pack.ts --check-tag <tag>\n');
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
