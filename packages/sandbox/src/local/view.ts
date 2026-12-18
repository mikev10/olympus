/**
 * The view: the client a person's reads of a running sandbox go through
 * (A-R32-03).
 *
 * It is the probe's shape (`probe.ts`), held open: one container started with
 * `--network container:<sandbox>`, so it shares the sandbox's loopback and
 * not its filesystem or its process tree, adds no network, route, or
 * published port, and connects to one port and nothing else. The probe
 * answers one call and exits; this answers until its standard input closes.
 *
 * One line of JSON is a request and one is an answer, the body in base64, so
 * every byte arrives as the server sent it. The next request is sent only
 * when the last is answered, so answers come in the order reads were asked. It is built from a method and a path alone: nothing else a caller
 * sends has a field to travel in.
 *
 * A client in a namespace does not end with the sandbox that made it
 * (D-R32-01, assumption 2), so the provider watches the sandbox's container,
 * removes the client when it stops, and the client also exits on its own when
 * the host side goes.
 */
import { spawn } from 'node:child_process';
import type { SandboxView, ViewAnswer, ViewRead, ViewRequest } from '../types.js';
import { refuse } from './refusal.js';

/** A body larger than this is reported `oversized`, with none of it. */
export const VIEW_BODY_LIMIT_BYTES = 10 * 1024 * 1024;

/** How long one read has for its whole answer, from the moment it is asked: its wait behind other reads counts. */
export const VIEW_RESPONSE_MS = 10_000;

/** The most reads that wait on one view at once, the one being answered among them. One more is told so and not held. */
export const VIEW_WAITING_MAX = 32;

/** The client's own ceilings: it holds one body at a time, as bytes and as base64. */
export const VIEW_MEMORY = '256m';
export const VIEW_PIDS = 64;

/** The longest line the client can owe: a body at its cap in base64, and far more than a response's headers. */
const MAX_LINE_BYTES = Math.ceil(VIEW_BODY_LIMIT_BYTES / 3) * 4 + 1024 * 1024;

/** How much of the client's error output is kept for a failure's message. */
const STDERR_LIMIT = 4096;

/** Passed to `node --eval` as one argv element. Requests arrive on stdin, so nothing a caller asks for is on a command line. */
export const VIEW_SOURCE = `'use strict';
const http = require('node:http');
const net = require('node:net');

const PORT = Number(process.env.VIEW_PORT);
const READY_MS = Number(process.env.VIEW_READY_MS);
const LIMIT = Number(process.env.VIEW_BODY_LIMIT);

function fail(message) {
  process.stderr.write('view: ' + message + '\\n');
  process.exit(2);
}

function say(value) { process.stdout.write(JSON.stringify(value) + '\\n'); }

function accepts(host) {
  return new Promise(function (resolve) {
    const socket = net.connect({ host: host, port: PORT });
    socket.once('connect', function () { socket.destroy(); resolve(true); });
    socket.once('error', function () { socket.destroy(); resolve(false); });
  });
}

async function ready() {
  const deadline = Date.now() + READY_MS;
  for (;;) {
    for (const host of ['127.0.0.1', '::1']) {
      if (await accepts(host)) return host;
    }
    if (Date.now() >= deadline) return null;
    await new Promise(function (r) { setTimeout(r, 100); });
  }
}

function headersOf(res) {
  const out = {};
  for (const [name, value] of Object.entries(res.headers)) {
    out[name] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  return out;
}

function send(host, read) {
  return new Promise(function (resolve) {
    let settled = false;
    let deadline;
    function settle(answer) { if (!settled) { settled = true; clearTimeout(deadline); resolve(answer); } }
    const req = http.request({ host: host, port: PORT, method: read.method, path: read.path, agent: false }, function (res) {
      const chunks = [];
      let size = 0;
      res.on('data', function (chunk) {
        size += chunk.length;
        if (size > LIMIT) {
          settle({ kind: 'oversized', status: res.statusCode, headers: headersOf(res), limitBytes: LIMIT });
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', function () {
        settle({ kind: 'response', status: res.statusCode, headers: headersOf(res), body: Buffer.concat(chunks).toString('base64') });
      });
      res.on('error', function (error) { settle({ kind: 'no-response', reason: 'the response broke off: ' + error.message }); });
    });
    // A timer of its own: a body trickled a byte at a time would keep resetting an idle one.
    deadline = setTimeout(function () {
      settle({ kind: 'no-response', reason: 'no complete response within ' + read.withinMs + 'ms' });
      req.destroy();
    }, read.withinMs);
    req.on('error', function (error) { settle({ kind: 'no-response', reason: error.message }); });
    req.end();
  });
}

async function main() {
  for (const n of [PORT, READY_MS, LIMIT]) if (!Number.isInteger(n) || n <= 0) fail('a port or a bound is missing');
  const host = await ready();
  say({ ready: host !== null });
  if (host === null) process.exit(0);
  const lines = require('node:readline').createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) say(await send(host, JSON.parse(line)));
  process.exit(0);
}

main().catch(function (error) { fail(String(error && error.stack || error)); });
`;

/** The path and query of a read: visible ASCII beginning with `/`, so it can name nothing but a path on the one server. */
const PATH = /^\/[\x21-\x7e]*$/;

/** Refuses a view the client could not open as written, naming the field. */
export function checkViewRequest(request: ViewRequest): void {
  if (!Number.isInteger(request.port) || request.port < 1 || request.port > 65535) refuse('view', 'port must be an integer from 1 to 65535');
  if (!Number.isInteger(request.readyWithinMs) || request.readyWithinMs <= 0) refuse('view', 'readyWithinMs must be a positive integer');
}

/** Refuses a read that is not one: the types say so, and this holds what reaches it at run time to them (I4). */
export function checkViewRead(read: ViewRead): void {
  if (!['GET', 'HEAD'].includes(read.method)) refuse('view', `a view forwards GET and HEAD, and ${JSON.stringify(read.method)} is neither`);
  if (typeof read.path !== 'string' || !PATH.test(read.path)) refuse('view', 'a read\'s path must begin with / and hold only visible ASCII characters; the host is always the sandbox\'s loopback');
}

/** The `docker run` for one view's client. `--rm` so one that exited is gone; `labels` so one its owner left behind is found by the sweep. */
export function viewRunArgs(name: string, sandboxContainer: string, image: string, labels: readonly string[], request: ViewRequest): string[] {
  return [
    'run', '--rm', '--interactive',
    '--name', name,
    ...labels,
    '--network', `container:${sandboxContainer}`,
    '--env', `VIEW_PORT=${String(request.port)}`,
    '--env', `VIEW_READY_MS=${String(request.readyWithinMs)}`,
    '--env', `VIEW_BODY_LIMIT=${String(VIEW_BODY_LIMIT_BYTES)}`,
    '--read-only',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    '--user', '65534:65534',
    '--memory', VIEW_MEMORY,
    '--memory-swap', VIEW_MEMORY,
    '--pids-limit', String(VIEW_PIDS),
    image,
    'node', '--eval', VIEW_SOURCE,
  ];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads one answer the client wrote. The client is the runtime's own code, so a shape this does not know is the client breaking, and it throws. */
export function readViewAnswer(line: string): ViewAnswer {
  const value: unknown = JSON.parse(line);
  if (isRecord(value)) {
    const { kind, status, headers, body, limitBytes, reason } = value;
    if (kind === 'no-response' && typeof reason === 'string') return { kind, reason };
    if (typeof status === 'number' && isRecord(headers) && Object.values(headers).every((v) => typeof v === 'string')) {
      const named = headers as Record<string, string>;
      if (kind === 'response' && typeof body === 'string') return { kind, status, headers: named, body: Buffer.from(body, 'base64') };
      if (kind === 'oversized' && typeof limitBytes === 'number') return { kind, status, headers: named, limitBytes };
    }
  }
  throw new Error('the view\'s client wrote an answer of an unknown shape');
}

interface Waiting {
  readonly resolve: (line: string) => void;
  readonly reject: (error: Error) => void;
}

/** The host's end of one client: lines out, lines back in the order asked, and an end that fails whatever is still waiting. */
export class ViewClient {
  readonly #child;
  readonly #waiting: Waiting[] = [];
  readonly ended: Promise<string>;
  #over: string | undefined;
  /** Settles when the last read asked has its answer. */
  #turn: Promise<void> = Promise.resolve();
  #asked = 0;

  constructor(executable: string, args: readonly string[]) {
    const child = spawn(executable, [...args], { shell: false, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.#child = child;
    let resolveEnded: (why: string) => void = () => undefined;
    this.ended = new Promise((resolve) => { resolveEnded = resolve; });
    const end = (why: string): void => {
      if (this.#over !== undefined) return;
      this.#over = why;
      for (const waiting of this.#waiting.splice(0)) waiting.reject(new Error(why));
      resolveEnded(why);
    };
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < STDERR_LIMIT) stderr += chunk.toString('utf8').slice(0, STDERR_LIMIT - stderr.length);
    });
    // Held as chunks and joined once a line is whole: joining on every chunk would copy a large body over and over.
    let held: Buffer[] = [];
    let size = 0;
    child.stdout.on('data', (chunk: Buffer) => {
      let rest = chunk;
      for (let at = rest.indexOf(10); at !== -1; at = rest.indexOf(10)) {
        const line = Buffer.concat([...held, rest.subarray(0, at)]).toString('utf8');
        held = [];
        size = 0;
        rest = rest.subarray(at + 1);
        this.#waiting.shift()?.resolve(line);
      }
      if (rest.length === 0) return;
      held.push(rest);
      size += rest.length;
      if (size > MAX_LINE_BYTES) {
        held = [];
        end('the view\'s client wrote more than an answer can hold');
        child.kill('SIGKILL');
      }
    });
    // A pipe closed by a client that went is told by `close`; unhandled, it would take the process with it.
    child.stdin.on('error', () => undefined);
    child.on('error', (error: Error) => { end(`${executable} could not be run: ${error.message}`); });
    child.on('close', (code) => { end(`the view's client exited ${String(code ?? 'on a signal')}${stderr.trim() === '' ? '' : `: ${stderr.trim()}`}`); });
  }

  /** The next line the client writes; asked for in order, answered in order. Fails at once when the client is over. */
  line(): Promise<string> {
    if (this.#over !== undefined) return Promise.reject(new Error(this.#over));
    return new Promise((resolve, reject) => { this.#waiting.push({ resolve, reject }); });
  }

  /**
   * Asks one read in its turn. One is with the client at a time, so it holds
   * one body, and each is sent with what is left of its own time: a server
   * that stalls costs every read waiting on it one wait and not the sum of
   * them. `sent` is false when the server was never asked.
   */
  async ask(read: ViewRead): Promise<{ readonly sent: boolean; readonly answer: ViewAnswer }> {
    if (this.#asked >= VIEW_WAITING_MAX) return { sent: false, answer: { kind: 'no-response', reason: `${String(VIEW_WAITING_MAX)} reads of the view are waiting already` } };
    this.#asked += 1;
    const deadline = Date.now() + VIEW_RESPONSE_MS;
    const before = this.#turn;
    let passed: () => void = () => undefined;
    this.#turn = new Promise((resolve) => { passed = resolve; });
    try {
      await before;
      const withinMs = deadline - Date.now();
      if (withinMs <= 0 && this.#over === undefined) return { sent: false, answer: { kind: 'no-response', reason: `the reads before it took the ${String(VIEW_RESPONSE_MS)}ms it had` } };
      const answer = this.line();
      this.#child.stdin.write(`${JSON.stringify({ method: read.method, path: read.path, withinMs })}\n`);
      return { sent: true, answer: readViewAnswer(await answer) };
    } finally {
      this.#asked -= 1;
      passed();
    }
  }

  /** Closes the client's input, which ends it, and kills the process that held it. */
  release(): void {
    this.#child.stdin.end();
    this.#child.kill('SIGKILL');
  }
}

/**
 * Waits for a container to stop, on a `docker wait` of its own: a client in
 * its namespace outlives it and has nothing to tell by until it is asked.
 * `stopped` also settles when the waiting itself ends, so whoever it wakes
 * asks the daemon what is true.
 */
export function watchContainer(executable: string, containerId: string): { readonly stopped: Promise<void>; release(): void } {
  const child = spawn(executable, ['wait', containerId], { shell: false, stdio: 'ignore', windowsHide: true });
  child.unref();
  const stopped = new Promise<void>((resolve) => {
    child.on('error', () => { resolve(); });
    child.on('close', () => { resolve(); });
  });
  return { stopped, release: () => { child.kill('SIGKILL'); } };
}

/** The view a provider hands out over `client`. `ask` reads through the provider, which refuses on an ended sandbox; `close` removes the client. */
export function viewOver(client: ViewClient, ask: (read: ViewRead) => Promise<ViewAnswer>, close: () => Promise<void>): SandboxView {
  return { read: ask, close, ended: client.ended };
}
