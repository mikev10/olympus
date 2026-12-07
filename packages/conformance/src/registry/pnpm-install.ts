/**
 * R84: the runtime's pnpm install runs pnpm 12, and it installs this
 * repository (`docs/decisions/R84.md`, A-R84-01).
 *
 * pnpm 12 reads two of the settings the install rests on from its
 * environment and ignores them as arguments, refuses a manifest that pins
 * another pnpm, and reads settings a lockfile hash does not cover from
 * `pnpm-workspace.yaml`. Each probe here runs the declared invocation in its
 * pinned image with no network, once corepack has fetched the pinned pnpm,
 * beside the same run with one protection taken away: a probe that cannot
 * see the thing it rules out proves nothing.
 *
 * The last assertion has a network: it installs this repository's own
 * lockfile through the runtime's install, in the Docker sandbox, with egress
 * to the registry alone. It fails where the registry cannot be reached and
 * is never skipped.
 */
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { RunId } from '@olympus-ai/core';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { workspaceRoot } from '../kit/workspace.js';
import { admissionOf } from './install.js';
import { withLine } from './line.js';
import { withVaultDirs } from './local-vault.js';

const api = async () => import('@olympus-ai/api');
const adapters = async () => import('@olympus-ai/adapters');
const docker = promisify(execFile);

type Files = Readonly<Record<string, string>>;
type Installer = Awaited<ReturnType<typeof adapters>>['PNPM_INSTALLER'];

const WORKSPACE_FILE = 'pnpm-workspace.yaml';
const MEMBERS = 'packages:\n  - "packages/*"\n';
const SCRIPTS = { preinstall: 'touch /tmp/ran', install: 'touch /tmp/ran', postinstall: 'touch /tmp/ran', prepare: 'touch /tmp/ran' };
const ROOT = { name: 'root', private: true, dependencies: { dep: 'file:dep-1.0.0.tgz', sdep: 'file:sdep-1.0.0.tgz' } };

/** A workspace of two members, one with scripts that leave a mark, over two packed dependencies, one with a postinstall that leaves another. */
function workspace(settings = '', root: Readonly<Record<string, unknown>> = ROOT): Record<string, string> {
  return {
    'package.json': JSON.stringify(root),
    'packages/a/package.json': JSON.stringify({ name: '@w/a', version: '1.0.0', main: 'index.js', scripts: SCRIPTS }),
    'packages/a/index.js': 'module.exports = "a"\n',
    'packages/b/package.json': JSON.stringify({ name: '@w/b', version: '1.0.0', dependencies: { '@w/a': 'workspace:*' } }),
    [WORKSPACE_FILE]: `${MEMBERS}${settings}`,
  };
}

/** `files` as the runtime copies them into an install's sandbox: each manifest and the settings file through `installInput`, the rest as written. */
async function asTheInstallReads(installer: Installer, files: Files): Promise<Record<string, string>> {
  const { installInput } = await api();
  const out: Record<string, string> = {};
  for (const [path, text] of Object.entries(files)) {
    if (!path.endsWith('package.json') && path !== installer.kept?.file) {
      out[path] = text;
      continue;
    }
    const input = installInput(installer, path, Buffer.from(text));
    if (!input.ok) throw new Error(`R84: ${path} was not copied: ${input.reason}`);
    out[path] = input.bytes.toString('utf8');
  }
  return out;
}

/** Writes the files of round `$ROUND` from `$FILES`, a JSON list of path-to-text maps. */
const WRITE = "const fs = require('node:fs'), path = require('node:path'); const files = JSON.parse(process.env.FILES)[Number(process.env.ROUND)] ?? {}; for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.resolve(f)), { recursive: true }); fs.writeFileSync(f, t); }";

/** A registry that answers every request with a 500 and says, when asked, what it was asked for since it last said. */
const FAILING_REGISTRY = "let asked = []; require('node:http').createServer((q, s) => { if (q.url === '/asked') { s.end(JSON.stringify(asked)); asked = []; return; } asked.push(q.method + ' ' + q.url + ' ' + (q.headers.accept ?? '')); s.statusCode = 500; s.end('no'); }).listen(4873, '127.0.0.1');";
const REGISTRY_URL = 'http://127.0.0.1:4873/';

/**
 * Lays round 0's files out, locks them with `$LOCK` where one is given, then
 * for each later round: removes every installed tree and mark, writes the
 * round's files over what is there, runs the install given as arguments, and
 * says what it left.
 */
const PROBE = [
  'set -e',
  'mkdir -p /tmp/dep /tmp/sdep /tmp/w && cd /tmp/dep',
  `echo '{"name":"dep","version":"1.0.0","main":"index.js"}' > package.json && echo 'module.exports = "dep"' > index.js && npm pack --silent >/dev/null && mv dep-1.0.0.tgz /tmp/w/`,
  `cd /tmp/sdep && echo '{"name":"sdep","version":"1.0.0","scripts":{"postinstall":"touch /tmp/ran-dep"}}' > package.json && npm pack --silent >/dev/null && mv sdep-1.0.0.tgz /tmp/w/`,
  'cd /tmp/w && ROUND=0 node -e "$WRITE"',
  'if [ -n "$SERVER" ]; then node -e "$SERVER" & sleep 1; fi',
  'if [ -n "$LOCK" ]; then sh -c "$LOCK" >/tmp/lock.out 2>&1 || { cat /tmp/lock.out; echo lock-failed; exit 3; }; fi',
  'cp pnpm-lock.yaml /tmp/locked.yaml',
  'if [ -e /tmp/ran ] || [ -e /tmp/ran-dep ] || [ -e /tmp/pnpmfile-ran ]; then echo locking-ran-code; exit 3; fi',
  'set +e',
  'i=1; while [ "$i" -le "$ROUNDS" ]; do',
  '  find . \\( -name node_modules -o -name mods \\) -prune -exec rm -rf {} +',
  '  rm -f /tmp/ran /tmp/ran-dep /tmp/pnpmfile-ran',
  '  ROUND=$i node -e "$WRITE"',
  '  "$@" >/tmp/out 2>&1; code=$?',
  '  mark() { if [ -e "$1" ]; then echo ran; else echo clean; fi; }',
  `  echo "round=$i exit=$code codes=$(grep -o 'ERR_PNPM[A-Z_]*' /tmp/out | sort -u | tr '\\n' ',') member=$(mark /tmp/ran) dep=$(mark /tmp/ran-dep) pnpmfile=$(mark /tmp/pnpmfile-ran) lock=$(cmp -s pnpm-lock.yaml /tmp/locked.yaml && echo unchanged || echo rewritten) trees=$(ls -d node_modules mods 2>/dev/null | tr '\\n' ',')"`,
  `  if [ -n "$SERVER" ]; then echo "asked=$(node -e 'fetch("http://127.0.0.1:4873/asked").then((r) => r.text()).then(console.log)')"; fi`,
  '  echo "--- output of round $i"; tail -n 12 /tmp/out',
  '  i=$((i + 1)); done',
].join('\n');

interface Round {
  readonly exit: number;
  /** The `ERR_PNPM_` codes pnpm printed. */
  readonly codes: readonly string[];
  readonly member: 'ran' | 'clean';
  readonly dep: 'ran' | 'clean';
  readonly pnpmfile: 'ran' | 'clean';
  readonly lock: 'unchanged' | 'rewritten';
  /** Which of `node_modules` and `mods` the install left at the root. */
  readonly trees: readonly string[];
  /** What the failing registry was asked for, where the probe ran one. */
  readonly asked: readonly string[];
}

interface ProbeOptions {
  readonly installer: Installer;
  readonly volume: string;
  /** Defaults to the installer's declared step and environment. */
  readonly argv?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  /** What is laid out, and locked unless `locked` is false. */
  readonly written: Files;
  /** False where `written` holds its own lockfile. */
  readonly locked?: boolean;
  /** The files each round writes over what is there before it installs. */
  readonly rounds: readonly Files[];
  readonly registry?: boolean;
}

/** Runs the probe in the installer's image with no network. Nothing on the host is mounted beyond `volume`, which holds what corepack fetched. */
async function probe(options: ProbeOptions): Promise<{ readonly rounds: readonly Round[]; readonly said: string }> {
  const { installer, volume } = options;
  const [corepack, pnpm] = installer.steps[0];
  const vars: Record<string, string> = {
    ...(options.env ?? installer.env), COREPACK_HOME: '/corepack', WRITE, ROUNDS: String(options.rounds.length),
    FILES: JSON.stringify([options.written, ...options.rounds]),
    LOCK: options.locked === false ? '' : `${corepack} ${String(pnpm)} install --lockfile-only --ignore-scripts --ignore-pnpmfile --offline`,
    SERVER: options.registry === true ? FAILING_REGISTRY : '',
  };
  const envArgs = Object.entries(vars).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
  const argv = options.argv ?? installer.steps[0];
  const { stdout } = await docker('docker', ['run', '--rm', '--network', 'none', '-v', `${volume}:/corepack`, ...envArgs, installer.image, 'sh', '-c', PROBE, 'sh', ...argv], { maxBuffer: 16 * 1024 * 1024 }).catch((error: unknown) => {
    const failed = error as { stdout?: string; stderr?: string };
    throw new Error(`R84: the pnpm probe did not finish: ${failed.stdout ?? ''}${failed.stderr ?? ''}`);
  });
  const rounds: Round[] = [];
  const asked = [...stdout.matchAll(/^asked=(.*)$/gmu)].map((m) => JSON.parse(m[1] ?? '[]') as string[]);
  for (const m of stdout.matchAll(/^round=\d+ exit=(\d+) codes=(\S*) member=(ran|clean) dep=(ran|clean) pnpmfile=(ran|clean) lock=(unchanged|rewritten) trees=(\S*)$/gmu)) {
    const list = (text: string | undefined): string[] => (text ?? '').split(',').filter((part) => part !== '');
    rounds.push({
      exit: Number(m[1]), codes: list(m[2]), member: m[3] as Round['member'], dep: m[4] as Round['dep'], pnpmfile: m[5] as Round['pnpmfile'],
      lock: m[6] as Round['lock'], trees: list(m[7]), asked: asked[rounds.length] ?? [],
    });
  }
  if (rounds.length !== options.rounds.length) throw new Error(`R84: the pnpm probe ran ${String(rounds.length)} of ${String(options.rounds.length)} rounds: ${stdout}`);
  return { rounds, said: stdout };
}

/** The round at `index`, which the probe's own count guarantees is there. */
function round(result: Awaited<ReturnType<typeof probe>>, index: number): Round {
  const found = result.rounds[index];
  if (found === undefined) throw new Error(`R84: the probe has no round ${String(index + 1)}: ${result.said}`);
  return found;
}

/**
 * Runs `body` with a Docker volume holding the pinned pnpm. Fetching it is
 * the one step with a network, and nothing of a workspace exists yet. The
 * fetch is corepack's, checked against the hash the declaration carries.
 */
async function withPnpm<T>(body: (installer: Installer, volume: string) => Promise<T>): Promise<T> {
  const { PNPM_INSTALLER } = await adapters();
  const [corepack, pnpm] = PNPM_INSTALLER.steps[0];
  if (corepack !== 'corepack' || pnpm === undefined) throw new Error(`R84: pnpm's install does not start through corepack: ${PNPM_INSTALLER.steps[0].join(' ')}`);
  const volume = `conformance-r84-${randomUUID()}`;
  await docker('docker', ['volume', 'create', volume]);
  try {
    await docker('docker', ['run', '--rm', '-v', `${volume}:/corepack`, '-e', 'COREPACK_HOME=/corepack', '-e', 'COREPACK_ENABLE_DOWNLOAD_PROMPT=0', '-e', 'HOME=/tmp', PNPM_INSTALLER.image, corepack, pnpm, '--version']).catch((error: unknown) => {
      throw new Error(`R84: corepack could not fetch ${pnpm}, so pnpm's install is not proved: ${(error as { stderr?: string }).stderr ?? String(error)}`);
    });
    return await body(PNPM_INSTALLER, volume);
  } finally {
    await docker('docker', ['volume', 'rm', '-f', volume]).catch(() => undefined);
  }
}

const without = (argv: readonly string[], flag: string): string[] => {
  const rest = argv.filter((a) => a !== flag);
  if (rest.length === argv.length) throw new Error(`R84: pnpm's install does not pass ${flag}`);
  return rest;
};

const lacking = (env: Readonly<Record<string, string>>, name: string): Record<string, string> => {
  if (!Object.hasOwn(env, name)) throw new Error(`R84: pnpm's install environment does not set ${name}`);
  return Object.fromEntries(Object.entries(env).filter(([k]) => k !== name));
};

export const PNPM_RUNS_NO_CODE: LocalAssertion = runtime({
  id: 'I3.pnpm-install-runs-no-script-and-no-pnpmfile',
  title:
    "pnpm 12's declared install, in its pinned image with no network once corepack has fetched pnpm by the hash the declaration carries, runs no member's script, no dependency's postinstall, and no pnpmfile, over the files as the runtime copies them and over the files as written; where the same install without --ignore-scripts and its environment runs a member's script and a dependency's postinstall, and the same install without --ignore-pnpmfile runs the pnpmfile (R84, A-R84-01)",
  timeoutMs: 600_000,
  run: async () => {
    await withPnpm(async (installer, volume) => {
      if (!/^pnpm@\d+\.\d+\.\d+\+sha512\.[0-9a-f]{128}$/u.test(installer.steps[0][1] ?? '')) throw new Error(`R84: pnpm's install names ${String(installer.steps[0][1])}, with no hash of its package`);
      // What a change could write: scripts, a setting that lets every dependency build, and a pnpmfile.
      const written = { ...workspace('dangerouslyAllowAllBuilds: true\n'), '.pnpmfile.cjs': "require('node:fs').writeFileSync('/tmp/pnpmfile-ran', ''); module.exports = { hooks: {} };\n" };
      const copies = await asTheInstallReads(installer, written);
      if (copies[WORKSPACE_FILE]?.includes('dangerouslyAllowAllBuilds') !== false || JSON.stringify(copies).includes('touch /tmp/ran')) throw new Error(`R84: the install reads ${JSON.stringify(copies)}`);
      const declared = await probe({ installer, volume, written, rounds: [copies, written] });
      for (const [index, over] of ['the files as the runtime copies them', 'the files as written'].entries()) {
        const r = round(declared, index);
        if (r.exit !== 0) throw new Error(`R84: pnpm's declared install over ${over} exited ${String(r.exit)}: ${declared.said}`);
        if (r.member !== 'clean' || r.dep !== 'clean' || r.pnpmfile !== 'clean') throw new Error(`R84: pnpm's declared install over ${over} ran code from the tree: ${JSON.stringify(r)}`);
      }
      // The probe can see each: without the flag and the environment that disable scripts, both scripts run.
      const scripted = await probe({ installer, volume, written, rounds: [{}], argv: without(installer.steps[0], '--ignore-scripts'), env: lacking(installer.env, 'npm_config_ignore_scripts') });
      if (round(scripted, 0).member !== 'ran' || round(scripted, 0).dep !== 'ran') throw new Error(`R84: without --ignore-scripts the probe saw ${JSON.stringify(round(scripted, 0))}, so it proves nothing: ${scripted.said}`);
      const hooked = await probe({ installer, volume, written, rounds: [{}], argv: without(installer.steps[0], '--ignore-pnpmfile') });
      if (round(hooked, 0).pnpmfile !== 'ran') throw new Error(`R84: without --ignore-pnpmfile the probe saw ${JSON.stringify(round(hooked, 0))}, so it proves nothing: ${hooked.said}`);
    });
  },
});

/** One package pinned by a hash, which the failing registry never serves. */
const ONE_PACKAGE = {
  'package.json': JSON.stringify({ name: 'r', private: true, dependencies: { x: '1.0.0' } }),
  'pnpm-lock.yaml': [
    "lockfileVersion: '9.0'", '', 'settings:', '  autoInstallPeers: true', '  excludeLinksFromLockfile: false', '', 'importers:', '', '  .:', '    dependencies:', '      x:', '        specifier: 1.0.0', '        version: 1.0.0', '',
    'packages:', '', '  x@1.0.0:', '    resolution: {integrity: sha512-glmAyANd98VJsIgBNtvHMByegN46U1QYCghmUrlc0xcnGFXnlpX8W5b36ifLhVKqtUmIroFk7O1aERUg8Dcl9Q==}', '', 'snapshots:', '', '  x@1.0.0: {}', '',
  ].join('\n'),
};

export const PNPM_IS_FROZEN_AND_ASKS_ONCE: LocalAssertion = runtime({
  id: 'I5.pnpm-install-is-frozen-and-asks-once',
  title:
    "pnpm 12's declared install fails on a lockfile its manifests have moved past and leaves the lockfile as it was, where the same install without --frozen-lockfile rewrites it and exits 0; and against a registry that fails every request it asks for nothing twice, where the same install without PNPM_CONFIG_FETCH_RETRIES=0 asks again, so a failing registry fails the install once and at once (R84, A-R84-01)",
  timeoutMs: 600_000,
  run: async () => {
    await withPnpm(async (installer, volume) => {
      const written = workspace();
      // After locking, a member gains a dependency the lockfile does not record.
      const moved = { 'packages/b/package.json': JSON.stringify({ name: '@w/b', version: '1.0.0', dependencies: { '@w/a': 'workspace:*', dep: 'file:../../dep-1.0.0.tgz' } }) };
      const frozen = round(await probe({ installer, volume, written, rounds: [moved] }), 0);
      if (frozen.exit === 0 || frozen.lock !== 'unchanged') throw new Error(`R84: over a stale lockfile pnpm's declared install was ${JSON.stringify(frozen)}`);
      if (installer.failure(frozen.codes.map((code) => `Error: ${code}`).join('\n'))?.includes('does not match') !== true) throw new Error(`R84: a stale lockfile's failure (${frozen.codes.join(', ')}) is not named as one`);
      const thawed = round(await probe({ installer, volume, written, rounds: [moved], argv: without(installer.steps[0], '--frozen-lockfile') }), 0);
      if (thawed.exit !== 0 || thawed.lock !== 'rewritten') throw new Error(`R84: without --frozen-lockfile the probe saw ${JSON.stringify(thawed)}, so it proves nothing`);

      const argv = [...installer.steps[0], '--registry', REGISTRY_URL];
      const once = await probe({ installer, volume, written: ONE_PACKAGE, locked: false, rounds: [{}], argv, registry: true });
      const asked = round(once, 0).asked;
      if (round(once, 0).exit === 0 || asked.length === 0) throw new Error(`R84: against a failing registry pnpm's declared install was ${JSON.stringify(round(once, 0))}: ${once.said}`);
      if (new Set(asked).size !== asked.length) throw new Error(`R84: pnpm's declared install asked a failing registry twice: ${JSON.stringify(asked)}`);
      if (installer.failure(round(once, 0).codes.map((code) => `Error: ${code}`).join('\n'))?.includes('could not be reached') !== true) throw new Error(`R84: a failing registry's failure (${round(once, 0).codes.join(', ')}) is not named as one`);
      // The probe can see a retry: with pnpm's own count, and waits short enough to watch, it asks again.
      const retrying = { ...lacking(installer.env, 'PNPM_CONFIG_FETCH_RETRIES'), PNPM_CONFIG_FETCH_RETRY_MINTIMEOUT: '10', PNPM_CONFIG_FETCH_RETRY_MAXTIMEOUT: '20' };
      const again = round(await probe({ installer, volume, written: ONE_PACKAGE, locked: false, rounds: [{}], argv, env: retrying, registry: true }), 0).asked;
      if (new Set(again).size === again.length) throw new Error(`R84: without PNPM_CONFIG_FETCH_RETRIES=0 the probe saw no request repeated (${JSON.stringify(again)}), so it proves nothing`);
    });
  },
});

/** A lockfile pnpm 12.3.4 wrote for a root that takes one dependency from the default catalog and one from a named one. */
const CATALOG_LOCK = [
  "lockfileVersion: '9.0'", '', 'settings:', '  autoInstallPeers: true', '  excludeLinksFromLockfile: false', '',
  'catalogs:', '  default:', '    is-odd:', '      specifier: 3.0.1', '      version: 3.0.1', '  old:', '    is-number:', '      specifier: 6.0.0', '      version: 6.0.0', '',
  'importers:', '', '  .:', '    dependencies:', '      is-number:', '        specifier: catalog:old', '        version: 6.0.0', '      is-odd:', "        specifier: 'catalog:'", '        version: 3.0.1', '',
  'packages:', '', '  is-number@6.0.0:', '    resolution: {integrity: sha512-Wu1VHeILBK8KAWJUAiSZQX94GmOE45Rg6/538fKwiloUu21KncEkYGPqob2oSZ5mUT73vLGrHQjKw3KMPwfDzg==}', "    engines: {node: '>=0.10.0'}", '',
  '  is-odd@3.0.1:', '    resolution: {integrity: sha512-CQpnWPrDwmP1+SMHXZhtLtJv90yiyVfluGsX5iNCVkrhQtU3TQHsUWPG9wkdk9Lgd5yNpAg9jQEo90CBaXgWMA==}', "    engines: {node: '>=4'}", '',
  'snapshots:', '', '  is-number@6.0.0: {}', '', '  is-odd@3.0.1:', '    dependencies:', '      is-number: 6.0.0', '',
].join('\n');
const CATALOG_ROOT = JSON.stringify({ name: 'root', private: true, dependencies: { 'is-odd': 'catalog:', 'is-number': 'catalog:old' } });
const catalogs = (odd: string, number: string): string => `catalog:\n  is-odd: ${odd}\ncatalogs:\n  old:\n    is-number: ${number}\n`;

/** Each kept key a lockfile made offline can record: the value it is locked with, and another. */
const KEPT_OFFLINE: ReadonlyArray<readonly [key: string, locked: string, changed: string]> = [
  ['overrides', 'overrides:\n  nothing: 1.0.0\n', 'overrides:\n  nothing: 2.0.0\n'],
  ['packageExtensions', 'packageExtensions:\n  dep:\n    peerDependenciesMeta:\n      x:\n        optional: true\n', 'packageExtensions:\n  dep:\n    peerDependenciesMeta:\n      y:\n        optional: true\n'],
  ['ignoredOptionalDependencies', 'ignoredOptionalDependencies:\n  - fsevents\n', 'ignoredOptionalDependencies:\n  - other\n'],
  ['autoInstallPeers', 'autoInstallPeers: false\n', 'autoInstallPeers: true\n'],
  ['peersSuffixMaxLength', 'peersSuffixMaxLength: 40\n', 'peersSuffixMaxLength: 41\n'],
];
const MISMATCH = 'ERR_PNPM_LOCKFILE_CONFIG_MISMATCH';

export const PNPM_READS_KEPT_SETTINGS_ALONE: LocalAssertion = runtime({
  id: 'I3.pnpm-install-reads-the-kept-settings-alone',
  title:
    "the workspace file reaches pnpm's install as the keys its installer keeps and nothing else: a modulesDir written there moves the install where the file is read as written, and moves nothing over the runtime's copy; each kept key reaches pnpm, which installs over the value the lockfile was made with and refuses the lockfile over another; a manifest that pins another pnpm is refused by pnpm as written and installs from the runtime's copy; and a workspace file that is not one YAML mapping is not copied at all (R84, A-R84-01)",
  timeoutMs: 900_000,
  run: async () => {
    const { installInput } = await api();
    await withPnpm(async (installer, volume) => {
      if (installer.kept?.file !== WORKSPACE_FILE) throw new Error(`R84: pnpm's installer keeps ${JSON.stringify(installer.kept)}`);
      for (const text of ['packages: [\n', '- packages/*\n', '', `${MEMBERS}---\nmodulesDir: mods\n`]) {
        if (installInput(installer, WORKSPACE_FILE, Buffer.from(text)).ok) throw new Error(`R84: a workspace file reading ${JSON.stringify(text)} was copied`);
      }

      // A setting no lockfile hash covers, and a pin pnpm 12 refuses to run under.
      const moving = workspace('modulesDir: mods\n');
      const pinned = { 'package.json': JSON.stringify({ ...ROOT, packageManager: 'pnpm@10.18.3' }) };
      const settings = await probe({ installer, volume, written: moving, rounds: [{}, await asTheInstallReads(installer, moving), pinned, await asTheInstallReads(installer, pinned)] });
      const [asWritten, copied, pinnedAsWritten, pinnedCopy] = [round(settings, 0), round(settings, 1), round(settings, 2), round(settings, 3)];
      if (asWritten.exit !== 0 || !asWritten.trees.includes('mods')) throw new Error(`R84: over the workspace file as written the probe saw ${JSON.stringify(asWritten)}, so it proves nothing: ${settings.said}`);
      if (copied.exit !== 0 || copied.trees.join(',') !== 'node_modules') throw new Error(`R84: over the runtime's copy of the workspace file the install left ${JSON.stringify(copied)}: ${settings.said}`);
      if (pinnedAsWritten.exit === 0 || !pinnedAsWritten.codes.includes('ERR_PNPM_BAD_PM_VERSION')) throw new Error(`R84: over a manifest pinning another pnpm the probe saw ${JSON.stringify(pinnedAsWritten)}, so it proves nothing: ${settings.said}`);
      if (pinnedCopy.exit !== 0) throw new Error(`R84: the runtime's copy of a manifest pinning another pnpm did not install: ${settings.said}`);

      for (const [key, locked, changed] of KEPT_OFFLINE) {
        if (!installer.kept.keys.includes(key)) throw new Error(`R84: pnpm's installer does not keep ${key}`);
        const written = workspace(locked);
        const result = await probe({ installer, volume, written, rounds: [await asTheInstallReads(installer, written), await asTheInstallReads(installer, { [WORKSPACE_FILE]: `${MEMBERS}${changed}` })] });
        if (round(result, 0).exit !== 0) throw new Error(`R84: ${key} did not reach pnpm as the lockfile was made with it: ${result.said}`);
        if (!round(result, 1).codes.includes(MISMATCH)) throw new Error(`R84: pnpm installed over a ${key} the lockfile was not made with: ${result.said}`);
      }
      // The catalogs name registry packages, so with no network the install as locked stops at the registry, past the comparison a changed catalog fails.
      for (const key of ['catalog', 'catalogs']) if (!installer.kept.keys.includes(key)) throw new Error(`R84: pnpm's installer does not keep ${key}`);
      const copy = async (odd: string, number: string): Promise<Files> => asTheInstallReads(installer, { [WORKSPACE_FILE]: catalogs(odd, number) });
      const cataloged = await probe({
        installer, volume, locked: false, written: { 'package.json': CATALOG_ROOT, 'pnpm-lock.yaml': CATALOG_LOCK, [WORKSPACE_FILE]: catalogs('3.0.1', '6.0.0') },
        rounds: [await copy('3.0.1', '6.0.0'), await copy('3.0.0', '6.0.0'), await copy('3.0.1', '5.0.0')],
      });
      if (round(cataloged, 0).codes.includes(MISMATCH) || round(cataloged, 0).codes.length === 0) throw new Error(`R84: the catalogs did not reach pnpm as the lockfile was made with them: ${cataloged.said}`);
      for (const [index, key] of [[1, 'catalog'], [2, 'catalogs']] as const) {
        if (!round(cataloged, index).codes.includes(MISMATCH)) throw new Error(`R84: pnpm installed over a ${key} the lockfile was not made with: ${cataloged.said}`);
      }
    });
  },
});

const HASH = `sha512-${'A'.repeat(86)}==`;
const MANAGER_DOCUMENT = [
  '---', "lockfileVersion: '9.0'", 'importers:', '  .:', '    configDependencies: {}', '    packageManagerDependencies:', '      pnpm:', '        specifier: 12.3.4', '        version: 12.3.4',
  'packages:', '  pnpm@12.3.4:', `    resolution: {integrity: ${HASH}}`, 'snapshots:', '  pnpm@12.3.4: {}', '',
].join('\n');
const PROJECT_DOCUMENT = ['---', "lockfileVersion: '9.0'", 'importers:', '  .:', '    dependencies:', '      a:', '        specifier: 1.0.0', '        version: 1.0.0', 'packages:', '  a@1.0.0:', `    resolution: {integrity: ${HASH}}`, 'snapshots:', '  a@1.0.0: {}', ''].join('\n');

export const PNPM_DOCUMENTS_ARE_ACCOUNTED_FOR: LocalAssertion = runtime({
  id: 'I3.pnpm-lockfile-documents-are-each-accounted-for',
  title:
    "a pnpm lockfile of two documents is admitted only where the first is pnpm's own record of itself and nothing else: a first document that holds a project's packages, one that pins a package that is not pnpm, one with a config dependency, which pnpm installs and runs before the install, and a lockfile of three documents are each refused at admission, naming what they hold; this repository's own lockfile, which has two, is read with every package hashed (R84, A-R84-01)",
  timeoutMs: 120_000,
  run: async () => {
    const { PNPM_INSTALLER } = await adapters();
    const cases: ReadonlyArray<readonly [name: string, lockfile: string, names: RegExp]> = [
      ['two projects', `${PROJECT_DOCUMENT}${PROJECT_DOCUMENT}`, /first document/u],
      ['a package that is not pnpm', `${MANAGER_DOCUMENT.replace('  pnpm@12.3.4:\n    resolution', '  evil@1.0.0:\n    resolution')}${PROJECT_DOCUMENT}`, /evil@1\.0\.0/u],
      ['a config dependency', `${MANAGER_DOCUMENT.replace('    configDependencies: {}', '    configDependencies:\n      plugin-x:\n        specifier: 1.0.0\n        version: 1.0.0')}${PROJECT_DOCUMENT}`, /plugin-x/u],
      ['three documents', `${MANAGER_DOCUMENT}${PROJECT_DOCUMENT}${PROJECT_DOCUMENT}`, /3 YAML documents/u],
    ];
    for (const [name, lockfile, names] of cases) {
      await withLine('r84-documents-', async (rig) => {
        const refused = await admissionOf(rig, { 'pnpm-lock.yaml': lockfile }, [PNPM_INSTALLER]);
        if (!names.test(refused)) throw new Error(`R84: a pnpm lockfile with ${name} was answered '${refused}'`);
      });
    }
    // The reader does read two documents: this repository's lockfile is one.
    const own = await readFile(join(workspaceRoot(), 'pnpm-lock.yaml'), 'utf8');
    if (own.split(/^---$/mu).length < 2 || !own.includes('packageManagerDependencies')) throw new Error("R84: this repository's lockfile no longer holds two documents, so it proves nothing here");
    const read = (await api()).lockedPackages(PNPM_INSTALLER, own);
    if (!read.ok) throw new Error(`R84: this repository's lockfile was refused: ${read.reason}`);
    const unhashed = read.packages.filter((p) => p.unverifiable !== null).map((p) => p.key);
    if (read.packages.length === 0 || unhashed.length > 0) throw new Error(`R84: this repository's lockfile pins ${String(read.packages.length)} packages, unverifiable ${unhashed.join(', ')}`);
    if (read.packages.some((p) => /^(?:pnpm|@pnpm\/exe)/u.test(p.key))) throw new Error("R84: the package manager's own record was read as the project's packages");
  },
});

const HOST_USER = process.getuid === undefined || process.getgid === undefined ? { uid: 0, gid: 0 } : { uid: process.getuid(), gid: process.getgid() };

export const THIS_REPOSITORY_INSTALLS: LocalAssertion = runtime({
  id: 'I3.this-repository-installs-through-the-runtime',
  title:
    "this repository's own lockfile installs through the runtime's install: every manifest, the lockfile, and the workspace file as committed, copied as the runtime copies them, in the Docker sandbox with egress to the registry policy grants and nowhere else, under pnpm's declared invocation; the record names that invocation and its environment, every link is to a member, and a root dependency is where a check would load it. It fails where the registry cannot be reached, and is never skipped (R84, A-R84-01)",
  timeoutMs: 1_200_000,
  run: async () => {
    const { installInto, localWorkspaceStore } = await api();
    const { PNPM_INSTALLER } = await adapters();
    const { LocalDockerProvider } = await import('@olympus-ai/sandbox');
    const { LocalVault } = await import('@olympus-ai/vault');
    await withVaultDirs('r84-own-', async (dirs, base) => {
      const repo = workspaceRoot();
      const tree = join(base, 'tree');
      // What is committed, not what this checkout happens to hold.
      const tracked = execFileSync('git', ['-C', repo, 'ls-files', '-z', '--', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'package.json', '**/package.json'], { encoding: 'utf8' }).split('\0').filter((path) => path !== '');
      if (!tracked.includes('pnpm-lock.yaml') || !tracked.includes('pnpm-workspace.yaml')) throw new Error(`R84: this repository's install inputs are not committed: ${tracked.slice(0, 5).join(', ')}`);
      for (const path of tracked) {
        await mkdir(dirname(join(tree, ...path.split('/'))), { recursive: true });
        await cp(join(repo, ...path.split('/')), join(tree, ...path.split('/')));
      }
      const provider = await LocalDockerProvider.create({ vaultPaths: [dirs.store] });
      const outcome = await installInto(
        {
          run: { id: 'r84ownrun' as RunId },
          policy: { installRegistries: ['registry.npmjs.org'] },
          components: {
            installers: [PNPM_INSTALLER], sandbox: provider, vault: new LocalVault(dirs),
            workspaces: localWorkspaceStore({ root: join(base, 'trees'), user: HOST_USER }),
            profile: { limits: { cpus: 2, memoryMb: 4096, pids: 1024 } },
          },
        },
        tree, tree, null, 'verify',
      );
      if (!outcome.ok) throw new Error(`R84: this repository did not install through the runtime, at ${outcome.at}: ${outcome.reason}`);
      const record = outcome.install;
      if (record === null) throw new Error('R84: the runtime found nothing to install in this repository');
      if (record.stack !== PNPM_INSTALLER.stack || JSON.stringify(record.steps) !== JSON.stringify(PNPM_INSTALLER.steps) || JSON.stringify(record.env) !== JSON.stringify(PNPM_INSTALLER.env)) {
        throw new Error(`R84: the install is recorded as ${JSON.stringify({ stack: record.stack, steps: record.steps, env: record.env })}`);
      }
      const outside = record.links.filter((link) => !tracked.includes(`${link.target}/package.json`));
      if (record.links.length === 0 || outside.length > 0) throw new Error(`R84: the install's links are ${String(record.links.length)}, outside a member ${JSON.stringify(outside.slice(0, 3))}`);
      if (!outcome.trees.includes('node_modules')) throw new Error(`R84: the install left ${outcome.trees.slice(0, 5).join(', ')}`);
      const manifest = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8')) as { devDependencies?: Record<string, string> };
      const [dependency] = Object.keys(manifest.devDependencies ?? {});
      if (dependency === undefined) throw new Error('R84: this repository declares no root dependency to look for');
      const placed = await lstat(join(tree, 'node_modules', ...dependency.split('/'))).then(() => true, () => false);
      if (!placed) throw new Error(`R84: ${dependency} is not under node_modules after the install`);
    });
  },
});

/** R84's assertions, by the rule each holds. */
export const R84_I3: readonly LocalAssertion[] = [PNPM_RUNS_NO_CODE, PNPM_READS_KEPT_SETTINGS_ALONE, PNPM_DOCUMENTS_ARE_ACCOUNTED_FOR, THIS_REPOSITORY_INSTALLS];
export const R84_I5: readonly LocalAssertion[] = [PNPM_IS_FROZEN_AND_ASKS_ONCE];
