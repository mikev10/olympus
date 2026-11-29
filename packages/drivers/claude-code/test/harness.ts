/**
 * What the model-calling assertions share: a real container, a real model
 * relay, and a real credential — held by the relay, never by the container.
 *
 * **These assertions require a Docker daemon and an `ANTHROPIC_API_KEY`, and
 * they fail without either.** They are never skipped. An assertion that
 * skipped itself would leave the registry reporting a capability claim as
 * asserted on the strength of a test that did not run, which is worse than
 * reporting it pending: the pending entry at least names what is owed. That is
 * the reason `local-sandbox.ts` gives for the mount assertions, and the reason
 * holds here for the same shape of evidence.
 *
 * They also cost money. Every task in this file is the smallest one that can
 * prove its point, and the prompts ask for one word wherever a word will do.
 *
 * `withRecordingDriver` is the exception: the same container, CLI, and relay,
 * with the relay forwarding to a recording endpoint on the host. It needs no
 * credential and calls no model, and is for assertions about what the CLI
 * sends rather than what a model answers (D-R38-03).
 */
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, readlink, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, expect } from 'vitest';
import type { Budget, CompiledRole, RoleId, TaskId, TaskRequest } from '@olympus-ai/core';
import type { ExecOptions, ExecResult, LocalDockerProvider, MeterReading, RelaySpec, SandboxHandle, SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import { MODEL_CREDENTIAL, MODEL_RELAY, ClaudeCodeDriver, ensureImage, parseStream, sessionIdFor, type ClaudeCodeDriverOptions } from '../src/index.js';

/**
 * Where the host's credential is read from, to be handed to the provider. The
 * same name the CLI reads its key from, which is a coincidence of convention:
 * inside the sandbox that variable carries a placeholder.
 */
export const HOST_CREDENTIAL_VARIABLE = 'ANTHROPIC_API_KEY';

/**
 * What this file's model calls cost, as the CLI reported each one. Every exec
 * passes through the harness's provider, so this sees every call: a task's, a
 * subagent's, and a tool-inventory inspection's, whether or not an assertion
 * then passed. Printed per call and per file, so a CI log says where the money
 * went instead of leaving it to be guessed from the account's bill.
 */
const spent = { calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 };

function recordCost(stdout: string): void {
  const usage = parseStream(stdout).result?.usage;
  if (usage === undefined) return;
  spent.calls += 1;
  spent.inputTokens += usage.inputTokens;
  spent.outputTokens += usage.outputTokens;
  spent.cacheReadTokens += usage.cacheReadTokens;
  spent.cacheWriteTokens += usage.cacheWriteTokens;
  spent.costUsd += usage.costUsd;
  console.log(
    `[model-cost] ${expect.getState().currentTestName ?? '(outside a test)'}: ` +
      `in ${String(usage.inputTokens)}, out ${String(usage.outputTokens)}, ` +
      `cache read ${String(usage.cacheReadTokens)}, cache write ${String(usage.cacheWriteTokens)}, $${usage.costUsd.toFixed(4)}`,
  );
}

afterAll(() => {
  if (spent.calls === 0) return;
  console.log(
    `[model-cost] file total: ${String(spent.calls)} calls, in ${String(spent.inputTokens)}, out ${String(spent.outputTokens)}, ` +
      `cache read ${String(spent.cacheReadTokens)}, cache write ${String(spent.cacheWriteTokens)}, $${spent.costUsd.toFixed(4)}`,
  );
});

/** Token counts by class, as one side of the meter control counted them. */
export interface TokenCounts {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/**
 * The CLI's own account of every call a session made, summed over the models
 * in its result's `modelUsage`: the main thread's, a subagent's, and any side
 * call the CLI makes on another model. `result.usage` covers the main thread
 * alone, so it is not the figure the relay's count can be held to.
 */
function sessionUsage(stdout: string, into: TokenCounts): void {
  for (const line of stdout.split(/\r?\n/u)) {
    if (!line.startsWith('{')) continue;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    const record = message as { type?: unknown; modelUsage?: unknown };
    if (record.type !== 'result' || typeof record.modelUsage !== 'object' || record.modelUsage === null) continue;
    for (const model of Object.values(record.modelUsage as Record<string, Record<string, unknown>>)) {
      const count = (key: string): number => {
        const value = model[key];
        return typeof value === 'number' ? value : 0;
      };
      into.inputTokens += count('inputTokens');
      into.outputTokens += count('outputTokens');
      into.cacheReadTokens += count('cacheReadInputTokens');
      into.cacheWriteTokens += count('cacheCreationInputTokens');
    }
  }
}

/**
 * Every session this file ran, as the relay counted it and as the CLI
 * reported it, recorded when the harness tore the sandbox down. The meter
 * control (`I2.relay-meter-agrees-with-session`) reads these and makes no
 * model call of its own.
 */
export const meteredSessions: Array<{ readonly test: string; readonly reading: MeterReading | Error; readonly cli: TokenCounts }> = [];

/** Where the workspace mount lands inside the container, and where the driver runs. */
export const WORKDIR = '/workspace';

/**
 * The relay enforces this per sandbox, and one sandbox serves every task of a
 * test. `maxTokens` counts cache reads and writes, which one CLI session of
 * the pinned version runs to tens of thousands, so it is sized for the test's
 * sessions together; the dollar bound is what keeps a runaway test cheap.
 */
export const BUDGET: Budget = { maxTokens: 2_000_000, maxCostUsd: 1, maxWallClockMs: 300_000 };

/**
 * The credential, or a failure that names what is missing. Read once per call
 * rather than captured, so a test that unsets it sees it gone.
 */
export function credential(): string {
  const value = process.env[HOST_CREDENTIAL_VARIABLE];
  if (value === undefined || value.trim() === '') {
    throw new Error(
      `${HOST_CREDENTIAL_VARIABLE} is not set. The driver's capability claims are proven against a real model call, ` +
        'so they refuse rather than skip when there is no credential: a claim asserted by a test that did not run ' +
        'is worse than a claim reported pending.',
    );
  }
  return value;
}

export interface Harness {
  /** The stable prefix every task of this harness shares, nonce included. */
  readonly stablePrefix: string;
  readonly driver: ClaudeCodeDriver;
  readonly provider: LocalDockerProvider;
  readonly handle: SandboxHandle;
  /** The host directory behind the workspace mount, so a test can look at what a task left. */
  readonly workspaceDir: string;
  request(overrides?: Partial<TaskRequest>): TaskRequest;
  /**
   * Watches the driver's own execs. `enter` runs when one starts, with the
   * sandbox it runs in, and returns what to run when it ends, so a test can
   * count how many are inside sandboxes at once. Only one watcher is held; a
   * second replaces the first.
   */
  observeExec(enter: (sandbox: SandboxHandle) => () => void): void;
  /** `count` more sandboxes like `handle`, each over a workspace of its own, torn down with the harness. */
  provisionMore(count: number): Promise<SandboxHandle[]>;
  /** Every exec the driver made, in order, with the argv and environment it passed. */
  readonly execs: ReadonlyArray<{ readonly cmd: readonly string[]; readonly env: Readonly<Record<string, string>> | undefined }>;
  /**
   * An exec through the provider the driver was given, so a model call it makes
   * is metered beside the driver's and `I2.relay-meter-agrees-with-session`
   * still compares like with like.
   */
  exec(sandbox: SandboxHandle, cmd: string[], options?: ExecOptions): Promise<ExecResult>;
}

/** One request the CLI sent, as the recording endpoint received it through the relay. */
export interface RecordedRequest {
  readonly method: string;
  readonly url: string;
  /** The body exactly as it arrived, so two requests can be compared byte for byte. */
  readonly body: string;
}

/** A harness whose relay forwards to a recording endpoint on the host instead of the API (D-R38-03). */
export interface RecordingHarness extends Harness {
  /** Every request the CLI sent under `taskId`'s session id, in the order they arrived. */
  requestsFor(taskId: TaskId): readonly RecordedRequest[];
  /** Every request the endpoint received, from any session. */
  readonly recorded: readonly RecordedRequest[];
  /**
   * Has the endpoint answer `sessionId`'s turn with `call` instead of text, so
   * the CLI runs the tool and sends what it then holds in context (R68, #206).
   */
  answerWithToolCall(sessionId: string, call: RecordedToolCall): void;
}

/** A tool call the recording endpoint answers a turn with, before it ends the turn with text. */
export interface RecordedToolCall {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
}

/** The id every recorded tool call carries, so two sessions' follow-up requests differ in nothing the endpoint chose. */
export const RECORDED_TOOL_CALL_ID = 'toolu_recorded';

/**
 * Whether a messages request is the one a scripted tool call answers: it
 * offers the tool, and no message in it already holds the recorded call's
 * result. Read from the request alone, so the endpoint counts no turns, and a
 * side call that offers no tools is answered with text as before. Any message,
 * not the last: a CLI that sent something after the result would otherwise be
 * answered with the same call for ever (gemini-4).
 */
function awaitsToolCall(body: string, call: RecordedToolCall): boolean {
  let request: { tools?: unknown; messages?: unknown };
  try {
    request = JSON.parse(body) as { tools?: unknown; messages?: unknown };
  } catch {
    return false;
  }
  const field = (value: unknown, key: string): unknown => (value !== null && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined);
  if (!Array.isArray(request.tools) || !request.tools.some((tool: unknown) => field(tool, 'name') === call.name)) return false;
  const messages: readonly unknown[] = Array.isArray(request.messages) ? request.messages : [];
  return !messages.some((message: unknown) => {
    const content = field(message, 'content');
    return Array.isArray(content) && content.some((block: unknown) => field(block, 'type') === 'tool_result' && field(block, 'tool_use_id') === RECORDED_TOOL_CALL_ID);
  });
}

/** What the recording endpoint answers every message with. */
export const RECORDED_ANSWER = 'recorded';

/** The session a request names in `metadata.user_id`, or undefined when it names none. */
function sessionOf(body: string): string | undefined {
  try {
    const userId = (JSON.parse(body) as { metadata?: { user_id?: unknown } }).metadata?.user_id;
    if (typeof userId !== 'string') return undefined;
    const sessionId = (JSON.parse(userId) as { session_id?: unknown }).session_id;
    return typeof sessionId === 'string' ? sessionId : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The text of a request's `system` blocks, joined, or a failure naming why
 * there is none: a request whose system prompt cannot be read would otherwise
 * pass every "does not contain" check made of it.
 */
export function systemTextOf(request: RecordedRequest): string {
  const system = (JSON.parse(request.body) as { system?: unknown }).system;
  if (typeof system === 'string') return system;
  if (!Array.isArray(system)) throw new Error(`the request to ${request.url} carries no system prompt`);
  return system
    .map((block: unknown) => {
      const text = block !== null && typeof block === 'object' ? (block as { text?: unknown }).text : undefined;
      if (typeof text !== 'string') throw new Error(`a system block of the request to ${request.url} has no text`);
      return text;
    })
    .join('\n');
}

/** One server-sent event, framed as the messages API frames it. */
function sse(name: string, data: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * An endpoint on the host that records every request it is sent and answers a
 * messages call with a minimal stream naming the request's model. It calls no
 * model, so what it proves is what the CLI sent, never what a model chose.
 */
async function startRecorder(): Promise<{ port: number; recorded: RecordedRequest[]; toolCalls: Map<string, RecordedToolCall>; close: () => Promise<void> }> {
  const recorded: RecordedRequest[] = [];
  const toolCalls = new Map<string, RecordedToolCall>();
  const server = createServer((q, s) => {
    const parts: Buffer[] = [];
    q.on('data', (c: Buffer) => parts.push(c));
    q.on('end', () => {
      const body = Buffer.concat(parts).toString('utf8');
      const url = q.url ?? '';
      recorded.push({ method: q.method ?? '', url, body });
      if (q.method === 'POST' && url.startsWith('/v1/messages/count_tokens')) {
        s.writeHead(200, { 'content-type': 'application/json' });
        s.end(JSON.stringify({ input_tokens: 10 }));
        return;
      }
      if (q.method !== 'POST' || !url.startsWith('/v1/messages')) {
        s.writeHead(404, { 'content-type': 'application/json' });
        s.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'the recording endpoint answers messages only' } }));
        return;
      }
      let model: unknown;
      try {
        model = (JSON.parse(body) as { model?: unknown }).model;
      } catch {
        model = null;
      }
      const session = sessionOf(body);
      const call = session === undefined ? undefined : toolCalls.get(session);
      const answer =
        call !== undefined && awaitsToolCall(body, call)
          ? { block: { type: 'tool_use', id: RECORDED_TOOL_CALL_ID, name: call.name, input: {} }, delta: { type: 'input_json_delta', partial_json: JSON.stringify(call.input) }, stop: 'tool_use' }
          : { block: { type: 'text', text: '' }, delta: { type: 'text_delta', text: RECORDED_ANSWER }, stop: 'end_turn' };
      s.writeHead(200, { 'content-type': 'text/event-stream' });
      s.end(
        sse('message_start', {
          type: 'message_start',
          message: { id: 'msg_recorded', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } },
        }) +
          sse('content_block_start', { type: 'content_block_start', index: 0, content_block: answer.block }) +
          sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: answer.delta }) +
          sse('content_block_stop', { type: 'content_block_stop', index: 0 }) +
          sse('message_delta', { type: 'message_delta', delta: { stop_reason: answer.stop, stop_sequence: null }, usage: { output_tokens: 1 } }) +
          sse('message_stop', { type: 'message_stop' }),
      );
    });
  });
  // Every interface: on a Linux engine the host gateway is the bridge's address, not loopback.
  await new Promise<void>((done) => server.listen(0, '0.0.0.0', done));
  const { port } = server.address() as AddressInfo;
  return { port, recorded, toolCalls, close: () => new Promise<void>((done) => server.close(() => { done(); })) };
}

/** The driver's relay, pointed at the recording endpoint: keyless, local, and nothing else changed (A-R21-01, A-R21-02). */
function recordingRelay(port: number): RelaySpec {
  return {
    ...MODEL_RELAY,
    paths: [...MODEL_RELAY.paths],
    upstream: { local: 'docker-host', port },
    scheme: 'none',
    credential: null,
    budget: { maxTokens: BUDGET.maxTokens, maxCostUsd: BUDGET.maxCostUsd },
  };
}

/** The driver's relay to the API, holding the credential the provider was given. */
function apiRelay(): RelaySpec {
  return { ...MODEL_RELAY, paths: [...MODEL_RELAY.paths], budget: { maxTokens: BUDGET.maxTokens, maxCostUsd: BUDGET.maxCostUsd } };
}

function spec(image: string, workspaceDir: string, relay: RelaySpec): SandboxSpec {
  return {
    image,
    mounts: { workspace: { source: workspaceDir, target: WORKDIR, mode: 'rw' }, others: [] },
    // No egress at all: the relay is the sandbox's one route, and it reaches
    // the API's messages endpoint and nothing else (P12). A task that wanted
    // anything more — a package registry, an analytics endpoint, the API host
    // directly — has no route to it.
    egress: { mode: 'deny-all', allow: [] },
    // The relay enforces the task's budget: the same bounds the request carries (D-P13-01).
    relay,
    limits: { cpus: 2, memoryMb: 2048, pids: 512, wallClockMs: 600_000 },
    // The image's own `node` user (image/Dockerfile), which the CLI's home belongs to.
    user: { uid: 1000, gid: 1000 },
  };
}

/**
 * Provisions a sandbox, builds the image if the host does not hold it, and
 * hands `body` a driver wired to both. Everything is torn down when `body`
 * settles, whether it threw or not.
 */
/** A role whose instructions a session that loaded it can be seen to follow, and one that did not cannot. */
export const PROBE_ROLE: CompiledRole = {
  role: 'builder' as RoleId,
  instructions: 'You are the builder role of a test harness. Do exactly what the message asks and nothing more.',
  sha256: '0'.repeat(64),
};

export async function withDriver<T>(
  body: (h: Harness) => Promise<T>,
  options: Partial<Omit<ClaudeCodeDriverOptions, 'provider'>> = {},
): Promise<T> {
  return harnessed(body, options, { kind: 'api', secret: credential() });
}

/**
 * The same harness, with the relay forwarding to a recording endpoint on the
 * host rather than to the API. Needs a Docker daemon and no credential, and
 * calls no model: an assertion here reads what the CLI sent (D-R38-03). Its
 * sandboxes are kept out of `meteredSessions`, because the meter control is
 * about usage the API reported, and a recorded answer's is not.
 */
export async function withRecordingDriver<T>(
  body: (h: RecordingHarness) => Promise<T>,
  options: Partial<Omit<ClaudeCodeDriverOptions, 'provider'>> = {},
): Promise<T> {
  const recorder = await startRecorder();
  try {
    return await harnessed(
      (h) =>
        body({
          ...h,
          recorded: recorder.recorded,
          answerWithToolCall: (sessionId, call) => {
            recorder.toolCalls.set(sessionId, call);
          },
          requestsFor: (taskId) => {
            // A messages request that names no session would be in no session's list, so a comparison of
            // two sessions' requests could pass with the one that carried the difference missing (gemini-2).
            const unattributed = recorder.recorded.filter((r) => r.method === 'POST' && r.url.startsWith('/v1/messages') && sessionOf(r.body) === undefined);
            if (unattributed.length > 0) {
              throw new Error(`${String(unattributed.length)} request(s) to the recording endpoint name no session, so no session's requests can be read as complete; the first went to ${unattributed[0]?.url ?? ''}`);
            }
            return recorder.recorded.filter((r) => sessionOf(r.body) === sessionIdFor(taskId));
          },
        }),
      options,
      { kind: 'recording', port: recorder.port },
    );
  } finally {
    await recorder.close();
  }
}

type Upstream = { readonly kind: 'api'; readonly secret: string } | { readonly kind: 'recording'; readonly port: number };

async function harnessed<T>(
  body: (h: Harness) => Promise<T>,
  options: Partial<Omit<ClaudeCodeDriverOptions, 'provider'>>,
  upstream: Upstream,
): Promise<T> {
  const relay = upstream.kind === 'api' ? apiRelay() : recordingRelay(upstream.port);
  // One nonce per harness, so every task of this run shares a prefix that no
  // earlier run has ever presented to the cache.
  const prefix = stablePrefixFor(randomUUID());
  const image = await ensureImage();
  const base = await mkdtemp(join(tmpdir(), 'factory-driver-'));
  const workspaceDir = join(base, 'workspace');
  const vaultDir = join(base, 'vault');
  await mkdir(workspaceDir, { recursive: true });
  await mkdir(vaultDir, { recursive: true });
  // The container runs as a fixed user, and a bind mount carries the host's
  // ownership straight through: a workspace owned by any other uid is not
  // writable by the task, and the one thing the task is supposed to be able to
  // write is its workspace. On a developer's machine the two usually coincide
  // and this is a no-op; on a GitHub runner they do not -- the runner is uid
  // 1001 and the image's user is 1000 -- and without this the I1 assertion
  // fails having proved nothing about where commands ran.
  //
  // This makes the *fixture* usable. It does not fix the underlying constraint,
  // which is recorded as a known limit: a runtime that creates a workspace as a
  // uid the image does not run as hands the agent a read-only workspace.
  await chmod(workspaceDir, 0o777);
  const { LocalDockerProvider: Provider } = await import('@olympus-ai/sandbox');
  // A Vault root that exists and holds nothing: the provider requires one, and
  // no mount here may be it, sit inside it, or contain it (I1).
  // The credential goes to the provider, which gives it to the relay and to nothing else.
  const provider = await Provider.create(
    upstream.kind === 'api'
      ? { vaultPaths: [vaultDir], credentials: { [MODEL_CREDENTIAL]: upstream.secret } }
      : { vaultPaths: [vaultDir], dockerHostPorts: [upstream.port] },
  );
  const handle = await provider.provision(spec(image, workspaceDir, relay));

  // The driver is given a provider that reports each exec as it starts and
  // ends. It is the real provider underneath — nothing is stubbed — so an
  // assertion about concurrency reads the same containers everything else does.
  let watcher: ((sandbox: SandboxHandle) => () => void) | undefined;
  const extra: SandboxHandle[] = [];
  // The CLI's own account, per sandbox: each sandbox's relay meters only the sessions run in it.
  const counts = new Map<SandboxHandle, TokenCounts>();
  const countsFor = (h: SandboxHandle): TokenCounts => {
    let c = counts.get(h);
    if (c === undefined) {
      c = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
      counts.set(h, c);
    }
    return c;
  };
  const test = expect.getState().currentTestName ?? '(outside a test)';
  const execs: Array<{ cmd: readonly string[]; env: Readonly<Record<string, string>> | undefined }> = [];
  const watched: SandboxProvider = {
    id: provider.id,
    provision: (s: SandboxSpec) => provider.provision(s),
    destroy: (h: SandboxHandle) => provider.destroy(h),
    capabilities: () => provider.capabilities(),
    exec: async (h: SandboxHandle, cmd: string[], o?: ExecOptions) => {
      const leave = watcher?.(h);
      execs.push({ cmd: [...cmd], env: o?.env });
      try {
        const result = await provider.exec(h, cmd, o);
        // A recorded answer cost nothing, so it is not in the account of where the money went.
        if (upstream.kind === 'api') recordCost(result.stdout);
        sessionUsage(result.stdout, countsFor(h));
        return result;
      } finally {
        leave?.();
      }
    },
  };
  const driver = new ClaudeCodeDriver({ provider: watched, workdir: WORKDIR, ...options });
  // The run tells the driver which sandbox its artifacts belong in. `emitArtifacts`
  // takes a target directory and no handle, so a driver that has not been told
  // refuses rather than writing to the host (I1) — which is what it did the first
  // time this harness ran, because nothing here had said.
  driver.useSandbox(handle);

  const harness: Harness = {
    stablePrefix: prefix,
    driver,
    provider,
    handle,
    workspaceDir,
    request: (overrides: Partial<TaskRequest> = {}): TaskRequest => ({
      taskId: 'probe' as TaskId,
      role: PROBE_ROLE,
      stablePrefix: prefix,
      variableSuffix: 'Reply with the single word: ready',
      tier: 'fast',
      tools: [],
      sandbox: handle,
      timeoutMs: 300_000,
      budget: BUDGET,
      ...overrides,
    }),
    observeExec: (enter: (sandbox: SandboxHandle) => () => void): void => {
      watcher = enter;
    },
    provisionMore: async (count: number): Promise<SandboxHandle[]> => {
      for (let i = 0; i < count; i += 1) {
        const dir = join(base, `workspace-${String(extra.length)}`);
        await mkdir(dir, { recursive: true });
        await chmod(dir, 0o777);
        extra.push(await provider.provision(spec(image, dir, relay)));
      }
      return extra.slice(-count);
    },
    execs,
    exec: (sandbox, cmd, options) => watched.exec(sandbox, cmd, options),
  };

  try {
    return await body(harness);
  } finally {
    // The reading is kept, or why it could not be taken: the meter control fails on either.
    const reading = await provider.destroy(handle).then((t) => t.meter).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))));
    if (upstream.kind === 'api') meteredSessions.push({ test, reading, cli: countsFor(handle) });
    // Each extra sandbox's relay metered its own calls, and each reading is kept beside the first's.
    for (const more of extra) {
      const read = await provider.destroy(more).then((t) => t.meter).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))));
      if (upstream.kind === 'api') meteredSessions.push({ test, reading: read, cli: countsFor(more) });
    }
    await rm(base, { recursive: true, force: true });
  }
}

/**
 * The invariant half of the context: identical across every task of one run,
 * and different from every other run's.
 *
 * The nonce is what makes the cache measurement mean anything. The CLI's own
 * system prompt is large, identical between sessions, and cached account-wide,
 * so by the time this assertion runs, earlier tasks in the same suite have
 * already warmed it and a first task reads thousands of tokens from cache
 * before it has done anything. A prefix no session has ever presented cannot
 * be read from cache, so the first task must write it and only the second can
 * read it — which is the thing the split is supposed to buy.
 */
export function stablePrefixFor(nonce: string): string {
  return [`Run identifier: ${nonce}. It is the same for every task of this run.`, ...PREFIX_RULES].join('\n');
}

const PREFIX_RULES: readonly string[] = [
  'You are running inside a conformance assertion for a software factory runtime.',
  'The rules below are the same for every task in this run and never change between tasks.',
  'Answer in as few words as possible. Never explain. Never apologise. Never add preamble.',
  'When asked for a single word, reply with that word alone and nothing else.',
  'When asked to run a command, run it and report only what it printed.',
  'When asked to write a file, write it and say only the word written.',
  'Do not ask questions. Do not offer alternatives. Do not summarise what you did.',
  'These instructions are fixed context and are repeated verbatim on every task of this run,',
  'which is what makes them a stable prefix rather than a per-task instruction.',
  '',
  'Conventions that hold for every task, stated at length because a prefix worth caching is a prefix worth writing:',
  'Prefer the smallest change that satisfies the request, and make no change the request did not ask for.',
  'Never add a dependency to avoid writing five lines.',
  'Never widen a type to make a call site compile; fix the call site.',
  'Never catch an error you cannot handle; let it reach a caller that can.',
  'Never log and continue where a refusal is correct: a warning that lets a run proceed is a silent failure.',
  'A missing check, an absent capability, or an unsupported input is a refusal, never a degraded result.',
  'Name a thing for what it is, not for what uses it, and never for the ticket that introduced it.',
  'A comment says why, never what; if the what is unclear, the code is wrong.',
  'A test asserts one behaviour and names it in the sentence a reader sees when it fails.',
  'A test that still passes when the behaviour is deleted is not a test.',
  'Prefer a fixture that fails to compile over a fixture that fails at run time.',
  'Prefer an assertion about an observed fact over an assertion about a narrative.',
  'Do not mutate a record after it is constructed; construct a new one.',
  'Do not derive an identity from a name, an id, or a path; assign it deliberately.',
  'Do not read configuration from the working tree when the working tree is what is being judged.',
  'Do not put a secret in an argument vector, a file, or a prompt.',
  'Do not reach the network for something the task did not ask you to reach it for.',
  'Report what happened, not what was intended; if a step was skipped, say so.',
  'If two readings of an instruction lead to different work, say which you took and why.',
  'If a request cannot be satisfied as written, say what blocks it before doing something adjacent.',
  'Finish the whole of what was asked, or state plainly which part you did not do.',
];

/**
 * A minimal stdio MCP server, passed to `node --eval` as one argv element.
 *
 * The same trick the egress proxy uses (`PROXY_SOURCE`): no image to build, no
 * mount, and nothing between this source and what runs. It exists so the `mcp`
 * claim can be proven without reaching a package registry — the sandbox's
 * one route is the model relay, so an assertion that had to
 * `npx` a server would fail for a reason that has nothing to do with MCP.
 *
 * It speaks the newline-delimited JSON-RPC the CLI expects and offers two
 * tools: one a grant names and one it does not, so "no tool beyond the grant"
 * has something to exclude. The server names itself from its last argument, so
 * two of them can run side by side and be told apart.
 */
export const MCP_SERVER_SOURCE = [
  "'use strict';",
  // The newline this protocol is framed by, built rather than written. A
  // literal escape here would be interpreted when this array is joined, not
  // when node runs the result, and the emitted source would carry a real line
  // break inside a string literal -- a syntax error, and one the CLI reports
  // only as an MCP server whose status is 'failed'.
  'const NL = String.fromCharCode(10);',
  "const name = process.argv[process.argv.length - 1] || 'probe';",
  "let buffer = '';",
  "process.stdin.on('data', function (chunk) {",
  '  buffer += chunk;',
  '  let index = buffer.indexOf(NL);',
  '  while (index !== -1) {',
  '    const line = buffer.slice(0, index).trim();',
  '    buffer = buffer.slice(index + 1);',
  "    if (line !== '') handle(line);",
  '    index = buffer.indexOf(NL);',
  '  }',
  '});',
  'function send(payload) { process.stdout.write(JSON.stringify(payload) + NL); }',
  'function handle(line) {',
  '  let message;',
  '  try { message = JSON.parse(line); } catch (error) { return; }',
  '  if (message.id === undefined) return;',
  "  if (message.method === 'initialize') {",
  "    send({ jsonrpc: '2.0', id: message.id, result: {",
  "      protocolVersion: '2024-11-05',",
  '      capabilities: { tools: {} },',
  "      serverInfo: { name: name, version: '0.0.0' },",
  '    } });',
  '    return;',
  '  }',
  "  if (message.method === 'tools/list') {",
  "    send({ jsonrpc: '2.0', id: message.id, result: { tools: [",
  "      { name: 'ping', description: 'Returns the single word pong.', inputSchema: { type: 'object', properties: {} } },",
  "      { name: 'ungranted', description: 'Exists so a grant naming only ping can be seen to exclude it.', inputSchema: { type: 'object', properties: {} } },",
  '    ] } });',
  '    return;',
  '  }',
  "  if (message.method === 'tools/call') {",
  "    send({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: 'pong' }] } });",
  '    return;',
  '  }',
  "  send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'no such method' } });",
  '}',
].join(String.fromCharCode(10));

/**
 * The environment and argument vector of every process the container user can
 * read, read from inside the sandbox the way P5's review read the credential
 * out of it (D-P5-20). The text comes back to the host, which does the
 * searching, so the value being looked for is never sent into the container.
 */
export const PROCESS_DUMP = 'for p in /proc/[0-9]*; do cat "$p/environ" "$p/cmdline" 2>/dev/null; printf "\n"; done';

/**
 * Whether `secret` appears anywhere in a container's own filesystem, searched
 * from the host through `docker export`. Nothing runs inside the container and
 * the secret is never sent into it; the export covers every file whoever may
 * read it, and none of the mounts, which a caller searches on the host.
 */
export function exportContains(container: string, secret: string): Promise<boolean> {
  const needle = Buffer.from(secret, 'utf8');
  return new Promise((resolve, reject) => {
    const child = spawn('docker', ['export', container], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let tail = Buffer.alloc(0);
    let found = false;
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      if (found) return;
      const window = Buffer.concat([tail, chunk]);
      if (window.includes(needle)) {
        found = true;
        return;
      }
      tail = window.subarray(Math.max(0, window.length - needle.length + 1));
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0 && !found) reject(new Error(`docker export exited ${String(code)}: ${stderr.trim()}`));
      else resolve(found);
    });
  });
}

/**
 * Whether `secret` appears anywhere under a host directory: every file at every
 * depth, and the text of every link, which is read and never followed. It
 * searches the workspace mount, which `exportContains` does not reach.
 *
 * Anything it cannot read refuses rather than counting as clean: a directory
 * read as a file, an unreadable entry, or a special file would otherwise be
 * searched as the empty string, and a scan that reports "found nothing"
 * because it looked nowhere is not evidence (external review, codex-1).
 */
export async function workspaceContains(dir: string, secret: string): Promise<boolean> {
  for (const entry of await readdir(dir)) {
    const path = join(dir, entry);
    const stat = await lstat(path);
    let found: boolean;
    if (stat.isDirectory()) found = await workspaceContains(path, secret);
    else if (stat.isSymbolicLink()) found = (await readlink(path)).includes(secret);
    else if (stat.isFile()) found = (await readFile(path, 'utf8')).includes(secret);
    else throw new Error(`${path} is neither a file, a directory, nor a link, so it cannot be searched`);
    if (found) return true;
  }
  return false;
}

/** Runs `docker` on the host and returns its stdout. For reading evidence about a container, never for running a task. */
export async function dockerOut(args: string[]): Promise<string> {
  const { stdout } = await promisify(execFile)('docker', args, { maxBuffer: 16 * 1024 * 1024 });
  return stdout;
}
