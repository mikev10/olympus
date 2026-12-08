import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { GEMINI_MODEL, GEMINI_THINKING_LEVEL, MAX_OUTPUT_TOKENS } from './gemini.ts';
import type { CodexScratch } from './scratch.ts';

/**
 * The Gemini review sent through Google's Antigravity CLI, `agy`, signed in to
 * the maintainer's Google subscription, so the review bills nothing
 * (D-TOOLING-35). It is tried before the API call and kept only when it would
 * count; the API call is the fallback for everything else.
 *
 * The CLI is an agent harness, which the API call is not. Three things keep
 * the model to the payload: the agent it runs as is defined with no tools,
 * every action the CLI knows is denied in the session's settings, and a run in
 * which any step is neither the message nor the reply is thrown away.
 */

/**
 * The CLI cuts a message longer than about 191,580 bytes and puts
 * `<truncated N bytes>` in its place: measured on 2026-12-07 with R84's
 * 244,328-byte payload, sent whole and as several text blocks. Google
 * documents no limit, and whether it counts bytes or characters is not known,
 * so the line is drawn under the measurement. A payload over it goes to the
 * API without being tried here.
 */
export const SUBSCRIPTION_PAYLOAD_BYTES = 180_000;

/** The model slug the CLI lists for the pinned model at the pinned thinking
 *  level, so the subscription and the API are asked for the same reviewer. */
export const AGY_MODEL = `${GEMINI_MODEL}-${GEMINI_THINKING_LEVEL}`;

/**
 * The output a reply may use before it is taken as cut: the limit the API
 * request sets for the same model, thinking included, as the CLI's
 * `output_tokens` is. The CLI states no limit of its own and reports no
 * finish reason, so a reply at this count cannot be shown to be whole
 * (D-TOOLING-36).
 */
export const AGY_OUTPUT_TOKENS = MAX_OUTPUT_TOKENS;

/** What the CLI puts where it cut text: `<truncated 52748 bytes>`, measured
 *  on a message over its limit (D-TOOLING-35). */
const TRUNCATION_MARKER = /<truncated \d+ bytes>/;

export const AGENT_NAME = 'reviewer';

/** Where the CLI looks for a workspace agent, relative to the work folder. */
export const AGENT_FILE = `.agents/agents/${AGENT_NAME}.md`;

/**
 * The agent the review runs as. `tools: []` is the point: with the CLI's
 * default agent the model is given 60 tools, a shell among them. The body is
 * the whole of what the model is told besides the payload, kept to one line
 * that says nothing about the review. Its hash is in the manifest.
 */
export const AGENT_DEFINITION = [
  '---',
  `name: ${AGENT_NAME}`,
  'description: Reads the text it is given and answers in text. It has no tools.',
  'tools: []',
  'subagent: false',
  '---',
  'You answer from the text of the message alone. You have no tools.',
  '',
].join('\n');

/**
 * Session settings, passed on the command line and never saved. `strict`
 * asks before any tool, which a headless run answers with a refusal, and the
 * deny rules name every action the CLI documents. Deny outranks allow, so
 * nothing a settings file could add reopens one.
 */
export const AGY_SETTINGS = {
  toolPermission: 'strict',
  permissions: {
    deny: [
      'command(*)',
      'read_file(*)',
      'write_file(*)',
      'read_url(*)',
      'execute_url(*)',
      'download_url(*)',
      'mcp(*)',
    ],
  },
} as const;

/** The print timeout the CLI is given. The runner's own limit also applies. */
const PRINT_TIMEOUT = '15m';

/**
 * Argv for one headless turn, measured against agy 1.5.25. The message is
 * read from stdin: a payload does not fit on a Windows command line, and
 * `-p` takes its prompt as an argument.
 */
export function agyArgv(): readonly string[] {
  return [
    '--input-format', 'stream-json',
    '--output-format', 'stream-json',
    '--model', AGY_MODEL,
    '--agent', AGENT_NAME,
    '--settings', JSON.stringify(AGY_SETTINGS),
    '--print-timeout', PRINT_TIMEOUT,
  ];
}

/** The payload as the one message the CLI reads: a single JSON line. */
export function agyStdin(payload: string): string {
  return `${JSON.stringify({ event: 'user', message: { content: payload } })}\n`;
}

/**
 * The environment the CLI runs with: a home that is the scratch folder, so it
 * loads no settings, memory, or agents of the maintainer's, and `SYSTEMROOT`,
 * which a Windows program needs to start. No API key is in it, so the CLI
 * cannot bill one. The sign-in is not in it either: the CLI keeps that in the
 * operating system's credential store.
 */
export function agyEnv(
  scratchHome: string,
  parent: Readonly<Record<string, string | undefined>>,
): Readonly<Record<string, string>> {
  const env: Record<string, string> = { USERPROFILE: scratchHome, HOME: scratchHome };
  const systemRoot = parent.SYSTEMROOT ?? parent.SystemRoot;
  if (systemRoot !== undefined && systemRoot !== '') env.SYSTEMROOT = systemRoot;
  return env;
}

/**
 * Where the CLI is, or null when it is not installed, which is not an error:
 * the review goes to the API. `AGY_BIN` overrides the place Google's
 * installer uses, and an override that names no file is refused, as
 * `CODEX_JS` is.
 */
export function resolveAgy(
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform,
  homeDir: string,
  exists: (path: string) => boolean = existsSync,
): string | null {
  const override = env.AGY_BIN;
  if (override !== undefined && override !== '') {
    if (!exists(override)) throw new Error(`AGY_BIN is set to "${override}", but no file exists there`);
    return override;
  }
  let candidate: string;
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA;
    if (localAppData === undefined || localAppData === '') return null;
    candidate = join(localAppData, 'agy', 'bin', 'agy.exe');
  } else {
    candidate = join(homeDir, '.local', 'bin', 'agy');
  }
  return exists(candidate) ? candidate : null;
}

/**
 * The scratch pair for one run: a home that is empty, and a work folder
 * holding the agent definition and nothing else. The CLI writes its
 * configuration and its transcript of the conversation, the bundle included,
 * under the home; removing the root takes them with it.
 */
export function buildAgyScratch(): CodexScratch {
  const root = mkdtempSync(join(tmpdir(), 'factory-agy-scratch-'));
  const configHome = join(root, 'home');
  const workDir = join(root, 'work');
  try {
    mkdirSync(configHome, { recursive: true });
    const agentPath = join(workDir, AGENT_FILE);
    mkdirSync(dirname(agentPath), { recursive: true });
    writeFileSync(agentPath, AGENT_DEFINITION);
  } catch (err) {
    rmSync(root, { recursive: true, force: true });
    throw err;
  }
  return { root, configHome, workDir };
}

export interface AgyResult {
  /** The reply. Null when the CLI printed no result, or an empty one. */
  readonly reply: string | null;
  /** The model the CLI's `init` event names. Null when absent, never guessed. */
  readonly model: string | null;
  /** The `result` event's status. Null when there was no result. */
  readonly status: string | null;
  /** The `result` event's token counts, its numbers only. Null when absent. */
  readonly usage: Readonly<Record<string, number>> | null;
  /** Steps that were neither the message nor the model's reply, counted once
   *  each. Any is a tool the model reached for, whatever became of the call. */
  readonly toolSteps: number;
  /** What those steps were, for the message that says why the run was dropped. */
  readonly toolNames: readonly string[];
  readonly conversationId: string | null;
  /**
   * Why the stream cannot be taken as the whole record of the run, in words.
   * The count of tool steps is only as good as the stream it was counted
   * from: a line that could not be read, or an event under a name this
   * runner does not know, may be a tool call. Empty for a stream that was
   * read whole and ended in a reply nothing shows to be cut.
   */
  readonly faults: readonly string[];
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> {
  // JSON-parse boundary: narrowed to a non-null, non-array object; anything
  // else becomes an empty record, so every lookup below reads as absent.
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** The step types a run with no tools consists of. Anything else is a tool. */
const PLAIN_STEPS: readonly string[] = ['user_input', 'agent_response'];

/** The events the stream was measured to consist of, on agy 1.5.25. */
const KNOWN_EVENTS: readonly string[] = ['init', 'step_update', 'result'];

/**
 * Reads the CLI's event stream: one JSON object per line. A step is judged by
 * its `step_type`, and a step with none is counted as a tool, since it cannot
 * be shown to be plain. What cannot be read is not passed over: a line that
 * is not a JSON object, an event under an unknown name, a stream without the
 * message's step or the reply's, and a reply that may be cut are each a
 * fault, and a run with a fault is not kept (D-TOOLING-36). The format is no
 * published contract, so a CLI that renames an event is refused here, and
 * the review goes to the API, until this file is taught the new name.
 */
export function parseAgyOutput(stdout: string): AgyResult {
  let model: string | null = null;
  let status: string | null = null;
  let reply: string | null = null;
  let usage: Readonly<Record<string, number>> | null = null;
  let conversationId: string | null = null;
  const toolSteps = new Map<string, string>();
  let unread = 0;
  const unknownEvents = new Set<string>();
  const plainSeen = new Set<string>();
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
    if (typeof event.event !== 'string' || !KNOWN_EVENTS.includes(event.event)) {
      unknownEvents.add(typeof event.event === 'string' ? event.event : 'none');
    } else if (event.event === 'init') {
      const init = asRecord(event.init);
      if (typeof init.model === 'string') model = init.model;
      if (typeof event.conversation_id === 'string') conversationId = event.conversation_id;
    } else if (event.event === 'step_update') {
      const step = asRecord(event.step_update);
      const type = typeof step.step_type === 'string' ? step.step_type : 'unknown';
      if (PLAIN_STEPS.includes(type)) {
        plainSeen.add(type);
      } else {
        const name = typeof step.tool_name === 'string' ? step.tool_name : type;
        toolSteps.set(String(step.step_index), name);
      }
    } else if (event.event === 'result') {
      sawResult = true;
      const result = asRecord(event.result);
      if (typeof result.status === 'string') status = result.status;
      if (typeof result.response === 'string' && result.response.trim() !== '') reply = result.response;
      const counts: Record<string, number> = {};
      for (const [name, value] of Object.entries(asRecord(result.usage))) {
        if (typeof value === 'number') counts[name] = value;
      }
      if (Object.keys(counts).length > 0) usage = counts;
    }
  }

  const faults: string[] = [];
  if (unread > 0) {
    faults.push(unread === 1 ? '1 line of the stream is not a JSON object' : `${String(unread)} lines of the stream are not JSON objects`);
  }
  if (unknownEvents.size > 0) {
    faults.push(`the stream holds events this runner does not know (${[...unknownEvents].sort().join(', ')})`);
  }
  // Judged only for a stream that ended in a result: without one there is no
  // reply to keep, and the missing result is what the run's output says.
  if (sawResult) {
    for (const type of PLAIN_STEPS) {
      if (!plainSeen.has(type)) faults.push(`the stream has no ${type} step`);
    }
    if (reply !== null && TRUNCATION_MARKER.test(reply)) faults.push("the reply holds the CLI's truncation marker");
    const output = usage?.output_tokens;
    if (output === undefined) {
      faults.push('the result reports no output token count');
    } else if (output >= AGY_OUTPUT_TOKENS) {
      faults.push(`the reply used all ${String(AGY_OUTPUT_TOKENS)} output tokens a reply may, so it may be cut`);
    }
  }

  return {
    faults,
    reply,
    model,
    status,
    usage,
    toolSteps: toolSteps.size,
    toolNames: [...new Set(toolSteps.values())].sort(),
    conversationId,
  };
}
