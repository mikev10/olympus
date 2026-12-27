/**
 * `init` (R36b): the setup a first run needs, written so no file is written
 * by hand. Outside the repository, in a configuration directory: the policy,
 * the roles, the rubrics, and the host's environment file. Inside it, under
 * `.factory/`: a verification manifest and a task graph for the stack the
 * adapter set detects. Policy, roles, and rubrics stay out of every tree a
 * model can write (I1, I3).
 *
 * Every refusal comes before the first write (I5): a stack the detector
 * cannot serve, a file that already exists, a merge target that is not a
 * GitHub repository, a configuration directory inside the repository. Either
 * every file is written or none is.
 *
 * Nothing here writes to a terminal; the caller prints the outcome (I9).
 */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv, promisify } from 'node:util';
import { buildAdapterSet, GO_PROXY_REGISTRIES, PYPI_REGISTRIES, SECRET_SCAN_IMAGE, STATIC_ANALYSIS_IMAGE } from '@olympus-ai/adapters';
import { DEFAULT_RUBRICS_DIRECTORY } from './rubrics.js';
import { DEFAULT_COMMIT_IDENTITY } from './integrate.js';

const run = promisify(execFile);

/** What `init` copies from: the shipped examples' policy and roles, byte for byte (D-R36b-04). */
export const SETUP_DIRECTORY: string = fileURLToPath(new URL('../setup/', import.meta.url));

/** The directory under the repository that holds the run files `init` writes. */
export const RUN_FILES_DIRECTORY = '.factory';

/** The configuration directory's name under the home directory, when none is named. */
export const CONFIG_DIRECTORY_NAME = '.factory';

/** The environment file's name in the configuration directory. */
export const HOST_ENV_FILE = 'host.env';

/** The port the host listens on, as `init` writes it. */
export const DEFAULT_PORT = 7300;

/** The container user written on a host with no uids: not root, and the one the conformance rigs use (D-R36b-04). */
export const NO_UID_CONTAINER_USER = { uid: 1000, gid: 1000 } as const;

/**
 * The seats a second model family is recommended for (R64, #209): the three
 * critics, the plan critic among them since the policy `init` writes grants
 * planning (R90), the reviewer, and the test drafter, so no draft is judged, no
 * change reviewed, and no test written by the family that builds.
 */
export const SECOND_FAMILY_SEATS = ['specCritic', 'testCritic', 'planCritic', 'reviewer', 'testDrafter'] as const;

/**
 * The second family's two variables as `init` writes them: commented out,
 * and the key empty, since `init` writes no secret. A host started on the
 * file as written seats one family, exactly as it did before these lines.
 */
export const SECOND_FAMILY_LINES: readonly string[] = [
  '#',
  '# A second model family, off until both lines below are uncommented and the key is filled in.',
  '# What it buys: the critics, the reviewer, and the test drafter run on the Codex driver, so the model family',
  '# that builds a change does not also judge its drafts, write its tests, or review it. With one family in every',
  '# seat a run still works, and records that its review and its drafts were not independent.',
  '# What it costs: those seats bill the OpenAI account the key belongs to, within the same per-task budgets',
  '# policy.yaml sets. The key needs permission to write responses and no other.',
  `# FACTORY_CODEX_SEATS=${SECOND_FAMILY_SEATS.join(',')}`,
  '# FACTORY_CODEX_KEY=',
];

/**
 * The commits' identity as `init` writes it (R92, #370): commented out and
 * empty, so a host started on the file as written carries the runtime's own
 * identity, exactly as it did before these lines.
 */
export const COMMIT_IDENTITY_LINES: readonly string[] = [
  '#',
  '# The name and address the runtime\'s commits carry, off until both lines below are uncommented and filled in.',
  `# Unset, each commit is authored and committed as ${DEFAULT_COMMIT_IDENTITY.name} <${DEFAULT_COMMIT_IDENTITY.email}>. A preview host`,
  '# that builds only for commits from its team\'s members refuses that address: give a name and an address a member',
  '# holds, such as the GitHub noreply address of that member\'s account. The run\'s record still says the runtime made',
  '# each commit: the identity is a label for the host outside, not evidence of who did the work.',
  '# FACTORY_COMMIT_NAME=',
  '# FACTORY_COMMIT_EMAIL=',
];

export interface InitRequest {
  /** The repository's working copy, or any directory in it; its top level is what runs are admitted from. */
  readonly repository: string;
  /** Absolute. Where the policy, roles, rubrics, and environment file go. */
  readonly configDirectory: string;
  /** The branch a passed run merges into. Never guessed. */
  readonly baseBranch: string;
  /** Whether this host has uids. On one with none, the container user is written too. */
  readonly hostHasUids: boolean;
}

export type InitRefusal =
  | 'not-a-repository'
  | 'not-github'
  | 'bad-branch'
  | 'config-inside-repository'
  | 'unsupported-stack'
  | 'exists'
  | 'unwritable-value';

export type InitOutcome =
  | {
      readonly ok: true;
      /** The repository's top level, as the environment file names it. */
      readonly repository: string;
      readonly stack: string;
      readonly envFile: string;
      readonly manifest: string;
      readonly graph: string;
      /** Every file written, absolute. */
      readonly written: readonly string[];
    }
  | { readonly ok: false; readonly reason: InitRefusal; readonly message: string };

function refused(reason: InitRefusal, message: string): InitOutcome {
  return { ok: false, reason, message };
}

async function git(dir: string, ...args: string[]): Promise<string | null> {
  try {
    const { stdout } = await run('git', ['-C', dir, ...args], { encoding: 'utf8' });
    return stdout.trim();
  } catch {
    return null;
  }
}

/** `owner/name` from a GitHub remote URL, https or ssh, or null for anything else. */
export function githubRepository(url: string): string | null {
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/u.exec(url);
  if (match === null) return null;
  const [, owner, name] = match;
  return owner === undefined || name === undefined ? null : `${owner}/${name}`;
}

/** Whether `inner` is `outer` or under it. */
function within(outer: string, inner: string): boolean {
  const rel = relative(outer, inner);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Whether anything is at `path`, a link included: `lstat`, so a dangling link
 * is something there, as the exclusive writes below will find it (R36b review,
 * codex-2). Only an absent entry is absence; any other error is thrown, never
 * read as room to write (I5).
 */
async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return false;
    throw error;
  }
}

/**
 * The manifest for a detected stack: the suite, and the two scanners, each
 * pinned to the image admission declares. The rules are the same for either
 * stack: source is named by the file and not by a manifest, so a Node.js
 * repository's helper `.py` script must be read as a Python repository's
 * `.js` file must (R85, D-R85-05). Python has a rule of its own: the pinned
 * Semgrep reads a `.py` file under one rule for all three languages and
 * matches nothing in it (D-R85-14). Go has one too, since Go has no `eval`:
 * a shell handed a string (R51).
 */
export function stackManifest(): { checks: unknown[] } {
  return {
    checks: [
      { id: 'unit', kind: 'unit', required: true, timeoutMs: 600000 },
      { id: 'secret-scan', kind: 'secret-scan', image: SECRET_SCAN_IMAGE, config: null, required: true, timeoutMs: 120000 },
      {
        id: 'static-analysis', kind: 'static-analysis', image: STATIC_ANALYSIS_IMAGE, required: true, timeoutMs: 180000,
        config: `rules:\n  - id: no-eval\n    languages: [javascript, typescript]\n    severity: ERROR\n    message: eval runs a string as code\n    pattern: eval(...)\n  - id: no-eval-python\n    languages: [python]\n    severity: ERROR\n    message: eval runs a string as code\n    pattern: eval(...)\n  - id: no-shell-go\n    languages: [go]\n    severity: ERROR\n    message: a shell runs a string as code\n    pattern: exec.Command("sh", "-c", ...)\n`,
      },
    ],
  };
}

/** One build task and the review task every build task needs. */
export const INIT_GRAPH = {
  tasks: [
    { id: 'change', station: 'build', role: 'builder', dependsOn: [], dependencySet: ['**'] },
    { id: 'change-review', station: 'review', role: 'reviewer', dependsOn: ['change'], dependencySet: ['**'] },
  ],
} as const;

/** The shipped policy, with a Python or Go stack's registries and manifest in place of Node.js's. */
export function stackPolicy(shipped: string, language: 'node' | 'python' | 'go'): string {
  if (language === 'node') return shipped;
  const registries = 'installRegistries: [registry.npmjs.org]';
  const protectedPath = '  - "package.json"';
  if (!shipped.includes(registries) || !shipped.includes(protectedPath)) {
    throw new Error(`init: the shipped policy no longer holds the Node.js registry and protected path a ${language === 'go' ? 'Go' : 'Python'} stack replaces`);
  }
  // Go's proxy alone: with GOSUMDB off the install asks no checksum host, and go.sum is what holds it (R51).
  const [hosts, manifest] = language === 'go' ? [GO_PROXY_REGISTRIES, 'go.mod'] : [PYPI_REGISTRIES, 'pyproject.toml'];
  return shipped.replace(registries, `installRegistries: [${hosts.join(', ')}]`).replace(protectedPath, `  - "${manifest}"`);
}

/**
 * Writes the setup for `request.repository`, or refuses before writing
 * anything. The environment file holds no model key and no git token:
 * those are set in the host's environment by hand.
 */
export async function initSetup(request: InitRequest): Promise<InitOutcome> {
  if (!isAbsolute(request.configDirectory)) return refused('unwritable-value', `the configuration directory must be an absolute path, not ${request.configDirectory}`);
  const top = await git(resolve(request.repository), 'rev-parse', '--show-toplevel');
  if (top === null || top === '') return refused('not-a-repository', `${request.repository} is not in a git working copy`);
  const repository = resolve(top);
  const remote = await git(repository, 'remote', 'get-url', 'origin');
  const target = remote === null ? null : githubRepository(remote);
  if (target === null) {
    return refused('not-github', remote === null ? 'the repository has no origin remote, and a passed run merges into a GitHub repository' : `origin is ${remote}, which is not a GitHub repository; a passed run merges into one`);
  }
  if (request.baseBranch === '' || (await git(repository, 'check-ref-format', '--branch', request.baseBranch)) === null) {
    return refused('bad-branch', `'${request.baseBranch}' is not a branch name`);
  }
  const config = resolve(request.configDirectory);
  if (within(repository, config) || within(config, repository)) {
    return refused('config-inside-repository', `the configuration directory ${config} and the repository ${repository} overlap; policy, roles, and rubrics must stay outside every tree a model can write`);
  }

  // The one detector (P8, R29): what it calls unsupported, nothing here backs.
  const set = await buildAdapterSet(repository, { provider: null, coverage: null });
  if (set.test === null) {
    return refused('unsupported-stack', `no supported stack was found in ${repository}: ${set.reasons.get('test') ?? 'no test framework is declared'}. Supported: vitest or jest in package.json, pytest, or go test in a go.mod`);
  }
  const language = set.stack.startsWith('pytest@') ? 'python' : set.stack.startsWith('gotest@') ? 'go' : 'node';

  const roles = (await readdir(join(SETUP_DIRECTORY, 'roles'))).filter((f) => f.endsWith('.md')).sort();
  const rubrics = (await readdir(DEFAULT_RUBRICS_DIRECTORY)).filter((f) => f.endsWith('.md')).sort();
  const runFiles = join(repository, RUN_FILES_DIRECTORY);
  const paths = {
    policy: join(config, 'policy.yaml'),
    roles: join(config, 'roles'),
    rubrics: join(config, 'rubrics'),
    vault: join(config, 'vault'),
    trees: join(config, 'trees'),
    env: join(config, HOST_ENV_FILE),
    manifest: join(runFiles, 'verify.json'),
    graph: join(runFiles, 'graph.json'),
  };

  const env: Array<[string, string]> = [
    ['FACTORY_API_TOKEN', randomBytes(32).toString('hex')],
    ['FACTORY_LISTEN_PORT', String(DEFAULT_PORT)],
    ['FACTORY_POLICY_FILE', paths.policy],
    ['FACTORY_ROLES_DIR', paths.roles],
    ['FACTORY_RUBRICS_DIR', paths.rubrics],
    ['FACTORY_VAULT_STORE', paths.vault],
    ['FACTORY_REPOSITORY', repository],
    ['FACTORY_TREES', paths.trees],
    ['FACTORY_GIT_REPOSITORY', target],
    ['FACTORY_GIT_BASE_BRANCH', request.baseBranch],
    ...(request.hostHasUids ? [] : [['FACTORY_CONTAINER_UID', String(NO_UID_CONTAINER_USER.uid)], ['FACTORY_CONTAINER_GID', String(NO_UID_CONTAINER_USER.gid)]] as Array<[string, string]>),
  ];
  const envText = [
    `# The host's configuration, written by init for ${repository}.`,
    '# Start the host with: factory-host --env-file <this file>',
    '# init writes no secret: set ANTHROPIC_API_KEY and FACTORY_GIT_TOKEN in the environment, or add them to this file.',
    ...env.map(([name, value]) => `${name}=${value}`),
    ...SECOND_FAMILY_LINES,
    ...COMMIT_IDENTITY_LINES,
    '',
  ].join('\n');
  // A value the file cannot carry back unchanged (a quote, a #, a line break in a path) is refused, not mangled.
  const parsed = parseEnv(envText);
  const unwritable = env.filter(([name, value]) => parsed[name] !== value).map(([name]) => name);
  if (unwritable.length > 0) return refused('unwritable-value', `these values cannot be written to an environment file unchanged: ${unwritable.join(', ')}`);

  const files = [
    paths.policy, paths.env, paths.manifest, paths.graph,
    ...roles.map((f) => join(paths.roles, f)),
    ...rubrics.map((f) => join(paths.rubrics, f)),
  ];
  const present = (await Promise.all(files.map(async (f) => ((await exists(f)) ? f : null)))).filter((f): f is string => f !== null);
  if (present.length > 0) return refused('exists', `refused to overwrite, and nothing was written: ${present.join(', ')}`);

  const policy = stackPolicy(await readFile(join(SETUP_DIRECTORY, 'policy.yaml'), 'utf8'), language);
  for (const dir of [paths.roles, paths.rubrics, paths.vault, paths.trees, runFiles]) await mkdir(dir, { recursive: true });
  // `wx`: a file that appeared since the check above is still not overwritten.
  const write = (path: string, text: string): Promise<void> => writeFile(path, text, { flag: 'wx' });
  await write(paths.policy, policy);
  for (const f of roles) await copyFile(join(SETUP_DIRECTORY, 'roles', f), join(paths.roles, f), constants.COPYFILE_EXCL);
  for (const f of rubrics) await copyFile(join(DEFAULT_RUBRICS_DIRECTORY, f), join(paths.rubrics, f), constants.COPYFILE_EXCL);
  await mkdir(dirname(paths.env), { recursive: true });
  await writeFile(paths.env, envText, { flag: 'wx', mode: 0o600 });
  // The token is a secret: readable by its owner alone, where the host has modes.
  if (request.hostHasUids) await chmod(paths.env, 0o600);
  await write(paths.manifest, `${JSON.stringify(stackManifest(), null, 2)}\n`);
  await write(paths.graph, `${JSON.stringify(INIT_GRAPH, null, 2)}\n`);
  return { ok: true, repository, stack: set.stack, envFile: paths.env, manifest: paths.manifest, graph: paths.graph, written: files };
}

/** The client's executable name, exactly: the one spelling the name scan exempts. */
const CLI = 'olympus-ai';

/** What `factory-host init` prints: what it wrote, or why it refused, then the commands that follow, and that the run may draft its task graph (R90). */
export function initReport(outcome: InitOutcome): string[] {
  if (!outcome.ok) return [`init refused (${outcome.reason}): ${outcome.message}`];
  return [
    `stack: ${outcome.stack}`,
    ...outcome.written.map((file) => `wrote ${file}`),
    '',
    `a second model family for the critics, the reviewer, and the test drafter is in ${outcome.envFile}, commented out: uncommenting it makes drafting and review independent of the builder's family, and bills those seats to an OpenAI account`,
    '',
    'next, with ANTHROPIC_API_KEY and FACTORY_GIT_TOKEN set in the environment, start the host (factory-host is the same program, for a container, a service or a script):',
    `  ${CLI} host --env-file ${outcome.envFile}`,
    `to have Claude Code or Codex run the commands below for you, install its skills once (${CLI} init --skills does it in the same command):`,
    `  ${CLI} skills install`,
    'then, in another terminal, from the repository, check that it is ready and that each security check finishes inside its timeout; this calls no model and spends no API credit:',
    `  ${CLI} --env-file ${outcome.envFile} readiness --manifest ${RUN_FILES_DIRECTORY}/verify.json`,
    'then start the run:',
    `  ${CLI} --env-file ${outcome.envFile} create --workspace ${outcome.repository} --base-commit <full sha of HEAD> --level 1 --draft-spec --draft-tests --intent "<what to change>" --manifest ${RUN_FILES_DIRECTORY}/verify.json --graph ${RUN_FILES_DIRECTORY}/graph.json`,
    `that run is given its task graph, ${RUN_FILES_DIRECTORY}/graph.json: one build task and its review. To have a planner draft the graph instead, put --draft-plan in place of --graph and its file; the policy allows a drafted graph one build task, and create prints a higher cost to approve, for the planner and its critic`,
  ];
}
