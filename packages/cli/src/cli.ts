/**
 * The CLI: a client of the runtime's HTTP API and nothing more (I9).
 * Every command is one or two HTTP requests to the URL it is given. There is
 * no default URL: a CLI that guessed one could reach a server nobody chose.
 *
 * The CLI imports types from `@olympus-ai/api` and no code; `import type` is
 * erased, so nothing of the runtime runs in this process (D-P9-07). The
 * setup a first run needs is written by `factory-host init`, not here
 * (D-R36b-07): `init` and `host` start that program as a process of its
 * own and hold none of it (R133, `host.ts`).
 */
import { readFile } from 'node:fs/promises';
import { parseArgs, parseEnv } from 'node:util';
import type { ApproveBody, CreateRunBody, DismissBody, ErrorBody, RejectBody, TelemetryExport } from '@olympus-ai/api';
import { draftLines, isDraftView } from './draft.js';
import { installSkills, staleSkills } from './skills.js';

export interface CliIo {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly fetch: typeof fetch;
  out(line: string): void;
  err(line: string): void;
  /** The person's home directory, where `skills install` writes and every command looks for skills of another version (R133). */
  readonly home?: string;
  /** Starts the install's own host program with these arguments and resolves with its exit code (R133); absent where none may be started. */
  host?(args: readonly string[]): Promise<number>;
}

/** 0: done. 1: the server refused or failed. 2: the command line was wrong, or no server was reached. */
export type ExitCode = 0 | 1 | 2;

/** The executable's name: the package name, which the I10 scan exempts exactly and nowhere else. */
export const COMMAND = 'olympus-ai';

/** The commands that need no server: they run here, or start the host program (R133). */
const LOCAL_COMMANDS: ReadonlySet<string> = new Set(['init', 'host', 'skills']);

/** One flag: how the parser reads it and the line `--help` prints for it. */
export interface Flag {
  readonly type: 'string' | 'boolean';
  readonly multiple?: true;
  /** The value's placeholder in help, for a string flag. */
  readonly value?: string;
  readonly help: string;
}

export interface Command {
  readonly name: string;
  /** The positional arguments, as help writes them. */
  readonly args: string;
  readonly summary: string;
  readonly flags: Readonly<Record<string, Flag>>;
}

/**
 * Every command and its flags (R35, #126): the parser's options are built
 * from this table and `<command> --help` prints it, so a flag cannot be
 * accepted without being documented, or documented without being accepted.
 */
export const COMMANDS: readonly Command[] = [
  {
    name: 'init', args: '', summary: 'set up the repository for a first run, as factory-host init does, and print the commands that follow',
    flags: {
      'base-branch': { type: 'string', value: '<branch>', help: 'required: the branch a run\'s change is merged into' },
      repository: { type: 'string', value: '<path>', help: 'the repository set up; default the current directory' },
      'config-dir': { type: 'string', value: '<abs path>', help: 'where the host\'s files are written; default ~/.factory' },
      skills: { type: 'boolean', help: 'also install the skills Claude Code and Codex drive this command with, as skills install does' },
    },
  },
  { name: 'host', args: '', summary: 'start the runtime host this install carries, as factory-host does; give it --env-file <host.env>', flags: {} },
  { name: 'skills', args: 'install', summary: 'write the skills Claude Code and Codex drive this command with to your home directory, and to no repository', flags: {} },
  {
    name: 'create', args: '', summary: 'admit a run; a refusal names what to fix',
    flags: {
      workspace: { type: 'string', value: '<abs path>', help: 'required: the host\'s FACTORY_REPOSITORY, as an absolute path' },
      'base-commit': { type: 'string', value: '<sha>', help: 'required: the commit the run starts from, as a full sha' },
      level: { type: 'string', value: '<0-3>', help: 'required: the autonomy level asked for; more than policy allows is refused' },
      spec: { type: 'string', multiple: true, value: '<path>', help: 'a spec file, relative to the workspace; repeatable; or --draft-spec' },
      tests: { type: 'string', multiple: true, value: '<path>', help: 'an acceptance-test file, relative to the workspace; repeatable; or --draft-tests' },
      manifest: { type: 'string', value: '<path>', help: 'required: the verification manifest, the checks the runtime runs' },
      graph: { type: 'string', value: '<path>', help: 'the task graph; required unless --draft-plan' },
      'security-part': { type: 'string', value: '<path>', help: 'the spec\'s security part; without it the run is refused at the spec exit' },
      'run-requirements': { type: 'string', value: '<path>', help: 'the spec\'s run-requirements part' },
      questions: { type: 'string', value: '<path>', help: 'the spec\'s questions part' },
      'acceptance-manifest': { type: 'string', value: '<path>', help: 'the acceptance checks\' manifest, run on the base before build' },
      'approve-cost': { type: 'string', value: '<usd>', help: 'approves the worst-case cost in US dollars, the figure a refused create prints' },
      'draft-spec': { type: 'boolean', help: 'draft the spec on the line from --intent instead of naming it; needs FACTORY_RUBRICS_DIR' },
      'draft-tests': { type: 'boolean', help: 'draft the acceptance tests on the line instead of naming them' },
      'draft-plan': { type: 'boolean', help: 'draft the task graph at plan instead of naming it; the policy must grant planning, and FACTORY_RUBRICS_DIR hold plan.md' },
      intent: { type: 'string', value: '<text>', help: 'what the run is for, the text a drafted spec is written from' },
      json: { type: 'boolean', help: 'print the host\'s answer as JSON on stdout, a refusal and its worst-case cost included, in place of the lines about it' },
    },
  },
  { name: 'status', args: '<run id>', summary: 'the run\'s station, tasks, and gates', flags: {} },
  { name: 'waiting', args: '', summary: 'the runs stopped at a gate the policy holds for a person, each with what the gate asks, as JSON', flags: {} },
  {
    name: 'draft', args: '<run id> <station>', summary: 'print a draft\'s files and questions, to read before deciding it; <station> is spec, test-design, or plan',
    flags: { json: { type: 'boolean', help: 'print the draft as the host sent it, as JSON, in place of the lines for reading' } },
  },
  {
    name: 'approve', args: '<run id> <station:level>', summary: 'pass a gate the policy holds for a person',
    flags: { draft: { type: 'string', value: '<hash>', help: 'the draft approved, as status and draft name it, at a drafting station' } },
  },
  {
    name: 'reject', args: '<run id> <station:level>', summary: 'send a draft back',
    flags: {
      draft: { type: 'string', value: '<hash>', help: 'required: the draft rejected' },
      notes: { type: 'string', value: '<text>', help: 'at spec: what to change' },
      reason: { type: 'string', value: '<reason>', help: 'at test-design: not-black-box, does-not-follow-spec, not-runnable, or misses-spec-cases' },
    },
  },
  { name: 'cancel', args: '<run id>', summary: 'stop a run', flags: {} },
  { name: 'events', args: '<run id>', summary: 'stream the run\'s events, one line each', flags: {} },
  { name: 'report', args: '<run id>', summary: 'cost, cache-hit rate, gates, iterations, mismatches, refusals, and the merge, from the Vault', flags: {} },
  {
    name: 'outcomes', args: '', summary: 'safety and throughput rates over every run, each with its sample and bound',
    flags: {
      from: { type: 'string', value: '<time>', help: 'only runs admitted at or after this ISO time' },
      to: { type: 'string', value: '<time>', help: 'only runs admitted before this ISO time' },
    },
  },
  { name: 'findings', args: '', summary: 'every located review, critic, and nightly finding, and whether it is open, addressed, or dismissed', flags: {} },
  {
    name: 'dismiss-finding', args: '<finding id>', summary: 'record that a finding will not be worked, with a cause and no text',
    flags: { cause: { type: 'string', value: '<cause>', help: 'required: not-a-defect, duplicate, insufficient-detail, or not-reproducible' } },
  },
  { name: 'proposals', args: '', summary: 'what the learning loop proposes about grants, with its evidence, and whether each is open or dismissed; nothing applies one', flags: {} },
  {
    name: 'dismiss-proposal', args: '<proposal id>', summary: 'record that a proposal will not be applied, with a cause and no text',
    flags: { cause: { type: 'string', value: '<cause>', help: 'required: grant-still-needed, use-not-recorded, denial-intended, or not-a-cause' } },
  },
  {
    name: 'telemetry', args: '<run id>...', summary: 'a finished run as OTLP/JSON traces and metrics, printed or sent to a collector',
    flags: {
      endpoint: { type: 'string', value: '<otlp url>', help: 'send to <url>/v1/traces and /v1/metrics (or OTEL_EXPORTER_OTLP_ENDPOINT)' },
      header: { type: 'string', multiple: true, value: '<name=value>', help: 'a collector header; repeatable (or OTEL_EXPORTER_OTLP_HEADERS)' },
    },
  },
  {
    name: 'readiness', args: '', summary: 'the autonomy ceiling the host\'s repository supports at a commit, the probe that holds it, and what to fix',
    flags: {
      revision: { type: 'string', value: '<rev>', help: 'the revision scanned; default HEAD of the host\'s FACTORY_REPOSITORY' },
      manifest: { type: 'string', value: '<path>', help: 'also run each security check this verification manifest pins, once, and say which do not finish inside their timeout' },
      json: { type: 'boolean', help: 'print the whole report as JSON, with every probe\'s evidence, in place of the summary' },
    },
  },
];

/** The flags every command takes, read before the command's own. */
export const GLOBAL_FLAGS: Readonly<Record<string, Flag>> = {
  url: { type: 'string', value: '<api url>', help: 'the API\'s address (or FACTORY_API_URL)' },
  token: { type: 'string', value: '<token>', help: 'the API\'s token (or FACTORY_API_TOKEN)' },
  'env-file': { type: 'string', value: '<path>', help: `the host.env ${COMMAND} init wrote: the API's address and token are read from it` },
  help: { type: 'boolean', help: 'print this help' },
};

function flagLines(flags: Readonly<Record<string, Flag>>): string[] {
  const left = Object.entries(flags).map(([name, f]) => `--${name}${f.value === undefined ? '' : ` ${f.value}`}${f.multiple === true ? '...' : ''}`);
  const width = Math.max(0, ...left.map((l) => l.length));
  return Object.values(flags).map((f, i) => `  ${(left[i] ?? '').padEnd(width)}  ${f.help}`);
}

/** One command's help: its usage, then one line per flag, then the global flags. */
export function commandHelp(command: Command): string {
  const own = Object.keys(command.flags).length === 0 ? [] : ['', 'options:', ...flagLines(command.flags)];
  return [`usage: ${COMMAND} ${command.name}${command.args === '' ? '' : ` ${command.args}`}${Object.keys(command.flags).length === 0 ? '' : ' [options]'}`, '', command.summary, ...own, '', 'global options:', ...flagLines(GLOBAL_FLAGS)].join('\n');
}

const width = Math.max(...COMMANDS.map((c) => c.name.length));
const USAGE = [
  `usage: ${COMMAND} <command> [options]`,
  '',
  'commands:',
  ...COMMANDS.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`),
  '',
  `${COMMAND} <command> --help prints one line per flag`,
  'every command but init, host, and skills needs --url <api url> (or FACTORY_API_URL) and --token <token> (or FACTORY_API_TOKEN), or --env-file <host.env>',
].join('\n');

/** The parser's options for one command, from the table. */
function optionsOf(name: string): Record<string, { type: 'string' | 'boolean'; multiple?: boolean }> {
  const command = COMMANDS.find((c) => c.name === name);
  if (command === undefined) throw new UsageError(`unknown command '${name}'`);
  return Object.fromEntries(Object.entries(command.flags).map(([flag, f]) => [flag, f.multiple === true ? { type: f.type, multiple: true } : { type: f.type }]));
}

/** A command's own arguments, parsed strictly against its row of the table. */
function parseOwn(name: string, args: string[]): { values: Record<string, string | boolean | Array<string | boolean> | undefined>; positionals: string[] } {
  return parseArgs({ args, strict: true, allowPositionals: true, options: optionsOf(name) });
}

type Parsed = ReturnType<typeof parseOwn>['values'];
const str = (values: Parsed, flag: string): string | undefined => (typeof values[flag] === 'string' ? values[flag] : undefined);
const strs = (values: Parsed, flag: string): string[] | undefined => {
  const value = values[flag];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined;
};
const bool = (values: Parsed, flag: string): boolean => values[flag] === true;

class UsageError extends Error {}

interface Target {
  readonly url: URL;
  readonly token: string;
}

/** The address and token from the host's environment file: what the host listens on, and the token it checks. */
async function fromEnvFile(file: string): Promise<{ url: string; token: string }> {
  let values: Record<string, string>;
  try {
    values = parseEnv(await readFile(file, 'utf8')) as Record<string, string>;
  } catch {
    throw new UsageError(`--env-file ${file} could not be read`);
  }
  const port = values.FACTORY_LISTEN_PORT;
  const token = values.FACTORY_API_TOKEN;
  if (port === undefined || port === '' || token === undefined || token === '') throw new UsageError(`--env-file ${file} sets no FACTORY_LISTEN_PORT or no FACTORY_API_TOKEN`);
  const host = values.FACTORY_LISTEN_HOST === undefined || values.FACTORY_LISTEN_HOST === '' ? '127.0.0.1' : values.FACTORY_LISTEN_HOST;
  return { url: `http://${host.includes(':') ? `[${host}]` : host}:${port}`, token };
}

/** Flags first, then the file named, then the environment: a file named is not a guessed server. */
async function target(values: { url?: string | undefined; token?: string | undefined; envFile?: string | undefined }, env: CliIo['env']): Promise<Target> {
  const file = values.envFile === undefined ? null : await fromEnvFile(values.envFile);
  const url = values.url ?? file?.url ?? env.FACTORY_API_URL;
  const token = values.token ?? file?.token ?? env.FACTORY_API_TOKEN;
  if (url === undefined || url === '') throw new UsageError('no API URL: pass --url or set FACTORY_API_URL');
  if (token === undefined || token === '') throw new UsageError('no token: pass --token or set FACTORY_API_TOKEN');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new UsageError(`'${url}' is not a URL`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new UsageError(`'${url}' is not an http or https URL`);
  return { url: parsed, token };
}

function endpoint(t: Target, path: string): URL {
  const base = t.url.href.endsWith('/') ? t.url.href : `${t.url.href}/`;
  return new URL(path, base);
}

function runPath(runId: string, action?: string): string {
  const id = encodeURIComponent(runId);
  return action === undefined ? `runs/${id}` : `runs/${id}/${action}`;
}

async function call(io: CliIo, t: Target, method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = { authorization: `Bearer ${t.token}` };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await io.fetch(endpoint(t, path), body === undefined ? { method, headers } : { method, headers, body: JSON.stringify(body) });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    // Not JSON: shown as the server sent it.
  }
  return { status: res.status, body: parsed };
}

function isErrorBody(value: unknown): value is ErrorBody {
  return typeof value === 'object' && value !== null && typeof (value as { error?: unknown }).error === 'string';
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/** Prints a response: the body on stdout when it succeeded, the error on stderr when it did not. */
function report(io: CliIo, res: { status: number; body: unknown }): ExitCode {
  if (res.status >= 200 && res.status < 300) {
    io.out(json(res.body));
    return 0;
  }
  if (isErrorBody(res.body)) {
    io.err(`error ${String(res.status)} ${res.body.error}: ${res.body.message}`);
    if (res.body.refusal !== undefined) io.err(json(res.body.refusal));
  } else {
    io.err(`error ${String(res.status)}: ${typeof res.body === 'string' ? res.body : json(res.body)}`);
  }
  return 1;
}

interface CostRefusal {
  readonly reason: 'cost-unapproved';
  readonly worstCase: {
    readonly usd: number;
    readonly calls: number;
    readonly tasks?: ReadonlyArray<{
      readonly task: string;
      readonly station: string;
      readonly role: string;
      readonly calls: number;
      readonly maxCostUsdPerCall: number;
      readonly usd: number;
      /** The model the task's first call runs on. Absent from a service that predates R42, and null where no driver seats the task. */
      readonly startingModel?: string | null;
    }>;
  };
  /** Absent from a service that predates R2; the line is then not printed. */
  readonly likely?:
    | { readonly kind: 'likely'; readonly usd: number }
    | { readonly kind: 'insufficient-sample'; readonly short: ReadonlyArray<{ readonly station: string; readonly model: string; readonly sample: number }>; readonly needed: number };
}

/** The likely figure, said beside the bound and never as the figure approved. */
function likelyLine(likely: CostRefusal['likely']): string | undefined {
  if (likely === undefined) return undefined;
  if (likely.kind === 'likely') return `past runs put its likely cost at $${String(Number(likely.usd.toFixed(6)))}; the worst case is what is approved`;
  const cells = likely.short.map((c) => `${String(c.sample)} at ${oneLine(c.station)} on ${oneLine(c.model)}`).join(', ');
  return `no typical cost yet: that takes ${String(likely.needed)} finished tasks at each station and model, and past runs on this host have ${cells}`;
}

/** One task of the worst case: where it runs, the model its first call runs on where the host said, and its share. */
function taskLine(task: NonNullable<CostRefusal['worstCase']['tasks']>[number]): string {
  // The task's id and role are the task graph's own words, a file of the workspace: printed as text, on this line (I7).
  const model = typeof task.startingModel === 'string' ? `, starts on ${oneLine(task.startingModel)}` : '';
  return `  ${oneLine(task.task)} (${oneLine(task.station)}/${oneLine(task.role)}${model}): ${String(task.calls)} call(s) × $${String(task.maxCostUsdPerCall)} = $${String(task.usd)}`;
}

function costRefusal(value: unknown): CostRefusal | undefined {
  if (!isErrorBody(value)) return undefined;
  const refusal = value.refusal as Partial<CostRefusal> | undefined;
  return refusal?.reason === 'cost-unapproved' && typeof refusal.worstCase?.usd === 'number' ? (refusal as CostRefusal) : undefined;
}

function level(text: string | undefined): CreateRunBody['requestedLevel'] {
  if (text === '0' || text === '1' || text === '2' || text === '3') return Number(text) as CreateRunBody['requestedLevel'];
  throw new UsageError('--level must be 0, 1, 2, or 3');
}

function required(value: string | undefined, flag: string): string {
  if (value === undefined || value === '') throw new UsageError(`${flag} is required`);
  return value;
}

function cost(text: string | undefined): number | null {
  if (text === undefined) return null;
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value)) throw new UsageError('--approve-cost must be a number of dollars');
  return value;
}

async function create(io: CliIo, t: Target, args: string[]): Promise<ExitCode> {
  const { values, positionals } = parseOwn('create', args);
  if (positionals.length > 0) throw new UsageError(`create takes no positional arguments: ${positionals.join(' ')}`);
  const spec = strs(values, 'spec');
  const tests = strs(values, 'tests');
  // A drafted artifact is drafted on the line instead of named here (R19); naming both is a contradiction.
  if (bool(values, 'draft-spec') && spec !== undefined) throw new UsageError('--draft-spec and --spec name the spec twice');
  if (bool(values, 'draft-tests') && tests !== undefined) throw new UsageError('--draft-tests and --tests name the acceptance tests twice');
  if (bool(values, 'draft-plan') && str(values, 'graph') !== undefined) throw new UsageError('--draft-plan and --graph name the task graph twice');
  const security = str(values, 'security-part');
  const runRequirements = str(values, 'run-requirements');
  const questions = str(values, 'questions');
  const parts = {
    ...(security === undefined ? {} : { security }),
    ...(runRequirements === undefined ? {} : { runRequirements }),
    ...(questions === undefined ? {} : { questions }),
  };
  const acceptanceManifest = str(values, 'acceptance-manifest');
  const intent = str(values, 'intent');
  const body: CreateRunBody = {
    workspace: required(str(values, 'workspace'), '--workspace'),
    baseCommit: required(str(values, 'base-commit'), '--base-commit'),
    requestedLevel: level(str(values, 'level')),
    artifacts: {
      spec: bool(values, 'draft-spec') ? 'draft' : (spec ?? []),
      acceptanceTests: bool(values, 'draft-tests') ? 'draft' : (tests ?? []),
      verificationManifest: required(str(values, 'manifest'), '--manifest'),
      // A drafted graph is drafted at `plan`, within the policy's planning grant (R5a).
      taskGraph: bool(values, 'draft-plan') ? 'draft' : required(str(values, 'graph'), '--graph'),
      ...(acceptanceManifest === undefined ? {} : { acceptanceManifest }),
      // Optional on the wire: a spec created without its security part is refused at the spec exit, naming the part (R17).
      ...(Object.keys(parts).length === 0 ? {} : { specParts: parts }),
    },
    approvedCostUsd: cost(str(values, 'approve-cost')),
    ...(intent === undefined ? {} : { intent }),
  };
  const res = await call(io, t, 'POST', 'runs', body);
  // For a reader that is a program, a skill among them (R133): the host's own answer, whatever it was, and the exit code says which.
  if (bool(values, 'json')) {
    io.out(json(res.body));
    return res.status >= 200 && res.status < 300 ? 0 : 1;
  }
  const unapproved = costRefusal(res.body);
  if (unapproved !== undefined) {
    const { usd, calls } = unapproved.worstCase;
    io.err(`the worst-case cost of this run is $${String(usd)}, over at most ${String(calls)} driver calls`);
    const likely = likelyLine(unapproved.likely);
    if (likely !== undefined) io.err(likely);
    for (const task of unapproved.worstCase.tasks ?? []) {
      io.err(taskLine(task));
    }
    io.err('this is a ceiling the runtime enforces, not an estimate: to lower it, lower a role\'s budget.maxCostUsd in the policy');
    io.err(body.approvedCostUsd === null
      ? `nothing was started; to approve it, run the same command with --approve-cost ${String(usd)}`
      : `nothing was started; --approve-cost ${String(body.approvedCostUsd)} is not that figure`);
    return 1;
  }
  return report(io, res);
}

function one(positionals: string[], names: readonly string[]): string[] {
  if (positionals.length !== names.length) throw new UsageError(`expected ${names.join(' ')}`);
  return positionals;
}

/**
 * Reads a server-sent stream, calling `onEvent` with each event's name and
 * data; a block that is only a comment, a keep-alive, is skipped. A response
 * that is not a stream is reported as any other and its exit code returned.
 */
async function stream(io: CliIo, t: Target, path: string, onEvent: (name: string, data: string) => void, post?: unknown): Promise<ExitCode | null> {
  const headers = { authorization: `Bearer ${t.token}`, accept: 'text/event-stream' };
  const res = await io.fetch(endpoint(t, path), post === undefined ? { headers } : { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(post) });
  if (res.status !== 200 || res.body === null) return report(io, { status: res.status, body: await res.text().then((text) => { try { return JSON.parse(text) as unknown; } catch { return text; } }) });
  const decoder = new TextDecoder();
  let buffered = '';
  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (value !== undefined) buffered += decoder.decode(value, { stream: true });
    for (let end = buffered.indexOf('\n\n'); end !== -1; end = buffered.indexOf('\n\n')) {
      const block = buffered.slice(0, end);
      buffered = buffered.slice(end + 2);
      let name: string | null = null;
      const data: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event: ')) name = line.slice('event: '.length);
        else if (line.startsWith('data: ')) data.push(line.slice('data: '.length));
      }
      if (name !== null || data.length > 0) onEvent(name ?? 'message', data.join('\n'));
    }
    if (done) return null;
  }
}

/** Prints one line per event: its name, then its JSON data. */
async function events(io: CliIo, t: Target, runId: string): Promise<ExitCode> {
  return (await stream(io, t, runPath(runId, 'events'), (name, data) => { io.out(`${name} ${data}`); })) ?? 0;
}

/** One security check of the pre-check, as the stream carries it: only the fields the CLI words a line from. */
interface PrecheckLine {
  readonly checkId?: unknown;
  readonly at?: unknown;
  readonly outcome?: unknown;
  readonly timeoutMs?: unknown;
  readonly durationMs?: unknown;
  readonly detail?: unknown;
  readonly findings?: unknown;
}

/** A security check that did not finish with a readable report, in one line; null for one that did. */
function precheckProblem(check: PrecheckLine): string | null {
  if (check.outcome === 'finished') return null;
  // The reason can quote the scanner's own output over the repository: printed as text, on this line (I7).
  const id = typeof check.checkId === 'string' ? oneLine(check.checkId) : 'a security check';
  const budget = typeof check.timeoutMs === 'number' ? `${String(check.timeoutMs)}ms` : 'its timeout';
  const detail = typeof check.detail === 'string' ? oneLine(check.detail) : 'no reason was given';
  if (check.outcome === 'unreadable') return `security check ${id} wrote no report the runtime could read: ${detail}`;
  // Only a scan that ran is said against its timeout, and the timeout is named, not blamed: the reason given is the host's own.
  return check.at === 'provision'
    ? `security check ${id} could not be run: ${detail}`
    : `security check ${id} produced no result (its timeout is ${budget}): ${detail}`;
}

const PRECHECK_OUTCOMES: readonly unknown[] = ['finished', 'unreadable', 'no-result'];

/**
 * The checks of a `security` event, or null for one that cannot be read as
 * each security check's outcome: anything but a pre-check that ran, with at
 * least one check, each an object with an outcome the host reports. A
 * manifest with no security check is refused by the host, so a pre-check
 * with none is not one (I5).
 */
function precheckLines(security: unknown): readonly PrecheckLine[] | null {
  if (typeof security !== 'object' || security === null) return null;
  const { ok, checks } = security as { ok?: unknown; checks?: unknown };
  if (ok !== true || !Array.isArray(checks) || checks.length === 0) return null;
  const lines = checks as readonly unknown[];
  return lines.every((line) => typeof line === 'object' && line !== null && PRECHECK_OUTCOMES.includes((line as PrecheckLine).outcome)) ? (lines as readonly PrecheckLine[]) : null;
}

/**
 * Text from the repository being scanned, made safe to print: a probe's
 * detail holds the output of the repository's own tools, and a terminal obeys
 * what it is sent. Escape sequences go whole, then every other control
 * character but the line break. The Unicode line and paragraph separators
 * become line breaks, so a line they start is indented as any other, and
 * format characters go: a direction override reorders what the terminal
 * shows without changing what was sent (I7).
 */
export function printable(text: string): string {
  return text
    .replace(OSC_SEQUENCE, '')
    .replace(CSI_SEQUENCE, '')
    .replace(OTHER_ESCAPE, '')
    .replace(/\r\n?|[\u2028\u2029]/gu, '\n')
    .replace(/\t/gu, ' ')
    .replace(/[^\P{Cc}\n]|\p{Cf}/gu, '');
}

/** The same, for text printed inside a line of the CLI's own: a line break in it is a space, so it starts no line. */
export function oneLine(text: string): string {
  return printable(text).replace(/\n+/gu, ' ');
}

// Built from the character, not written into a pattern, so no pattern here holds a control character.
const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
/** An operating-system command: ESC ] to its terminator, or to the end of the text where it has none. */
const OSC_SEQUENCE = new RegExp(`${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)?`, 'gu');
/** A control sequence: ESC [, parameters, intermediates, one final byte. */
const CSI_SEQUENCE = new RegExp(`${ESC}\\[[0-?]*[ -/]*[@-~]`, 'gu');
/** Any other escape, with the one byte it introduces. */
const OTHER_ESCAPE = new RegExp(`${ESC}[@-_]?`, 'gu');

/** One gap of a summary, as the stream carries it: only the fields the CLI words a line from. */
interface GapLine {
  readonly probe: string;
  readonly outcome: string;
  readonly detail: string;
  readonly holdsBelow?: number;
}

interface SummaryLines {
  readonly commit: string;
  readonly level: number;
  readonly heldBy: string | null;
  readonly gaps: readonly GapLine[];
  readonly advisory: readonly GapLine[];
}

function gapLines(value: unknown, ceilingBearing: boolean): readonly GapLine[] | null {
  if (!Array.isArray(value)) return null;
  const gaps: GapLine[] = [];
  for (const entry of value as readonly unknown[]) {
    if (typeof entry !== 'object' || entry === null) return null;
    const { probe, outcome, detail, holdsBelow } = entry as { probe?: unknown; outcome?: unknown; detail?: unknown; holdsBelow?: unknown };
    if (typeof probe !== 'string' || typeof outcome !== 'string' || typeof detail !== 'string') return null;
    if (ceilingBearing && holdsBelow !== 1 && holdsBelow !== 2) return null;
    gaps.push(ceilingBearing ? { probe, outcome, detail, holdsBelow: holdsBelow as number } : { probe, outcome, detail });
  }
  return gaps;
}

/**
 * A `summary` event, or null for one that cannot be read as a ceiling and
 * its gaps. One that cannot is not worded: the report is printed in full
 * instead, so nothing is said that the host did not derive (I5).
 */
function summaryLines(value: unknown): SummaryLines | null {
  if (typeof value !== 'object' || value === null) return null;
  const { commit, level, heldBy, gaps, advisory } = value as { commit?: unknown; level?: unknown; heldBy?: unknown; gaps?: unknown; advisory?: unknown };
  if (typeof commit !== 'string' || (level !== 0 && level !== 1 && level !== 2) || typeof heldBy !== 'object' || heldBy === null) return null;
  const held = heldBy as { kind?: unknown; probe?: unknown };
  if (held.kind !== 'scan-limit' && !(held.kind === 'probe' && typeof held.probe === 'string')) return null;
  const bearing = gapLines(gaps, true);
  const other = gapLines(advisory, false);
  if (bearing === null || other === null) return null;
  // L2 is held by the scan's own limit and nothing below it is; a summary that says otherwise contradicts itself.
  if ((level === 2) !== (held.kind === 'scan-limit')) return null;
  // A ceiling below L2 is held by a gap at the next level, and that gap is the probe named; none sits at or below the ceiling.
  if (held.kind === 'probe' && !bearing.some((g) => g.probe === held.probe && g.holdsBelow === level + 1)) return null;
  if (bearing.some((g) => (g.holdsBelow ?? 0) <= level)) return null;
  return { commit, level, heldBy: held.kind === 'probe' ? (held.probe as string) : null, gaps: bearing, advisory: other };
}

/**
 * Whether a summary is of this report: the same commit, ceiling, and holder,
 * every gap it lists a result the report holds as not supported, with that
 * outcome and detail, and every such result listed, on the side the report
 * puts it. A summary that is not is not worded (I5): the first line would
 * state a ceiling, or the list a gap, that the report beside it does not
 * hold. Nothing is derived here: which level a gap holds the repository
 * below stays the host's (I9).
 */
function summaryIsOf(summary: SummaryLines, report: Record<string, unknown>): boolean {
  if (summary.commit !== report.commit) return false;
  const ceiling = report.ceiling;
  if (typeof ceiling !== 'object' || ceiling === null) return false;
  const { level, heldBy } = ceiling as { level?: unknown; heldBy?: unknown };
  if (level !== summary.level || typeof heldBy !== 'object' || heldBy === null) return false;
  const held = heldBy as { kind?: unknown; probe?: unknown };
  if (summary.heldBy === null ? held.kind !== 'scan-limit' : !(held.kind === 'probe' && held.probe === summary.heldBy)) return false;
  const probes = report.probes;
  if (!Array.isArray(probes)) return false;
  const results: Array<{ probe: string; outcome: string; detail: string; ceilingBearing: boolean }> = [];
  for (const entry of probes as readonly unknown[]) {
    if (typeof entry !== 'object' || entry === null) return false;
    const { probe, outcome, detail, ceilingBearing } = entry as { probe?: unknown; outcome?: unknown; detail?: unknown; ceilingBearing?: unknown };
    if (typeof probe !== 'string' || typeof outcome !== 'string' || typeof detail !== 'string' || typeof ceilingBearing !== 'boolean') return false;
    results.push({ probe, outcome, detail, ceilingBearing });
  }
  const listed = (gaps: readonly GapLine[], bearing: boolean): boolean => gaps.every((g) => g.outcome === 'missing'
    ? !results.some((r) => r.probe === g.probe)
    : g.outcome !== 'supported' && results.some((r) => r.probe === g.probe && r.outcome === g.outcome && r.detail === g.detail && r.ceilingBearing === bearing));
  if (!listed(summary.gaps, true) || !listed(summary.advisory, false)) return false;
  return results.every((r) => r.outcome === 'supported' || (r.ceilingBearing ? summary.gaps : summary.advisory).some((g) => g.probe === r.probe));
}

function gapText(gap: GapLine): string[] {
  const [first = '', ...rest] = printable(gap.detail).split('\n').filter((line) => line.trim() !== '');
  return [`  ${oneLine(gap.probe)} (${oneLine(gap.outcome)}): ${first}`, ...rest.map((line) => `    ${line}`)];
}

/** The summary in words: the ceiling, what holds it, what to fix for each level above it, and what admission does with it. */
export function summaryText(summary: SummaryLines, security: readonly PrecheckLine[] | null): string[] {
  const lines: string[] = [];
  const held = summary.heldBy === null ? 'every probe the ceiling reads is supported, and no scan grants L3' : `held by ${oneLine(summary.heldBy)}`;
  lines.push(`readiness of ${oneLine(summary.commit)}: ceiling L${String(summary.level)}, ${held}`);
  lines.push(`a run on this commit that asks for a level above L${String(summary.level)} is refused at admission; the policy may cap it lower`);
  for (const target of [1, 2]) {
    const gaps = summary.gaps.filter((g) => g.holdsBelow === target);
    if (target <= summary.level || gaps.length === 0) continue;
    lines.push('', target === summary.level + 1 ? `to reach L${String(target)}, fix:` : `to reach L${String(target)}, fix those and:`);
    for (const gap of gaps) lines.push(...gapText(gap));
  }
  if (summary.advisory.length > 0) {
    lines.push('', 'not supported, and not read by the ceiling:');
    for (const gap of summary.advisory) lines.push(...gapText(gap));
  }
  if (security !== null) {
    lines.push('', 'security checks, each run once over the commit:');
    for (const check of security) {
      const id = typeof check.checkId === 'string' ? oneLine(check.checkId) : 'a security check';
      const took = typeof check.durationMs === 'number' ? ` in ${String(Math.round(check.durationMs))}ms` : '';
      const found = typeof check.findings === 'number' ? `, ${String(check.findings)} finding(s) already in the commit` : '';
      lines.push(check.outcome === 'finished' ? `  ${id}: finished${took}${found}` : `  ${id}: did not finish with a readable report`);
    }
  }
  lines.push('', 'every probe with its evidence: the same command with --json');
  return lines;
}

/**
 * The readiness report for one revision of the host's repository: the commit
 * is said on stderr as the scan starts, and the report printed on stdout when
 * it ends. A scan that failed, or a stream that ended without a report, exits 1.
 *
 * What is printed is the host's summary of the report, in words: the ceiling,
 * the probe that holds it, and what to fix (R42, #142). `--json` prints the
 * report itself. A host that sent no summary the CLI can read is said to have
 * sent none, and the report is printed in full.
 *
 * With `--manifest`, the host first runs each security check the manifest
 * pins once over the commit (R64). What each did is printed with the report,
 * under `securityChecks`; one that did not finish inside its timeout, or
 * wrote no readable report, is also said on stderr, and the command exits 1.
 * A manifest the host refuses is said with every problem, and exits 1.
 * Without the flag, stderr says the security checks were not run, so their
 * absence is never read as a pass.
 */
async function readiness(io: CliIo, t: Target, revision: string | undefined, manifest: string | undefined, asJson: boolean): Promise<ExitCode> {
  // Set from inside the stream callback, so an object: a let narrowed at its declaration would read as never changed.
  const seen: { report: boolean; failed: boolean; refused: boolean; security: unknown; unfinished: number; unread: boolean; summary: unknown } = { report: false, failed: false, refused: false, security: null, unfinished: 0, unread: false, summary: undefined };
  const path = manifest !== undefined || revision === undefined ? 'readiness' : `readiness?${new URLSearchParams({ revision }).toString()}`;
  const body = manifest === undefined ? undefined : revision === undefined ? { manifest } : { manifest, revision };
  const refused = await stream(io, t, path, (name, data) => {
    if (name === 'started') {
      const { commit } = JSON.parse(data) as { commit?: unknown };
      io.err(`scanning ${typeof commit === 'string' ? commit : 'the commit'}; this runs the repository's install and checks in sandboxes, and takes minutes`);
    } else if (name === 'security') {
      seen.security = JSON.parse(data) as unknown;
      const checks = precheckLines(seen.security);
      if (checks === null) {
        seen.unread = true;
        io.err("the host's answer could not be read as each security check's outcome, so no check is known to have finished");
      }
      for (const check of checks ?? []) {
        const problem = precheckProblem(check);
        if (problem === null) continue;
        seen.unfinished += 1;
        io.err(problem);
      }
    } else if (name === 'refused') {
      seen.refused = true;
      const { problems } = JSON.parse(data) as { problems?: unknown };
      io.err('the manifest was refused, and nothing was scanned:');
      for (const problem of Array.isArray(problems) ? (problems as Array<{ path?: unknown; message?: unknown }>) : []) {
        io.err(`  ${typeof problem.path === 'string' ? problem.path : '?'}: ${typeof problem.message === 'string' ? problem.message : JSON.stringify(problem)}`);
      }
    } else if (name === 'summary') {
      // A summary that is not JSON is one that cannot be read: the report that follows is printed in full.
      try {
        seen.summary = JSON.parse(data) as unknown;
      } catch {
        seen.summary = undefined;
      }
    } else if (name === 'report') {
      const scanned = JSON.parse(data) as unknown;
      const fields = typeof scanned === 'object' && scanned !== null && !Array.isArray(scanned) ? (scanned as Record<string, unknown>) : { report: scanned };
      const summary = asJson ? null : summaryLines(seen.summary);
      // The summary is of the report it precedes, or it is not printed as that report's.
      const mine = summary !== null && summaryIsOf(summary, fields) ? summary : null;
      if (mine !== null) {
        io.out(summaryText(mine, manifest === undefined ? null : precheckLines(seen.security)).join('\n'));
      } else {
        if (!asJson) io.err('the host sent no summary that could be read and that matches this report, so the report is printed in full');
        io.out(json(manifest === undefined ? scanned : { ...fields, securityChecks: seen.security }));
      }
      seen.report = true;
    } else if (name === 'failed') {
      seen.failed = true;
      const { message } = JSON.parse(data) as { message?: unknown };
      io.err(`the scan failed: ${typeof message === 'string' ? message : data}`);
    }
  }, body);
  if (refused !== null) return refused;
  if (seen.refused) return 1;
  if (manifest === undefined && seen.report) io.err('the security checks were not run: name the manifest with --manifest <path> to run each once before the first run');
  // A manifest was named and the stream carried no pre-check: not a pass (I5).
  if (manifest !== undefined && seen.report && seen.unread) return 1;
  if (manifest !== undefined && seen.report && seen.security === null) {
    io.err('the host answered without running the security checks; it may not serve them');
    return 1;
  }
  if (seen.report) return seen.unfinished > 0 ? 1 : 0;
  if (!seen.failed) io.err('the scan ended without a report');
  return 1;
}

/** Outcomes over every run the Vault holds, optionally those admitted in a window; the service refuses a time it cannot read. */
async function outcomes(io: CliIo, t: Target, args: string[]): Promise<ExitCode> {
  const { values, positionals } = parseOwn('outcomes', args);
  if (positionals.length > 0) throw new UsageError(`outcomes takes no positional arguments: ${positionals.join(' ')}`);
  const query = new URLSearchParams();
  const from = str(values, 'from');
  const to = str(values, 'to');
  if (from !== undefined) query.set('from', from);
  if (to !== undefined) query.set('to', to);
  const search = query.toString();
  return report(io, await call(io, t, 'GET', search === '' ? 'outcomes' : `outcomes?${search}`));
}

/** `name=value` pairs, from `--header` or from the comma-separated `OTEL_EXPORTER_OTLP_HEADERS`, whose values are percent-encoded. */
function otlpHeaders(flags: readonly string[], env: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  const pairs = [...(env === undefined || env === '' ? [] : env.split(',').map((p) => ({ pair: p.trim(), encoded: true }))), ...flags.map((pair) => ({ pair, encoded: false }))];
  for (const { pair, encoded } of pairs) {
    const at = pair.indexOf('=');
    const name = at < 1 ? '' : pair.slice(0, at).trim();
    if (name === '') throw new UsageError('a collector header is name=value; the name is not given');
    let value = pair.slice(at + 1).trim();
    if (encoded) {
      try {
        value = decodeURIComponent(value);
      } catch {
        throw new UsageError(`the collector header ${name} in OTEL_EXPORTER_OTLP_HEADERS is not percent-encoded`);
      }
    }
    headers[name.toLowerCase()] = value;
  }
  return headers;
}

/**
 * Each named run's telemetry, read from the service. With no collector it is
 * printed; with one, this client sends it there. The service never makes the
 * request, so a token holder cannot point the runtime at a host (D-R12-02).
 * A header's value is never printed: it may be the collector's credential.
 */
async function telemetry(io: CliIo, t: Target, args: string[]): Promise<ExitCode> {
  const { values, positionals } = parseOwn('telemetry', args);
  if (positionals.length === 0) throw new UsageError('telemetry needs at least one <run id>');
  const raw = str(values, 'endpoint') ?? io.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  let collector: URL | null = null;
  if (raw !== undefined && raw !== '') {
    // Each refusal is a fixed message: the value may carry a credential, and nothing here prints it (codex-2).
    try {
      collector = new URL(raw);
    } catch {
      throw new UsageError('the collector endpoint is not a URL');
    }
    if (collector.protocol !== 'http:' && collector.protocol !== 'https:') throw new UsageError('the collector endpoint is not an http or https URL');
    if (collector.username !== '' || collector.password !== '') throw new UsageError('the collector endpoint carries user information; pass a credential with --header');
  }
  const headers = collector === null ? {} : otlpHeaders(strs(values, 'header') ?? [], io.env.OTEL_EXPORTER_OTLP_HEADERS);
  let code: ExitCode = 0;
  for (const runId of positionals) {
    const res = await call(io, t, 'GET', runPath(runId, 'telemetry'));
    if (res.status < 200 || res.status >= 300) {
      report(io, res);
      code = 1;
      continue;
    }
    const exported = res.body as TelemetryExport;
    if (collector === null) {
      io.out(JSON.stringify({ runId, ...exported }));
      continue;
    }
    for (const [signal, body] of [['traces', exported.traces], ['metrics', exported.metrics]] as const) {
      const base = collector.href.endsWith('/') ? collector.href : `${collector.href}/`;
      let sent: Response;
      try {
        sent = await io.fetch(new URL(`v1/${signal}`, base), { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      } catch {
        // The error's own text is not printed: it may quote the request, headers included (codex-2).
        io.err(`${runId} ${signal}: the collector could not be reached`);
        code = 1;
        continue;
      }
      if (sent.ok) {
        io.out(`${runId} ${signal}: sent (${String(sent.status)})`);
      } else {
        io.err(`${runId} ${signal}: the collector answered ${String(sent.status)}`);
        code = 1;
      }
    }
  }
  return code;
}

/**
 * Says, on stderr, each installed skill this package wrote at another
 * version, with the command that refreshes them. The command goes on: an old
 * skill is the person's to refresh, and nothing here depends on it (R133).
 */
function sayStaleSkills(io: CliIo): void {
  if (io.home === undefined) return;
  let stale: ReturnType<typeof staleSkills>;
  try {
    stale = staleSkills(io.home);
  } catch {
    return;
  }
  if (stale.length === 0) return;
  io.err(`the assistant skills installed for ${COMMAND} are another version's; refresh them with: ${COMMAND} skills install`);
  for (const skill of stale) io.err(`  ${skill.dir} (${oneLine(skill.version)})`);
}

/** `skills install`: the shipped skills into the person's home directory, and the directory of each one written. */
async function skills(io: CliIo, args: string[]): Promise<ExitCode> {
  const [verb = ''] = one(parseOwn('skills', args).positionals, ['install']);
  if (verb !== 'install') throw new UsageError(`skills takes one argument, install, not '${verb}'`);
  if (io.home === undefined) throw new UsageError('no home directory is known to write the skills to');
  let outcome: Awaited<ReturnType<typeof installSkills>>;
  try {
    outcome = await installSkills(io.home);
  } catch (error) {
    io.err(`the skills could not be installed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  if (!outcome.ok) {
    io.err('nothing was installed:');
    for (const reason of outcome.refused) io.err(`  ${reason}`);
    io.err('move each aside, or remove it, and run the command again');
    return 1;
  }
  for (const dir of outcome.written) io.out(`wrote ${dir}`);
  if (outcome.written.length === 0) io.out(`the skills in ${io.home} are this version's already; nothing was written`);
  return 0;
}

/**
 * `init` and `host`: the install's own host program, started with the
 * arguments given, its exit code returned (R133). `init --skills` installs
 * the skills once setup has succeeded, and not otherwise.
 */
async function startsHost(io: CliIo, command: 'init' | 'host', args: string[], envFile: string | undefined): Promise<number> {
  const { values, positionals } = parseOwn(command, args);
  if (positionals.length > 0) throw new UsageError(`${command} takes no positional arguments: ${positionals.join(' ')}`);
  if (io.host === undefined) throw new UsageError(`${command} starts a program, and this command was not run as one`);
  if (command === 'host') return io.host(envFile === undefined ? [] : ['--env-file', envFile]);
  const passed: string[] = ['init'];
  for (const flag of ['base-branch', 'repository', 'config-dir']) {
    const value = str(values, flag);
    if (value !== undefined) passed.push(`--${flag}`, value);
  }
  const code = await io.host(passed);
  if (code !== 0 || !bool(values, 'skills')) return code;
  return skills(io, ['install']);
}

export async function runCli(argv: readonly string[], io: CliIo): Promise<number> {
  let envFile: string | undefined;
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      strict: false,
      allowPositionals: true,
      options: { url: { type: 'string' }, token: { type: 'string' }, 'env-file': { type: 'string' }, help: { type: 'boolean' } },
    });
    const [command] = positionals;
    if (command === undefined) {
      io.out(USAGE);
      return values.help === true ? 0 : 2;
    }
    const row = COMMANDS.find((c) => c.name === command);
    if (row === undefined) throw new UsageError(`unknown command '${command}'`);
    // Help needs no server: it is printed from the table before a URL or token is asked for.
    if (values.help === true) {
      io.out(commandHelp(row));
      return 0;
    }
    // What remains once the global options are taken out: the command's own arguments.
    const own = stripGlobals(argv).slice(1);
    envFile = typeof values['env-file'] === 'string' ? values['env-file'] : undefined;
    if (command !== 'skills') sayStaleSkills(io);
    if (command === 'skills') return await skills(io, own);
    if (command === 'init' || command === 'host') return await startsHost(io, command, own, envFile);
    if (LOCAL_COMMANDS.has(command)) throw new UsageError(`'${command}' needs no server and has no handler`);
    const t = await target({
      url: typeof values.url === 'string' ? values.url : undefined,
      token: typeof values.token === 'string' ? values.token : undefined,
      envFile,
    }, io.env);
    switch (command) {
      case 'create':
        return await create(io, t, own);
      case 'status': {
        const [runId = ''] = one(parseOwn(command, own).positionals, ['<run id>']);
        return report(io, await call(io, t, 'GET', runPath(runId)));
      }
      case 'waiting': {
        const { positionals: named } = parseOwn(command, own);
        if (named.length > 0) throw new UsageError(`waiting takes no positional arguments: ${named.join(' ')}`);
        return report(io, await call(io, t, 'GET', `runs?${new URLSearchParams({ standing: 'awaiting-approval' }).toString()}`));
      }
      case 'draft': {
        // One request; the draft comes from the API, never from the store (I9, R55).
        const { values: flags, positionals: named } = parseOwn(command, own);
        const [runId = '', station = ''] = one(named, ['<run id>', '<station>']);
        const res = await call(io, t, 'GET', `${runPath(runId, 'draft')}?${new URLSearchParams({ station }).toString()}`);
        if (res.status < 200 || res.status >= 300) return report(io, res);
        if (!isDraftView(res.body)) {
          io.err('the API answered something that is not a draft');
          return 1;
        }
        // As JSON, the draft is the host's answer unchanged; the hash a decision names is in it (R133).
        if (bool(flags, 'json')) {
          io.out(json(res.body));
          return 0;
        }
        for (const line of draftLines(res.body, COMMAND)) io.out(line);
        return 0;
      }
      case 'approve': {
        const { values: flags, positionals: named } = parseOwn(command, own);
        const [runId = '', key = ''] = one(named, ['<run id>', '<station:level>']);
        const draft = str(flags, 'draft');
        const body: ApproveBody = { key: key as ApproveBody['key'], ...(draft === undefined ? {} : { draft }) };
        return report(io, await call(io, t, 'POST', runPath(runId, 'approve'), body));
      }
      case 'reject': {
        const { values: flags, positionals: named } = parseOwn(command, own);
        const [runId = '', key = ''] = one(named, ['<run id>', '<station:level>']);
        const notes = str(flags, 'notes');
        const reason = str(flags, 'reason');
        const body: RejectBody = {
          key: key as RejectBody['key'],
          draft: required(str(flags, 'draft'), '--draft'),
          ...(notes === undefined ? {} : { notes }),
          ...(reason === undefined ? {} : { reason: reason as NonNullable<RejectBody['reason']> }),
        };
        return report(io, await call(io, t, 'POST', runPath(runId, 'reject'), body));
      }
      case 'cancel': {
        const [runId = ''] = one(parseOwn(command, own).positionals, ['<run id>']);
        return report(io, await call(io, t, 'POST', runPath(runId, 'cancel')));
      }
      case 'events': {
        const [runId = ''] = one(parseOwn(command, own).positionals, ['<run id>']);
        return await events(io, t, runId);
      }
      case 'report': {
        const [runId = ''] = one(parseOwn(command, own).positionals, ['<run id>']);
        return report(io, await call(io, t, 'GET', runPath(runId, 'report')));
      }
      case 'outcomes':
        return await outcomes(io, t, own);
      case 'findings': {
        const { positionals: named } = parseOwn(command, own);
        if (named.length > 0) throw new UsageError(`findings takes no positional arguments: ${named.join(' ')}`);
        return report(io, await call(io, t, 'GET', 'findings'));
      }
      case 'dismiss-finding': {
        const { values: flags, positionals: named } = parseOwn(command, own);
        const [id = ''] = one(named, ['<finding id>']);
        const body: DismissBody = { cause: required(str(flags, 'cause'), '--cause') as DismissBody['cause'] };
        return report(io, await call(io, t, 'POST', `findings/${encodeURIComponent(id)}/dismiss`, body));
      }
      case 'proposals': {
        const { positionals: named } = parseOwn(command, own);
        if (named.length > 0) throw new UsageError(`proposals takes no positional arguments: ${named.join(' ')}`);
        return report(io, await call(io, t, 'GET', 'proposals'));
      }
      case 'dismiss-proposal': {
        const { values: flags, positionals: named } = parseOwn(command, own);
        const [id = ''] = one(named, ['<proposal id>']);
        return report(io, await call(io, t, 'POST', `proposals/${encodeURIComponent(id)}/dismiss`, { cause: required(str(flags, 'cause'), '--cause') }));
      }
      case 'telemetry':
        return await telemetry(io, t, own);
      case 'readiness': {
        const { values: flags, positionals: named } = parseOwn(command, own);
        if (named.length > 0) throw new UsageError(`readiness takes no positional arguments: ${named.join(' ')}`);
        return await readiness(io, t, str(flags, 'revision'), str(flags, 'manifest'), bool(flags, 'json'));
      }
      default:
        throw new UsageError(`'${command}' is in the command table but has no handler`);
    }
  } catch (error) {
    if (error instanceof UsageError || (error instanceof TypeError && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS'))) {
      io.err(error.message);
      io.err(USAGE);
      return 2;
    }
    io.err(`could not reach the API: ${error instanceof Error ? error.message : 'unknown error'}`);
    // The host is the person's to start: the command that starts it is said, and nothing else is sent (R133).
    if (envFile !== undefined) io.err(`the host does not answer; start it in another terminal with: ${COMMAND} host --env-file ${envFile}`);
    return 2;
  }
}

/** The argument vector without `--url`, `--token`, and their values, in either `--flag value` or `--flag=value` form. */
function stripGlobals(argv: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--url' || arg === '--token' || arg === '--env-file') {
      i += 1;
      continue;
    }
    if (arg.startsWith('--url=') || arg.startsWith('--token=') || arg.startsWith('--env-file=')) continue;
    out.push(arg);
  }
  return out;
}
