import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The new reviewer is reached through the vendor's command-line tool, signed
 * in to the maintainer's subscription, so a run bills nothing (R99, second
 * decision, 2026-12-29). The tool is an agent harness. What keeps the model to
 * the payload: no built-in tool, no tool server, no skill, no settings file, a
 * system prompt of one line, an empty work folder, and a run in which any
 * step is neither the message nor the reply is not counted.
 *
 * Measured on 2026-12-30 against version 2.1.358 with a one-line message that
 * was no bundle (`docs/decisions/R99.md`, D-R99-01).
 */

/** All the model is told besides the payload and the tool's own framing. Its hash is in the manifest. */
export const SYSTEM_PROMPT = 'You answer from the text of the message alone. You have no tools.';

/**
 * The only variables the tool is started with, written out by name. None
 * carries a key or chooses a provider: a key found in the environment would
 * be taken ahead of the subscription, and that run would be billed. `USERPROFILE`
 * and `HOME` stay because the subscription's sign-in is kept under them;
 * `--setting-sources ""` is what keeps the operator's settings and
 * instruction files out.
 */
export const ENV_NAMES: readonly string[] = [
  'PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP',
];

export function claudeEnv(parent: Readonly<Record<string, string | undefined>>): Readonly<Record<string, string>> {
  const env: Record<string, string> = {};
  for (const name of ENV_NAMES) {
    const value = parent[name];
    if (value !== undefined && value !== '') env[name] = value;
  }
  return env;
}

/** Argv for one turn. The payload is read from stdin: it does not fit on a Windows command line. No fallback model is named. */
export function claudeArgv(model: string): readonly string[] {
  return [
    '--print',
    '--model', model,
    '--tools', '',
    '--strict-mcp-config',
    '--setting-sources', '',
    '--disable-slash-commands',
    '--no-session-persistence',
    '--system-prompt', SYSTEM_PROMPT,
    '--output-format', 'stream-json',
    '--verbose',
  ];
}

/** Where the tool is. `CLAUDE_BIN` overrides the place the vendor's installer uses; an override that names no file is refused. */
export function resolveClaude(
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform,
  homeDir: string,
  exists: (path: string) => boolean = existsSync,
): string {
  const override = env.CLAUDE_BIN;
  if (override !== undefined && override !== '') {
    if (!exists(override)) throw new Error(`CLAUDE_BIN is set to "${override}", but no file exists there`);
    return override;
  }
  const candidate = join(homeDir, '.local', 'bin', platform === 'win32' ? 'claude.exe' : 'claude');
  if (!exists(candidate)) throw new Error(`the vendor's command-line tool is not at ${candidate}; set CLAUDE_BIN`);
  return candidate;
}

export interface ClaudeRun {
  /** The reply. Null when the tool printed no result, or an empty one. */
  readonly reply: string | null;
  /** The model the reply's own message names. Null when absent, never guessed. */
  readonly model: string | null;
  /** The result's numeric token counts. Null when there was no result. */
  readonly usage: Readonly<Record<string, number>> | null;
  /** Input, cache creation and cache reads together: what the service counted as read. Null when any is missing. */
  readonly inputTokens: number | null;
  /** The key source the `init` event names: `none` is the subscription. */
  readonly apiKeySource: string | null;
  /** What `init` says was loaded. Each list must be empty. */
  readonly loaded: { readonly tools: readonly string[]; readonly mcpServers: readonly string[]; readonly slashCommands: readonly string[]; readonly skills: readonly string[] };
  /** The allowance's use after the run, as the tool reports it. */
  readonly allowance: Readonly<Record<string, unknown>> | null;
  readonly toolSteps: number;
  /** Why the stream cannot be taken as the whole record of the run. A run with any is not counted. */
  readonly faults: readonly string[];
  /** The stream with the reply's text taken out: what is committed as the session record. */
  readonly session: string;
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> {
  // JSON boundary: narrowed to a non-null, non-array object; anything else is
  // an empty record, so every lookup below reads as absent.
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function names(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (typeof item === 'string') return item;
    const name = asRecord(item).name;
    return typeof name === 'string' ? name : JSON.stringify(item);
  });
}

const KNOWN_EVENTS: readonly string[] = ['system', 'assistant', 'rate_limit_event', 'result'];
const PLAIN_BLOCKS: readonly string[] = ['text', 'thinking', 'redacted_thinking'];
const INPUT_COUNTS: readonly string[] = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'];

/**
 * Reads the tool's event stream, one JSON object per line. What cannot be
 * read is not passed over: an unreadable line, an event or a system subtype
 * this reader does not know, a tool's step, a model other than the one asked
 * for anywhere in the run, a result that is an error or took more than one
 * turn, a reply cut at its limit, a key in place of the subscription, and an
 * `init` that lists anything loaded are each a fault, and a run with one is
 * not counted. The format is no published contract, so a renamed event is
 * refused until this file is taught it.
 */
export function parseClaudeStream(stdout: string, modelRequested: string): ClaudeRun {
  const faults: string[] = [];
  const kept: string[] = [];
  let unread = 0;
  const unknown = new Set<string>();
  const models = new Set<string>();
  let toolSteps = 0;
  let reply: string | null = null;
  let usage: Record<string, number> | null = null;
  let inputTokens: number | null = null;
  let apiKeySource: string | null = null;
  let loaded: ClaudeRun['loaded'] = { tools: [], mcpServers: [], slashCommands: [], skills: [] };
  let allowance: Readonly<Record<string, unknown>> | null = null;
  let sawInit = false;
  let sawResult = false;

  for (const line of stdout.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      unread += 1;
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      unread += 1;
      continue;
    }
    const event = asRecord(parsed);
    const type = typeof event.type === 'string' ? event.type : 'none';
    if (!KNOWN_EVENTS.includes(type)) {
      unknown.add(type);
      kept.push(JSON.stringify({ type }));
      continue;
    }
    if (type === 'system') {
      if (event.subtype !== 'init') {
        unknown.add(`system/${String(event.subtype)}`);
        kept.push(JSON.stringify({ type, subtype: event.subtype }));
        continue;
      }
      sawInit = true;
      if (typeof event.model === 'string') models.add(event.model);
      apiKeySource = typeof event.apiKeySource === 'string' ? event.apiKeySource : null;
      loaded = {
        tools: names(event.tools),
        mcpServers: names(event.mcp_servers),
        slashCommands: names(event.slash_commands),
        skills: names(event.skills),
      };
      kept.push(JSON.stringify(event));
    } else if (type === 'assistant') {
      const message = asRecord(event.message);
      if (typeof message.model === 'string') models.add(message.model);
      const content = Array.isArray(message.content) ? message.content : [];
      const blockTypes = content.map((block) => String(asRecord(block).type));
      for (const blockType of blockTypes) if (!PLAIN_BLOCKS.includes(blockType)) toolSteps += 1;
      kept.push(JSON.stringify({ type, model: message.model, usage: message.usage, content: blockTypes }));
    } else if (type === 'rate_limit_event') {
      allowance = asRecord(event.rate_limit_info);
      kept.push(JSON.stringify(event));
    } else {
      sawResult = true;
      if (event.is_error !== false) faults.push('the result is an error');
      if (event.subtype !== 'success') faults.push(`the result's subtype is ${JSON.stringify(event.subtype)}, not "success"`);
      if (event.num_turns !== 1) faults.push(`the run took ${JSON.stringify(event.num_turns)} turns, not 1`);
      if (event.stop_reason !== 'end_turn') faults.push(`the reply stopped for ${JSON.stringify(event.stop_reason)}, so it may be cut`);
      if (typeof event.result === 'string' && event.result.trim() !== '') reply = event.result;
      const counts = new Map<string, number>();
      for (const [name, value] of Object.entries(asRecord(event.usage))) if (typeof value === 'number') counts.set(name, value);
      usage = counts.size > 0 ? Object.fromEntries(counts) : null;
      let total: number | null = 0;
      for (const name of INPUT_COUNTS) {
        const part = counts.get(name);
        total = part === undefined || total === null ? null : total + part;
      }
      inputTokens = total;
      for (const name of Object.keys(asRecord(event.modelUsage))) models.add(name);
      const { result: _text, ...rest } = event;
      kept.push(JSON.stringify(rest));
    }
  }

  if (unread > 0) faults.push(`${String(unread)} line(s) of the stream are not JSON objects`);
  if (unknown.size > 0) faults.push(`the stream holds events this reader does not know (${[...unknown].sort().join(', ')})`);
  if (!sawInit) faults.push('the stream has no init event');
  if (sawInit && apiKeySource !== 'none') faults.push(`the run used a key (${String(apiKeySource)}), not the subscription`);
  for (const [what, list] of Object.entries(loaded)) {
    if (list.length > 0) faults.push(`init lists ${what}: ${list.join(', ')}`);
  }
  const others = [...models].filter((model) => model !== modelRequested).sort();
  if (others.length > 0) faults.push(`the run names a model other than ${modelRequested} (${others.join(', ')})`);
  if (sawResult && usage === null) faults.push('the result reports no token counts');

  const answered = [...models].find((model) => model === modelRequested);
  return {
    reply,
    model: others.length === 0 && answered !== undefined ? answered : (others[0] ?? null),
    usage,
    inputTokens,
    apiKeySource,
    loaded,
    allowance,
    toolSteps,
    faults,
    session: kept.join('\n'),
  };
}
