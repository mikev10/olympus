/**
 * `I9.packaged-host-runs` (R35, #55): the one supported way to run, tested as
 * a user runs it. `scripts/local-release.ts` builds every released package,
 * packs the one package the release publishes, which carries the others
 * (R46a), and installs that tarball into an empty directory. Then, from that
 * install and nothing in the checkout:
 *
 * - the install holds no package in the workspace's scope beside the one
 *   package, and the manifest it installed names none (R46a);
 * - both commands are the one package's own `bin`, and each names JavaScript
 *   the tarball holds;
 * - `factory-host`, started from its `bin` with nothing set, refuses with
 *   every required variable in one list, no stack frame, and a non-zero exit,
 *   before it listens (I5);
 * - `factory-host`, configured with the shipped examples, listens, headless,
 *   and `olympus-ai`, started from its own `bin` as a separate process, reaches
 *   it over HTTP and nothing else (I9);
 * - `factory-host`, with everything else valid, refuses a model key the
 *   provider rejects, before it listens (I5, R55).
 *
 * The key here is not a real one, and start-up asks the provider about it
 * (R55). So the configured host is started with a module preloaded through
 * `NODE_OPTIONS` that answers that one request, and passes every other to
 * the real `fetch`. The host is the installed one and its start-up path is
 * its own: nothing in the product reads these variables or can skip the check.
 *
 * - the install holds the third-party tree `pnpm-lock.yaml` holds and
 *   nothing beside the one package, as `release-pack.ts --check-tree`
 *   reads it (R126);
 *
 * A `bin` pointing at TypeScript, a missing shebang, a file the tarball does
 * not ship, an install that reaches back into the checkout, a third-party
 * package at a version or with bytes the lockfile does not hold, or a
 * refusal that prints a stack fails here.
 *
 * `assertPublishedInstallRuns` is the same drive over what the registry
 * serves for one version, which the release workflow runs after it publishes.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer as createHttpServer, type Server } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { runtime } from '../kit/assert.js';
import { workspaceRoot } from '../kit/workspace.js';
import { asClone, vitestRepository } from './init.js';

const BUILD_MS = 600_000;
const LISTEN_MS = 600_000;
/** The preloaded module: the provider's answer to the key check, from the two variables beside it. */
const PROVIDER_STAND_IN = [
  'const real = globalThis.fetch;',
  'const asked = process.env.CONFORMANCE_KEY_PROBE_URL;',
  'const status = Number(process.env.CONFORMANCE_KEY_PROBE_STATUS);',
  "globalThis.fetch = (input, init) => (String(input instanceof Request ? input.url : input) === asked ? Promise.resolve(new Response('{}', { status })) : real(input, init));",
  '',
].join('\n');
/** Required variables a refusal must name; the table in packages/api/src/host/config.ts is their source. */
const REQUIRED = [
  'FACTORY_API_TOKEN', 'FACTORY_LISTEN_PORT', 'FACTORY_POLICY_FILE', 'FACTORY_ROLES_DIR', 'FACTORY_VAULT_STORE',
  'FACTORY_REPOSITORY', 'FACTORY_TREES', 'ANTHROPIC_API_KEY', 'FACTORY_GIT_REPOSITORY', 'FACTORY_GIT_BASE_BRANCH', 'FACTORY_GIT_TOKEN',
];

/** The model key the configured host is given: not a real one, and no run is started. */
const MADE_UP_KEY = 'unused-no-run-is-started';

/** The endpoint key the listening host is given: not a real one, checked by nothing, and sent nowhere. */
const MADE_UP_ENDPOINT_KEY = 'unused-endpoint-key-no-run-is-started';

interface Ran { readonly code: number | null; readonly stdout: string; readonly stderr: string }

/** The variables a child process needs to find node, git, and Docker, and nothing of the factory's. */
function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'DOCKER_HOST', 'DOCKER_CONFIG', 'ProgramFiles', 'ComSpec']) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

/**
 * The command npm linked for an installed `bin`, as a user's shell runs it
 * from `node_modules/.bin` (review: codex-2, gemini-4): on Windows its `.cmd`
 * shim, which only a shell starts; elsewhere the link itself, which runs
 * through its shebang and its executable bit.
 */
interface Linked { readonly path: string; readonly shell: boolean }

function linkedBin(install: string, name: string): Linked {
  const windows = process.platform === 'win32';
  const path = join(install, 'node_modules', '.bin', windows ? `${name}.cmd` : name);
  if (!existsSync(path)) throw new Error(`I9: npm linked no ${name} into node_modules/.bin, so the README's PATH has no such command`);
  return { path, shell: windows };
}

/** Runs a linked command with these arguments. Under a shell every argument is quoted; none here carries a shell character. */
function invoke(linked: Linked, args: readonly string[]): { command: string; args: string[]; shell: boolean } {
  return linked.shell
    ? { command: [linked.path, ...args].map((a) => `"${a}"`).join(' '), args: [], shell: true }
    : { command: linked.path, args: [...args], shell: false };
}

/** Stops a child and its children: on Windows a shim runs under cmd.exe, and killing that alone leaves the host running. */
function stop(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid !== undefined) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  else child.kill();
}

function run(command: string, args: readonly string[], options: { cwd?: string; env?: Record<string, string>; timeoutMs: number; shell?: boolean }): Promise<Ran> {
  return new Promise((resolveRan, reject) => {
    const child = spawn(command, [...args], { cwd: options.cwd, env: options.env ?? baseEnv(), stdio: ['ignore', 'pipe', 'pipe'], shell: options.shell ?? false });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
    const timer = setTimeout(() => { stop(child); reject(new Error(`I9: ${command} ${args.join(' ')} did not finish in ${String(options.timeoutMs)} ms`)); }, options.timeoutMs);
    child.on('error', reject);
    child.on('close', (code) => { clearTimeout(timer); resolveRan({ code, stdout, stderr }); });
  });
}

/** The file an installed package's `bin` names, which must be JavaScript the tarball shipped. */
function installedBin(install: string, pkg: string, name: string): string {
  const dir = join(install, 'node_modules', ...pkg.split('/'));
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { bin?: Record<string, string> };
  const target = manifest.bin?.[name];
  if (target === undefined) throw new Error(`I9: the installed ${pkg} has no bin named ${name}`);
  if (!target.endsWith('.js')) throw new Error(`I9: the installed ${pkg}'s bin ${name} is ${target}, not JavaScript`);
  const file = join(dir, target);
  if (!existsSync(file)) throw new Error(`I9: the installed ${pkg}'s bin ${name} names ${target}, which the tarball does not hold`);
  if (!readFileSync(file, 'utf8').startsWith('#!/usr/bin/env node\n')) throw new Error(`I9: ${pkg}'s bin ${name} has no node shebang, so it cannot be run as a command`);
  return file;
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => { resolvePort(port); });
    });
  });
}

/** The one package the release publishes, and the command it is named for. */
const ONE_PACKAGE = 'olympus-ai';

/** The directory an install would hold a package of the workspace's scope in, were one fetched by name. */
const SCOPE_DIRECTORY = '@olympus-ai/'.slice(0, -1);

/**
 * What five carried packages ship beside their code and find by path from it.
 * Written out here and not read from their manifests: a directory dropped
 * from a package's `files` is dropped from the tarball without a word, and
 * nothing the drive below starts reads these (review: codex-5, gemini-7).
 */
const SHIPPED_BESIDE_CODE: ReadonlyArray<readonly [string, string]> = [
  ['api', 'rubrics'],
  ['api', 'setup'],
  ['compiler', 'roles'],
  ['driver-claude-code', 'image'],
  ['driver-codex', 'image'],
];

/** npm, which on Windows is a `.cmd` shim only a shell starts. No argument here carries a shell character. */
function npm(args: readonly string[], cwd: string, timeoutMs: number, config: Record<string, string> = {}): Promise<Ran> {
  const env = { ...baseEnv(), ...config };
  return process.platform === 'win32'
    ? run(['npm', ...args].map((a) => `"${a}"`).join(' '), [], { cwd, env, timeoutMs, shell: true })
    : run('npm', args, { cwd, env, timeoutMs });
}

/**
 * An npm configuration of the drive's own under `dir`: a cache, a user and a
 * global configuration, none of them the runner's, so nothing an earlier
 * step cached or configured reaches the install (R126 review: gemini-6).
 * `registry`, when given, is where every package is fetched from.
 */
export async function isolatedNpm(dir: string, registry?: string): Promise<Record<string, string>> {
  await mkdir(join(dir, 'npm-cache'), { recursive: true });
  await writeFile(join(dir, 'npmrc'), '');
  await writeFile(join(dir, 'global-npmrc'), '');
  return {
    npm_config_cache: join(dir, 'npm-cache'), npm_config_userconfig: join(dir, 'npmrc'), npm_config_globalconfig: join(dir, 'global-npmrc'),
    npm_config_update_notifier: 'false', ...(registry === undefined ? {} : { npm_config_registry: registry }),
  };
}

export async function assertPackagedHostRuns(): Promise<void> {
  const root = workspaceRoot();
  const dir = await mkdtemp(join(tmpdir(), 'r35-release-'));
  try {
    const install = join(dir, 'install');
    const released = await run(process.execPath, [join(root, 'scripts', 'local-release.ts'), install], { cwd: root, env: { ...baseEnv() }, timeoutMs: BUILD_MS });
    if (released.code !== 0) throw new Error(`I9: the local release failed\n${released.stderr}`);
    await drivePackagedInstall(root, dir, install);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const VERSION = /^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/u;
/**
 * A version published a moment ago may not be served yet: this many tries,
 * this far apart. The version list is also cached at the registry's edge for
 * up to `max-age=300`, which no client flag reaches past, so the window
 * outlasts five minutes with room to spare: 570 s. Ten tries (270 s) failed
 * 5.0.0's first drive, run 51093487729 (D-R46b-06).
 */
export const REGISTRY_TRIES = 20;
export const REGISTRY_WAIT_MS = 30_000;
/**
 * The registry serves a package's version list with `max-age=300`, and
 * `npm install` answers from its cache while that holds. Without
 * `--prefer-online` every try after a first that missed the new version reads
 * the same cached list, so ten tries 30 seconds apart ask the registry once
 * (5.0.0-rc.0's first drive, run 50871152805). `npm view` asks every time.
 */
export const REGISTRY_INSTALL_ARGS: readonly string[] = ['install', '--prefer-online', '--no-audit', '--no-fund', '--loglevel=error'];

/** The npm codes that mean the registry does not serve the version yet: the one failure a later try can mend. */
const NOT_SERVED_YET = /\bnpm error code (?:ETARGET|E404)\b/u;

/**
 * Installs the manifest at `install` with npm, configured by `config`, trying
 * again while the registry does not serve the version yet and giving up at
 * once on any other failure (R126 review: codex-4, gemini-3). Returns how
 * many tries it took. The published drive passes no schedule, so the one its
 * tests drive is the one it runs; `wait` is the pause between tries, given
 * here only so a test can record the pauses without sitting through them
 * (R46b review: codex-3, gemini-3).
 */
export async function installFromRegistry(
  install: string,
  config: Record<string, string>,
  tries: number = REGISTRY_TRIES,
  waitMs: number = REGISTRY_WAIT_MS,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<number> {
  for (let attempt = 1; ; attempt += 1) {
    const installed = await npm(REGISTRY_INSTALL_ARGS, install, BUILD_MS, config);
    if (installed.code === 0) return attempt;
    if (!NOT_SERVED_YET.test(installed.stderr)) throw new Error(`I9: the registry install failed on try ${String(attempt)} with an error no later try can mend\n${installed.stderr}`);
    if (attempt >= tries) throw new Error(`I9: the registry did not serve the version in ${String(tries)} tries\n${installed.stderr}`);
    await wait(waitMs);
  }
}

/**
 * The drive over a published version (R46a): the one package, installed by
 * name and exact version from the registry into an empty directory, with
 * nothing from the checkout in it. It must be the version asked for, and
 * the registry must hold a provenance statement for it.
 */
export async function assertPublishedInstallRuns(version: string): Promise<void> {
  if (!VERSION.test(version)) throw new Error(`I9: ${JSON.stringify(version)} is not a version this drive can install`);
  const root = workspaceRoot();
  const dir = await mkdtemp(join(tmpdir(), 'r46-published-'));
  try {
    const install = join(dir, 'install');
    await mkdir(install);
    await writeFile(join(install, 'package.json'), `${JSON.stringify({ name: 'factory-published-release', private: true, dependencies: { [ONE_PACKAGE]: version } }, null, 2)}\n`);
    const config = await isolatedNpm(join(dir, 'npm'));
    await installFromRegistry(install, config);
    const held = (JSON.parse(readFileSync(join(install, 'node_modules', ONE_PACKAGE, 'package.json'), 'utf8')) as { version?: unknown }).version;
    if (held !== version) throw new Error(`I9: the registry install holds ${JSON.stringify(held)}, not ${version}`);
    const statement = await npm(['view', `${ONE_PACKAGE}@${version}`, 'dist.attestations.provenance.predicateType'], install, 120_000, config);
    if (statement.code !== 0 || !statement.stdout.includes('slsa.dev/provenance')) {
      throw new Error(`I9: the registry holds no provenance statement for ${ONE_PACKAGE}@${version}\n${statement.stdout}${statement.stderr}`);
    }
    // The signatures and the statement, verified by npm against what was installed.
    const audited = await npm(['audit', 'signatures'], install, 300_000, config);
    if (audited.code !== 0) throw new Error(`I9: npm could not verify the signatures of the registry install\n${audited.stdout}${audited.stderr}`);
    await drivePackagedInstall(root, dir, install);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * The install's third-party tree, held to `pnpm-lock.yaml` at `root` by the
 * release's own command (R126): what both drives run, and what the seeded
 * installs below are refused by.
 */
function checkInstalledTree(root: string, install: string, env: Record<string, string> = {}): Promise<Ran> {
  return run(process.execPath, [join(root, 'scripts', 'release-pack.ts'), '--check-tree', install], { cwd: root, env: { ...baseEnv(), ...env }, timeoutMs: 300_000 });
}

/**
 * Every file a setup can have written, by where it is: the repository's own
 * files and its git configuration, and the configuration directory. The rest
 * of `.git` is git's, and changes with every command git runs.
 */
function setupFiles(repository: string, configDir: string): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const walk = (base: string, label: string, rel: string): void => {
    for (const entry of readdirSync(join(base, rel), { withFileTypes: true })) {
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (label === 'repository' && path === '.git') continue;
      if (entry.isDirectory()) walk(base, label, path);
      else out.set(`${label}/${path}`, readFileSync(join(base, ...path.split('/'))));
    }
  };
  walk(repository, 'repository', '');
  out.set('repository/.git/config', readFileSync(join(repository, '.git', 'config')));
  if (existsSync(configDir)) walk(configDir, 'config', '');
  return out;
}

/** The token init draws at random, as a line of the host.env it writes. */
const TOKEN_LINE = /^FACTORY_API_TOKEN=(.*)$/mu;

/**
 * Two setups are the same when they hold the same files, each with the same
 * bytes, but the host.env's API token, which each must set (R133).
 */
function assertSameSetup(byHost: ReadonlyMap<string, Buffer>, viaCli: ReadonlyMap<string, Buffer>): void {
  const names = [...new Set([...byHost.keys(), ...viaCli.keys()])].sort();
  const differ: string[] = [];
  for (const name of names) {
    const a = byHost.get(name);
    const b = viaCli.get(name);
    if (a === undefined || b === undefined) {
      differ.push(`${name} is written by ${a === undefined ? ONE_PACKAGE : 'factory-host'} init alone`);
      continue;
    }
    if (name === 'config/host.env') {
      const [ta, tb] = [TOKEN_LINE.exec(a.toString('utf8'))?.[1], TOKEN_LINE.exec(b.toString('utf8'))?.[1]];
      if (ta === undefined || ta === '' || tb === undefined || tb === '') {
        differ.push(`${name} sets no FACTORY_API_TOKEN`);
        continue;
      }
      if (a.toString('utf8').replace(TOKEN_LINE, '') !== b.toString('utf8').replace(TOKEN_LINE, '')) differ.push(`${name} differs beyond its token`);
      continue;
    }
    if (!a.equals(b)) differ.push(`${name} differs`);
  }
  if (byHost.size === 0) differ.push('factory-host init wrote nothing');
  if (differ.length > 0) throw new Error(`I9: ${ONE_PACKAGE} init does not write what factory-host init writes\n  ${differ.join('\n  ')}`);
}

/**
 * What both drives share: `install` holds the one package, however it got
 * there, and `dir` is a scratch directory beside it that the caller removes.
 */
async function drivePackagedInstall(root: string, dir: string, install: string): Promise<void> {
  let host: ChildProcess | undefined;
  try {
    // Fetched by name, a workspace package would come from a scope a third party controls (A-R46-02).
    if (existsSync(join(install, 'node_modules', SCOPE_DIRECTORY))) throw new Error(`I9: the install holds node_modules/${SCOPE_DIRECTORY}, so a workspace package was installed beside the one package`);
    const checked = await run(process.execPath, [join(root, 'scripts', 'release-pack.ts'), '--check-manifest', join(install, 'node_modules', ONE_PACKAGE, 'package.json')], { cwd: root, timeoutMs: 60_000 });
    if (checked.code !== 0) throw new Error(`I9: the installed manifest is not one the release may publish\n${checked.stderr}`);
    // Every third-party package at the lockfile's version and bytes, and nothing installed beside the one package (R126).
    const tree = await checkInstalledTree(root, install);
    if (tree.code !== 0) throw new Error(`I9: the install does not hold the third-party tree pnpm-lock.yaml holds\n${tree.stderr}`);
    for (const [name, directory] of SHIPPED_BESIDE_CODE) {
      const shipped = join(install, 'node_modules', ONE_PACKAGE, 'dist', 'node_modules', SCOPE_DIRECTORY, name, directory);
      if (!existsSync(shipped) || readdirSync(shipped).length === 0) throw new Error(`I9: the install holds no ${directory} for ${name}, which that package ships beside its code and reads from there`);
    }
    // The skills the CLI ships, each with the bytes the workspace holds: the published file list carries them (R133).
    const shippedSkills = join(install, 'node_modules', ONE_PACKAGE, 'dist', 'skills');
    const sourceSkills = join(root, 'packages', 'cli', 'src', 'skills');
    const skillNames = readdirSync(sourceSkills).filter((name) => existsSync(join(sourceSkills, name, 'SKILL.md'))).sort();
    if (skillNames.length === 0) throw new Error('I9: the workspace holds no skills for the CLI to ship');
    for (const name of skillNames) {
      const file = join(shippedSkills, name, 'SKILL.md');
      if (!existsSync(file) || !readFileSync(file).equals(readFileSync(join(sourceSkills, name, 'SKILL.md')))) throw new Error(`I9: the package does not ship the skill ${name} as the workspace holds it`);
    }
    const hostBin = installedBin(install, ONE_PACKAGE, 'factory-host');
    const cliBin = installedBin(install, ONE_PACKAGE, ONE_PACKAGE);
    if (hostBin.startsWith(root) || cliBin.startsWith(root)) throw new Error('I9: an installed bin resolves into the checkout');
    // Each command is then run as the README says to, from node_modules/.bin, never as node <file> (review: codex-2, gemini-4).
    const hostCmd = linkedBin(install, 'factory-host');
    const cliCmd = linkedBin(install, 'olympus-ai');
    const runLinked = (linked: Linked, args: readonly string[], env: Record<string, string>): Promise<Ran> => {
      const call = invoke(linked, args);
      return run(call.command, call.args, { cwd: dir, env, timeoutMs: 60_000, shell: call.shell });
    };

    // Nothing set: one refusal naming every required variable, no frame, a non-zero exit.
    const refused = await runLinked(hostCmd, [], baseEnv());
    if (refused.code === 0) throw new Error('I9: factory-host started with nothing set');
    const missing = REQUIRED.filter((name) => !refused.stderr.includes(`${name} is not set`));
    if (missing.length > 0) throw new Error(`I9: the refusal does not name ${missing.join(', ')}\n${refused.stderr}`);
    if (/^\s+at /mu.test(refused.stderr)) throw new Error(`I9: the refusal prints a stack trace\n${refused.stderr}`);
    // The executable prints the list itself (A-HS-01): its first line is the refusal, not Node's report of an uncaught throw.
    if (!refused.stderr.startsWith('factory-host: not started;') || refused.stderr.includes('node:internal')) {
      throw new Error(`I9: the refusal is not printed by the executable as one list\n${refused.stderr}`);
    }
    if (!refused.stderr.includes('.env.example')) throw new Error(`I9: the refusal does not say where the variables are described\n${refused.stderr}`);

    // Configured as the README says, by the installed `factory-host init`, from the setup the package ships: nothing
    // of the host's configuration comes from the checkout (R126 review: codex-3). The repository is a user's clone.
    const repository = join(dir, 'repo');
    await mkdir(repository);
    await vitestRepository(repository);
    asClone(repository);
    const configDir = join(dir, 'config');
    const initArgs = ['init', '--base-branch', 'main', '--repository', repository, '--config-dir', configDir];
    const pristine = join(dir, 'repo-before-init');
    await cp(repository, pristine, { recursive: true });
    const initialized = await runLinked(hostCmd, initArgs, baseEnv());
    if (initialized.code !== 0) throw new Error(`I9: the installed factory-host init did not write a setup\n${initialized.stderr}`);
    // The same setup through the CLI's own command, from the same repository as it stood: every file the same bytes,
    // but the API token, which init draws at random each time (R133).
    const byHost = setupFiles(repository, configDir);
    await rm(repository, { recursive: true, force: true });
    await rm(configDir, { recursive: true, force: true });
    await cp(pristine, repository, { recursive: true });
    const viaCli = await runLinked(cliCmd, initArgs, baseEnv());
    if (viaCli.code !== 0) throw new Error(`I9: the installed ${ONE_PACKAGE} init did not write a setup\n${viaCli.stderr}`);
    assertSameSetup(byHost, setupFiles(repository, configDir));
    // The one line an operator edits: the port init writes may be taken here.
    const envFile = join(configDir, 'host.env');
    const port = await freePort();
    const written = await readFile(envFile, 'utf8');
    const ported = written.replace(/^FACTORY_LISTEN_PORT=\d+$/mu, `FACTORY_LISTEN_PORT=${String(port)}`);
    if (ported === written) throw new Error(`I9: the host.env init wrote sets no FACTORY_LISTEN_PORT\n${written}`);
    await writeFile(envFile, ported);
    const configured = Object.fromEntries(Object.entries(parseEnv(ported)).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''));
    const token = configured.FACTORY_API_TOKEN;
    if (token === undefined) throw new Error('I9: the host.env init wrote sets no FACTORY_API_TOKEN');
    for (const name of ['FACTORY_POLICY_FILE', 'FACTORY_ROLES_DIR', 'FACTORY_RUBRICS_DIR']) {
      const value = configured[name];
      if (value === undefined || !value.startsWith(configDir) || value.startsWith(root)) throw new Error(`I9: ${name} is ${String(value)}, not under the directory init wrote`);
    }
    const standIn = join(dir, 'provider-stand-in.mjs');
    await writeFile(standIn, PROVIDER_STAND_IN);
    const { MODEL_KEY_PROBE_URL } = await import('@olympus-ai/api');
    // What init leaves to the environment: the two secrets, which it never writes.
    const secrets = { ANTHROPIC_API_KEY: MADE_UP_KEY, FACTORY_GIT_TOKEN: 'unused' };
    // The provider accepts the key, as far as this host can tell (R55).
    const probe = { NODE_OPTIONS: `--import ${pathToFileURL(standIn).href}`, CONFORMANCE_KEY_PROBE_URL: MODEL_KEY_PROBE_URL, CONFORMANCE_KEY_PROBE_STATUS: '200' };
    // The refusals below change one value each, so they are given the file's values as variables.
    const env: Record<string, string> = { ...baseEnv(), ...configured, ...secrets, ...probe };
    let hostErr = '';
    // Trees under a regular file cannot hold a link: start-up must refuse there, with everything else valid, so a
    // host whose start-up skipped the probe fails here (review: codex-3).
    const blocker = join(dir, 'a-file');
    await writeFile(blocker, 'not a directory');
    const unlinkable = await runLinked(hostCmd, [], { ...env, FACTORY_TREES: join(blocker, 'trees') });
    if (unlinkable.code === 0 || !unlinkable.stderr.includes('cannot hold a symbolic link')) {
      throw new Error(`I9: factory-host did not refuse trees that cannot hold a symbolic link\n${unlinkable.stderr}`);
    }
    // A key the provider rejects: start-up must refuse there, with everything else valid, naming the variable and
    // never its value, so an installed host whose start-up skipped the check fails here (R55, #176).
    const rejected = await runLinked(hostCmd, [], { ...env, CONFORMANCE_KEY_PROBE_STATUS: '401' });
    if (rejected.code === 0 || !rejected.stderr.includes('ANTHROPIC_API_KEY was rejected') || rejected.stderr.includes(MADE_UP_KEY)) {
      throw new Error(`I9: factory-host did not refuse a model key the provider rejects
${rejected.stderr}`);
    }
    // The host that listens holds an endpoint key its file declares no check for: the installed executable must say
    // so on stderr before it says it listens, so one that dropped the line fails here (R65, review: codex-4, gemini-3).
    const endpointFile = join(dir, 'endpoint.json');
    const price = { inputPerMTok: 1, outputPerMTok: 1, cacheReadPerMTok: 1, cacheWritePerMTok: 0, cacheWrite1hPerMTok: 0 };
    await writeFile(endpointFile, JSON.stringify({
      upstream: 'https://models.invalid', path: '/v1/chat/completions', header: 'authorization', scheme: 'bearer',
      provider: 'example', family: 'example-family', version: '1', models: { fast: 'm', standard: 'm', deep: 'm' }, prices: { m: price },
      maxOutputTokens: 1024, ceilingField: 'max_tokens', parallelism: 1, maxTurns: 10, seats: ['reviewer'],
    }));
    // Started as init's report says to, with --env-file, and given only what init leaves to the environment.
    const listening = { ...baseEnv(), ...secrets, ...probe, FACTORY_ENDPOINT_CONFIG: endpointFile, FACTORY_ENDPOINT_KEY: MADE_UP_ENDPOINT_KEY };
    const launch = invoke(hostCmd, ['--env-file', envFile]);
    const started = spawn(launch.command, launch.args, { cwd: dir, env: listening, stdio: ['ignore', 'ignore', 'pipe'], shell: launch.shell });
    host = started;
    started.stderr.on('data', (chunk: Buffer) => { hostErr += chunk.toString('utf8'); });
    const url = `http://127.0.0.1:${String(port)}`;
    const cli = (...args: string[]): Promise<Ran> => runLinked(cliCmd, [...args, '--url', url, '--token', token], baseEnv());
    const deadline = Date.now() + LISTEN_MS;
    for (;;) {
      if (started.exitCode !== null) throw new Error(`I9: the configured factory-host exited ${String(started.exitCode)}\n${hostErr}`);
      const ran = await cli('outcomes');
      if (ran.code === 0) {
        JSON.parse(ran.stdout);
        break;
      }
      if (Date.now() > deadline) throw new Error(`I9: factory-host did not answer within ${String(LISTEN_MS)} ms\n${ran.stderr}\n${hostErr}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    const { ENDPOINT_KEY_UNCHECKED } = await import('@olympus-ai/api');
    const said = hostErr.indexOf(`factory-host: ${ENDPOINT_KEY_UNCHECKED}\n`);
    const listened = hostErr.indexOf('factory-host: listening on ');
    if (said === -1 || listened === -1 || said > listened || hostErr.includes(MADE_UP_ENDPOINT_KEY)) {
      throw new Error(`I9: the installed factory-host did not say, before it listened and without printing the key, that its endpoint key is unchecked\n${hostErr.replaceAll(MADE_UP_ENDPOINT_KEY, '<the key>')}`);
    }
    const unknown = await cli('status', 'no-such-run');
    if (unknown.code !== 1 || !unknown.stderr.includes('error 404')) throw new Error(`I9: the CLI did not report the host's 404 for an unknown run\n${unknown.stderr}`);
    const help = await runLinked(cliCmd, ['create', '--help'], baseEnv());
    if (help.code !== 0 || !help.stdout.includes('--workspace')) throw new Error(`I9: the installed CLI's create --help failed\n${help.stderr}`);

    // The same host, started by the CLI's own command: it serves the API, and the list the skills read answers (R133).
    const first = started;
    const firstExited = new Promise((r) => first.once('exit', r));
    stop(first);
    await firstExited;
    const viaHost = invoke(cliCmd, ['host', '--env-file', envFile]);
    let cliHostErr = '';
    const second = spawn(viaHost.command, viaHost.args, { cwd: dir, env: listening, stdio: ['ignore', 'ignore', 'pipe'], shell: viaHost.shell });
    host = second;
    second.stderr.on('data', (chunk: Buffer) => { cliHostErr += chunk.toString('utf8'); });
    const secondDeadline = Date.now() + LISTEN_MS;
    for (;;) {
      if (second.exitCode !== null) throw new Error(`I9: ${ONE_PACKAGE} host exited ${String(second.exitCode)}\n${cliHostErr}`);
      const ran = await cli('waiting');
      if (ran.code === 0) {
        if (JSON.stringify(JSON.parse(ran.stdout)) !== '[]') throw new Error(`I9: a host with no run lists runs waiting at a gate\n${ran.stdout}`);
        break;
      }
      if (Date.now() > secondDeadline) throw new Error(`I9: ${ONE_PACKAGE} host did not answer within ${String(LISTEN_MS)} ms\n${ran.stderr}\n${cliHostErr}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (!cliHostErr.includes('factory-host: listening on ')) throw new Error(`I9: what ${ONE_PACKAGE} host started is not the host program\n${cliHostErr}`);
    const secondExited = new Promise((r) => second.once('exit', r));
    stop(second);
    await secondExited;
    // With the host stopped, the command that starts it is said, by the installed CLI (R133).
    const down = await runLinked(cliCmd, ['--env-file', envFile, 'waiting'], baseEnv());
    if (down.code !== 2 || !down.stderr.includes(`${ONE_PACKAGE} host --env-file ${envFile}`)) throw new Error(`I9: with the host stopped, the installed CLI did not say the command that starts it\n${down.stderr}`);

    // The skills, installed by the installed CLI into a home of the drive's own, with the bytes it ships (R133).
    const home = join(dir, 'home');
    await mkdir(home);
    const homeEnv = { ...baseEnv(), HOME: home, USERPROFILE: home };
    const installed = await runLinked(cliCmd, ['skills', 'install'], homeEnv);
    if (installed.code !== 0) throw new Error(`I9: the installed ${ONE_PACKAGE} skills install failed\n${installed.stderr}`);
    for (const root of [['.claude', 'skills'], ['.agents', 'skills']]) {
      for (const name of skillNames) {
        const file = join(home, ...root, name, 'SKILL.md');
        if (!existsSync(file) || !readFileSync(file).equals(readFileSync(join(shippedSkills, name, 'SKILL.md')))) throw new Error(`I9: skills install did not write ${name} under ${root.join('/')} as the package ships it`);
      }
    }
    const again = await runLinked(cliCmd, ['skills', 'install'], homeEnv);
    if (again.code !== 0 || again.stdout.includes('wrote ')) throw new Error(`I9: a second skills install at the same version wrote again\n${again.stdout}${again.stderr}`);
  } finally {
    if (host?.exitCode === null) {
      const exited = new Promise((r) => host?.once('exit', r));
      // Under a shell (Windows), the child is cmd.exe; the host is its child, so the whole tree is stopped.
      stop(host);
      await exited;
    }
  }
}

/** A manifest the release may publish, as `scripts/release-pack.ts` writes one. */
function publishable(): Record<string, unknown> {
  return { name: ONE_PACKAGE, version: '5.0.0', type: 'module', bin: { [ONE_PACKAGE]: './dist/main.js' }, files: ['dist'], dependencies: { yaml: '2.9.1' } };
}

/** The ways a workspace package, or anything else an install would fetch or run unasked, gets back into a manifest. */
const UNPUBLISHABLE: ReadonlyArray<{ readonly what: string; readonly change: Record<string, unknown>; readonly says: string }> = [
  { what: 'a workspace package under dependencies', change: { dependencies: { yaml: '2.9.1', '@olympus-ai/api': '5.0.0' } }, says: '@olympus-ai/api' },
  { what: 'a workspace package behind an alias', change: { dependencies: { api: 'npm:@olympus-ai/api@5.0.0' } }, says: 'not one exact version' },
  { what: 'a workspace package under devDependencies', change: { devDependencies: { '@olympus-ai/core': '5.0.0' } }, says: 'devDependencies' },
  { what: 'a workspace package under peerDependencies', change: { peerDependencies: { '@olympus-ai/core': '5.0.0' } }, says: 'peerDependencies' },
  { what: 'a workspace package under optionalDependencies', change: { optionalDependencies: { '@olympus-ai/core': '5.0.0' } }, says: 'optionalDependencies' },
  { what: 'a bundled workspace package', change: { bundleDependencies: ['@olympus-ai/core'] }, says: 'bundleDependencies' },
  { what: 'a bundled workspace package, in the other spelling', change: { bundledDependencies: ['@olympus-ai/core'] }, says: 'bundledDependencies' },
  { what: 'an override', change: { overrides: { yaml: 'npm:@olympus-ai/core@5.0.0' } }, says: 'overrides' },
  { what: 'a range', change: { dependencies: { yaml: '^2.9.1' } }, says: 'not one exact version' },
  { what: 'a path', change: { dependencies: { yaml: 'file:../yaml' } }, says: 'not one exact version' },
  { what: 'a scoped name for the package itself', change: { name: '@olympus-ai/api' }, says: 'only an unscoped name' },
  { what: 'an install script', change: { scripts: { postinstall: 'node x.js' } }, says: 'scripts' },
  // npm builds a binding.gyp at a package's root on install, with no script asking, and packs whatever main names (review: codex-2, gemini-2).
  { what: 'a main outside its build', change: { main: './binding.gyp' }, says: 'not a file under ./dist/' },
  { what: 'a command outside its build', change: { bin: { [ONE_PACKAGE]: './install.js' } }, says: 'not a file under ./dist/' },
  { what: 'a field that asks npm for a native build', change: { gypfile: true }, says: 'gypfile' },
  { what: 'files beyond its build', change: { files: ['dist', 'binding.gyp'] }, says: 'files' },
];

/**
 * The check the release runs on the manifest it read back out of its tarball,
 * driven as the workflow and `I9.packaged-host-runs` drive it: by its command.
 * A manifest as the release writes one passes; each way of putting a workspace
 * package back is refused, with a non-zero exit and what was found.
 */
export async function assertManifestCheckRefuses(): Promise<void> {
  const root = workspaceRoot();
  const dir = await mkdtemp(join(tmpdir(), 'r46-manifest-'));
  try {
    const check = async (manifest: Record<string, unknown>): Promise<Ran> => {
      const file = join(dir, 'package.json');
      await writeFile(file, JSON.stringify(manifest));
      return run(process.execPath, [join(root, 'scripts', 'release-pack.ts'), '--check-manifest', file], { cwd: root, timeoutMs: 60_000 });
    };
    const passed = await check(publishable());
    if (passed.code !== 0) throw new Error(`I5: the release's manifest check refused a manifest with one exact third-party dependency\n${passed.stderr}`);
    for (const { what, change, says } of UNPUBLISHABLE) {
      const refused = await check({ ...publishable(), ...change });
      if (refused.code === 0) throw new Error(`I5: the release's manifest check passed a manifest with ${what}`);
      if (!refused.stderr.includes(says)) throw new Error(`I5: the release's manifest check refused ${what} without naming it\n${refused.stderr}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** R46a: nothing in the workspace's scope reaches a published manifest. */
export const R46A_I5 = [
  runtime({
    id: 'I5.release-refuses-a-workspace-dependency',
    title: "the release's manifest check, run by its command as the workflow runs it on the manifest read back out of the tarball, passes a manifest with exact third-party dependencies and refuses one that names a package in the workspace's scope under any dependency field or behind an alias, a range or a path, a scoped name of its own, or an install script; the npm scope is a third party's, so a name in it would be fetched from them (R46a, A-R46-02)",
    run: assertManifestCheckRefuses,
  }),
];

/** A tarball of one package whose manifest is all it holds, made under `dir` by relative names, with its integrity and shasum. */
async function manifestOnlyTarball(dir: string, file: string, manifest: Record<string, unknown>): Promise<{ readonly bytes: Buffer; readonly integrity: string; readonly shasum: string }> {
  const source = join(dir, `${file}.src`);
  await mkdir(join(source, 'package'), { recursive: true });
  await writeFile(join(source, 'package', 'package.json'), JSON.stringify(manifest));
  const made = await run('tar', ['-czf', file, '-C', `${file}.src`, 'package'], { cwd: dir, timeoutMs: 60_000 });
  if (made.code !== 0) throw new Error(`I5: tar could not make ${file}\n${made.stderr}`);
  return digests(await readFile(join(dir, file)));
}

function digests(bytes: Buffer): { readonly bytes: Buffer; readonly integrity: string; readonly shasum: string } {
  return { bytes, integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`, shasum: createHash('sha1').update(bytes).digest('hex') };
}

/** A registry stand-in on the loopback: a document per package name, and the tarballs those documents point at. */
async function standInRegistry(documents: ReadonlyMap<string, (base: string) => unknown>, tarballs: ReadonlyMap<string, Buffer>): Promise<{ readonly server: Server; readonly url: string; readonly asked: string[] }> {
  const asked: string[] = [];
  let base = '';
  const server = createHttpServer((request, response) => {
    const path = decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/');
    asked.push(path);
    const document = documents.get(path.slice(1));
    const tarball = tarballs.get(path);
    if (document !== undefined) {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(document(base)));
    } else if (tarball !== undefined) {
      response.setHeader('content-type', 'application/octet-stream');
      response.end(tarball);
    } else {
      response.statusCode = 404;
      response.end('{"error":"not found"}');
    }
  });
  await new Promise<void>((resolveListen, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => { resolveListen(); }); });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('I5: the registry stand-in has no port');
  base = `http://127.0.0.1:${String(address.port)}`;
  return { server, url: `${base}/`, asked };
}

/**
 * The npm the release workflow pins for its publish, fetched from the
 * configured registry into `dir` and run by its own entry, so the install
 * below is made by the client that publishes. The version and its tarball's
 * integrity are read from the workflow, which must name exactly one of each,
 * and the fetched tarball is held to that integrity (R126 review: gemini-7).
 */
async function pinnedNpm(root: string, dir: string): Promise<{ readonly cli: string; readonly version: string }> {
  const workflow = await readFile(join(root, '.github', 'workflows', 'release.yml'), 'utf8');
  const pinned = (key: string, shape: string): string[] => [...new Set([...workflow.matchAll(new RegExp(`^\\s*${key}: (${shape})\\s*$`, 'gmu'))].map((m) => m[1] ?? ''))];
  const versions = pinned('NPM_PIN_VERSION', '\\d+\\.\\d+\\.\\d+');
  const integrities = pinned('NPM_PIN_INTEGRITY', 'sha512-[A-Za-z0-9+/]{86}==');
  const [version] = versions;
  const [integrity] = integrities;
  if (versions.length !== 1 || version === undefined) throw new Error(`I5: the release workflow pins ${String(versions.length)} versions of npm, and the install is made by the one it publishes with`);
  if (integrities.length !== 1 || integrity === undefined) throw new Error(`I5: the release workflow pins ${String(integrities.length)} integrities for npm@${version}, and the one it publishes with is held to exactly one`);
  await mkdir(join(dir, 'pinned-npm'));
  const fetched = await npm(['pack', `npm@${version}`, '--pack-destination', join(dir, 'pinned-npm'), '--loglevel=error'], dir, BUILD_MS);
  if (fetched.code !== 0) throw new Error(`I5: npm@${version}, which the release workflow pins, could not be fetched\n${fetched.stderr}`);
  const held = digests(await readFile(join(dir, 'pinned-npm', `npm-${version}.tgz`))).integrity;
  if (held !== integrity) throw new Error(`I5: npm-${version}.tgz is ${held}, not the ${integrity} the release workflow pins`);
  const unpacked = await run('tar', ['-xzf', `npm-${version}.tgz`], { cwd: join(dir, 'pinned-npm'), timeoutMs: 120_000 });
  if (unpacked.code !== 0) throw new Error(`I5: npm-${version}.tgz could not be unpacked\n${unpacked.stderr}`);
  const cli = join(dir, 'pinned-npm', 'package', 'bin', 'npm-cli.js');
  const said = await run(process.execPath, [cli, '--version'], { cwd: dir, timeoutMs: 60_000 });
  if (said.code !== 0 || said.stdout.trim() !== version) throw new Error(`I5: the fetched npm says it is ${JSON.stringify(said.stdout.trim())}, not ${version}\n${said.stderr}`);
  return { cli, version };
}

/** `carries <name>@<version> <integrity>` lines, as the pack and the install check print them, sorted. */
function carriedLines(stdout: string): string[] {
  return stdout.split(/\r?\n/u).filter((line) => line.startsWith('carries ')).sort();
}

/** A later patch version, which the `^` and `~` ranges a dependent names accept. */
function laterPatch(version: string): string {
  const [major, minor, patch] = version.split(/[.+-]/u);
  return `${major ?? '0'}.${minor ?? '0'}.${String(Number(patch ?? '0') + 1000)}`;
}

/**
 * R126 (#475): the one package, as the release packs it, installed by name
 * from a registry into an empty directory, holds every third-party package
 * at the version and integrity `pnpm-lock.yaml` holds, and nothing else.
 *
 * The packed tarball is served by a registry stand-in on the loopback, which
 * offers, for every package of the tree, a later patch version and not the
 * lockfile's own. An install that resolved any of them from a range, or
 * fetched any by name, would hold a version the lockfile does not, or fail.
 * The npm the release workflow pins installs the one package by name, with
 * an empty user configuration, a cache of its own, and its own check for a
 * newer npm off. Then:
 *
 * - what the pack reports reading back out of its tarball is the tree the
 *   install check reads from the lockfile, line for line;
 * - the install check passes the install;
 * - nothing but the one package's document and tarball was fetched;
 * - seeded installs are each refused, with the package named: an entry at
 *   another version, an entry with a changed file that is not its manifest,
 *   an entry removed, a package installed beside the one package, a package
 *   carried that the lockfile does not reach, and a carried workspace package
 *   holding its own copy of a tree entry. The drive over a published version
 *   runs this same check, so it fails on each;
 * - the check, its tarballs fetched from the stand-in, which now serves the
 *   lockfile's version of one tree entry with other bytes, refuses on that
 *   entry's integrity: the comparison the pack and the check make is the one
 *   in the path that fetches.
 */
export async function assertReleaseCarriesTheLockedTree(): Promise<void> {
  const root = workspaceRoot();
  const dir = await mkdtemp(join(tmpdir(), 'r126-tree-'));
  let registry: Server | undefined;
  try {
    const packed = await run(process.execPath, [join(root, 'scripts', 'release-pack.ts'), join(dir, 'packed')], { cwd: root, timeoutMs: BUILD_MS });
    if (packed.code !== 0) throw new Error(`I5: the release could not pack the one package\n${packed.stderr}`);
    const tarballPath = packed.stdout.trim().split(/\r?\n/u).at(-1) ?? '';
    const reported = carriedLines(packed.stdout);
    if (reported.length === 0) throw new Error(`I5: the pack reported no third-party package read back out of its tarball, so its read-back check did not run\n${packed.stdout}`);
    const tarballFile = tarballPath.split(/[\\/]/u).at(-1) ?? '';
    const extracted = await run('tar', ['-xzf', tarballFile, 'package/package.json'], { cwd: join(dir, 'packed'), timeoutMs: 60_000 });
    if (extracted.code !== 0) throw new Error(`I5: the packed tarball holds no package/package.json\n${extracted.stderr}`);
    const manifest = JSON.parse(await readFile(join(dir, 'packed', 'package', 'package.json'), 'utf8')) as Record<string, unknown> & { version: string };
    const one = digests(await readFile(tarballPath));

    const documents = new Map<string, (base: string) => unknown>();
    const tarballs = new Map<string, Buffer>();
    const oneAt = `/tarballs/${ONE_PACKAGE}-${manifest.version}.tgz`;
    tarballs.set(oneAt, one.bytes);
    documents.set(ONE_PACKAGE, (base) => ({
      name: ONE_PACKAGE, 'dist-tags': { latest: manifest.version },
      versions: { [manifest.version]: { ...manifest, _id: `${ONE_PACKAGE}@${manifest.version}`, dist: { tarball: `${base}${oneAt}`, integrity: one.integrity, shasum: one.shasum } } },
    }));
    // A later version of every package of the tree, and not the lockfile's own.
    const entries = reported.map((line) => /^carries (.+)@([^@\s]+) /u.exec(line)).map((m) => ({ name: m?.[1] ?? '', version: m?.[2] ?? '' }));
    await mkdir(join(dir, 'decoys'));
    for (const [index, entry] of entries.entries()) {
      const later = laterPatch(entry.version);
      const file = `decoy-${String(index)}.tgz`;
      const decoy = await manifestOnlyTarball(join(dir, 'decoys'), file, { name: entry.name, version: later });
      tarballs.set(`/tarballs/${file}`, decoy.bytes);
      documents.set(entry.name, (base) => ({
        name: entry.name, 'dist-tags': { latest: later },
        versions: { [later]: { name: entry.name, version: later, _id: `${entry.name}@${later}`, dist: { tarball: `${base}/tarballs/${file}`, integrity: decoy.integrity, shasum: decoy.shasum } } },
      }));
    }
    // Fetched before the stand-in exists, from the registry npm is configured with.
    const pinned = await pinnedNpm(root, dir);
    const standIn = await standInRegistry(documents, tarballs);
    registry = standIn.server;

    const install = join(dir, 'install');
    await mkdir(install);
    await writeFile(join(install, 'package.json'), `${JSON.stringify({ name: 'factory-tree-install', private: true }, null, 2)}\n`);
    await writeFile(join(dir, 'npmrc'), '');
    await writeFile(join(dir, 'global-npmrc'), '');
    const installed = await run(process.execPath, [pinned.cli, 'install', `${ONE_PACKAGE}@${manifest.version}`, '--registry', standIn.url, '--userconfig', join(dir, 'npmrc'), '--globalconfig', join(dir, 'global-npmrc'), '--cache', join(dir, 'npm-cache'), '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error'], { cwd: install, timeoutMs: BUILD_MS });
    if (installed.code !== 0) throw new Error(`I5: npm ${pinned.version} could not install ${ONE_PACKAGE} by name from the registry stand-in\n${installed.stderr}`);
    const strays = standIn.asked.filter((path) => path !== `/${ONE_PACKAGE}` && path !== oneAt);
    if (strays.length > 0) throw new Error(`I5: installing the one package asked the registry for ${strays.join(', ')}, so it resolved a package the tarball should carry`);

    const checked = await checkInstalledTree(root, install);
    if (checked.code !== 0) throw new Error(`I5: the install does not hold the third-party tree pnpm-lock.yaml holds\n${checked.stderr}`);
    const read = carriedLines(checked.stdout);
    if (JSON.stringify(read) !== JSON.stringify(reported)) {
      throw new Error(`I5: what the pack read back out of its tarball is not the tree the lockfile holds\npacked:\n${reported.join('\n')}\nlockfile:\n${read.join('\n')}`);
    }

    // Seeded installs: each is refused, naming the package, and is then put back.
    const carriedRoot = join(install, 'node_modules', ONE_PACKAGE, 'dist', 'node_modules');
    const [first, second, third, fourth] = entries;
    if (first === undefined || second === undefined || third === undefined || fourth === undefined) throw new Error(`I5: the tree holds ${String(entries.length)} packages, and the seeded installs need four`);
    const refused = async (what: string, says: string): Promise<void> => {
      const seeded = await checkInstalledTree(root, install);
      if (seeded.code === 0) throw new Error(`I5: the install check passed an install with ${what}`);
      if (!seeded.stderr.includes(says)) throw new Error(`I5: the install check refused an install with ${what} without naming it\n${seeded.stderr}`);
    };
    const firstManifest = join(carriedRoot, ...first.name.split('/'), 'package.json');
    const firstBytes = await readFile(firstManifest);
    await writeFile(firstManifest, JSON.stringify({ ...(JSON.parse(firstBytes.toString('utf8')) as Record<string, unknown>), version: laterPatch(first.version) }));
    await refused(`${first.name} at another version`, `carries ${first.name} at "${laterPatch(first.version)}"`);
    await writeFile(firstManifest, firstBytes);
    // A file the entry runs, not its manifest, whose version check would refuse the change first.
    const secondAt = join(carriedRoot, ...second.name.split('/'));
    const secondFile = readdirSync(secondAt, { recursive: true, withFileTypes: true }).find((e) => e.isFile() && e.name.endsWith('.js'));
    if (secondFile === undefined) throw new Error(`I5: ${second.name} carries no JavaScript file to change`);
    const secondPath = join(secondFile.parentPath, secondFile.name);
    const secondBytes = await readFile(secondPath);
    await writeFile(secondPath, Buffer.concat([secondBytes, Buffer.from('\n// changed\n')]));
    await refused(`a changed file in ${second.name}`, `carries ${second.name}@${second.version} with files other than`);
    await writeFile(secondPath, secondBytes);
    const thirdAt = join(carriedRoot, ...third.name.split('/'));
    await rename(thirdAt, join(dir, 'removed'));
    await refused(`${third.name} removed`, `leaves out ${third.name}@${third.version}`);
    await rename(join(dir, 'removed'), thirdAt);
    const beside = join(install, 'node_modules', ...fourth.name.split('/'));
    await mkdir(beside, { recursive: true });
    await writeFile(join(beside, 'package.json'), JSON.stringify({ name: fourth.name, version: fourth.version }));
    await refused(`${fourth.name} installed beside the one package`, `holds ${fourth.name.split('/')[0] ?? fourth.name} beside ${ONE_PACKAGE}`);
    await rm(join(install, 'node_modules', fourth.name.split('/')[0] ?? fourth.name), { recursive: true, force: true });
    const stray = join(carriedRoot, 'not-in-the-lockfile');
    await mkdir(stray);
    await writeFile(join(stray, 'package.json'), JSON.stringify({ name: 'not-in-the-lockfile', version: '1.0.0' }));
    await refused('a carried package the lockfile does not reach', 'carries not-in-the-lockfile, which pnpm-lock.yaml does not reach');
    await rm(stray, { recursive: true, force: true });
    const shadow = join(carriedRoot, SCOPE_DIRECTORY, 'api', 'node_modules', ...first.name.split('/'));
    await cp(join(carriedRoot, ...first.name.split('/')), shadow, { recursive: true });
    await refused(`a carried workspace package holding its own ${first.name}`, 'holds a node_modules directory');
    await rm(join(carriedRoot, SCOPE_DIRECTORY, 'api', 'node_modules'), { recursive: true, force: true });

    // Other bytes at the lockfile's version, served where the check fetches from: refused on the integrity.
    const tampered = await manifestOnlyTarball(join(dir, 'decoys'), 'tampered.tgz', { name: first.name, version: first.version });
    tarballs.set('/tarballs/tampered.tgz', tampered.bytes);
    documents.set(first.name, (base) => ({
      name: first.name, 'dist-tags': { latest: first.version },
      versions: { [first.version]: { name: first.name, version: first.version, _id: `${first.name}@${first.version}`, dist: { tarball: `${base}/tarballs/tampered.tgz`, integrity: tampered.integrity, shasum: tampered.shasum } } },
    }));
    const fetchedThere = { npm_config_registry: standIn.url, npm_config_userconfig: join(dir, 'npmrc'), npm_config_globalconfig: join(dir, 'global-npmrc'), npm_config_cache: join(dir, 'tampered-cache'), npm_config_update_notifier: 'false' };
    const tamperedCheck = await checkInstalledTree(root, install, fetchedThere);
    if (tamperedCheck.code === 0) throw new Error(`I5: the install check passed with ${first.name}@${first.version} fetched as other bytes than pnpm-lock.yaml's integrity names`);
    if (!tamperedCheck.stderr.includes(`the tarball fetched for ${first.name}@${first.version} has the integrity ${tampered.integrity}`)) {
      throw new Error(`I5: the install check refused other bytes for ${first.name}@${first.version} without naming its integrity\n${tamperedCheck.stderr}`);
    }
  } finally {
    if (registry !== undefined) {
      const closing = registry;
      await new Promise((r) => { closing.close(r); });
    }
    await rm(dir, { recursive: true, force: true });
  }
}

/** R126: the published package installs the dependency tree this repository's lockfile holds. */
export const R126_I5 = [
  runtime({
    id: 'I5.release-carries-the-locked-tree',
    title: "the one package, as the release packs it and served by a registry stand-in that offers a later version of every package of the tree, installs by name with the npm the release workflow pins into an empty directory holding every third-party package at the version and integrity pnpm-lock.yaml holds and nothing beside it, fetching nothing but itself; what the pack read back out of its tarball is that tree; an install with an entry at another version, a changed file, an entry removed, a package beside the one package, a package the lockfile does not reach, or a workspace package holding its own copy of an entry is refused naming it, by the check both drives run; and the check refuses other bytes served at the lockfile's version on their integrity (R126, #475)",
    run: assertReleaseCarriesTheLockedTree,
    // Builds and packs the release, then fetches the tree's tarballs once for each of five install checks.
    timeoutMs: 1_200_000,
  }),
];
