/**
 * `I9.packaged-host-runs` (R35, #55): the one supported way to run, tested as
 * a user runs it. `scripts/local-release.ts` builds every released package,
 * packs each as npm would publish it, and installs the tarballs into an empty
 * directory. Then, from that install and nothing in the checkout:
 *
 * - every installed `bin` names JavaScript the tarball holds;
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
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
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

export async function assertPackagedHostRuns(): Promise<void> {
  const root = workspaceRoot();
  const dir = await mkdtemp(join(tmpdir(), 'r35-release-'));
  let host: ChildProcess | undefined;
  try {
    const install = join(dir, 'install');
    const released = await run(process.execPath, [join(root, 'scripts', 'local-release.ts'), install], { cwd: root, env: { ...baseEnv() }, timeoutMs: BUILD_MS });
    if (released.code !== 0) throw new Error(`I9: the local release failed\n${released.stderr}`);
    const hostBin = installedBin(install, '@olympus-ai/api', 'factory-host');
    const cliBin = installedBin(install, 'olympus-ai', 'olympus-ai');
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
    await rm(dir, { recursive: true, force: true });
  }
}
