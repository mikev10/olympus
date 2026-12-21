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
 * A `bin` pointing at TypeScript, a missing shebang, a file the tarball does
 * not ship, an install that reaches back into the checkout, or a refusal that
 * prints a stack fails here.
 *
 * `assertPublishedInstallRuns` is the same drive over what the registry
 * serves for one version, which the release workflow runs after it publishes.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runtime } from '../kit/assert.js';
import { workspaceRoot } from '../kit/workspace.js';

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

async function git(cwd: string, ...args: string[]): Promise<void> {
  const ran = await run('git', ['-c', 'user.name=conformance', '-c', 'user.email=conformance@invalid', ...args], { cwd, timeoutMs: 60_000 });
  if (ran.code !== 0) throw new Error(`I9: git ${args.join(' ')} exited ${String(ran.code)}: ${ran.stderr}`);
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
function npm(args: readonly string[], cwd: string, timeoutMs: number): Promise<Ran> {
  return process.platform === 'win32'
    ? run(['npm', ...args].map((a) => `"${a}"`).join(' '), [], { cwd, timeoutMs, shell: true })
    : run('npm', args, { cwd, timeoutMs });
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
/** A version published a moment ago may not be served yet: this many tries, this far apart. */
const REGISTRY_TRIES = 10;
const REGISTRY_WAIT_MS = 30_000;
/**
 * The registry serves a package's version list with `max-age=300`, and
 * `npm install` answers from its cache while that holds. Without
 * `--prefer-online` every try after a first that missed the new version reads
 * the same cached list, so ten tries 30 seconds apart ask the registry once
 * (5.0.0-rc.0's first drive, run 50871152805). `npm view` asks every time.
 */
export const REGISTRY_INSTALL_ARGS: readonly string[] = ['install', '--prefer-online', '--no-audit', '--no-fund', '--loglevel=error'];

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
    for (let attempt = 1; ; attempt += 1) {
      const installed = await npm(REGISTRY_INSTALL_ARGS, install, BUILD_MS);
      if (installed.code === 0) break;
      if (attempt === REGISTRY_TRIES) throw new Error(`I9: ${ONE_PACKAGE}@${version} did not install from the registry in ${String(REGISTRY_TRIES)} tries\n${installed.stderr}`);
      await new Promise((r) => setTimeout(r, REGISTRY_WAIT_MS));
    }
    const held = (JSON.parse(readFileSync(join(install, 'node_modules', ONE_PACKAGE, 'package.json'), 'utf8')) as { version?: unknown }).version;
    if (held !== version) throw new Error(`I9: the registry install holds ${JSON.stringify(held)}, not ${version}`);
    const statement = await npm(['view', `${ONE_PACKAGE}@${version}`, 'dist.attestations.provenance.predicateType'], install, 120_000);
    if (statement.code !== 0 || !statement.stdout.includes('slsa.dev/provenance')) {
      throw new Error(`I9: the registry holds no provenance statement for ${ONE_PACKAGE}@${version}\n${statement.stdout}${statement.stderr}`);
    }
    // The signatures and the statement, verified by npm against what was installed.
    const audited = await npm(['audit', 'signatures'], install, 300_000);
    if (audited.code !== 0) throw new Error(`I9: npm could not verify the signatures of the registry install\n${audited.stdout}${audited.stderr}`);
    await drivePackagedInstall(root, dir, install);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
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
    for (const [name, directory] of SHIPPED_BESIDE_CODE) {
      const shipped = join(install, 'node_modules', ONE_PACKAGE, 'dist', 'node_modules', SCOPE_DIRECTORY, name, directory);
      if (!existsSync(shipped) || readdirSync(shipped).length === 0) throw new Error(`I9: the install holds no ${directory} for ${name}, which that package ships beside its code and reads from there`);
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

    // Configured from the shipped examples: the host listens and the CLI reaches it.
    const repository = join(dir, 'repo');
    await mkdir(repository);
    await git(repository, 'init', '--quiet', '--initial-branch=main');
    await writeFile(join(repository, 'README.md'), 'a repository for the packaged-host assertion\n');
    await git(repository, 'add', 'README.md');
    await git(repository, 'commit', '--quiet', '-m', 'base');
    await cp(join(root, 'examples', 'roles'), join(dir, 'roles'), { recursive: true });
    const token = randomBytes(24).toString('hex');
    const standIn = join(dir, 'provider-stand-in.mjs');
    await writeFile(standIn, PROVIDER_STAND_IN);
    const { MODEL_KEY_PROBE_URL } = await import('@olympus-ai/api');
    const port = await freePort();
    const env: Record<string, string> = {
      ...baseEnv(),
      FACTORY_API_TOKEN: token, FACTORY_LISTEN_PORT: String(port), FACTORY_POLICY_FILE: join(root, 'examples', 'policy.yaml'),
      FACTORY_ROLES_DIR: join(dir, 'roles'), FACTORY_VAULT_STORE: join(dir, 'store'), FACTORY_REPOSITORY: repository, FACTORY_TREES: join(dir, 'trees'),
      ANTHROPIC_API_KEY: MADE_UP_KEY, FACTORY_GIT_REPOSITORY: 'example/unused', FACTORY_GIT_BASE_BRANCH: 'main', FACTORY_GIT_TOKEN: 'unused',
      // A host with no uids names who sandboxes run as (D-I1b-10); one with them derives it.
      ...(process.getuid === undefined ? { FACTORY_CONTAINER_UID: '1000', FACTORY_CONTAINER_GID: '1000' } : {}),
      // The provider accepts the key, as far as this host can tell (R55).
      NODE_OPTIONS: `--import ${pathToFileURL(standIn).href}`, CONFORMANCE_KEY_PROBE_URL: MODEL_KEY_PROBE_URL, CONFORMANCE_KEY_PROBE_STATUS: '200',
    };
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
    const listening = { ...env, FACTORY_ENDPOINT_CONFIG: endpointFile, FACTORY_ENDPOINT_KEY: MADE_UP_ENDPOINT_KEY };
    const launch = invoke(hostCmd, []);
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
