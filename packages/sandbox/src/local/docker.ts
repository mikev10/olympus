/**
 * The Docker CLI, run as a child process with no shell. Every argument is an
 * element of an argv array, so nothing a caller supplies can be read as shell
 * syntax.
 *
 * The CLI rather than the daemon socket: an argv array is auditable in a way
 * a hand-rolled HTTP client over a named pipe is not, the flags that carry
 * the limits are the documented surface, and a reviewer can paste the command
 * this module builds into a terminal and see the same container. The cost is
 * one process per call, which is nothing beside pulling an image.
 */
import { spawn } from 'node:child_process';
import { writeStdin } from '../stdin.js';

export interface CliResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
}

export interface CliOptions {
  /** Milliseconds before the child is killed and `timedOut` is thrown. Omitted means no bound. */
  readonly timeoutMs?: number;
  /**
   * Added to the environment of the `docker` process itself, never to `args`.
   * `docker exec -e NAME` with no `=value` tells the CLI to read that name
   * from its own environment, which is how a secret reaches a container
   * without appearing in anyone's argv.
   */
  readonly env?: Readonly<Record<string, string>>;
  /** Written to the `docker` process's standard input, which is then closed. Omitted means none is attached. */
  readonly stdin?: string;
  /**
   * The most bytes of stdout and stderr together this process holds for the
   * command. Past it the child is killed and `CliOutputExceeded` is thrown.
   * Omitted means `DEFAULT_MAX_OUTPUT_BYTES`, never unbounded (D-P8-15).
   */
  readonly maxOutputBytes?: number;
}

/**
 * The output a command may produce before it is killed, when the caller sets
 * no other cap: 64 MiB, far above anything a check or a model session prints
 * to report on itself, and far below what exhausts the host (D-R14-04).
 */
export const DEFAULT_MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/**
 * Thrown when a command printed more than its cap. The output is not
 * returned, cut short or otherwise: a truncated stream compared against an
 * expectation is a verdict about something other than what ran (D-P8-15).
 */
export class CliOutputExceeded extends Error {
  override readonly name = 'CliOutputExceeded';
  constructor(readonly maxOutputBytes: number) {
    super(`the docker command printed more than ${String(maxOutputBytes)} bytes and was killed`);
  }
}

/** Thrown when a call exceeded its bound. The caller decides what the bound meant. */
export class CliTimeout extends Error {
  override readonly name = 'CliTimeout';
  constructor(readonly elapsedMs: number) {
    super(`the docker command did not finish within ${String(elapsedMs)}ms`);
  }
}

/** Thrown when the `docker` executable itself could not be run. */
export class DockerUnavailable extends Error {
  override readonly name = 'DockerUnavailable';
}

/**
 * Runs `docker` with the given arguments. Resolves with whatever exit code
 * the CLI produced, including a non-zero one: deciding what a failure means
 * belongs to the caller, not here.
 */
export function dockerCli(executable: string, args: string[], options: CliOptions = {}): Promise<CliResult> {
  const cap = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  // A cap that is not a positive count compares false against every length and bounds nothing (I5).
  if (!Number.isSafeInteger(cap) || cap <= 0) {
    return Promise.reject(new Error(`maxOutputBytes must be a positive integer; ${String(cap)} bounds nothing`));
  }
  return new Promise((resolvePromise, rejectPromise) => {
    const started = performance.now();
    const child = spawn(executable, args, {
      shell: false,
      stdio: [options.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      windowsHide: true,
      ...(options.env === undefined ? {} : { env: { ...process.env, ...options.env } }),
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let held = 0;
    let timer: NodeJS.Timeout | undefined;
    let settled = false;

    const settle = (finish: () => void): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      finish();
    };

    if (options.stdin !== undefined) {
      writeStdin(child.stdin, options.stdin, (error) => {
        child.kill('SIGKILL');
        settle(() => {
          rejectPromise(new Error(`the command's standard input could not be delivered: ${error.message}`));
        });
      });
    }

    if (options.timeoutMs !== undefined) {
      timer = setTimeout(() => {
        const elapsed = performance.now() - started;
        child.kill('SIGKILL');
        settle(() => {
          rejectPromise(new CliTimeout(elapsed));
        });
      }, options.timeoutMs);
    }

    // Both are 'pipe' above, so Node always creates them; the conditional stdin entry is what
    // hides that from spawn's overloads.
    if (child.stdout === null || child.stderr === null) throw new Error('docker was spawned without output pipes');
    // Counted as it arrives, before it is kept: the bound is on what this process holds, so a
    // command that prints faster than its timeout expires is stopped by the bytes, not the clock.
    const keep = (into: Buffer[]) => (chunk: Buffer): void => {
      if (settled) return;
      held += chunk.length;
      if (held > cap) {
        child.kill('SIGKILL');
        stdout.length = 0;
        stderr.length = 0;
        settle(() => {
          rejectPromise(new CliOutputExceeded(cap));
        });
        return;
      }
      into.push(chunk);
    };
    child.stdout.on('data', keep(stdout));
    child.stderr.on('data', keep(stderr));
    child.on('error', (error: Error) => {
      settle(() => {
        rejectPromise(new DockerUnavailable(`${executable} could not be run: ${error.message}`));
      });
    });
    child.on('close', (code) => {
      settle(() => {
        resolvePromise({
          // A child killed by a signal reports a null code. The only signal this module sends is
          // the timeout kill above, which has already rejected; anything else is the host killing
          // docker, which is a failure and is reported as one rather than as a zero exit.
          exitCode: code ?? -1,
          stdout: Buffer.concat(stdout).toString('utf8'),
          stderr: Buffer.concat(stderr).toString('utf8'),
          durationMs: performance.now() - started,
        });
      });
    });
  });
}

/** What the daemon this provider will talk to actually is. */
/** A container being started with its program on standard input, and the `docker start` client that is delivering it. */
export interface InputStart {
  /** Why the start failed, as far as the client has said; `undefined` while it has not. */
  failure(): string | undefined;
  /** Whether the client has exited. A container whose client is gone and that never ran was not started. */
  ended(): boolean;
  /** Kills the client. The container is not signalled by it: SIGKILL is not a signal a client can pass on. */
  release(): void;
}

/** The most of a start client's error output that is kept: enough for the daemon's message, bounded whatever it prints. */
const START_STDERR_LIMIT = 64 * 1024;

/**
 * Starts a container created with `--interactive`, writing `input` to its
 * standard input and closing it, which is how a program too long for a
 * command line reaches `node -` with nothing mounted and no image built.
 *
 * `docker start --interactive` stays attached for as long as the container
 * runs, so this returns at once and the caller decides when the container is
 * up and releases the client. Everything the container prints is discarded
 * here; `docker logs` keeps its own copy.
 */
export function dockerStartWithInput(executable: string, containerId: string, input: string): InputStart {
  const child = spawn(executable, ['start', '--interactive', containerId], { shell: false, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let failed: string | undefined;
  let over = false;
  let stderr = '';
  const fail = (why: string): void => {
    failed ??= why;
  };
  writeStdin(child.stdin, input, (error) => {
    fail(`the program could not be written to the container's standard input: ${error.message}`);
    child.kill('SIGKILL');
  });
  child.stdout.resume();
  child.stderr.on('data', (chunk: Buffer) => {
    if (stderr.length < START_STDERR_LIMIT) stderr += chunk.toString('utf8').slice(0, START_STDERR_LIMIT - stderr.length);
  });
  child.on('error', (error: Error) => {
    over = true;
    fail(`${executable} could not be run: ${error.message}`);
  });
  child.on('close', (code) => {
    over = true;
    // A client this module killed reports a null code and is not a failure of the start.
    if (code !== null && code !== 0) fail(`docker start exited ${String(code)}: ${stderr.trim()}`);
  });
  return {
    failure: () => failed,
    ended: () => over,
    release: () => {
      child.kill('SIGKILL');
    },
  };
}

/** The longest command line Windows starts a process with, its terminator included (`CreateProcessW`). */
export const WINDOWS_COMMAND_LINE_LIMIT = 32767;

/** One argument as Node writes it into a Windows command line (libuv's `quote_cmd_arg`). */
function windowsQuoted(arg: string): string {
  if (arg === '') return '""';
  if (!/[ \t"]/u.test(arg)) return arg;
  if (!/["\\]/u.test(arg)) return `"${arg}"`;
  // Backslashes are literal unless a quote follows them, where each is doubled and the quote escaped; the closing quote counts as one.
  let out = '"';
  let slashes = 0;
  for (const ch of arg) {
    if (ch === '\\') {
      slashes += 1;
      continue;
    }
    out += '\\'.repeat(ch === '"' ? slashes * 2 + 1 : slashes) + ch;
    slashes = 0;
  }
  return `${out}${'\\'.repeat(slashes * 2)}"`;
}

/**
 * How many characters the command line for `executable` and `args` takes on
 * Windows, where every argument shares one string and a JSON value costs a
 * character more for each of its quotes. A process whose line reaches
 * `WINDOWS_COMMAND_LINE_LIMIT` does not start there, and no other host says
 * so (#207).
 */
export function windowsCommandLineLength(executable: string, args: readonly string[]): number {
  return [executable, ...args].map(windowsQuoted).join(' ').length;
}

export interface DaemonFacts {
  readonly osType: 'linux';
  readonly serverVersion: string;
  /** The context endpoint, e.g. `npipe:////./pipe/dockerDesktopLinuxEngine` or `unix:///var/run/docker.sock`. */
  readonly endpoint: string;
}

/** A local endpoint is a pipe or a socket on this machine; anything routed is remote. */
function isLocalEndpoint(endpoint: string): boolean {
  return endpoint.startsWith('unix://') || endpoint.startsWith('npipe://');
}

/**
 * Establishes what the daemon is, or refuses. There is no third outcome: a
 * provider that cannot reach a daemon, or reaches one that does not match
 * what `capabilities()` claims, must not be constructed at all. Skipping the
 * work it was going to do is the degrade I5 forbids.
 */
export async function probeDaemon(executable: string): Promise<DaemonFacts> {
  let info: CliResult;
  try {
    info = await dockerCli(executable, ['info', '--format', '{{.OSType}}|{{.ServerVersion}}|{{.Name}}']);
  } catch (error) {
    throw new DockerUnavailable(
      `LocalDockerProvider requires a Docker daemon and there is none: ${error instanceof Error ? error.message : String(error)}. ` +
        'The mount layer is where I1 is enforced, and it cannot be enforced without containers.',
    );
  }
  if (info.exitCode !== 0) {
    throw new DockerUnavailable(
      `LocalDockerProvider requires a running Docker daemon; \`${executable} info\` exited ${String(info.exitCode)}: ` +
        (info.stderr.trim() || info.stdout.trim()),
    );
  }

  const [osType, serverVersion] = info.stdout.trim().split('|');
  if (osType !== 'linux') {
    throw new DockerUnavailable(
      `LocalDockerProvider requires a Linux-container daemon; this one reports ${String(osType)}. ` +
        'The mount modes, --network none, and the cgroup limits this provider relies on are Linux behaviour, ' +
        'and claiming them against another daemon would be a claim without an enforcement.',
    );
  }
  if (serverVersion === undefined || serverVersion === '') {
    throw new DockerUnavailable(`\`${executable} info\` did not report a server version; the daemon's identity is unverified`);
  }

  const context = await dockerCli(executable, ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
  const endpoint = context.exitCode === 0 ? context.stdout.trim() : '';
  if (endpoint === '') {
    throw new DockerUnavailable(
      `\`${executable} context inspect\` did not report an endpoint, so this provider cannot tell a local daemon from a remote one, ` +
        'and it claims `remote: false`',
    );
  }
  if (!isLocalEndpoint(endpoint)) {
    throw new DockerUnavailable(
      `LocalDockerProvider declares \`remote: false\` but this context points at ${endpoint}. ` +
        'Provisioning on a remote worker is M4b; a provider that did it while claiming otherwise would break I8.',
    );
  }

  return { osType, serverVersion, endpoint };
}

/** The bridge option that leaves the host no address on a network (D-R21-09). */
export const ISOLATED_GATEWAY = 'com.docker.network.bridge.gateway_mode_ipv4=isolated';

/** How many times a network is asked for in all when the daemon refuses it over its addresses (#529, D-R135-01). */
export const NETWORK_ASKINGS = 3;
/** How long to wait before asking again for a network the daemon refused over its addresses. */
export const NETWORK_ASKING_PAUSE_MS = 1000;

/** The one daemon answer a network is asked for again after: a range it handed out overlaps another network's (#529). */
const OVERLAPPING_ADDRESSES = 'networks have overlapping IPv4';

/**
 * Whether an answer to `network rm <name>` says that network is not there to
 * remove: the daemon's own words for that name, or the older CLI's. Any other
 * "not found", of an endpoint or another network, says nothing about this one
 * (codex-4).
 */
function noSuchNetwork(answer: string, name: string): boolean {
  return answer.includes(`network ${name} not found`) || answer.includes(`No such network: ${name}`);
}

/** Which of a sandbox's networks is made: the internal one it joins, or the outbound bridge only its proxy or relay joins. */
export type SandboxNetworkKind = 'internal' | 'outbound';

export interface SandboxNetworkOptions {
  readonly kind?: SandboxNetworkKind;
  /** The pause between askings. Replaced only by a test, which has no second to spend. */
  readonly pause?: (ms: number) => Promise<void>;
}

/** A pause the caller waits on, so its timer holds the process open: an unref'd one would let a one-shot caller end mid-provision (gemini-2). */
function pauseFor(ms: number): Promise<void> {
  return new Promise((done) => {
    setTimeout(done, ms);
  });
}

/**
 * Creates a network a sandbox, its proxy or its relay joins, or refuses. Every
 * network this package makes is made here, so the rule below has one place.
 *
 * The daemon picks the addresses. One that answers that a range it picked
 * overlaps another network's has refused the network, not the request: the
 * network is asked for again, after a pause, up to `NETWORK_ASKINGS` times in
 * all, and then refused as before, with the count and the daemon's last answer
 * (#529). Every other answer is refused at once, after one asking. Whatever a
 * refused asking left under the name is removed before the next, and after the
 * last; the name is the sandbox's own, made from a fresh id, so nothing removed
 * is anybody else's. A network counts as made, in `created`, only once the
 * daemon made it.
 *
 * An internal network is created `--internal`, which removes the route out, but
 * on its own it leaves the host an address on the bridge, and a server bound to
 * every address on a Linux engine's host would sit one hop from the sandbox,
 * past every relay and proxy (codex-1, gemini-1). The isolated gateway mode
 * removes that address. An outbound network is an ordinary bridge: it is the
 * way out, and the sandbox is never on it.
 *
 * An internal network is then read back rather than trusted. An engine that
 * ignores the option, one that adds IPv6, or one that assigns a gateway anyway
 * is refused (I5), never left as a routed bridge with a warning. The name goes
 * into `created` before the check, so a caller's cleanup removes a network
 * that was made but refused.
 */
export async function createSandboxNetwork(
  run: (args: string[]) => Promise<string>,
  name: string,
  created: string[],
  labels: readonly string[] = [],
  options: SandboxNetworkOptions = {},
): Promise<void> {
  const kind = options.kind ?? 'internal';
  const pause = options.pause ?? pauseFor;
  const create =
    kind === 'internal'
      ? ['network', 'create', '--internal', '--driver', 'bridge', '--opt', ISOLATED_GATEWAY, ...labels, name]
      : ['network', 'create', '--driver', 'bridge', ...labels, name];
  for (let asking = 1; ; asking += 1) {
    try {
      await run(create);
      break;
    } catch (error) {
      const answer = error instanceof Error ? error.message : String(error);
      if (!answer.includes(OVERLAPPING_ADDRESSES)) throw error;
      await removeRefused(run, name, answer);
      if (asking >= NETWORK_ASKINGS) {
        throw new Error(
          `the daemon refused the network ${name} over its addresses each of the ${String(asking)} times it was asked for; its last answer: ${answer}`,
          { cause: error },
        );
      }
      await pause(NETWORK_ASKING_PAUSE_MS);
    }
  }
  created.push(name);
  if (kind === 'outbound') return;
  const shown = await run([
    'network', 'inspect', '--format',
    '{{json .IPAM.Config}}|{{.EnableIPv6}}|{{index .Options "com.docker.network.bridge.gateway_mode_ipv4"}}',
    name,
  ]);
  const [config = '', ipv6 = '', mode = ''] = shown.split('|');
  let gateways: string[];
  try {
    // A gateway in any shape but absent or empty is a gateway; one that is not a string is never read as none (gemini-7).
    gateways = (JSON.parse(config) as Array<{ Gateway?: unknown }>).map((c) =>
      c.Gateway === undefined || c.Gateway === '' ? '' : typeof c.Gateway === 'string' ? c.Gateway : JSON.stringify(c.Gateway),
    );
  } catch {
    gateways = ['unreadable'];
  }
  if (mode !== 'isolated' || ipv6 !== 'false' || gateways.some((g) => g !== '')) {
    throw new Error(
      `the network ${name} was created with the host on it (isolated gateway mode: ${JSON.stringify(mode)}, IPv6: ${JSON.stringify(ipv6)}, ` +
        `gateways: ${JSON.stringify(gateways)}); a sandbox on it could reach the host without its relay or proxy. ` +
        'This needs a Docker engine of 28.0 or later.',
    );
  }
}

/**
 * Removes what a refused asking left under the network's name, if it left
 * anything. A daemon that says there is no such network is the expected
 * answer. Any other failure refuses at once, with both answers: a network
 * that may still be there is never asked for again over it.
 */
async function removeRefused(run: (args: string[]) => Promise<string>, name: string, refusal: string): Promise<void> {
  try {
    await run(['network', 'rm', name]);
  } catch (error) {
    const answer = error instanceof Error ? error.message : String(error);
    if (noSuchNetwork(answer, name)) return;
    throw new Error(`the daemon refused the network ${name} (${refusal}), and what it left could not be removed: ${answer}`, { cause: error });
  }
}
