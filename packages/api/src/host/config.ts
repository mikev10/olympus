/**
 * Every variable `factory-host` reads, declared once (R35, #121, #127). The
 * host reads its environment only through `readHostConfig`, which asks for
 * nothing this table does not name; the shipped `.env.example` and the
 * configuration guide's table (docs/guide/configuration.md) are checked against it, so a variable the
 * host reads and the docs do not list fails a test.
 *
 * Start-up collects every missing or invalid variable and refuses with one
 * list, before it listens (I5): a host that stopped at the first problem
 * would make a user fix them one start at a time.
 */
import { WEBHOOK_SECRET_PREFIX } from '@olympus-ai/core';
import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { parseEnv } from 'node:util';
import { MIN_TOKEN_LENGTH } from '../http/server.js';
import { commitIdentityProblems, type CommitIdentity } from '../integrate.js';
import { containerUser, parseCodexSeats, parseEndpointFile, type HostCodex, type HostEndpoint } from './compose.js';
import { probeCodexKey, probeEndpointKey, probeModelKey, type KeyProbe, type OtherKeyProbes } from './key-probe.js';
import { probeSymlinks, type MakeLink } from './symlinks.js';
import type { ContainerUser } from '../workspace.js';

export interface HostVariable {
  readonly name: string;
  readonly purpose: string;
  /** Required: the host refuses to start without it. Optional variables say what their absence means. */
  readonly required: boolean;
  /** A credential: never printed, and never given to a sandbox. */
  readonly secret: boolean;
  /** A family of variables sharing this prefix, each named by the policy. */
  readonly prefix?: true;
}

/** Where the docs for every variable live, named in every refusal. */
export const CONFIG_DOCS = 'the repository\'s docs/guide/configuration.md, "Configure the host", and .env.example';

export const HOST_VARIABLES: readonly HostVariable[] = [
  { name: 'FACTORY_API_TOKEN', required: true, secret: true, purpose: 'the local token every request must bear, at least 32 characters' },
  { name: 'FACTORY_LISTEN_PORT', required: true, secret: false, purpose: 'the port the API listens on' },
  { name: 'FACTORY_LISTEN_HOST', required: false, secret: false, purpose: 'the address the API listens on; default 127.0.0.1' },
  { name: 'FACTORY_POLICY_FILE', required: true, secret: false, purpose: 'the policy.yaml every run is admitted under' },
  { name: 'FACTORY_ROLES_DIR', required: true, secret: false, purpose: 'the roles directory seats are compiled from, outside the repository and the trees' },
  { name: 'FACTORY_RUBRICS_DIR', required: false, secret: false, purpose: 'the rubrics a drafting run\'s critics are given; unset, a run that drafts is refused at admission' },
  { name: 'FACTORY_VAULT_STORE', required: true, secret: false, purpose: 'the directory the Vault owns' },
  { name: 'FACTORY_REPOSITORY', required: true, secret: false, purpose: 'the git working copy runs are admitted from; --workspace names it' },
  { name: 'FACTORY_TREES', required: true, secret: false, purpose: 'where each run\'s trees are kept; must allow symbolic links' },
  { name: 'ANTHROPIC_API_KEY', required: true, secret: true, purpose: 'the model key, held by the host\'s relays and given to no sandbox' },
  { name: 'FACTORY_PRINCIPAL', required: false, secret: false, purpose: 'who a request bearing the token is, as approvals record it; default local' },
  { name: 'FACTORY_GIT_REPOSITORY', required: true, secret: false, purpose: 'the GitHub repository a passed run merges into, as owner/name' },
  { name: 'FACTORY_GIT_BASE_BRANCH', required: true, secret: false, purpose: 'the branch a passed run merges into' },
  { name: 'FACTORY_GIT_TOKEN', required: true, secret: true, purpose: 'the token that merges, held by the host and given to no sandbox' },
  { name: 'FACTORY_COMMIT_NAME', required: false, secret: false, purpose: 'the name the runtime\'s commits are authored and committed as; with FACTORY_COMMIT_EMAIL, both or neither; unset, Factory runtime' },
  { name: 'FACTORY_COMMIT_EMAIL', required: false, secret: false, purpose: 'the address those commits carry, such as one a preview host knows as a member\'s; with FACTORY_COMMIT_NAME, both or neither; unset, runtime@factory.invalid' },
  { name: 'FACTORY_CONTAINER_UID', required: false, secret: false, purpose: 'the uid sandboxes run as; with FACTORY_CONTAINER_GID, both or neither; required on a host with no uids, such as Windows' },
  { name: 'FACTORY_CONTAINER_GID', required: false, secret: false, purpose: 'the gid sandboxes run as; with FACTORY_CONTAINER_UID, both or neither' },
  { name: 'FACTORY_ENDPOINT_CONFIG', required: false, secret: false, purpose: 'a JSON file naming an OpenAI-compatible endpoint and the seats it fills' },
  { name: 'FACTORY_ENDPOINT_KEY', required: false, secret: true, purpose: 'that endpoint\'s credential; not set for an endpoint declaring scheme none' },
  { name: 'FACTORY_CODEX_SEATS', required: false, secret: false, purpose: 'the seats the Codex driver fills, comma-separated; with FACTORY_CODEX_KEY, both or neither' },
  { name: 'FACTORY_CODEX_KEY', required: false, secret: true, purpose: 'the OpenAI key the Codex relay is given' },
  { name: 'FACTORY_HISTORY_ANCHOR', required: false, secret: false, purpose: 'a file outside the store, the trees and the repository, made empty by the operator, that holds one line per night naming that night\'s integrity record; unset, the nightly baseline rests on the store alone' },
  { name: 'FACTORY_CHECKS_TOKEN', required: false, secret: true, purpose: 'a token that reads check runs, for observation windows; unset, a run with an observation plan is refused at its window\'s close' },
  { name: WEBHOOK_SECRET_PREFIX, prefix: true, required: false, secret: true, purpose: 'each webhook subscription\'s secret, the full name given by the policy; unset, that subscription verifies no delivery' },
];

/** The host's settings, read and checked: everything `main.ts` needs before it composes. */
export interface HostSettings {
  readonly token: string;
  readonly port: number;
  readonly listenHost: string;
  readonly policyFile: string;
  readonly rolesDirectory: string;
  readonly rubricsDirectory: string | null;
  readonly store: string;
  readonly repository: string;
  readonly trees: string;
  readonly modelKey: string;
  readonly principal: string;
  /** `identity` is null when the host names none, and the integrator takes the runtime's own (R92). */
  readonly git: { readonly repository: string; readonly baseBranch: string; readonly token: string; readonly identity: CommitIdentity | null };
  readonly containerUser: ContainerUser | undefined;
  /** The endpoint file's path and key; the file is read by `main.ts`, after this check. */
  readonly endpoint: { readonly file: string; readonly key: string } | null;
  readonly codex: HostCodex | null;
  readonly checksToken: string | null;
  /** The history anchor's file, or null where the host names none (R49). Start-up has checked where it is and that it exists. */
  readonly historyAnchor: string | null;
  /** A subscription's secret by its full name, and only a name with the webhook prefix (D-A-TF-05). */
  readonly webhookSecret: (name: string) => string | undefined;
}

/**
 * A refusal still carries the three inputs whose own checks can run without
 * the rest, so start-up reports their problems in the same list (review:
 * codex-5, R55).
 */
export type HostConfigResult =
  | { readonly ok: true; readonly settings: HostSettings }
  | {
    readonly ok: false; readonly problems: readonly string[]; readonly trees: string; readonly endpoint: HostSettings['endpoint']; readonly modelKey: string; readonly codexKey: string;
    /** The anchor and the paths it must keep out of, so its own check runs in the same list. */
    readonly anchor: AnchorPaths;
  };

/** What the anchor's check reads: its path, or empty where none is named, and the three trees it must be outside. */
export interface AnchorPaths {
  readonly anchor: string;
  readonly store: string;
  readonly trees: string;
  readonly repository: string;
}

function declared(name: string): HostVariable | undefined {
  return HOST_VARIABLES.find((v) => (v.prefix === true ? name.startsWith(v.name) && name.length > v.name.length : v.name === name));
}

/** What start-up knows of the machine it runs on, beside its environment. */
export interface HostFacts {
  /** Whether the process has a uid to run sandboxes as; native Windows has none. */
  readonly uids: boolean;
}

/** This process's own facts. */
export function hostFacts(): HostFacts {
  return { uids: process.getuid !== undefined && process.getgid !== undefined };
}

/**
 * Reads and checks the host's environment, collecting every problem rather
 * than stopping at the first. Nothing outside the table is read: asking for
 * an undeclared name is a programming error and throws.
 */
export function readHostConfig(env: Readonly<Record<string, string | undefined>>, facts: HostFacts = hostFacts()): HostConfigResult {
  const problems: string[] = [];
  const get = (name: string): string => {
    if (declared(name) === undefined) throw new Error(`factory-host: ${name} is read but not declared in HOST_VARIABLES`);
    return env[name] ?? '';
  };
  const required = (name: string): string => {
    const value = get(name);
    if (value === '') problems.push(`${name} is not set: ${declared(name)?.purpose ?? ''}`);
    return value;
  };
  const optional = (name: string): string | null => {
    const value = get(name);
    return value === '' ? null : value;
  };
  // Each check that throws is caught here and listed, so one bad pair does not hide the rest.
  const checked = <T>(read: () => T, fallback: T): T => {
    try {
      return read();
    } catch (error) {
      problems.push((error instanceof Error ? error.message : String(error)).replace(/^factory-host: /u, ''));
      return fallback;
    }
  };

  const token = required('FACTORY_API_TOKEN');
  if (token !== '' && token.length < MIN_TOKEN_LENGTH) problems.push(`FACTORY_API_TOKEN is shorter than ${String(MIN_TOKEN_LENGTH)} characters`);
  const portText = required('FACTORY_LISTEN_PORT');
  const port = Number(portText);
  if (portText !== '' && (!/^\d+$/u.test(portText) || port > 65535)) problems.push(`FACTORY_LISTEN_PORT is not a port: ${portText}`);
  const policyFile = required('FACTORY_POLICY_FILE');
  const rolesDirectory = required('FACTORY_ROLES_DIR');
  const store = required('FACTORY_VAULT_STORE');
  const repository = required('FACTORY_REPOSITORY');
  const trees = required('FACTORY_TREES');
  const modelKey = required('ANTHROPIC_API_KEY');
  const identity = commitIdentity(get('FACTORY_COMMIT_NAME'), get('FACTORY_COMMIT_EMAIL'), problems);
  const git = { repository: required('FACTORY_GIT_REPOSITORY'), baseBranch: required('FACTORY_GIT_BASE_BRANCH'), token: required('FACTORY_GIT_TOKEN'), identity };
  const user = checked(() => containerUser({ FACTORY_CONTAINER_UID: get('FACTORY_CONTAINER_UID'), FACTORY_CONTAINER_GID: get('FACTORY_CONTAINER_GID') }), undefined);
  // On a host with no uids there is none to derive, so the pair is required here, in this list, not at composition (#136).
  if (!facts.uids && get('FACTORY_CONTAINER_UID') === '' && get('FACTORY_CONTAINER_GID') === '') {
    problems.push('FACTORY_CONTAINER_UID and FACTORY_CONTAINER_GID are not set, and this host has no uids to run sandboxes as: set both, such as 1000 and 1000 (init writes them)');
  }
  const endpointFile = get('FACTORY_ENDPOINT_CONFIG');
  const endpointKey = get('FACTORY_ENDPOINT_KEY');
  // A key with no file is half a configuration. A file with no key is the file's to allow: only one declaring scheme 'none' does.
  if (endpointFile === '' && endpointKey !== '') problems.push('FACTORY_ENDPOINT_KEY is set without FACTORY_ENDPOINT_CONFIG');
  const codex = checked(() => parseCodexSeats(get('FACTORY_CODEX_SEATS'), get('FACTORY_CODEX_KEY')), null);
  const listenHost = optional('FACTORY_LISTEN_HOST') ?? '127.0.0.1';
  const principal = optional('FACTORY_PRINCIPAL') ?? 'local';
  const rubricsDirectory = optional('FACTORY_RUBRICS_DIR');
  const checksToken = optional('FACTORY_CHECKS_TOKEN');
  const historyAnchor = optional('FACTORY_HISTORY_ANCHOR');

  if (problems.length > 0) return { ok: false, problems, trees, modelKey, codexKey: codex?.key ?? '', anchor: { anchor: historyAnchor ?? '', store, trees, repository }, endpoint: endpointFile === '' ? null : { file: endpointFile, key: endpointKey } };
  return {
    ok: true,
    settings: {
      token, port, listenHost, policyFile, rolesDirectory, rubricsDirectory, store, repository, trees, modelKey, principal, git,
      containerUser: user,
      endpoint: endpointFile === '' ? null : { file: endpointFile, key: endpointKey },
      codex, checksToken, historyAnchor,
      // Only a name with the webhook prefix is ever read, so a policy cannot name another host secret as one.
      webhookSecret: (name) => (name.startsWith(WEBHOOK_SECRET_PREFIX) && name.length > WEBHOOK_SECRET_PREFIX.length ? optional(name) ?? undefined : undefined),
    },
  };
}

/**
 * The commits' identity from its two variables: both or neither, since a name
 * alone keeps an address no preview host can match, and an address alone the
 * runtime's name (D-R92-02). Each problem is added to the one list, by the
 * variable it is in, so it is met at start-up and never mid-run (I5).
 */
function commitIdentity(name: string, email: string, problems: string[]): CommitIdentity | null {
  if (name === '' && email === '') return null;
  if (name === '' || email === '') {
    problems.push(`FACTORY_COMMIT_NAME and FACTORY_COMMIT_EMAIL are set together or not at all: ${name === '' ? 'FACTORY_COMMIT_EMAIL' : 'FACTORY_COMMIT_NAME'} is set alone`);
    return null;
  }
  const wrong = commitIdentityProblems({ name, email });
  for (const w of wrong) problems.push(`${w.field === 'name' ? 'FACTORY_COMMIT_NAME' : 'FACTORY_COMMIT_EMAIL'}: ${w.problem}`);
  return wrong.length > 0 ? null : { name, email };
}

/** The refusal start-up prints: every problem, then where the docs are. No stack trace. */
export function refusalText(problems: readonly string[]): string {
  return [
    `not started; ${String(problems.length)} configuration problem${problems.length === 1 ? '' : 's'}:`,
    ...problems.map((p) => `  - ${p}`),
    `every variable is described in ${CONFIG_DOCS}`,
  ].join('\n');
}

/**
 * What start-up throws when it refuses. The executable's entry catches it and
 * prints its message, the list, with no frame (A-HS-01); nothing else here
 * writes to a terminal.
 */
export class HostRefusal extends Error {
  constructor(problems: readonly string[]) {
    super(refusalText(problems));
  }
}
HostRefusal.prototype.name = 'HostRefusal';

/** What start-up composes from: the checked settings and the endpoint file, read and parsed. */
export type StartupResult =
  | { readonly ok: true; readonly settings: HostSettings; readonly endpoint: HostEndpoint | null; readonly notices: readonly string[] }
  | { readonly ok: false; readonly problems: readonly string[] };

/** What start-up says of an endpoint key no check was declared for (R65): accepted, and never called checked. */
export const ENDPOINT_KEY_UNCHECKED = 'FACTORY_ENDPOINT_KEY is unchecked: the endpoint file names no keyCheckPath, so a key the endpoint rejects is found by the first run that uses it';

/** The same of a keyed endpoint on a local upstream, which cannot declare a check: the notice says so, not that one was left out (review: gemini-6). */
export const LOCAL_ENDPOINT_KEY_UNCHECKED = 'FACTORY_ENDPOINT_KEY is unchecked: the endpoint is a local upstream, which the host has no address to ask, so a key the endpoint rejects is found by the first run that uses it';

/**
 * Every check start-up makes before it composes, all of them, into one list:
 * the environment, the endpoint file named, whether the trees directory can
 * hold a symbolic link, whether the provider accepts the model key (R55,
 * #176), whether the Codex relay's provider accepts the Codex key, and
 * whether the endpoint accepts its key at the path its file declares (R65,
 * #239). A check whose input is unset is skipped, since the
 * missing variable is already listed (I5, review: codex-5).
 *
 * An endpoint key whose file declares no check is not a problem: it is a
 * notice on the accepted result, which the host prints, so an unchecked key is
 * never read as a checked one.
 *
 * `probeKey` and `others` default to the real requests, so a caller that names
 * none gets the checks; only a test passes another.
 */
export async function checkStartup(
  env: Readonly<Record<string, string | undefined>>, makeLink?: MakeLink, facts: HostFacts = hostFacts(), probeKey: KeyProbe = probeModelKey,
  others: OtherKeyProbes = {},
): Promise<StartupResult> {
  const read = readHostConfig(env, facts);
  const problems = read.ok ? [] : [...read.problems];
  const source = read.ok ? read.settings.endpoint : read.endpoint;
  let endpoint: HostEndpoint | null = null;
  if (source !== null) {
    try {
      endpoint = parseEndpointFile(await readFile(source.file, 'utf8'), source.key);
    } catch (error) {
      problems.push(`FACTORY_ENDPOINT_CONFIG (${source.file}): ${(error instanceof Error ? error.message : String(error)).replace(/^factory-host: /u, '')}`);
    }
  }
  const anchorPaths = read.ok ? { anchor: read.settings.historyAnchor ?? '', store: read.settings.store, trees: read.settings.trees, repository: read.settings.repository } : read.anchor;
  problems.push(...(await anchorProblems(anchorPaths)));
  const trees = read.ok ? read.settings.trees : read.trees;
  if (trees !== '') {
    const links = await probeSymlinks(trees, makeLink);
    if (links !== null) problems.push(links);
  }
  const modelKey = read.ok ? read.settings.modelKey : read.modelKey;
  if (modelKey !== '') {
    const rejected = await probeKey(modelKey);
    if (rejected !== null) problems.push(rejected);
  }
  // The Codex key, where the seats and the key were both read: half a pair is already listed, and is not asked about.
  const codexKey = read.ok ? read.settings.codex?.key ?? '' : read.codexKey;
  if (codexKey !== '') {
    const rejected = await (others.codex ?? probeCodexKey)(codexKey);
    if (rejected !== null) problems.push(rejected);
  }
  const notices: string[] = [];
  if (endpoint !== null && endpoint.key !== null) {
    const { config, key, keyCheckPath } = endpoint;
    if (keyCheckPath === null) notices.push(typeof config.upstream === 'string' ? ENDPOINT_KEY_UNCHECKED : LOCAL_ENDPOINT_KEY_UNCHECKED);
    // `parseEndpointFile` refuses a declared check beside a local upstream or scheme 'none', so both hold wherever a path does.
    else if (typeof config.upstream === 'string' && config.scheme !== 'none') {
      const rejected = await (others.endpoint ?? probeEndpointKey)({ origin: config.upstream, path: keyCheckPath, header: config.header, scheme: config.scheme, key });
      if (rejected !== null) problems.push(rejected);
    } else {
      problems.push('FACTORY_ENDPOINT_KEY could not be checked: the endpoint file declares a check the host cannot make');
    }
  }
  if (!read.ok || problems.length > 0) return { ok: false, problems };
  // The anchor is opened, and kept from every mount, by the file it resolved to when it was checked, never through
  // the name again: a link replaced after start-up cannot move it (R49).
  let historyAnchor = read.settings.historyAnchor;
  if (historyAnchor !== null) {
    try {
      historyAnchor = await realpath(historyAnchor);
    } catch (error) {
      return { ok: false, problems: [`FACTORY_HISTORY_ANCHOR (${historyAnchor}) could not be resolved: ${error instanceof Error ? error.message : String(error)}`] };
    }
  }
  return { ok: true, settings: { ...read.settings, historyAnchor }, endpoint, notices };
}

/**
 * The environment file named by `--env-file` (#134), merged with the
 * process's environment. Every name in the file must be one the table
 * declares: a misspelt name is refused rather than ignored. A name set in
 * both with different values is refused rather than resolved by a rule the
 * reader would have to remember (I5). The file's values are checked with the
 * rest by `checkStartup`, in the same list.
 */
export function mergeEnvFile(
  file: string,
  text: string,
  env: Readonly<Record<string, string | undefined>>,
): { readonly ok: true; readonly env: Readonly<Record<string, string | undefined>> } | { readonly ok: false; readonly problems: readonly string[] } {
  const problems: string[] = [];
  let values: Record<string, string>;
  try {
    values = parseEnv(text) as Record<string, string>;
  } catch (error) {
    return { ok: false, problems: [`${file} could not be read as an environment file: ${error instanceof Error ? error.message : String(error)}`] };
  }
  const set: Record<string, string> = {};
  for (const [name, value] of Object.entries(values)) {
    if (declared(name) === undefined) problems.push(`${file} sets ${name}, which the host does not read`);
    // An empty value is unset, as it is in the environment: a copied .env.example leaves the secrets to it.
    else if (value === '') continue;
    else if (env[name] !== undefined && env[name] !== '' && env[name] !== value) problems.push(`${name} is set both in ${file} and in the environment, with different values`);
    else set[name] = value;
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, env: { ...env, ...set } };
}

/**
 * Where the history anchor is, checked before anything is composed (R49,
 * A-R49-02): the file the host names must exist, as a file, since the runtime
 * never creates one and a missing anchor is never read as an empty one; and
 * it must be outside the store, the trees and the repository, and hold none
 * of them, or a party who can write those could write it too. Paths are
 * compared as the file system resolves them, so a symbolic link does not
 * walk past the check. Each problem names the variable, in the one list.
 */
export async function anchorProblems(paths: AnchorPaths): Promise<string[]> {
  if (paths.anchor === '') return [];
  const problems: string[] = [];
  const canonical = async (path: string): Promise<string> => realpath(path).catch(() => resolve(path));
  let anchor: string;
  try {
    anchor = await realpath(paths.anchor);
    if (!(await stat(anchor)).isFile()) problems.push(`FACTORY_HISTORY_ANCHOR (${paths.anchor}) is not a file: the anchor is a file the operator makes, empty`);
  } catch {
    problems.push(`FACTORY_HISTORY_ANCHOR (${paths.anchor}) does not exist: the operator makes the file, empty, and the runtime never creates one`);
    anchor = resolve(paths.anchor);
  }
  // The path as named is checked too, beside the file it resolves to: a link inside the store that points out is
  // still a name the store's writer can replace, so neither the name nor its target may be inside what it guards.
  const named = resolve(paths.anchor);
  for (const [name, path] of [['FACTORY_VAULT_STORE', paths.store], ['FACTORY_TREES', paths.trees], ['FACTORY_REPOSITORY', paths.repository]] as const) {
    if (path === '') continue;
    const guarded = [await canonical(path), resolve(path)];
    if ([anchor, named].some((a) => guarded.some((g) => within(a, g)))) problems.push(`FACTORY_HISTORY_ANCHOR (${paths.anchor}) is inside ${name} (${path}): the anchor is kept where what it guards cannot reach`);
    else if ([anchor, named].some((a) => guarded.some((g) => within(g, a)))) problems.push(`FACTORY_HISTORY_ANCHOR (${paths.anchor}) holds ${name} (${path}): the anchor is kept where what it guards cannot reach`);
  }
  return problems;
}

/** Whether `path` is `root` or under it, folding case where the platform does. */
function within(path: string, root: string): boolean {
  const fold = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p);
  const rel = relative(fold(root), fold(path));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Why the host could not listen, as one line of the refusal list rather than a stack trace (I5). */
export function listenProblem(host: string, port: number, error: unknown): string {
  const at = `${host}:${String(port)}`;
  if ((error as { code?: unknown } | null)?.code === 'EADDRINUSE') {
    return `${at} is already in use, perhaps by a host already running: stop it, or set FACTORY_LISTEN_PORT to another port`;
  }
  return `${at} could not be listened on: ${error instanceof Error ? error.message : String(error)}`;
}
