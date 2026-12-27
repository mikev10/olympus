/**
 * Sandbox: the ephemeral, agent-writable execution substrate. The mount table
 * is where I1 is physically enforced.
 */
export type SandboxHandle = string & { readonly __brand: 'SandboxHandle' };

export interface MountEntry {
  source: string;
  target: string;
  mode: 'ro' | 'rw';
}

/**
 * I1 enforced at the substrate: at most one rw mount, and if there is one, it
 * is the Workspace. `others` admits ro only, so a second rw mount has no slot;
 * the Workspace itself is rw for build and ro for verification, so the checks
 * run against a tree they cannot modify (I3). Implementations MUST reject
 * every table that violates this, MUST mount the Workspace with the mode the
 * table gives it, and MUST resolve symlinks and path escapes before mounting.
 */
export interface MountTable {
  workspace: MountEntry & { mode: 'rw' | 'ro' };
  readonly others: Array<MountEntry & { mode: 'ro' }>;
}

export interface EgressPolicy { mode: 'deny-all' | 'allowlist'; allow: string[]; }

/**
 * A model relay: a provider-owned endpoint that holds a credential the sandbox
 * never does, and forwards the sandbox's requests to one upstream with it
 * (A-P12-01).
 *
 * The spec names the credential and never carries it, because a `SandboxSpec`
 * is a record the runtime may keep and a secret in it is a secret in the
 * record. An implementation resolves `credential` against the credentials it
 * was constructed with.
 *
 * Implementations MUST keep the credential out of the sandbox — out of its
 * environment, its mounts, and every process it runs — and MUST refuse a relay
 * whose credential they were not given, whose `upstream` is not an `https`
 * origin, or whose `paths` is empty, rather than provision a sandbox whose
 * model calls fail later for a reason nothing recorded (I5). An implementation
 * that cannot keep a credential out of a process it runs MUST refuse every
 * spec that carries a relay.
 *
 * A relay is independent of `egress` (D-P12-02): under `deny-all` the sandbox
 * reaches the relay and nothing else. Under `allowlist` the relay is still the
 * only route to its upstream, so implementations MUST refuse an `egress.allow`
 * naming the upstream's host (D-P12-11).
 */
export interface RelaySpec {
  /**
   * The only origin the relay reaches: an `https` origin with no path,
   * `'https://api.example.com'`, or a local endpoint on the Docker host
   * (A-R21-01). The second is the only way a relay speaks `http`; a URL is
   * never read as local, whatever host it names.
   */
  upstream: string | LocalUpstream;
  /** The path prefixes forwarded, each a segment boundary. Every other path is refused. Never empty (D-P12-04). */
  paths: string[];
  /** The one request header the credential is written into. Every authentication header the client sent is discarded. */
  header: string;
  /**
   * How the credential is written into `header` (A-R6-02): `'raw'` as it is,
   * `'bearer'` as `Bearer <credential>`, `'none'` not at all, with the
   * client's value in `header` deleted (A-R21-02). Required, so no relay writes
   * a scheme its endpoint did not ask for; any other value is refused.
   */
  scheme: RelayScheme;
  /**
   * The name of a credential the provider holds, never a value; or `null`,
   * declaring the endpoint takes none (A-R21-02). `null` comes with the
   * `'none'` scheme and a local upstream, or the spec is refused. An absent
   * credential is refused, never read as none.
   */
  credential: string | null;
  /** The environment variable the provider sets in the sandbox to the relay's address, so no caller hard-codes it. */
  urlVariable: string;
  /**
   * What one driver call may spend through this relay (A-P13-01). The relay
   * counts what each response used and refuses every request once either
   * bound is reached, so a call begun under budget may end over it by at most
   * one call (D-P13-03). Each bound MUST be a positive finite number.
   */
  budget: RelayBudget;
  /** How the relay reads what a call used and prices it. A dialect the implementation does not know is refused (D-P13-06). */
  meter: RelayMeter;
  /**
   * The tools the API runs itself that a request through this relay may offer
   * (A-R56-01), derived by the driver from the task's grant. Empty grants none.
   * Under `'anthropic-messages'` a request whose `tools` name any typed tool
   * not listed here, or that carries `mcp_servers` or `container`, is refused
   * unsent; each use of a listed tool is charged its price. Implementations
   * MUST refuse a type they cannot count, and any entry under another dialect,
   * whose hosted tools are refused outright (D-P13-12).
   */
  serverTools: readonly ServerToolGrant[];
}

/** One server tool a relay forwards, by the exact `type` a request names (`'web_search_20250305'`), and what one use costs in US dollars, a non-negative finite number. */
export interface ServerToolGrant {
  type: string;
  perUseUsd: number;
}

/** How a relay writes its credential into the header its grant names. `'none'` writes nothing, and only with no credential (A-R21-02). */
export type RelayScheme = 'raw' | 'bearer' | 'none';

/**
 * A model endpoint listening on the Docker host, reached over `http` on
 * `port` (A-R21-01). The relay container alone is given the route; the
 * sandbox never is. A provider reaches only the ports its operator gave it.
 */
export interface LocalUpstream {
  local: 'docker-host';
  port: number;
}

/** One driver call's spending bounds. `maxTokens` sums all four token classes (D-P13-05). */
export interface RelayBudget {
  maxTokens: number;
  maxCostUsd: number;
}

/** The usage dialects a relay reads. Closed: one not here is refused (D-P13-06). */
export type RelayDialect = 'anthropic-messages' | 'openai-chat' | 'openai-responses';

/** US dollars per million tokens of each class. Each MUST be a non-negative finite number. */
export interface ModelPrice {
  inputPerMTok: number;
  outputPerMTok: number;
  cacheReadPerMTok: number;
  /** A cache write held five minutes. */
  cacheWritePerMTok: number;
  /** A cache write held an hour. A write whose duration the response does not report is charged at this price. */
  cacheWrite1hPerMTok: number;
  /**
   * The most output tokens the model can generate in one response: a positive
   * integer. Required for every model under `'openai-responses'`, where it is
   * the ceiling an unreadable answer is charged (A-R26-01). Ignored otherwise.
   */
  maxOutputTokens?: number;
}

/**
 * Where the usage sits in a response, and what each model costs. The dialect
 * is a closed union so a relay never guesses at a response it was not built to
 * read; a model absent from `prices` is refused before its request is sent.
 *
 * `'anthropic-messages'` is the Messages API (P13). `'openai-chat'` is the
 * OpenAI-compatible chat-completions API (A-R6-01): a `POST` to a granted path
 * ending `/chat/completions` is metered, and its usage is `prompt_tokens`,
 * `completion_tokens`, and `prompt_tokens_details.cached_tokens`. The cache
 * write prices are never charged under it, as the dialect reports no writes.
 *
 * `'openai-responses'` is OpenAI's Responses API (A-R26-01): a `POST` to a
 * granted path ending `/responses` is metered and a `GET` is free. Its usage
 * is `input_tokens` (less `input_tokens_details.cached_tokens`, counted as
 * cache reads) and `output_tokens`, from the body or from a stream's
 * `response.completed` event. The ceiling is the larger of the model's
 * `maxOutputTokens`, which every priced model must name, and the request's
 * `max_output_tokens`. It reports no cache writes. A request offering a tool
 * the API runs itself, naming a service tier other than `default`, or naming a
 * stored prompt is refused unsent: each is billed outside the token usage the
 * meter reads (D-P13-12).
 */
export interface RelayMeter {
  dialect: RelayDialect;
  /** Keyed by the exact model name a request carries. Never empty. */
  prices: Readonly<Record<string, ModelPrice>>;
}

/**
 * What a sandbox's relay counted, read by `destroy` after the sandbox stopped
 * (A-P13-02). `unmetered` is a sandbox with no relay, stated rather than
 * reported as zero, so a caller never presents an uncounted call as free.
 *
 * `exhausted` is the first reason the relay stopped forwarding, or `'none'`;
 * `refused` counts the requests the meter refused, the budget's refusals and
 * an unpriced model's among them.
 */
export type MeterReading =
  | { readonly kind: 'unmetered' }
  | {
      readonly kind: 'metered';
      readonly calls: number;
      readonly inputTokens: number;
      readonly outputTokens: number;
      readonly cacheReadTokens: number;
      readonly cacheWriteTokens: number;
      readonly costUsd: number;
      readonly exhausted: 'none' | 'tokens' | 'cost' | 'unreadable';
      readonly refused: number;
    };

/**
 * One connection the egress proxy decided (A-P14-02): `opened` for an
 * absolute-form `http://` request it permitted to be forwarded, `tunnelled`
 * for a `CONNECT` it permitted to be joined, `refused` for either kind to a
 * host outside the allowlist, or for any request with no readable host. The
 * verdict is the proxy's decision, logged before it acts on it: a permitted
 * connection whose upstream then fails is still `opened` or `tunnelled`, and
 * the client is answered 502. `host` is null when the request named none.
 * `at` is the proxy's own clock when it decided.
 */
export interface EgressConnection {
  readonly verdict: 'opened' | 'tunnelled' | 'refused';
  readonly host: string | null;
  readonly at: string;
}

/** Every connection a sandbox's proxy decided, in the order it logged them, or `none` for a sandbox with no proxy. */
export type EgressLog =
  | { readonly kind: 'none' }
  | { readonly kind: 'proxied'; readonly connections: readonly EgressConnection[] };

/** What `destroy` read from a sandbox's sidecars after they stopped (A-P13-02, A-P14-02). */
export interface Teardown {
  readonly meter: MeterReading;
  readonly egress: EgressLog;
}

export interface SandboxSpec {
  image: string;
  mounts: MountTable;
  egress: EgressPolicy;
  limits: { cpus: number; memoryMb: number; pids: number; wallClockMs: number };
  /**
   * Who the container's commands run as. Required, so a provider can match the
   * container to the workspace it was handed: a bind mount carries the host's
   * ownership through unchanged, and a workspace another uid owns is read-only
   * to the task. Where the host enforces that ownership an implementation MUST
   * refuse a rw workspace this user cannot write, never mount it and let the
   * task fail quietly (I5, A-P6-04).
   */
  user: { uid: number; gid: number };
  /** A model relay beside the sandbox, or none. Absent means the sandbox holds no route to one. */
  relay?: RelaySpec;
}

export interface ExecResult { exitCode: number; stdout: string; stderr: string; durationMs: number; }

/**
 * Per-command options. `env` exists so a value can reach a process inside the
 * sandbox without becoming a mount: a secret on the mount table is a file the
 * agent can read, copy, and exfiltrate for the sandbox's whole life, and a
 * secret in a prompt is a secret the model has seen. It does not make a value
 * confidential from the task — every process the command starts can read it,
 * and later ones through `/proc` (D-P5-20) — so a model credential is not
 * passed this way; it stays in a relay (`RelaySpec`).
 *
 * Implementations MUST keep the value out of every argument vector, on the
 * host and in the guest alike, because an argv is world-readable in a process
 * table. They MUST refuse a name that is not a plain environment-variable name
 * and a value that is absent, rather than running the command without it: a
 * command that silently loses its credential fails somewhere later, for a
 * reason nothing in the evidence explains (I5).
 *
 * `stdin` is written to the command's standard input, UTF-8, and the stream is
 * then closed. It exists so a behavioral scenario can feed its process input
 * without a shell wrapper inside the container, which would put part of the
 * scenario where the code under test can reach it (A-P8-02). Omitted, the
 * command has no standard input attached. An implementation that cannot
 * deliver the bytes MUST refuse rather than run the command without them.
 */
export interface ExecOptions {
  readonly env?: Readonly<Record<string, string>>;
  readonly stdin?: string;
  /**
   * Start the command and return once it has started, with no output; it runs
   * until it exits or the sandbox ends. It exists so an HTTP scenario can start
   * the server it probes (A-P11-02). The result's exit code is the start's,
   * not the command's. An implementation MUST refuse it together with `stdin`,
   * which a detached command cannot be handed, and one that cannot detach MUST
   * refuse rather than run the command to completion.
   */
  readonly detach?: boolean;
}

/** One request a probe sends. `path` begins with `/`; the host is always the sandbox's own loopback. */
export interface ProbeExchange {
  readonly method: string;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

/**
 * What a probe is asked to do (A-P11-01). A port and never a URL: the probe
 * reaches the sandbox's loopback and no other host, so it cannot be pointed
 * anywhere the sandbox could not already reach.
 */
export interface ProbeRequest {
  readonly port: number;
  /** How long the port has to accept a connection before the probe gives up and sends nothing. */
  readonly readyWithinMs: number;
  /** Sent in order, one at a time, each on its own connection. */
  readonly exchanges: readonly [ProbeExchange, ...ProbeExchange[]];
}

/**
 * What the probe saw for one request, and nothing it decided. `oversized` is a
 * response whose body passed the cap, reported without a body rather than
 * with a truncated one a comparison could mistake for the whole.
 */
export type ProbeObservation =
  | { readonly kind: 'response'; readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: string }
  | { readonly kind: 'oversized'; readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly limitBytes: number }
  | { readonly kind: 'no-response'; readonly reason: string };

/**
 * `ready: false` means the port never accepted a connection within
 * `readyWithinMs`, and `observations` is empty because nothing was sent.
 * Otherwise there is one observation per exchange, in order.
 */
export interface ProbeResult {
  readonly ready: boolean;
  readonly observations: readonly ProbeObservation[];
  readonly durationMs: number;
}

/**
 * The element a browser step names, by what a person sees and never by
 * markup (A-R3-02): a role and its accessible name, the label of a form
 * field, or visible text. A locked scenario is written before `build`, so it
 * cannot know the markup the agent will choose (I3).
 */
export type BrowseTarget =
  | { readonly role: string; readonly name: string }
  | { readonly label: string }
  | { readonly text: string };

/** One thing the browser is asked to do. `path` begins with `/`; the host is always the sandbox's own loopback. */
export type BrowseStep =
  | { readonly do: 'goto'; readonly path: string }
  | { readonly do: 'click'; readonly target: BrowseTarget }
  | { readonly do: 'fill'; readonly target: BrowseTarget; readonly value: string }
  | { readonly do: 'press'; readonly key: string }
  | { readonly do: 'observe'; readonly target: BrowseTarget };

/**
 * What a browser is asked to do (A-R3-02). A port and never a URL, as
 * `ProbeRequest` is: the browser reaches the sandbox's loopback and no other
 * host, and no field here could name one.
 */
export interface BrowseRequest {
  readonly port: number;
  /** How long the port has to accept a connection before the browser gives up and does nothing. */
  readonly readyWithinMs: number;
  /** Done in order, on one page. */
  readonly steps: readonly [BrowseStep, ...BrowseStep[]];
}

/**
 * What was on the page for one `observe` step, and nothing the browser
 * decided. `matched` is how many elements the target named; `visible`,
 * `hidden`, `text`, and `value` describe the element only when that is
 * exactly one, and are `false`, `false`, empty, and `null` otherwise, so none
 * is ever one element picked from several. `not-reached` is an observation an
 * earlier step that could not be done kept from being made.
 *
 * `visible` and `hidden` are each true only where the browser itself reports
 * it, with the browser scrolled to the element (A-R134-01). `text` and
 * `value` are read there too, once what the page does on being scrolled to
 * has been drawn:
 *
 * - `visible`: the element is rendered with an area, its whole box is inside
 *   the viewport and unclipped, nothing is drawn over any part of it, no
 *   effect on it or an ancestor changes how it is drawn, its own content is
 *   not cut by its own box, and its text and value did not change while it
 *   was read.
 * - `hidden`: nothing of the element can be rendered, neither itself nor any
 *   element inside it, or it is rendered with an area and none of its box is
 *   left once the page's clipping and the viewport are applied.
 *
 * An element that is neither is one the browser cannot vouch for either way:
 * partly covered or clipped, under another element however transparent,
 * under an ancestor that is rotated, filtered or less than fully opaque,
 * larger than the viewport, without an area or a box of its own, hidden
 * while an element inside it is shown, or with its content cut by its own
 * box. The two are never both true.
 *
 * Both facts are about the element's own box as the browser composes the
 * page. Text that overflows a box of no area, text indented out of its box,
 * text in the background's colour, what the element's own descendants or
 * pseudo-elements draw over it, and a child placed outside its parent's box
 * are beyond them in either direction; only pixels settle those.
 */
export type BrowseObservation =
  | {
      readonly kind: 'observed';
      readonly matched: number;
      readonly visible: boolean;
      readonly hidden: boolean;
      readonly text: string;
      readonly value: string | null;
      readonly path: string;
      readonly title: string;
    }
  | { readonly kind: 'not-reached'; readonly reason: string };

/** A host the page asked for and was refused. `navigation` is true when the document itself tried to go there. */
export interface BrowseBlockedHost {
  readonly host: string;
  readonly requests: number;
  readonly navigation: boolean;
}

/**
 * `ready: false` means the port never accepted a connection within
 * `readyWithinMs`; nothing was done and `observations` is empty. Otherwise
 * there is one observation for each `observe` step, in order. `failedStep` is
 * the first step that could not be done, by its index in the request, or
 * `null`. `browser.image` is the content ID of the image the browser ran
 * from, and `name` and `version` are read from the running browser.
 */
export interface BrowseResult {
  readonly ready: boolean;
  readonly observations: readonly BrowseObservation[];
  readonly failedStep: { readonly index: number; readonly reason: string } | null;
  readonly blocked: readonly BrowseBlockedHost[];
  readonly browser: { readonly name: string; readonly version: string; readonly image: string };
  readonly durationMs: number;
}

/**
 * I8: every capability claimed here needs an executable conformance assertion
 * (packages/conformance) that fails when the capability is removed.
 *
 * A type alias rather than an interface, for the reason `DriverCapabilities`
 * gives: an interface can be reopened from another compilation unit, and a
 * capability added that way is invisible to the program that holds the
 * registry equal to this type's keys.
 */
export type SandboxCapabilities = {
  computerUse: boolean; gpu: boolean; os: 'linux' | 'macos'; persistent: boolean; remote: boolean;
};

/** One request `relayCall` posts to a sandbox's model relay (A-R6-05). `path` begins with `/`; `body` is sent as it is. */
export interface RelayCallRequest {
  readonly path: string;
  readonly body: string;
}

/** What the relay answered: its status and its body, unread. */
export interface RelayCallResult {
  readonly status: number;
  readonly body: string;
}

/** One view to open (A-R32-03): the port on the sandbox's loopback, and how long it has to accept a connection. */
export interface ViewRequest {
  readonly port: number;
  readonly readyWithinMs: number;
}

/** One read through a view. `path` is the path and query, beginning with `/`; nothing else of a request is the caller's. */
export interface ViewRead {
  readonly method: 'GET' | 'HEAD';
  readonly path: string;
}

/**
 * What the sandbox's server answered, as bytes. `oversized` is a body past
 * the provider's cap, with none of it; `no-response` is no complete answer.
 * Every field is the product's: data, never an instruction (I7).
 */
export type ViewAnswer =
  | { readonly kind: 'response'; readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: Uint8Array }
  | { readonly kind: 'oversized'; readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly limitBytes: number }
  | { readonly kind: 'no-response'; readonly reason: string };

/** An open view of one port of a sandbox's loopback (A-R32-03). */
export interface SandboxView {
  /** Forwards one read; reads are taken in order, one at a time. Refused once the view or its sandbox has ended. */
  read(request: ViewRead): Promise<ViewAnswer>;
  /** Ends the view and removes its client. The sandbox is left as it is. */
  close(): Promise<void>;
  /** Resolves, and never rejects, when the view can answer no more, with why. */
  readonly ended: Promise<string>;
}

/** `ready: false` when the port accepted no connection in the time given; no client is left. */
export type ViewOpening = { readonly ready: true; readonly view: SandboxView } | { readonly ready: false };

/**
 * M1 implements a local Docker provider only. Remote workers and pools arrive
 * later behind this same interface.
 */
export interface SandboxProvider {
  readonly id: string;
  provision(spec: SandboxSpec): Promise<SandboxHandle>;
  /**
   * Runs `cmd` with the Workspace as its working directory, so a path
   * relative to it names a file in the tree. Implementations MUST set it
   * themselves rather than rely on an image's own default, which a check's
   * pinned argument vector cannot see and a different image changes.
   */
  exec(h: SandboxHandle, cmd: string[], options?: ExecOptions): Promise<ExecResult>;
  /**
   * Sends HTTP requests to the sandbox's own loopback from a client the
   * sandbox's processes cannot reach: one that shares the sandbox's network
   * and not its filesystem or process tree, so what it observed is not the
   * product's report of itself (A-P11-01). Optional: a provider that cannot
   * put the client out of the product's reach omits it, and a set built on
   * that provider names `behavioral:http` unavailable. An implementation MUST
   * connect to the sandbox's loopback and nothing else, MUST charge the call
   * to the sandbox's wall-clock budget as `exec` does, and MUST refuse a call
   * on an ended sandbox.
   */
  probe?(h: SandboxHandle, request: ProbeRequest): Promise<ProbeResult>;
  /**
   * Drives a browser through `request.steps` against the sandbox's own
   * loopback, from a browser the sandbox's processes cannot reach: one that
   * shares the sandbox's network and not its filesystem or process tree, so
   * what it saw is not the product's report of itself (A-R3-01). It observes
   * and decides nothing. Optional, for the reason `probe` is: a provider that
   * cannot put the browser out of the product's reach omits it, and a set
   * built on that provider names `behavioral:browser` unavailable. An
   * implementation MUST drive the sandbox's own loopback and refuse every
   * request to another host, MUST charge the call to the sandbox's wall-clock
   * budget as `exec` does, and MUST refuse a call on an ended sandbox.
   */
  browse?(h: SandboxHandle, request: BrowseRequest): Promise<BrowseResult>;
  /**
   * Opens a read-only view of one port of the sandbox's own loopback, for a
   * person to look at what the sandbox serves (A-R32-03). Optional, for the
   * reason `probe` is: a provider that cannot put the client out of the
   * product's reach omits it, and opening a view on that provider is refused.
   * An implementation MUST read from a client that shares the sandbox's
   * network and not its filesystem or process tree; MUST connect to the
   * sandbox's loopback at `request.port` and to nothing else; MUST forward
   * `GET` and `HEAD` alone, with no body, no upgrade, and no header of the
   * caller's; MUST return the body as the bytes the server sent, up to a cap
   * it states, and say where a body passed it; MUST publish no port and
   * create no network or route; MUST carry its ownership label on what it
   * starts; MUST remove the client when the view closes or the sandbox ends;
   * and MUST refuse to open on, or read from, an ended sandbox.
   */
  openView?(h: SandboxHandle, request: ViewRequest): Promise<ViewOpening>;
  /**
   * Posts one request to the sandbox's model relay from a client the
   * sandbox's processes cannot replace: one in the relay's own container, whose
   * root is read-only, so the answer is the relay's and not a program the task
   * wrote (A-R6-05). The call is metered as any request to the relay is.
   * Optional: a provider that cannot put the client out of the task's reach
   * omits it, and a driver that makes its model calls from the host side
   * refuses such a provider. An implementation MUST refuse a sandbox with no
   * relay, MUST charge the call to the sandbox's wall-clock budget as `exec`
   * does, and MUST refuse a call on an ended sandbox.
   */
  relayCall?(h: SandboxHandle, request: RelayCallRequest): Promise<RelayCallResult>;
  /**
   * Ends the sandbox and returns what its relay counted and what its egress
   * proxy decided, each read after the sidecar stopped so nothing spends or
   * connects after the read (D-P13-07, D-P14-03). A sandbox with no relay
   * returns `meter: { kind: 'unmetered' }`, and one with no proxy
   * `egress: { kind: 'none' }`. A provider that had a relay or a proxy and
   * cannot read its record MUST throw rather than return a reading, and MUST
   * still tear the sidecar down.
   */
  destroy(h: SandboxHandle): Promise<Teardown>;
  capabilities(): SandboxCapabilities;
}
