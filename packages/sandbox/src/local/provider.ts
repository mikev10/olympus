/**
 * LocalDockerProvider: the SandboxProvider contract over a local Docker
 * daemon. This is the substrate every other package's safety rests on, so
 * every control the SandboxSpec names is either applied to the container or
 * the provision is refused. There is no path through this file that returns a
 * handle to a sandbox with fewer controls than were asked for.
 *
 * The container is started detached with a keep-alive command and each
 * `exec()` is a `docker exec` into it, so the mount table, the network mode,
 * and the cgroup limits are set once, by `docker run`, and cannot be varied
 * per command afterwards.
 */
import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { resolve as resolvePath } from 'node:path';
import type {
  BrowseRequest, BrowseResult, EgressLog, ExecOptions, ExecResult, MeterReading, ProbeRequest, ProbeResult, RelayCallRequest, RelayCallResult, SandboxCapabilities, SandboxHandle, SandboxProvider, SandboxSpec, Teardown,
  ViewAnswer, ViewOpening, ViewRead, ViewRequest,
} from '../types.js';
import { CliOutputExceeded, CliTimeout, dockerCli, probeDaemon, type DaemonFacts } from './docker.js';
import { checkEgress, type EgressPlan } from './egress.js';
import { mountArgument, mountTable, resolveMounts, type ResolvedMount } from './mounts.js';
import { canCreateIn } from './ownership.js';
import { checkProbeRequest, probeRunArgs, readProbeOutput } from './probe.js';
import { imageId } from './image.js';
import { checkViewRead, checkViewRequest, ViewClient, viewOver, viewRunArgs, watchContainer } from './view.js';
import { BROWSER_IMAGE, browseProgram, browseRunArgs, checkBrowseRequest, readBrowseOutput } from './browse.js';
import { EGRESS_PROXY_IMAGE, PROXY_ALIAS, PROXY_PORT, readEgress, startProxy, stopProxy, type AppliedProxy, type ProxyOptions } from './proxy.js';
import { labelArgs, ownerLabelArgs } from './labels.js';
import { refuse, SandboxRefusal, withLeftovers } from './refusal.js';
import {
  CREDENTIAL_NAME,
  RELAY_ALIAS,
  RELAY_CALL_SOURCE,
  RELAY_URL,
  checkRelay,
  readMeter,
  startRelay,
  stopRelay,
  type AppliedRelay,
  type RelayOptions,
  type RelayPlan,
} from './relay.js';

/**
 * A POSIX keep-alive. `sleep infinity` is a GNU and BusyBox extension, and a
 * loop that sleeps in bounded steps runs on any shell; the wall-clock budget,
 * not this number, is what ends the container.
 */
const KEEP_ALIVE = 'while :; do sleep 3600; done';

/** How long the lifecycle commands themselves may take. Distinct from the sandbox's own budget. */
const LIFECYCLE_TIMEOUT_MS = 120_000;

export interface LocalDockerOptions {
  /**
   * Host directories the Vault owns. No mount may be one, sit inside one, or
   * contain one, at any mode. Required and not defaulted: a provider that
   * defaulted this to an empty list would enforce I1 against nothing, and the
   * caller that forgot would never find out.
   */
  readonly vaultPaths: readonly string[];
  /** The Docker executable. Defaults to `docker` on PATH. */
  readonly executable?: string;
  /**
   * The image the egress proxy runs on. Defaults to the digest this package
   * pins. Overridable so an air-gapped host can name a mirror of the same
   * image, not so a different filter can be substituted: the proxy's behaviour
   * is `PROXY_SOURCE`, which this image is handed and runs.
   */
  readonly proxyImage?: string;
  /**
   * The credentials this provider may hand to a model relay, by name. A
   * `SandboxSpec` names one in `relay.credential` and never carries a value;
   * a name that is not here is refused at provisioning. Absent means no
   * credentials, and every spec that asks for a relay is refused (I4: a
   * credential not given is not available).
   *
   * The values go to relay containers and nowhere else: never to a sandbox,
   * never into an argument vector, and never into `appliedControls()`.
   */
  readonly credentials?: Readonly<Record<string, string>>;
  /**
   * Extra root certificates, PEM, a relay trusts beside the public ones, for
   * an upstream a private authority signed. Not a way to turn verification
   * off: the upstream's certificate is always checked against its name.
   */
  readonly relayTrust?: string;
  /**
   * The ports on the Docker host a relay may reach, for a model endpoint
   * listening there (A-R21-03). A spec's local upstream on any other port is
   * refused at provisioning, and absent or empty refuses every local upstream
   * (I4: a route not given is not available). The route is the relay
   * container's alone; no sandbox is given it.
   */
  readonly dockerHostPorts?: readonly number[];
  /**
   * The most bytes of stdout and stderr together one command or probe may
   * print. Past it the sandbox is ended and the call refused, never answered
   * with what was read so far (D-P8-15). Defaults to 64 MiB; a value that is
   * not a positive integer is refused at construction.
   */
  readonly maxOutputBytes?: number;
  /**
   * Docker labels put on every container and network this provider creates:
   * the sandbox, its egress proxy, its relay, and their networks (#19). What
   * a run leaves when its teardown never ran is found by them, not by a name
   * prefix a neighbour shares. A key outside Docker's lower-case reverse-DNS
   * form, under a prefix Docker reserves, or a value with a control character
   * is refused at construction. Absent means none but the provider's own
   * ownership label, which every object carries and no caller may set (#260).
   */
  readonly labels?: Readonly<Record<string, string>>;
}

/**
 * What the provider applied for egress. A discriminated union, so the mode
 * that was asked for and the evidence that it was applied cannot drift apart:
 * `deny-all` can only carry `network: 'none'`, and `allowlist` cannot exist
 * without the proxy that enforces it.
 */
export type AppliedEgress =
  | {
      readonly mode: 'deny-all';
      /**
       * The Docker network mode. `none` is `deny-all` applied: a loopback
       * interface and nothing else, enforced by the kernel. The literal is
       * load-bearing — only this branch can carry it, so a sandbox that
       * records `network: 'none'` is a sandbox that was given it.
       */
      readonly network: 'none';
    }
  | {
      readonly mode: 'deny-all';
      /**
       * The per-sandbox internal network the relay created. It carries the
       * sandbox and the relay and nothing else, and no default route, so the
       * one endpoint the sandbox reaches is the relay (D-P12-02). A `deny-all`
       * with no relay is the branch above, unchanged.
       */
      readonly network: string;
      readonly relay: AppliedRelay;
    }
  | {
      readonly mode: 'allowlist';
      /**
       * The per-sandbox internal network. Created `--internal`, so a container
       * on it has no default route at all and every address off the subnet is
       * unreachable at the kernel, whatever the process believes.
       */
      readonly network: string;
      /** The hosts the proxy will open a connection to, normalised as it matches them. Every other host is refused. */
      readonly allow: readonly string[];
      /**
       * The filtering proxy this sandbox's only route out passes through.
       *
       * `proxy.internalNetwork` is the same string as `network` above, and the
       * suite asserts it. They are kept apart because they are two facts that
       * coincide rather than one written twice: `network` is the mode the
       * *sandbox* container was given, which is what `'none'` is in the other
       * branch, and `proxy.internalNetwork` is a network the *proxy* created
       * and will remove. Either record read alone is complete.
       */
      readonly proxy: AppliedProxy;
      /** The relay on the same internal network, when the spec asked for one. */
      readonly relay?: AppliedRelay;
    };

/** The relay one sandbox was given, or `undefined`. */
export function relayOf(egress: AppliedEgress): AppliedRelay | undefined {
  return 'relay' in egress ? egress.relay : undefined;
}

/**
 * What the provider actually applied to one container. Recorded rather than
 * assumed: "egress is denied" is a claim, and this is the evidence for it,
 * readable by an auditor and by the conformance suite.
 */
export interface AppliedControls {
  readonly containerId: string;
  readonly mounts: readonly ResolvedMount[];
  /** What was applied for egress, and the evidence for it: the network mode, and for an allowlist the hosts and the proxy that enforces them. */
  readonly egress: AppliedEgress;
  readonly limits: SandboxSpec['limits'];
  /** `performance.now()` reading past which the sandbox is over its wall-clock budget. */
  readonly deadline: number;
  /** The exact argv `docker run` was given, so a reviewer can reproduce the container. */
  readonly runArgs: readonly string[];
}

/** How a sandbox ended: whether everything it was given was removed, and what its relay counted. */
interface Ended {
  readonly removal: Error | undefined;
  /** The relay's reading, `unmetered` without one, or why it could not be read. */
  readonly reading: MeterReading | Error;
  /** The proxy's decisions, `none` without one, or why they could not be read (D-P14-03). */
  readonly egress: EgressLog | Error;
}

interface Sandbox {
  readonly controls: AppliedControls;
  /** Set once the budget is spent or the container is destroyed, so a later exec says why rather than failing obscurely. */
  ended?: string;
  /**
   * Destroys the container when the wall-clock budget expires, whether or not
   * anyone calls `exec` again. Cleared when the sandbox ends by another route.
   */
  timer?: NodeJS.Timeout | undefined;
  /**
   * The one in-flight removal. The wall-clock timer and an `exec` that
   * outlives its budget both expire at the same instant and both want the
   * container gone, so without this they issue two concurrent `docker rm`
   * calls for the same container: the second returns as soon as the first has
   * marked it, while removal is still in progress, and a caller that checks
   * immediately afterwards still finds it. One promise, awaited by whoever
   * arrives second.
   */
  ending?: Promise<Ended> | undefined;
  /**
   * Set by the first `destroy`. A sandbox its wall clock ended is still
   * destroyed once, and that call returns the reading taken when it ended; a
   * second `destroy` is refused (D-P13-14).
   */
  destroyed?: boolean;
  /**
   * The names of probe and browser containers whose call is still running.
   * Removed before the sandbox's own container when it ends, so none outlives
   * the namespace it joined (D-P11-02).
   */
  readonly probes: Set<string>;
}

function checkLimits(limits: SandboxSpec['limits']): void {
  const named: Array<[string, number]> = [
    ['cpus', limits.cpus],
    ['memoryMb', limits.memoryMb],
    ['pids', limits.pids],
    ['wallClockMs', limits.wallClockMs],
  ];
  for (const [name, value] of named) {
    if (!Number.isFinite(value) || value <= 0) {
      refuse('limits', `limits.${name} must be a finite positive number, not ${String(value)}; an unbounded sandbox is refused, not granted`);
    }
  }
  if (!Number.isInteger(limits.memoryMb) || !Number.isInteger(limits.pids)) {
    refuse('limits', 'limits.memoryMb and limits.pids must be whole numbers; Docker takes no fraction of a megabyte or of a process');
  }
}

function checkUser(user: SandboxSpec['user']): void {
  const ids: Array<[string, unknown]> = [['uid', user.uid], ['gid', user.gid]];
  for (const [name, value] of ids) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      refuse('user', `user.${name} must be a whole number of zero or more, not ${String(value)}; a container needs a user it can be matched to its workspace by`);
    }
  }
}

/**
 * Whether the host carries a bind mount's ownership into the container
 * unchanged. A Linux host does, so a container user that is neither the
 * owner nor in the group of a directory without a world-write bit cannot
 * write it. Docker Desktop's file sharing on macOS and Windows maps every
 * container user onto the host user, so there is no ownership to mismatch.
 */
const HOST_ENFORCES_OWNERSHIP = process.platform === 'linux';

/**
 * I5: a rw workspace the container's user cannot write is refused here. Mounted
 * as it is, every write the task attempts fails, and the run reads as a model
 * that chose not to act rather than a mount the runtime got wrong (A-P6-04).
 */
async function checkWorkspaceWritable(workspace: ResolvedMount, user: SandboxSpec['user']): Promise<void> {
  if (workspace.mode !== 'rw' || !HOST_ENFORCES_OWNERSHIP || user.uid === 0) return;
  const facts = await stat(workspace.source);
  if (!canCreateIn(facts, user)) {
    refuse(
      'user',
      `the workspace ${workspace.declared} is owned by ${String(facts.uid)}:${String(facts.gid)} with mode ${(facts.mode & 0o777).toString(8)}, ` +
        `which uid ${String(user.uid)} gid ${String(user.gid)} cannot create entries in (that takes write and search); a task handed it could not change anything, so it is refused rather than mounted`,
    );
  }
}

/**
 * The proxy environment variables the sandbox is given under an allowlist.
 *
 * They are a convenience for the process inside, not the control: the control
 * is that the internal network carries no default route, so a process that
 * ignores or unsets every one of these reaches nothing at all. Loopback is
 * exempted so a container talking to itself does not take a detour through a
 * proxy that would refuse it.
 */
function proxyEnvironment(relay: boolean): string[] {
  const url = `http://${PROXY_ALIAS}:${String(PROXY_PORT)}`;
  // The relay is reached directly on the internal network. Sent to the proxy, a
  // model call would be refused as a host nobody allowlisted.
  const loopback = relay ? `localhost,127.0.0.1,::1,${RELAY_ALIAS}` : 'localhost,127.0.0.1,::1';
  return [
    '--env', `HTTP_PROXY=${url}`,
    '--env', `http_proxy=${url}`,
    '--env', `HTTPS_PROXY=${url}`,
    '--env', `https_proxy=${url}`,
    '--env', `NO_PROXY=${loopback}`,
    '--env', `no_proxy=${loopback}`,
  ];
}

/**
 * A plain environment-variable name: a letter or underscore, then letters,
 * digits, and underscores. Narrower than POSIX allows, deliberately — a name
 * outside this set is far more likely to be a caller building `NAME=value`
 * into the key than a variable anyone meant to set.
 */
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Turns the names and values a caller asked for into `docker exec` flags and
 * an environment for the `docker` process itself.
 *
 * `-e NAME` with no `=value` makes the CLI read that name from its own
 * environment, so the value travels through the daemon API and appears in no
 * argument vector — not the one this process spawns, and not the one the
 * command runs under inside the container. A secret in an argv is readable by
 * anything that can list processes, and a credential is exactly what this
 * exists to carry.
 *
 * Every refusal here is the fail-closed one (I5): a command that lost its
 * credential does not fail where the credential was lost. It fails later,
 * inside the model runner, with a message about authentication that says
 * nothing about the provider having dropped it.
 */
function environmentPassthrough(env: Readonly<Record<string, string>> | undefined): {
  flags: string[];
  values: Record<string, string> | undefined;
} {
  if (env === undefined) return { flags: [], values: undefined };
  const names = Object.keys(env);
  if (names.length === 0) return { flags: [], values: undefined };

  const flags: string[] = [];
  const values: Record<string, string> = {};
  for (const name of names) {
    if (!ENV_NAME.test(name)) {
      refuse('environment', `${JSON.stringify(name)} is not an environment variable name; a name is a letter or underscore followed by letters, digits, and underscores`);
    }
    // `noUncheckedIndexedAccess` makes this `string | undefined`, which is the
    // honest type: a caller can pass an explicit `undefined` as easily as omit
    // a key, and both must refuse rather than send an empty value through.
    const value = env[name];
    if (value === undefined) {
      refuse('environment', `${name} was named in ExecOptions.env with no value; the command was not started rather than run without it`);
    }
    flags.push('--env', name);
    values[name] = value;
  }
  return { flags, values };
}

function runArgsFor(spec: SandboxSpec, mounts: readonly ResolvedMount[], name: string, egress: AppliedEgress, labels: readonly string[]): string[] {
  const args = ['run', '--detach', '--init', '--name', name, ...labels, '--network', egress.network, '--user', `${String(spec.user.uid)}:${String(spec.user.gid)}`];
  // Every exec inherits it: a command runs in the workspace, never in whatever directory the image left set.
  args.push('--workdir', spec.mounts.workspace.target);
  const relay = relayOf(egress);
  if (egress.mode === 'allowlist') args.push(...proxyEnvironment(relay !== undefined));
  // The relay's address, not a secret: the credential is in the relay, and this is where to find it.
  if (relay !== undefined) args.push('--env', `${relay.urlVariable}=${RELAY_URL}`);
  for (const mount of mounts) args.push('--mount', mountArgument(mount));
  args.push(
    '--cpus', String(spec.limits.cpus),
    '--memory', `${String(spec.limits.memoryMb)}m`,
    '--pids-limit', String(spec.limits.pids),
    '--entrypoint', 'sh',
    spec.image,
    '-c', KEEP_ALIVE,
  );
  return args;
}

/**
 * The credentials a provider holds, checked once at construction. A name a
 * relay spec could not match exactly, or a value with nothing in it, is
 * refused here rather than at the first provision that names it.
 */
function heldCredentials(credentials: Readonly<Record<string, string>> | undefined): ReadonlyMap<string, string> {
  const held = new Map<string, string>();
  if (credentials === undefined) return held;
  for (const [name, value] of Object.entries(credentials)) {
    if (!CREDENTIAL_NAME.test(name)) {
      refuse('relay', `the credential name ${JSON.stringify(name)} is not lower-case letters, digits, and interior hyphens`);
    }
    // The type says string, but a value read from an unset environment variable arrives as undefined.
    if (typeof value !== 'string' || value.trim() === '') {
      refuse('relay', `the credential ${JSON.stringify(name)} has no value; a relay started with it would forward unauthenticated`);
    }
    held.set(name, value);
  }
  return held;
}

/** The Docker host ports a provider was given, checked once at construction: each an integer port, or the provider is refused. */
function heldPorts(ports: readonly number[] | undefined): ReadonlySet<number> {
  if (ports === undefined) return new Set();
  if (!Array.isArray(ports) || !ports.every((port) => Number.isInteger(port) && port >= 1 && port <= 65535)) {
    refuse('relay', `dockerHostPorts must be integer ports from 1 to 65535, not ${JSON.stringify(ports)}`);
  }
  return new Set(ports);
}

export class LocalDockerProvider implements SandboxProvider {
  readonly id = 'local-docker';

  readonly #executable: string;
  readonly #vaultPaths: readonly string[];
  readonly #daemon: DaemonFacts;
  readonly #proxyImage: string;
  #browserImageId: Promise<string> | undefined;
  readonly #credentials: ReadonlyMap<string, string>;
  readonly #relayTrust: string | undefined;
  readonly #hostPorts: ReadonlySet<number>;
  /** Passed to `dockerCli` only when policy set one: the default lives there alone, where a test runs it (codex-2). */
  readonly #outputCap: { readonly maxOutputBytes?: number };
  readonly #labels: readonly string[];
  readonly #sandboxes = new Map<SandboxHandle, Sandbox>();

  private constructor(
    executable: string,
    vaultPaths: readonly string[],
    daemon: DaemonFacts,
    proxyImage: string,
    credentials: ReadonlyMap<string, string>,
    relayTrust: string | undefined,
    hostPorts: ReadonlySet<number>,
    maxOutputBytes: number | undefined,
    labels: readonly string[],
  ) {
    this.#executable = executable;
    this.#vaultPaths = vaultPaths;
    this.#daemon = daemon;
    this.#proxyImage = proxyImage;
    this.#credentials = credentials;
    this.#relayTrust = relayTrust;
    this.#hostPorts = hostPorts;
    this.#outputCap = maxOutputBytes === undefined ? {} : { maxOutputBytes };
    this.#labels = labels;
  }

  /** The relay runs on the proxy's image: both are Node source run by `node`. */
  get #relayOptions(): RelayOptions {
    return { executable: this.#executable, image: this.#proxyImage, timeoutMs: LIFECYCLE_TIMEOUT_MS, labels: this.#labels };
  }

  /** The options the proxy's own lifecycle commands run under. */
  get #proxyOptions(): ProxyOptions {
    return { executable: this.#executable, image: this.#proxyImage, timeoutMs: LIFECYCLE_TIMEOUT_MS, labels: this.#labels };
  }

  /**
   * The only way to build one. The daemon is probed first and the provider is
   * not constructed unless it is there, runs Linux containers, and is local —
   * the three things `capabilities()` goes on to claim. A provider that
   * existed without a daemon would have to answer `capabilities()` with a
   * guess, and every assertion built on it would be asserting the guess.
   */
  static async create(options: LocalDockerOptions): Promise<LocalDockerProvider> {
    // The ownership label is on everything, asked or not: a run killed before its teardown is found by it (#260).
    const labels = Object.freeze([...ownerLabelArgs(), ...labelArgs(options.labels)]);
    const executable = options.executable ?? 'docker';
    const daemon = await probeDaemon(executable);
    const credentials = heldCredentials(options.credentials);
    const hostPorts = heldPorts(options.dockerHostPorts);
    const vaultPaths = options.vaultPaths.map((path) => resolvePath(path));
    const trust = options.relayTrust === undefined || options.relayTrust.trim() === '' ? undefined : options.relayTrust;
    const maxOutputBytes = options.maxOutputBytes;
    if (maxOutputBytes !== undefined && (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes <= 0)) {
      refuse('limits', `maxOutputBytes must be a positive integer; ${String(maxOutputBytes)} bounds nothing`);
    }
    return new LocalDockerProvider(executable, vaultPaths, daemon, options.proxyImage ?? EGRESS_PROXY_IMAGE, credentials, trust, hostPorts, maxOutputBytes, labels);
  }

  /** What the probe established about the daemon behind this provider. */
  daemon(): DaemonFacts {
    return this.#daemon;
  }

  /** What was applied to one sandbox. Throws for a handle this provider did not issue. */
  appliedControls(h: SandboxHandle): AppliedControls {
    return this.#require(h).controls;
  }

  async provision(spec: SandboxSpec): Promise<SandboxHandle> {
    if (spec.image.trim() === '') refuse('image', 'SandboxSpec.image is empty; there is no image to run');
    const plan = checkEgress(spec.egress);
    const relayPlan = spec.relay === undefined ? undefined : checkRelay(spec.relay, new Set(this.#credentials.keys()), this.#hostPorts);
    if (plan.mode === 'allowlist' && relayPlan !== undefined && plan.hosts.includes(relayPlan.upstreamHost)) {
      // The proxy would be a second route to the host the relay exists to be the only route to.
      // Both are the runtime's to choose, and a spec that chose both contradicts itself (external review, codex-2).
      refuse(
        'relay',
        `egress.allow names ${relayPlan.upstreamHost}, the relay's upstream host. The relay is the sandbox's only route to its upstream, ` +
          'and an allowlist that also reaches it is a route around the grant; the spec is refused rather than half-applied.',
      );
    }
    checkLimits(spec.limits);
    checkUser(spec.user);

    // Re-validated rather than trusted: the table may have been built by a cast, parsed from a
    // document, or handed over by JavaScript, in which case the type-level guarantee never ran.
    const table = mountTable({ workspace: spec.mounts.workspace, others: spec.mounts.others });
    const mounts = await resolveMounts(table, this.#vaultPaths);
    const workspace = mounts.find((mount) => mount.target === table.workspace.target);
    // resolveMounts returns one entry per table entry, the workspace among them.
    if (workspace === undefined) refuse('mount', 'the resolved mount table has no workspace');
    await checkWorkspaceWritable(workspace, spec.user);

    // I10: no Greek name in code, container names included. This one reaches `docker ps`.
    const id = randomUUID();
    const name = `sandbox-${id}`;
    const egress = await this.#applyEgress(id, plan, relayPlan);
    try {
      return await this.#start(spec, mounts, name, egress);
    } catch (error) {
      // Whatever refused, the proxy, the relay, and their networks were created for a sandbox that
      // does not exist. They go with it: a leaked route out is worse than the failure that caused it,
      // and one that would not go is reported beside that failure, never instead of it or not at all.
      const failed = withLeftovers(error, await this.#stopSidecars(egress));
      throw failed instanceof SandboxRefusal ? new SandboxRefusal(failed.layer, failed.message, name) : failed;
    }
  }

  /**
   * Starts the proxy an allowlist needs and the relay a spec asked for, or
   * nothing at all.
   *
   * `deny-all` without a relay is untouched: no network is created, nothing is
   * started, and the container is given `--network none` exactly as before.
   * `deny-all` with a relay puts the sandbox on an internal network that
   * carries the relay alone (D-P12-02). Starting a proxy beside a sandbox
   * entitled to no egress would put a route out next to the one policy that
   * asked for none, and nothing here does.
   */
  async #applyEgress(id: string, plan: EgressPlan, relayPlan: RelayPlan | undefined): Promise<AppliedEgress> {
    if (plan.mode === 'deny-all') {
      if (relayPlan === undefined) return { mode: 'deny-all', network: 'none' };
      const relay = await this.#startRelay(id, relayPlan, undefined);
      return { mode: 'deny-all', network: relay.internalNetwork, relay };
    }
    let proxy: AppliedProxy;
    try {
      proxy = await startProxy(id, plan.hosts, this.#proxyOptions);
    } catch (error) {
      // I5: an allowlist this provider could not stand up is a refusal. There is no fallback to
      // deny-all, which breaks the run silently, and none to a routed network, which hands the
      // whole of it to a policy that asked for a subset.
      refuse(
        'egress',
        'the egress allowlist could not be enforced, so no sandbox was provisioned: ' +
          (error instanceof Error ? error.message : String(error)),
      );
    }
    if (relayPlan === undefined) return { mode: 'allowlist', network: proxy.internalNetwork, allow: plan.hosts, proxy };
    let relay: AppliedRelay;
    try {
      relay = await this.#startRelay(id, relayPlan, { internal: proxy.internalNetwork, outbound: proxy.outboundNetwork });
    } catch (error) {
      throw withLeftovers(error, await stopProxy(proxy, this.#proxyOptions));
    }
    return { mode: 'allowlist', network: proxy.internalNetwork, allow: plan.hosts, proxy, relay };
  }

  /**
   * Starts a relay, or refuses. The credential is read from this provider's
   * own map here and handed to the relay container alone; `checkRelay` has
   * already refused a name the map does not hold.
   */
  async #startRelay(id: string, plan: RelayPlan, shared: { internal: string; outbound: string } | undefined): Promise<AppliedRelay> {
    // A declared null is none (A-R21-02); `checkRelay` allowed it only for a local upstream.
    const credential = plan.credential === null ? null : this.#credentials.get(plan.credential);
    if (credential === undefined) refuse('relay', `the credential ${JSON.stringify(plan.credential)} is not held by this provider`);
    try {
      return await startRelay(id, plan, credential, this.#relayTrust, shared, this.#relayOptions);
    } catch (error) {
      refuse(
        'relay',
        'the model relay could not be started, so no sandbox was provisioned: ' + (error instanceof Error ? error.message : String(error)),
      );
    }
  }

  /** Removes the relay and then the proxy, in that order: the proxy's networks cannot go while the relay is on them. */
  async #stopSidecars(egress: AppliedEgress): Promise<Error | undefined> {
    const relay = relayOf(egress);
    const relayFailure = relay === undefined ? undefined : await stopRelay(relay, this.#relayOptions);
    const proxyFailure = egress.mode === 'allowlist' ? await stopProxy(egress.proxy, this.#proxyOptions) : undefined;
    return relayFailure ?? proxyFailure;
  }

  async #start(spec: SandboxSpec, mounts: readonly ResolvedMount[], name: string, egress: AppliedEgress): Promise<SandboxHandle> {
    const args = runArgsFor(spec, mounts, name, egress, this.#labels);
    const started = await dockerCli(this.#executable, args, { timeoutMs: LIFECYCLE_TIMEOUT_MS });
    if (started.exitCode !== 0) {
      refuse('image', `docker run exited ${String(started.exitCode)} for image ${spec.image}: ${started.stderr.trim() || started.stdout.trim()}`);
    }
    const containerId = started.stdout.trim();
    if (containerId === '') refuse('image', 'docker run reported no container id, so there is no sandbox to hand back');

    // A container that exits immediately — a shell-less image, a bad entrypoint — would otherwise
    // hand back a handle whose every exec fails obscurely.
    const running = await dockerCli(this.#executable, ['inspect', '--format', '{{.State.Running}}', containerId], {
      timeoutMs: LIFECYCLE_TIMEOUT_MS,
    });
    if (running.stdout.trim() !== 'true') {
      // Best effort: the refusal below is the reason the caller needs, and a container that
      // never started is not one this provider is handing out a handle to.
      await this.#remove(containerId);
      refuse('image', `the container from image ${spec.image} was not running after start; it needs a POSIX shell at \`sh\` to hold itself open`);
    }

    const handle = containerId as SandboxHandle;
    const sandbox: Sandbox = {
      controls: {
        containerId,
        mounts,
        egress,
        limits: { ...spec.limits },
        deadline: performance.now() + spec.limits.wallClockMs,
        runArgs: Object.freeze([...args]),
      },
      probes: new Set(),
    };
    this.#sandboxes.set(handle, sandbox);

    // The budget has to be enforced by something that runs on its own. Checking it inside `exec`
    // bounds only sandboxes somebody keeps calling: a task that starts a background process and
    // is never exec'd again would outlive its limit entirely, which is the whole thing the limit
    // exists to prevent. Review finding 2.
    const timer = setTimeout(() => {
      void this.#expire(sandbox, spec.limits.wallClockMs);
    }, spec.limits.wallClockMs);
    // The runtime is a service (I9), and a pending timer must never be the reason its process
    // stays alive. An unref'd timer still fires for as long as the process is running.
    timer.unref();
    sandbox.timer = timer;
    return handle;
  }

  async exec(h: SandboxHandle, cmd: string[], options: ExecOptions = {}): Promise<ExecResult>  {
    const sandbox = this.#require(h);
    if (sandbox.ended !== undefined) refuse('lifetime', `sandbox ${h} has ended: ${sandbox.ended}`);
    if (cmd.length === 0) refuse('handle', 'the command is empty; there is nothing to run');
    const detach = options.detach === true;
    if (detach && options.stdin !== undefined) refuse('probe', 'a detached command cannot be handed stdin; it would run without it');
    const passthrough = environmentPassthrough(options.env);

    const remaining = await this.#remaining(sandbox, h);
    try {
      const result = await dockerCli(
        this.#executable,
        // `--interactive` keeps the container process's stdin attached to the one `docker` is given
        // (A-P8-02). Without it the bytes would reach the CLI and stop there, and the command would
        // run as if it had been handed nothing.
        ['exec', ...(detach ? ['--detach'] : []), ...(options.stdin === undefined ? [] : ['--interactive']), ...passthrough.flags, sandbox.controls.containerId, ...cmd],
        {
          timeoutMs: remaining,
          ...this.#outputCap,
          ...(passthrough.values === undefined ? {} : { env: passthrough.values }),
          ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
        },
      );
      return { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr, durationMs: result.durationMs };
    } catch (error) {
      return await this.#overBudget(sandbox, h, error);
    }
  }

  /**
   * Sends a scenario's requests from a probe container in the sandbox's
   * network namespace (A-P11-01, D-P11-01). The probe is started for this
   * call and removed when it returns; the time it takes is the sandbox's, so a
   * probe that outlives the budget ends the sandbox as a command would.
   */
  async probe(h: SandboxHandle, request: ProbeRequest): Promise<ProbeResult> {
    const sandbox = this.#require(h);
    if (sandbox.ended !== undefined) refuse('lifetime', `sandbox ${h} has ended: ${sandbox.ended}`);
    checkProbeRequest(request);
    const remaining = await this.#remaining(sandbox, h);
    const name = `probe-${randomUUID()}`;
    sandbox.probes.add(name);
    try {
      const result = await dockerCli(this.#executable, probeRunArgs(name, sandbox.controls.containerId, this.#proxyImage, this.#labels), {
        timeoutMs: remaining,
        ...this.#outputCap,
        stdin: JSON.stringify(request),
      });
      if (result.exitCode !== 0) {
        throw new Error(`the probe exited ${String(result.exitCode)}: ${result.stderr.trim() || result.stdout.trim()}`);
      }
      return readProbeOutput(result.stdout, request.exchanges.length);
    } catch (error) {
      return await this.#overBudget(sandbox, h, error);
    } finally {
      sandbox.probes.delete(name);
    }
  }

  /**
   * Drives a browser through a scenario's steps from a container in the
   * sandbox's network namespace (A-R3-01). The browser is started for this
   * call and removed when it returns; the time it takes is the sandbox's, the
   * pull of an image the engine does not hold included, so a browser that
   * outlives the budget ends the sandbox as a command would.
   */
  async browse(h: SandboxHandle, request: BrowseRequest): Promise<BrowseResult> {
    const sandbox = this.#require(h);
    if (sandbox.ended !== undefined) refuse('lifetime', `sandbox ${h} has ended: ${sandbox.ended}`);
    checkBrowseRequest(request);
    const image = await this.#browserImage();
    // Read again, through a fresh lookup the compiler has not narrowed: the sandbox may have ended while the image was being pulled.
    const { ended } = this.#require(h);
    if (ended !== undefined) refuse('lifetime', `sandbox ${h} has ended: ${ended}`);
    const remaining = await this.#remaining(sandbox, h);
    const name = `browse-${randomUUID()}`;
    sandbox.probes.add(name);
    try {
      const result = await dockerCli(this.#executable, browseRunArgs(name, sandbox.controls.containerId, image, this.#labels), {
        timeoutMs: remaining,
        ...this.#outputCap,
        stdin: browseProgram(request),
      });
      if (result.exitCode !== 0) {
        throw new Error(`the browser exited ${String(result.exitCode)}: ${(result.stderr.trim() || result.stdout.trim()).slice(0, 2000)}`);
      }
      return readBrowseOutput(result.stdout, request, image);
    } catch (error) {
      return await this.#overBudget(sandbox, h, error);
    } finally {
      sandbox.probes.delete(name);
    }
  }

  /**
   * The content ID of the browser image, read once and pulled by digest when
   * the engine does not hold it. The container is started from the ID, so the
   * image a result names is the image that ran. A failed read is not kept: the
   * next call asks again.
   */
  #browserImage(): Promise<string> {
    this.#browserImageId ??= imageId(BROWSER_IMAGE, { executable: this.#executable, pull: true }).catch((error: unknown) => {
      this.#browserImageId = undefined;
      throw error;
    });
    return this.#browserImageId;
  }

  /**
   * Opens a view of one port of the sandbox's loopback (A-R32-03). The client
   * is one container for the life of the view, in the sandbox's network
   * namespace and in nothing else of it. It is named among the sandbox's
   * probes, so ending the sandbox removes it, and the sandbox's own wall
   * clock is the longest a view can last.
   */
  async openView(h: SandboxHandle, request: ViewRequest): Promise<ViewOpening> {
    const sandbox = this.#require(h);
    if (sandbox.ended !== undefined) refuse('lifetime', `sandbox ${h} has ended: ${sandbox.ended}`);
    checkViewRequest(request);
    await this.#remaining(sandbox, h);
    const name = `view-${randomUUID()}`;
    sandbox.probes.add(name);
    const client = new ViewClient(this.#executable, viewRunArgs(name, sandbox.controls.containerId, this.#proxyImage, this.#labels, request));
    let closing: Promise<void> | undefined;
    const close = (): Promise<void> => {
      closing ??= (async () => {
        const left = await this.#removeClient(name);
        client.release();
        await client.ended;
        if (left !== undefined) throw left;
        sandbox.probes.delete(name);
      })();
      return closing;
    };
    let ready: boolean;
    try {
      const said: unknown = JSON.parse(await client.line());
      ready = typeof said === 'object' && said !== null && (said as { ready?: unknown }).ready === true;
    } catch (error) {
      const { ended } = this.#require(h);
      await close();
      if (ended !== undefined) refuse('lifetime', `sandbox ${h} has ended: ${ended}`);
      throw error;
    }
    if (!ready) {
      await close();
      return { ready: false };
    }
    // The client outlives a container that stopped on its own, and reads it as a server that is not there. The daemon says which (D-R32-03).
    const endIfStopped = async (): Promise<void> => {
      if (this.#require(h).ended !== undefined || closing !== undefined) return;
      if (!(await this.#running(sandbox.controls.containerId).catch(() => false))) await this.#end(sandbox, 'its container stopped');
    };
    const watch = watchContainer(this.#executable, sandbox.controls.containerId);
    // A removal that failed is found again by whoever destroys the sandbox.
    watch.stopped.then(endIfStopped).catch(() => undefined);
    void client.ended.then(() => { watch.release(); });
    const refuseEnded = async (): Promise<void> => {
      const { ended } = this.#require(h);
      if (ended === undefined && closing === undefined) return;
      // Its removal can be told here before the process that held it has closed. Whoever is refused finds `ended` settled.
      client.release();
      await client.ended;
      if (ended !== undefined) refuse('lifetime', `sandbox ${h} has ended: ${ended}`);
      refuse('view', 'the view has been closed');
    };
    const read = async (asked: ViewRead): Promise<ViewAnswer> => {
      checkViewRead(asked);
      await refuseEnded();
      let outcome: Awaited<ReturnType<ViewClient['ask']>>;
      try {
        outcome = await client.ask(asked);
      } catch (error) {
        await refuseEnded();
        throw error;
      }
      if (outcome.sent && outcome.answer.kind === 'no-response') {
        await endIfStopped();
        await refuseEnded();
      }
      return outcome.answer;
    };
    return { ready: true, view: viewOver(client, read, close) };
  }

  /**
   * Removes a view's client and does not return until it is gone. A client
   * that exited is being removed by the daemon already, which refuses a second
   * removal while the first runs, so what is asked is whether it is still
   * there, and not whether this removal was the one that did it.
   */
  async #removeClient(name: string): Promise<Error | undefined> {
    const failed = await this.#remove(name);
    if (failed === undefined) return undefined;
    for (let i = 0; i < 50; i += 1) {
      const held = await dockerCli(this.#executable, ['ps', '--all', '--quiet', '--filter', `name=^/?${name}$`], { timeoutMs: LIFECYCLE_TIMEOUT_MS });
      if (held.exitCode === 0 && held.stdout.trim() === '') return undefined;
      await new Promise((resolve) => { setTimeout(resolve, 100); });
    }
    return failed;
  }

  /** Whether the daemon holds this container and says it is running. */
  async #running(containerId: string): Promise<boolean> {
    const said = await dockerCli(this.#executable, ['inspect', '--format', '{{.State.Running}}', containerId], { timeoutMs: LIFECYCLE_TIMEOUT_MS });
    return said.exitCode === 0 && said.stdout.trim() === 'true';
  }

  /**
   * Posts one request to the sandbox's relay from inside the relay container
   * (A-R6-05): read-only, with no capabilities, and out of the sandbox's
   * filesystem and process tree, so nothing the task wrote answers in the
   * relay's place. The time it takes is the sandbox's, as an `exec`'s is.
   */
  async relayCall(h: SandboxHandle, request: RelayCallRequest): Promise<RelayCallResult> {
    const sandbox = this.#require(h);
    if (sandbox.ended !== undefined) refuse('lifetime', `sandbox ${h} has ended: ${sandbox.ended}`);
    const relay = relayOf(sandbox.controls.egress);
    if (relay === undefined) refuse('relay', `sandbox ${h} was provisioned without a model relay; there is nothing to call`);
    if (!request.path.startsWith('/')) refuse('relay', `the relay call's path ${JSON.stringify(request.path)} does not begin with /`);
    const remaining = await this.#remaining(sandbox, h);
    try {
      const result = await dockerCli(
        this.#executable,
        ['exec', '--interactive', relay.containerId, 'node', '--eval', RELAY_CALL_SOURCE, request.path],
        { timeoutMs: remaining, ...this.#outputCap, stdin: request.body },
      );
      if (result.exitCode !== 0) {
        throw new Error(`the relay call exited ${String(result.exitCode)}: ${result.stderr.trim() || result.stdout.trim()}`);
      }
      let answer: unknown;
      try {
        answer = JSON.parse(result.stdout);
      } catch {
        answer = undefined;
      }
      if (typeof answer !== 'object' || answer === null) {
        throw new Error(`the relay call printed ${JSON.stringify(result.stdout.slice(0, 200))}, not a status and a body`);
      }
      const { status, body } = answer as { status?: unknown; body?: unknown };
      if (typeof status !== 'number' || typeof body !== 'string') {
        throw new Error(`the relay call printed ${JSON.stringify(result.stdout.slice(0, 200))}, not a status and a body`);
      }
      return { status, body };
    } catch (error) {
      return await this.#overBudget(sandbox, h, error);
    }
  }

  /** What is left of the sandbox's wall clock, or a refusal that ends it when nothing is. */
  async #remaining(sandbox: Sandbox, h: SandboxHandle): Promise<number> {
    const remaining = sandbox.controls.deadline - performance.now();
    if (remaining <= 0) {
      const budget = String(sandbox.controls.limits.wallClockMs);
      await this.#end(sandbox, `its wall-clock budget of ${budget}ms was already spent`);
      refuse('lifetime', `sandbox ${h} is past its wall-clock limit of ${budget}ms; the command was not started`);
    }
    return remaining;
  }

  /**
   * Rethrows anything but a timeout or an output overrun; either ends the
   * sandbox and refuses. Killing the `docker exec` client does not stop the
   * command inside the container, so the container goes, and with it the
   * command (D-P8-15).
   */
  async #overBudget(sandbox: Sandbox, h: SandboxHandle, error: unknown): Promise<never> {
    if (error instanceof CliOutputExceeded) {
      const cap = String(error.maxOutputBytes);
      const { removal } = await this.#end(sandbox, `a command printed more than ${cap} bytes`);
      if (removal !== undefined) {
        refuse('output', `sandbox ${h} ran a command that printed more than ${cap} bytes, and could not be destroyed: ${removal.message}`);
      }
      refuse('output', `sandbox ${h} ran a command that printed more than ${cap} bytes; it was killed with its sandbox, and none of its output is returned`);
    }
    if (!(error instanceof CliTimeout)) throw error;
    const budget = String(sandbox.controls.limits.wallClockMs);
    // The budget is the sandbox's, not the command's: the container goes with it, so nothing
    // left running inside outlives the limit that was supposed to bound it.
    const { removal } = await this.#end(sandbox, `it exceeded its wall-clock limit of ${budget}ms`);
    if (removal !== undefined) {
      // The breach is still the headline, but a container that outlived its budget *and*
      // could not be removed is worse than one that was, and must not be reported as less.
      refuse('lifetime', `sandbox ${h} exceeded its wall-clock limit of ${budget}ms and could not be destroyed: ${removal.message}`);
    }
    refuse('lifetime', `sandbox ${h} exceeded its wall-clock limit of ${budget}ms and was destroyed`);
  }

  /**
   * Ends the sandbox and returns what its relay counted (D-P13-07). A sandbox
   * its wall clock already ended returns the reading taken then: the call it
   * served spent money whether or not it finished in time, and the runtime
   * records it either way (D-P13-14).
   */
  async destroy(h: SandboxHandle): Promise<Teardown> {
    const sandbox = this.#require(h);
    if (sandbox.destroyed === true) refuse('lifetime', `sandbox ${h} has already ended: ${sandbox.ended ?? 'it was destroyed'}`);
    sandbox.destroyed = true;
    const left = (error: unknown): never => {
      // What is left is still the caller's to remove, so the handle takes another destroy (R32's review, codex-2).
      sandbox.destroyed = false;
      sandbox.ending = undefined;
      throw error;
    };
    const { removal, reading, egress } = await this.#end(sandbox, 'it was destroyed').catch(left);
    if (removal !== undefined) return left(removal);
    if (reading instanceof Error) throw reading;
    if (egress instanceof Error) throw egress;
    return { meter: reading, egress };
  }

  /**
   * Each value is asserted against a provisioned container by the conformance
   * registry (I8), so flipping one here without changing what the provider
   * does fails the suite. `persistent` is true because one container serves
   * every exec; the others are false or `linux` because `create()` refused to
   * build a provider for which they were not.
   */
  capabilities(): SandboxCapabilities {
    return { computerUse: false, gpu: false, os: this.#daemon.osType, persistent: true, remote: false };
  }

  #require(h: SandboxHandle): Sandbox {
    const sandbox = this.#sandboxes.get(h);
    if (sandbox === undefined) refuse('handle', `${h} is not a handle this provider issued`);
    return sandbox;
  }

  /**
   * Ends a sandbox and keeps its record. The record is not deleted, for two
   * reasons: a later call then says the sandbox ended and why, instead of
   * "unknown handle" for a container the runtime itself destroyed; and
   * `appliedControls()` keeps answering afterwards, so what was enforced on a
   * sandbox outlives the sandbox and can still be read when the run is
   * audited. Returns the removal failure rather than throwing it, so a caller
   * that is already refusing for a better reason can decide which to report.
   */
  async #end(sandbox: Sandbox, why: string): Promise<Ended> {
    // Whoever gets here second awaits the first removal rather than starting another, and so
    // does not return until the container is actually gone.
    if (sandbox.ending !== undefined) return sandbox.ending;
    sandbox.ended = why;
    if (sandbox.timer !== undefined) {
      clearTimeout(sandbox.timer);
      sandbox.timer = undefined;
    }
    sandbox.ending = this.#dismantle(sandbox.controls, sandbox.probes);
    return sandbox.ending;
  }

  /**
   * Removes everything one sandbox was given: the container, its relay, and
   * under an allowlist the proxy container, and the networks either created.
   *
   * The proxy goes with the sandbox it serves and with nothing else. A proxy
   * that outlived its sandbox would be a route out with no workload behind it
   * and nobody watching it, and the assertion that counts leaked containers is
   * there to make that a failing test rather than a thing somebody notices in
   * `docker ps` a week later.
   */
  async #dismantle(controls: AppliedControls, probes: ReadonlySet<string>): Promise<Ended> {
    // Probes first: each is in the container's namespace, and none may outlive it (D-P11-02).
    // A probe that already finished removed itself, so a failure here is not reported.
    await Promise.all([...probes].map((name) => this.#remove(name)));
    // Then the container: a network still holding an endpoint cannot be removed, and a meter read
    // while the sandbox runs can be overtaken by a process still calling the relay (D-P13-07).
    const container = await this.#remove(controls.containerId);
    // And again: a client the daemon was still creating when the first removal ran joined the namespace after it,
    // and a client does not end with its sandbox (D-R32-03).
    // One still on the daemon after this is reported: it is a container this sandbox left behind.
    const [client] = (await Promise.all([...probes].map((name) => this.#removeClient(name)))).filter((left) => left !== undefined);
    const relay = relayOf(controls.egress);
    let reading: MeterReading | Error = { kind: 'unmetered' };
    if (relay !== undefined) {
      try {
        reading = await readMeter(relay, this.#relayOptions);
      } catch (error) {
        // Kept, not thrown: the relay is still torn down below, and `destroy` reports this.
        reading = new Error(`the model relay's meter could not be read: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    let egress: EgressLog | Error = { kind: 'none' };
    if (controls.egress.mode === 'allowlist') {
      try {
        egress = await readEgress(controls.egress.proxy, this.#proxyOptions);
      } catch (error) {
        // Kept, not thrown, as the meter's is: the proxy is still torn down below, and `destroy` reports this.
        egress = new Error(`the egress proxy's decisions could not be read: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const sidecars = await this.#stopSidecars(controls.egress);
    return { removal: container ?? client ?? sidecars, reading, egress };
  }

  /**
   * The wall-clock timer firing. Nothing is waiting on this call, so a removal
   * failure has no caller to refuse: it is recorded on the sandbox, where the
   * next `exec` or `destroy` reports it, rather than raised as an unhandled
   * rejection.
   */
  async #expire(sandbox: Sandbox, budgetMs: number): Promise<void> {
    if (sandbox.ending !== undefined) return;
    const { removal } = await this.#end(sandbox, `it exceeded its wall-clock limit of ${String(budgetMs)}ms`);
    if (removal !== undefined) {
      sandbox.ended = `it exceeded its wall-clock limit of ${String(budgetMs)}ms and could not be destroyed: ${removal.message}`;
    }
  }

  async #remove(containerId: string): Promise<Error | undefined> {
    const removed = await dockerCli(this.#executable, ['rm', '--force', '--volumes', containerId], {
      timeoutMs: LIFECYCLE_TIMEOUT_MS,
    });
    if (removed.exitCode === 0) return undefined;
    return new Error(`docker rm exited ${String(removed.exitCode)} for container ${containerId}: ${removed.stderr.trim()}`);
  }
}
