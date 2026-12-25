# @olympus-ai/sandbox

## 5.1.0

No changes in this release.

## 5.0.1

No changes in this release.

## 5.0.0

### Minor Changes

- 22079d2: A-P6-04: `SandboxSpec` gains a required `user: { uid, gid }`, the user a
  container's commands run as. `LocalDockerProvider` passes `--user` and, on a
  Linux host, refuses a rw workspace that user cannot write, with the new
  refusal layer `user`, rather than mounting it and letting the task fail
  quietly. A malformed uid or gid is refused the same way. `StubSandboxProvider`
  declares that it ignores the user. The driver's test harness names the image's
  `node` user. Pays `I5.workspace-is-writable-by-the-task`.
- 90779a3: A-P8-02: `ExecOptions` gains `stdin`. The bytes are written to the command's
  standard input, UTF-8, and the stream is closed; omitted, the command has no
  standard input attached, as before. `LocalDockerProvider` passes
  `--interactive` and writes to the `docker` process it spawns;
  `StubSandboxProvider` writes to its local child. A command that exits without
  reading its input still reports its own result, and any other failure to
  deliver the bytes refuses the command rather than running it without them.
- 0023602: R14: a model tier per station and escalation (A-R14-01, A-R14-02). `CapabilityScope` gains `tierByStation` and `escalation`, both required; `core` resolves a call's tier with `tierFor`. Under a granted escalation the line raises a task's tier one step per `afterFailedGates` failed gates, up to the ceiling, and records each step as a `tier-escalated` decision. The reviewer is seated against every model that built the reviewed tasks. The line prices each call's relay for the model it resolved and no other, and the Claude Code driver maps tiers to exact model ids and pins every model setting the CLI reads to the call's model. `dockerCli` bounds the output it holds, 64 MiB by default, and `LocalDockerProvider` ends a sandbox whose command prints past it, refusing at the new `output` layer. Pays `I2.relay-bound-to-tier-model` and `I9.sandbox-output-is-bounded`.
- 88ce19c: A-S1-02: `MountTable.workspace` admits `mode: 'ro'` as well as `'rw'`, so
  verification can run against a tree the checks cannot modify. I1 at the
  substrate is restated: at most one mount may be rw, and if one is, it is the
  workspace; `others` still admits ro only. The skeleton's line mounts the
  workspace rw for build and ro for verify. `I1.mount-table-single-rw` is
  rewritten for the restated invariant and was shown failing on a two-rw table
  and on an rw entry in `others`; the pending `I1.mount-layer-enforcement` now
  also requires a provider to honour the workspace mode. The stub provider
  declares that it does not.
- 2eef652: Initial type contracts for the v2 runtime: runs and tasks, the driver contract,
  policy, stations, the Vault, integrity checks, the sandbox mount table, the
  trigger envelope, and stack adapters. Types only; no implementation.
- c49adf3: P10: the sandbox egress allowlist. `EgressPolicy.mode: 'allowlist'` is enforced
  rather than refused, which reverses D-P2-07.
  
  A container under an allowlist reaches the hosts the policy names and nothing
  else. Two mechanisms, and the order matters:
  
  - **The routing table.** The sandbox joins one Docker network created
    `--internal`, which leaves the container with no default route at all. Every
    address off that subnet answers `Network unreachable` from the kernel. There
    is nothing to bypass because there is no second path to take, and a process
    that unsets every proxy environment variable reaches nothing.
  - **The proxy.** The only other thing on that network is a filtering proxy,
    separately attached to a second bridge network where its own route out lives.
    The sandbox is never on that network and nothing forwards between the two:
    the proxy terminates the connection and opens its own. It allows or refuses
    by host and reads nothing inside the connection — `CONNECT` is a blind
    tunnel, and TLS is never terminated, inspected, or re-originated.
  
  The proxy is a Node script this package carries, handed to a digest-pinned
  image with `node --eval`: one argv element, no shell, no mount, no build step,
  `--read-only` and `--cap-drop ALL`. The filter is a file in the repository that
  a reviewer reads and a test mutates, not a config dialect interpreted by a
  binary nobody here has read.
  
  - **`appliedControls()` records what was applied.** `network: 'none'` becomes
    `egress`, a discriminated union: the `deny-all` branch carries the literal
    `'none'` and nothing else, and the `allowlist` branch carries the internal
    network, the normalised hosts, and the proxy with the argv it was started
    with. `deny-all` cannot carry a network name and `allowlist` cannot exist
    without the proxy that enforces it.
  - **The host grammar D-P3-08 deferred lands here**, in the unit that can
    enforce it. An entry is a hostname, an IPv4 address, or an IPv6 address;
    anything the proxy cannot match exactly is refused by name, because a grant
    it cannot honour applied anyway allows or denies a host nobody wrote.
  - **An empty `allow` under `allowlist` is refused**, as neither deny-all nor
    allow-all — the rule `validateToolGrants` follows for an empty inventory. The
    proxy fails closed on the same condition independently and exits rather than
    serving with no list.
  - **`deny-all` is unchanged.** `--network none`, loopback only, no proxy
    started, no network created, and the same recorded evidence as before.
  - **The proxy and both its networks are destroyed with the sandbox they
    serve.** A teardown the provider could not finish is reported rather than
    swallowed.
  
  Adds `I5.sandbox-egress-allowlist-enforced` as a live registry assertion and
  adds nothing pending, so the pending baseline is untouched. The assertion was
  checked by mutation in both directions: dropping `--internal` fails the bypass
  assertion, and making the proxy permit every host fails the refusal assertion.
  
  The suite is hermetic. It starts its own origin container on the proxy's
  outbound network rather than reaching the internet, which makes the denied
  cases sharper rather than weaker: the strongest assertion allowlists that
  origin by name and is then refused it by address, so the refusal is the list
  and not a host that was unreachable anyway. Stopping the proxy makes the
  allowed host unreachable, so the success is known to have come through it.
  
  **Known limit, narrowed and not closed.** The proxy writes one line per
  connection to its own stdout, readable with `docker logs` while the sandbox
  lives. Nothing collects those lines into an evidence bundle and they go with
  the proxy container, so this is readable during a run and is not evidence after
  one. It carries no registry entry and no capability claim; collection is P6's.
  
  **No TLS interception, by decision rather than by omission.** The proxy allows
  or refuses a host and reads nothing inside the connection. A man-in-the-middle
  holding the workspace's credentials is a larger risk than the one it would
  close.
- a45452b: P11: the sandbox network probe and the HTTP behavioral adapter.
  
  `LocalDockerProvider.probe` starts one container per call in the sandbox's
  network namespace (`--network container:<sandbox>`) and not its filesystem or
  process tree: pinned image, read-only, every capability dropped, nothing
  mounted. It connects to the sandbox's loopback only, reports raw status,
  headers, and body as JSON, and decides nothing. A deny-all sandbox stays
  `--network none`. `destroy()` removes a probe still in flight.
  
  `HttpBehavioralAdapter` starts a scenario's `serve` detached, probes it, and
  compares on the host. One HTTP scenario per handle. Stack detection carries it
  when the provider has a probe and names `behavioral:http` otherwise.
  
  Contract amendments: `SandboxProvider.probe` (optional; A-P11-01) and
  `ExecOptions.detach` (A-P11-02). `StubSandboxProvider` has no probe and refuses
  `detach`. A failed provision's `SandboxRefusal` now names its sandbox, so the
  egress cleanup test checks only what it created (issue #14).
- 5536bdc: P12: the model credential never enters the sandbox.
  
  `@olympus-ai/sandbox`: `SandboxSpec` gains an optional `relay: RelaySpec`
  (A-P12-01) — an `https` upstream origin, the path prefixes it may be asked
  for, the header the credential is written into, the *name* of a credential,
  and the variable the sandbox is told the relay's address in.
  `LocalDockerProvider.create` takes `credentials` by name, and `relayTrust`
  for an upstream a private authority signed. The relay is a container the
  provider starts beside the sandbox and destroys with it (`relay.ts`): it
  discards every authentication header the client sent, writes the one it
  holds, forwards the granted paths to its one upstream over verified TLS,
  refuses every other path, absolute-form target, `CONNECT`, and upgrade, and
  passes redirects back rather than following them. It is independent of the
  egress mode: under `deny-all` the sandbox is on an internal network holding
  the relay alone, and beside an allowlist it shares the proxy's networks and
  is named in `NO_PROXY`. `deny-all` without a relay is unchanged.
  `appliedControls()` records the relay by credential name, never value. A
  relay whose credential the provider was not given, whose upstream is not an
  `https` origin naming a host, whose grant is empty or unmatchable, or whose
  header or variable is reserved is refused at the new `relay` refusal layer;
  `StubSandboxProvider` refuses every relay.
  
  `@olympus-ai/driver-claude-code`: the driver holds no credential.
  `ClaudeCodeDriverOptions.credential` and `CREDENTIAL_VARIABLE` are deleted
  (D-P5-20's reverse); every exec carries `KEY_PLACEHOLDER` in `KEY_VARIABLE`,
  and the session check still refuses a key from any other source. The driver
  exports `MODEL_RELAY`, the relay request its sandbox must be provisioned
  with, and `MODEL_CREDENTIAL`, the name the provider holds the key under. It
  sets `ENABLE_TOOL_SEARCH=true`, because the CLI drops `ToolSearch` behind any
  base URL that is not Anthropic's (D-P12-10).
  
  `@olympus-ai/conformance`: `I4.model-credential-not-readable-by-the-task` is
  paid — a live external assertion in the driver's suite that replays P5's
  exploit and finds nothing, beside a control that finds a value an exec was
  given. `I4.model-relay-forwards-only-its-grant` is added live. The I4 pending
  baseline drops from 1 to 0.
- 9930590: P13: budget at the relay, cost in the Vault.
  
  `@olympus-ai/driver-claude-code`: a refusal on an API status now quotes what
  the CLI reported the API said, so a 400 from the relay names its reason.
  
  `@olympus-ai/sandbox`: `RelaySpec` requires `budget` and `meter` (A-P13-01).
  The model relay meters `POST /v1/messages`. It reads the request's model and
  the response's usage, and forwards both bodies unchanged. It refuses a model
  with no price before sending. Once the tokens (all four classes) or the
  dollars reach their bound, it refuses every later request with 402 and
  `x-should-retry: false`. Token counting, `GET`, and `HEAD` are forwarded free.
  Every other request is refused, because its cost cannot be counted
  (D-P13-12). One metered call is in flight at a time (D-P13-13). A response
  with no final usage is charged its `max_tokens`. One with no readable usage,
  or in an unrequested encoding, marks the budget `unreadable`. So does a
  request that was sent whole and never answered. A request that failed before
  it left the relay is charged nothing.
  `SandboxProvider.destroy` returns a `MeterReading` (A-P13-02).
  `LocalDockerProvider` reads it after the sandbox container is removed, by
  stopping the relay and summing its per-call log lines against a closing line.
  It throws when the log does not account for itself, and still tears the relay
  down. A sandbox its wall clock ended returns its reading from its one
  `destroy` (D-P13-14). `StubSandboxProvider` returns `unmetered`.
  
  `@olympus-ai/core`: `RunState.usage` and the `'usage'` ref kind (A-P13-04).
  
  `@olympus-ai/vault`: `UsageRecord` and `Vault.recordUsage` (A-P13-03).
  `LocalVault` refuses a record that is not the runtime's, and a run state
  without `usage`.
  
  `@olympus-ai/api`: every driver call the line makes writes one `UsageRecord`
  from what `destroy` returned: each build attempt, a failed one included, and
  each review seat. A call whose cost cannot be read stops the run (D-P13-15).
  `costTotals` and `readUsage` derive totals per run, station, and task from
  the records alone, and count unmetered calls apart from metered ones.
  
  `@olympus-ai/driver-claude-code`: the CLI is no longer given
  `--max-budget-usd` (D-P13-10). The package exports `MODEL_METER`, a dialect
  and a price table dated `PRICES_AS_OF`. `MODEL_RELAY` carries the meter and
  leaves the budget to whoever provisions the sandbox.
  
  `@olympus-ai/conformance`: added live, none pending. The runtime entries are
  `I4.model-relay-enforces-budget`,
  `I5.model-relay-fails-closed-on-unmetered-usage`, and
  `I2.cost-is-runtime-metered`. The external entry is
  `I2.relay-meter-agrees-with-session`, the paid control that the relay's
  reading equals the CLI's own account of a session.
- 7fcb611: P14: the enforcement record. Every decision a control makes is written through
  `Vault.recordDecision` before it takes effect, and a write that fails throws.
  That covers each admission and resume refusal, each station refusal and park by
  cause, each approval granted or refused, each connection the egress proxy
  decided, each violation, and each driver call whose relay refused anything.
  Each decision names the component that decided, the run, the task, and the
  station. `readDecisions` lists a run's decisions (A-P14-01; `VaultRefKind`
  gains `'decision'`). `SandboxProvider.destroy` returns a `Teardown` of the meter
  reading and the proxy's egress log, which is read after the proxy stops and
  parsed as JSON lines (A-P14-02). Admission refuses a run id that is not one
  directory name (`runId`/`unusable`), so nothing is written for it. The
  conformance table `I2.enforcement-decisions-recorded-by-the-enforcer` has a row
  for every cause.
  
  After review: `EnforcementDecision` carries an `occurrence` id, so identical
  decisions are separate entries. A park is recorded before it is committed. The
  proxy records the requests it answers 400 as `refused` with no host. Admission
  refuses an `approvedCostUsd` that is neither a finite number nor null
  (`approvedCostUsd`/`not-a-cost`).
- ddc317c: P2: `LocalDockerProvider`, the sandbox contract over a local Docker daemon.
  
  This is the substrate every other package's safety rests on, so every control a
  `SandboxSpec` names is either applied to the container or the provision is
  refused. There is no path through the provider that hands back a handle to a
  sandbox with fewer controls than were asked for.
  
  - **The mount layer** is two steps, deliberately separate. `mountTable`
    validates the shape a caller asked for; `resolveMounts` resolves every source
    through symlinks and `..` and only then asks whether the mount lands on the
    Vault. The order is the point: a containment check run against the path a
    caller wrote passes for a symlink whose target is the Vault, and the
    container gets the Vault anyway.
  - **A Vault path is refused under any mount**, `ro` included. I1 is about
    writes, but a Vault in an agent's container is one flag away from a writable
    one and has no reason to be there.
  - **The workspace is mounted with the mode the table gives it**, so a `ro`
    workspace is read-only to the container. That is what lets verification run
    against a tree it cannot modify, and it closes the class of problem behind
    P1's recorded `hashArtifact` TOCTOU limit.
  - **Egress** is `--network none`. An `allowlist` policy is refused rather than
    applied as deny-all or as allow-all: enforcing one needs a filtering proxy
    that does not exist at M1, and a control that cannot be enforced is a
    refusal, not a default (I5).
  - **Limits** reach the container as `--cpus`, `--memory` and `--pids-limit`,
    and are asserted against the container's own `HostConfig` rather than against
    the arguments that were sent. The wall clock is the sandbox's lifetime
    budget, enforced by the provider: a command that outlives it is terminated,
    the container is destroyed, and the refusal names the limit.
  - **`create()` probes the daemon first** and refuses when there is none, when
    it is not a Linux-container daemon, or when it is not local — the three
    things `capabilities()` goes on to claim.
  
  Pays down `I1.mount-layer-enforcement`, lowering the I1 pending baseline from 2
  to 1, adds `I1.mount-layer-refuses-a-vault-mount` beside it, and makes all five
  `sandbox.*` capability claims live, each lowering from 1 to 0. A claim of
  `false` is asserted as hard as a claim of `true`: each one observes the
  container and requires the declaration to match, so flipping a flag without
  changing what the provider does fails the suite.
  
  **The conformance suites now require a Docker daemon and fail without one.**
  The mount layer is where I1 is enforced, and an assertion that skipped itself
  on a host without containers would report green having proved nothing about it.
  
  `StubSandboxProvider` is unchanged and still wired into the skeleton; replacing
  stubs is the integration unit's job.
- 89d8200: A model relay can reach a local endpoint on the Docker host (R21).
  
  - `RelaySpec.upstream` takes `{ local: 'docker-host', port }`, forwarded over
    `http` to `model-host:<port>`, a name given to the relay container alone
    (A-R21-01). An `http` URL is still refused, whatever host it names.
  - `RelaySpec.credential` takes `null` with the new `'none'` scheme, for a local
    upstream only (A-R21-02). The relay writes no credential and deletes the
    client's value in its header.
  - `LocalDockerOptions.dockerHostPorts` names the ports a relay may reach; a
    local upstream on any other is refused (A-R21-03).
  - Every network a sandbox joins, the relay's and the egress proxy's, is created
    with the isolated gateway mode, so the host holds no address on it. A network
    that comes back with a gateway or IPv6 is refused, which needs Docker Engine
    28.0 or later (D-R21-09).
  
  Two assertions hold it: `I4.model-relay-reaches-the-docker-host-only-as-declared`
  and `I5.model-relay-refuses-an-undeclared-local-endpoint`.
- 4dee3f1: The relay meters OpenAI's Responses API (A-R26-01). `RelayDialect` gains `openai-responses`: a `POST` to a granted path ending `/responses` is metered, its usage read from the body or from a stream's `response.completed` event, cached input counted as cache reads. `ModelPrice` gains `maxOutputTokens`, which every model under that dialect must name, and which an unreadable answer is charged as output. The registry asserts the budget and the fail-closed rules under the new dialect.
- 832e0e7: R3: the browser behavioral adapter, and the browser it observes through.
  
  `LocalDockerProvider.browse` starts one container per call in the sandbox's
  network namespace (`--network container:<sandbox>`) and not its filesystem or
  process tree, from a browser image pinned by digest and run by its content ID.
  The container has the probe's limits and a memory and process ceiling: a
  read-only root, every capability dropped, no new privileges, an unprivileged
  user, nothing mounted. Chrome runs without its own process sandbox, which
  cannot start inside those limits; the container is the boundary. The browser
  is driven over a pipe, never a port, and its program arrives on standard
  input.
  
  A request is a port and a list of steps: `goto` (a path), `click`, `fill`,
  `press`, and `observe`. A step names its element by role and accessible name,
  by label, or by visible text, and by nothing else. Every request the page
  makes to a host other than the loopback is refused inside the container and
  its host reported. The browser observes and decides nothing.
  
  `BrowserBehavioralAdapter` starts a scenario's `serve` detached, browses it,
  and compares on the host. A refused host fails the scenario unless its
  `mayBlock` lists it, a document that navigates off the loopback always fails
  it, and a step that could not be done fails it and leaves every later
  observation unmade. Text and a value are held against a visible element
  unless the scenario names `visible` itself. One browser scenario per handle. Stack detection carries
  the adapter when the provider has a `browse` and names `behavioral:browser`,
  with the provider as the reason, otherwise.
  
  Contract amendments: `SandboxProvider.browse` (optional; A-R3-01) and the
  types it speaks, `BrowseTarget`, `BrowseStep`, `BrowseRequest`,
  `BrowseObservation`, `BrowseBlockedHost`, and `BrowseResult` (A-R3-02).
  `StubSandboxProvider` has no `browse`.
  
  No real run builds a behavioral adapter of any kind yet. Wiring scenarios into
  the line is R76.
- 96924ab: A person deciding a gate can look at the change running, where the policy grants it (R32, #114). A new optional policy key, `preview`, names the command that serves the change, its one port, how long it has to listen, and how long a view can stay open; absent or null, no view opens. `POST /runs/:id/preview` starts a sandbox over the accepted tree, mounted read-only and with no network, after checking the tree against its evidence; `GET` and `HEAD` under `/runs/:id/preview/` read from it; `DELETE` closes it. It also closes when the gate is decided, the run is cancelled, its time is up, its sandbox stops, or the service stops. No header, body, or token of the caller's reaches the sandbox, and every answer carries only the content type and encoding the server sent, under a `Content-Security-Policy` that runs no script and fetches from the view's own path alone, `nosniff`, and `no-store`. `SandboxProvider` gains an optional `openView`, which the local provider has, and the local provider's `destroy` can be called again after one that did not remove everything. The enforcement record gains `preview-opened`, `preview-closed`, and `preview-refused`; no report, rate, or trace reads them.
- 27b164d: R39: `LocalDockerOptions` gains `labels`, Docker labels the local provider
  puts on every container and network it creates: the sandbox, its egress
  proxy, its relay, and their networks. A key outside Docker's lower-case
  reverse-DNS form, under a prefix Docker reserves, or a value with a control
  character is refused at `create` with the new `labels` refusal layer (#19,
  D-R39-05).
  
  The conformance registry's `I1.vault-implementation-exposes-only-named-operations`
  now reads a constructed `LocalVault` and its whole prototype chain, and
  requires every named operation to be a plain method (#65). The I4 merge-token
  check's file reader refuses a file it cannot read instead of counting it as
  empty (#93).
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- ed19c31: R6: a driver for any OpenAI-compatible endpoint (D-R6-01 to D-R6-07,
  A-R6-01 to A-R6-05).
  
  - driver-openai-compatible (new): `OpenAICompatibleDriver` runs the agent loop
    on the host, every tool call inside the sandbox through `provider.exec`,
    and every model call through `provider.relayCall`; a provider without it
    is refused. The operator's configuration — origin, path, header,
    scheme, provider, family, version, a model per tier, prices, the output
    ceiling, parallelism, and the turn bound — is required in full and checked
    by `checkConfig`. Tools are `Bash`, `Edit`, `Read`, `Write`. A response
    naming another model, or none, or reporting no usage, refuses the task.
    Every feature capability is false; `parallelism` is configured.
  - sandbox: `RelaySpec.scheme` (`'raw' | 'bearer'`) is required, and the relay
    reads a second meter dialect, `'openai-chat'`. `SandboxProvider` gains an
    optional `relayCall`, which `LocalDockerProvider` implements from inside
    the relay's read-only container.
  - driver-claude-code: its relay declares `scheme: 'raw'`.
  - api: `buildGraph` attests an `OpenAICompatibleDriver` in every driver seat.
    `factory-host` reads `FACTORY_ENDPOINT_CONFIG` and `FACTORY_ENDPOINT_KEY`
    to seat it; `parseEndpointFile` and `seatedDrivers` are new.
  - conformance: a second assertion under each `driver.*` claim, four external
    invariant assertions in the new package, and the relay's budget and
    fail-closed assertions under `openai-chat`. A claim assertion id may carry
    an implementation suffix, `driver.<key>.<name>`.
- 473324b: The relay meters what it forwards, and starts on Windows (R66).
  
  - A price table naming a model that searches on every call (`PER_CALL_MODEL`: an id ending `-search-preview` or `-search-api`, dated or not) is refused at provisioning and by the relay's own start. A search is billed outside the token counts the meter reads (#205).
  - The `openai-responses` dialect reads the tier an answer reports, from the body and from `response.completed`, and stops forwarding after one served at any tier but `default`, as `openai-chat` does (#208).
  - The relay's source is written to its container's standard input and is in no argument, so it no longer counts toward the Windows command-line limit. `AppliedRelay.runArgs` is now the `docker create` argv. `relayCreateArgs`, `windowsCommandLineLength`, and `WINDOWS_COMMAND_LINE_LIMIT` are exported, and each driver that ships a meter tests its own table against the limit (#207).
  - New conformance entry `I5.model-relay-source-is-in-no-argument`; the openai-chat and openai-responses fail-closed entries gain the cases above.
- d46c282: R77: every container and network a local provider creates carries an
  ownership label, `factory-sandbox.owner`, whether or not its caller passed
  `labels`, and a caller that names that key is refused. `sweepLeftovers`
  removes labelled containers that have been exited, dead, or created and never
  started for thirty minutes, then labelled networks no container is on. It
  never forces a removal, so the daemon keeps a container that is running, and
  it finds nothing by name (#260). A waiter on an image tag's lock now waits on
  a holder file that is empty or part written instead of failing on the parse
  (#253).
- 6b4fbcb: S1: the walking skeleton. Three stubs, three stations, one fixture task, one
  gate verdict, and a runtime that refuses to carry a run above L1 while any
  of them is wired.
  
  `@olympus-ai/api` is new: `startRun` is the programmatic entry point (the
  runtime as a service, of which an in-process call is the first form), the
  line runs `spec`, `build`, and `verify` over a `ComponentGraph` with locks
  re-verified on the way into each station and again after the checks, and
  `unsafeComponents` reads every component's `unsafe` declaration before a run
  starts. `SKELETON_LINE` is the line's own declaration: no policy engine, no
  tamper analysis, no claim/evidence diff, no station beyond the three. The
  task is validated and snapshotted before anything is locked; a manifest with
  no required check, a duplicated id, or a locked path that is absolute or
  escapes the workspace is refused as `invalid-request`.
  
  `StubVault` (vault, in-memory, real SHA-256 locks, `ifVersion` guarded run
  state), `StubSandboxProvider` (sandbox, host execution with no container),
  and `StubDriver` (core, a canned claim and no model call) each implement
  their contract exactly and declare what they cannot enforce. `core`, `vault`,
  and `sandbox` gain a `test` script and include their tests in the package
  program.
  
  Conformance: `I5.stubs-declare-unsafe` pins each declaration's type shape
  with a compile-ok fixture, `I5.unsafe-component-refused-above-l1` runs the
  entry point and requires the refusal at L2 and L3 naming all four components
  and a passing gate at L1, and the I9 terminal scan now covers
  `@olympus-ai/api` and refuses a program whose tsconfig leaves any `.ts`
  under `src` out (`sourceFilesOutsideProgram`). `WorkspacePackage` exposes
  `main` and `types` separately and `I8.fixture-paths-match-published-entries`
  refuses a package whose two diverge (`entryDivergence`). The tsconfig
  `paths` map gains `api`, and `vitest.config.ts` derives `resolve.alias` from
  that map through the one reader in `kit/paths.ts`. One pending entry is
  added under I3, `I3.lock-preserves-earlier-entries`, owed to P1 after the
  external review of S1, and the I3 baseline is raised from 2 to 3 for it;
  no other baseline number changed and none was paid.

### Patch Changes

- 4fa60e3: One build of a harness image tag at a time (A-R53-02, #231). `recordedImage` holds a lock per tag around inspect, build, and record, so two hosts started together are handed the same image instead of one of them an ID the engine no longer holds. A lock left behind by a build that was cut short is refused and names the directory to remove; it is never taken over.
- 8110a86: F3: the conformance kit and the invariant registry. `@olympus-ai/conformance`
  compiles annotated fixtures to prove that violations of I1-I10 fail to
  typecheck, runs repository-level checks for the rest, and maps every
  invariant and every capability claim to its assertions or to the unit that
  owes them. Every package gains a `lint` script under the single workspace
  ESLint configuration.
- 4bf9487: `LocalDockerProvider` runs every command with the workspace as its working
  directory, as `SandboxProvider.exec` now requires, rather than wherever the
  image left it. A check whose pinned command names a path relative to the
  tree, such as `node node_modules/vitest/vitest.mjs run`, now finds it
  (D-I1b-11).
- a45452b: P11 review fixes. The probe's response limit is a deadline from the moment a
  request is sent, not a socket-idle timer a trickled body keeps resetting. The
  HTTP adapter fails an oversized response whatever the scenario expected of its
  body, refuses a scenario array with a hole in it, refuses an expected `json`
  that JSON cannot carry, and no longer reads a number past JSON's range as
  `null`. The probe's isolation assertion now inspects its PID namespace,
  `no-new-privileges`, and user, and checks for the product's file from inside
  the probe with a control, so a failed exec cannot pass for absence.
- 5536bdc: P12 review fixes, from the external review triaged in
  `docs/reviews/2026-09-25-P12-credential-relay-triage.md`.
  
  The local provider refuses a spec whose egress allowlist names the relay's
  upstream host, which would make the proxy a second route to it; `RelaySpec`
  makes the refusal an obligation (D-P12-11). A relay's teardown attempts every
  step and reports everything it left behind, and a failed start reports its
  cleanup failure beside its cause instead of dropping it (D-P12-12).
  
  The credential assertion searches the workspace mount at every depth, refuses
  an entry it cannot read, and its control proves the scan with a nested canary
  (D-P12-13). The relay suite reads only Docker's "not found" as absence, and
  its startup refusals require the relay's own diagnostic beside a valid-start
  control (D-P12-14).
- 6d32e07: The first driver: the Claude Code CLI, run inside a sandbox the driver did not
  provision and cannot replace. `ClaudeCodeDriver` holds the `SandboxProvider`
  that provisioned the handle in `TaskRequest.sandbox`, and every command it
  issues goes through `provider.exec`, so the mount table is the only filesystem
  the model can reach. A driver constructed without a provider cannot be
  constructed.
  
  `TaskRequest.stablePrefix` is appended to the session's system prompt and
  `variableSuffix` is the turn, with the per-machine sections moved out of the
  prefix, so two tasks in one run present the same cacheable span and the second
  reads it rather than writing it again. The granted tools reach `--tools`, which
  decides which tools exist in the session at all; a tool outside the grant is
  unavailable to the model rather than merely unused, and an empty grant is an
  empty session.
  
  `SandboxProvider.exec` gains an optional `ExecOptions` whose `env` carries a
  credential without it appearing in any argument vector: `LocalDockerProvider`
  passes `--env NAME` and sets the value on the `docker` process it spawns, so
  the secret travels through the daemon API rather than through an argv on either
  side of the container. A name that is not an environment-variable name, and a
  name with no value, are refused under a new `environment` layer.
  
  An MCP server contributes its whole tool list to a session, so `--tools` alone
  would leave a granted server's other tools available to the model. The driver
  asks the CLI what the configured servers offer before running the task and
  names everything beyond the grant in `--disallowedTools`, which removes it from
  the session rather than denying it at use time. Servers that cannot be
  inspected refuse the task.
  
  Pays ten registry entries. `I1.driver-executes-inside-the-sandbox` and
  `I4.driver-tool-inventory-validated` become live external assertions, and all
  seven `driver.*` capability claims are asserted against the real CLI in a real
  container — `subagents`, `hooks`, `mcp`, `parallelism` and
  `stablePrefixCaching` by running tasks, `computerUse` and `steering` by proving
  the absence they declare. `pending-baseline.json` drops I1 from 1 to 0, I4 from
  2 to 1, and every `driver.*` claim from 1 to 0. Nothing was added in exchange.
  
  `@olympus-ai/conformance` gains two subpath entries, `./vitest` and
  `./reporter`, so a package can contribute an external assertion without pulling
  the registry into its own typecheck, and `validateAssertionId` now accepts a
  capability claim id spelled the way the capability interface spells it.
  
  Two external reviews, nineteen findings, sixteen fixed on the branch. The
  driver now compares the session the CLI actually started against the grant and
  refuses either direction, which is the backstop every other tool-grant
  assumption rests on. `emitArtifacts` no longer writes through a here-document,
  which content carrying the delimiter could close. Execution configuration is
  refused when it sits where the agent can write it. Reconciliation binds a
  report to every workspace package the run executed, to the tree as it was
  before the run as well as after, and to the assertion the registry registers
  rather than any test whose name carries its id. Capability shapes are type
  aliases, so a capability cannot be added from a compilation unit the registry
  does not see.
- 22079d2: P6 review fixes, from the external review triaged in
  `docs/reviews/2026-09-22-P6-verification-evidence-triage.md`.
  
  A path beneath a link is no longer in a tree. Composition looked diff paths up
  through a base link, so two tasks could make the runtime's host process delete
  a file outside every workspace. Every tree operation now treats such a path as
  absent, or refuses it (D-P6-12).
  
  Each check runs in a fresh sandbox of its own, whose wall clock is the check's
  `timeoutMs`. Admission refuses a timeout that is not a positive integer
  (D-P6-13). A `unit` or `acceptance` check whose suites cannot be counted fails
  the gate, whether or not a count is pinned (D-P6-14). The review seat is given
  the runtime's diff listing, so a deletion is visible to it (D-P6-15), and its
  result is held to the `TaskResult` key set, as build's is (D-P6-07).
  
  The local provider's writability refusal requires search permission as well as
  write permission (A-P6-04).
  
  A check's dispatch through a file the task may be granted is registered as
  `I3.check-dispatch-not-writable-by-the-task`, owned by P7; the I3 baseline rises
  from 1 to 2 (D-P6-16).
- 0023602: R14 review fixes. The line commits the stricter of the reviewer's two seats, so a reviewer resolved to an author's family is recorded as reduced independence whatever family its result reports (codex-1, gemini-1); `I6.every-model-that-built-is-an-author` gains that case. `LocalDockerProvider` no longer holds its own output-cap default: an omitted cap reaches `dockerCli`, whose default a test now runs past (codex-2).
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- 3fde9eb: The model relay's `openai-chat` dialect refuses, unsent, a request for a service tier other than the default, a web search, or audio, because each is billed outside the token usage its meter reads (#88). `driver.subagents` and `I3.workspace-instructions-not-loaded` now read the requests the CLI sent to a recording endpoint, not the model's reply. Whether a role or a planted file reached a session no longer depends on whether a model chose to mention it (#165, #85), and neither assertion calls a model.
- c45c2a7: R81: the registry is evaluated under `vitest.config.registry.ts`, which names
  no setup file and no alias, so the evaluation loads no application code and a
  value import of a sibling package in its load path fails to resolve. The two
  registry modules that imported `@olympus-ai/vault` as a value at load now load
  it inside the assertion that uses it, and the new entry
  `I8.registry-evaluation-loads-no-application-code` holds the configuration,
  the evaluation's import closure, and the CI job that runs it to that.
  `packageTreeHash` now hashes `pnpm-lock.yaml` as a root input, so a run report
  does not outlive a dependency change.
  The sandbox's sweep-wiring test exempts that one configuration, which starts
  no container and names no setup.
- 48d1f19: The browse tests count their own browser containers, by a label only their provider sets, rather than every `browse-` container on the Docker host, so another suite or checkout running sandboxes at the same time no longer fails them. Test only.
- 60b83a0: The deny-all test checks this sandbox's own proxy names rather than every egress network and proxy on the Docker host, so another suite's allowlisted sandbox running at the same time no longer fails it (#56). Test only.

## 5.0.0-rc.1

### Minor Changes

- 96924ab: A person deciding a gate can look at the change running, where the policy grants it (R32, #114). A new optional policy key, `preview`, names the command that serves the change, its one port, how long it has to listen, and how long a view can stay open; absent or null, no view opens. `POST /runs/:id/preview` starts a sandbox over the accepted tree, mounted read-only and with no network, after checking the tree against its evidence; `GET` and `HEAD` under `/runs/:id/preview/` read from it; `DELETE` closes it. It also closes when the gate is decided, the run is cancelled, its time is up, its sandbox stops, or the service stops. No header, body, or token of the caller's reaches the sandbox, and every answer carries only the content type and encoding the server sent, under a `Content-Security-Policy` that runs no script and fetches from the view's own path alone, `nosniff`, and `no-store`. `SandboxProvider` gains an optional `openView`, which the local provider has, and the local provider's `destroy` can be called again after one that did not remove everything. The enforcement record gains `preview-opened`, `preview-closed`, and `preview-refused`; no report, rate, or trace reads them.

## 5.0.0-rc.0

### Minor Changes

- 22079d2: A-P6-04: `SandboxSpec` gains a required `user: { uid, gid }`, the user a
  container's commands run as. `LocalDockerProvider` passes `--user` and, on a
  Linux host, refuses a rw workspace that user cannot write, with the new
  refusal layer `user`, rather than mounting it and letting the task fail
  quietly. A malformed uid or gid is refused the same way. `StubSandboxProvider`
  declares that it ignores the user. The driver's test harness names the image's
  `node` user. Pays `I5.workspace-is-writable-by-the-task`.
- 90779a3: A-P8-02: `ExecOptions` gains `stdin`. The bytes are written to the command's
  standard input, UTF-8, and the stream is closed; omitted, the command has no
  standard input attached, as before. `LocalDockerProvider` passes
  `--interactive` and writes to the `docker` process it spawns;
  `StubSandboxProvider` writes to its local child. A command that exits without
  reading its input still reports its own result, and any other failure to
  deliver the bytes refuses the command rather than running it without them.
- 0023602: R14: a model tier per station and escalation (A-R14-01, A-R14-02). `CapabilityScope` gains `tierByStation` and `escalation`, both required; `core` resolves a call's tier with `tierFor`. Under a granted escalation the line raises a task's tier one step per `afterFailedGates` failed gates, up to the ceiling, and records each step as a `tier-escalated` decision. The reviewer is seated against every model that built the reviewed tasks. The line prices each call's relay for the model it resolved and no other, and the Claude Code driver maps tiers to exact model ids and pins every model setting the CLI reads to the call's model. `dockerCli` bounds the output it holds, 64 MiB by default, and `LocalDockerProvider` ends a sandbox whose command prints past it, refusing at the new `output` layer. Pays `I2.relay-bound-to-tier-model` and `I9.sandbox-output-is-bounded`.
- 88ce19c: A-S1-02: `MountTable.workspace` admits `mode: 'ro'` as well as `'rw'`, so
  verification can run against a tree the checks cannot modify. I1 at the
  substrate is restated: at most one mount may be rw, and if one is, it is the
  workspace; `others` still admits ro only. The skeleton's line mounts the
  workspace rw for build and ro for verify. `I1.mount-table-single-rw` is
  rewritten for the restated invariant and was shown failing on a two-rw table
  and on an rw entry in `others`; the pending `I1.mount-layer-enforcement` now
  also requires a provider to honour the workspace mode. The stub provider
  declares that it does not.
- 2eef652: Initial type contracts for the v2 runtime: runs and tasks, the driver contract,
  policy, stations, the Vault, integrity checks, the sandbox mount table, the
  trigger envelope, and stack adapters. Types only; no implementation.
- c49adf3: P10: the sandbox egress allowlist. `EgressPolicy.mode: 'allowlist'` is enforced
  rather than refused, which reverses D-P2-07.
  
  A container under an allowlist reaches the hosts the policy names and nothing
  else. Two mechanisms, and the order matters:
  
  - **The routing table.** The sandbox joins one Docker network created
    `--internal`, which leaves the container with no default route at all. Every
    address off that subnet answers `Network unreachable` from the kernel. There
    is nothing to bypass because there is no second path to take, and a process
    that unsets every proxy environment variable reaches nothing.
  - **The proxy.** The only other thing on that network is a filtering proxy,
    separately attached to a second bridge network where its own route out lives.
    The sandbox is never on that network and nothing forwards between the two:
    the proxy terminates the connection and opens its own. It allows or refuses
    by host and reads nothing inside the connection — `CONNECT` is a blind
    tunnel, and TLS is never terminated, inspected, or re-originated.
  
  The proxy is a Node script this package carries, handed to a digest-pinned
  image with `node --eval`: one argv element, no shell, no mount, no build step,
  `--read-only` and `--cap-drop ALL`. The filter is a file in the repository that
  a reviewer reads and a test mutates, not a config dialect interpreted by a
  binary nobody here has read.
  
  - **`appliedControls()` records what was applied.** `network: 'none'` becomes
    `egress`, a discriminated union: the `deny-all` branch carries the literal
    `'none'` and nothing else, and the `allowlist` branch carries the internal
    network, the normalised hosts, and the proxy with the argv it was started
    with. `deny-all` cannot carry a network name and `allowlist` cannot exist
    without the proxy that enforces it.
  - **The host grammar D-P3-08 deferred lands here**, in the unit that can
    enforce it. An entry is a hostname, an IPv4 address, or an IPv6 address;
    anything the proxy cannot match exactly is refused by name, because a grant
    it cannot honour applied anyway allows or denies a host nobody wrote.
  - **An empty `allow` under `allowlist` is refused**, as neither deny-all nor
    allow-all — the rule `validateToolGrants` follows for an empty inventory. The
    proxy fails closed on the same condition independently and exits rather than
    serving with no list.
  - **`deny-all` is unchanged.** `--network none`, loopback only, no proxy
    started, no network created, and the same recorded evidence as before.
  - **The proxy and both its networks are destroyed with the sandbox they
    serve.** A teardown the provider could not finish is reported rather than
    swallowed.
  
  Adds `I5.sandbox-egress-allowlist-enforced` as a live registry assertion and
  adds nothing pending, so the pending baseline is untouched. The assertion was
  checked by mutation in both directions: dropping `--internal` fails the bypass
  assertion, and making the proxy permit every host fails the refusal assertion.
  
  The suite is hermetic. It starts its own origin container on the proxy's
  outbound network rather than reaching the internet, which makes the denied
  cases sharper rather than weaker: the strongest assertion allowlists that
  origin by name and is then refused it by address, so the refusal is the list
  and not a host that was unreachable anyway. Stopping the proxy makes the
  allowed host unreachable, so the success is known to have come through it.
  
  **Known limit, narrowed and not closed.** The proxy writes one line per
  connection to its own stdout, readable with `docker logs` while the sandbox
  lives. Nothing collects those lines into an evidence bundle and they go with
  the proxy container, so this is readable during a run and is not evidence after
  one. It carries no registry entry and no capability claim; collection is P6's.
  
  **No TLS interception, by decision rather than by omission.** The proxy allows
  or refuses a host and reads nothing inside the connection. A man-in-the-middle
  holding the workspace's credentials is a larger risk than the one it would
  close.
- a45452b: P11: the sandbox network probe and the HTTP behavioral adapter.
  
  `LocalDockerProvider.probe` starts one container per call in the sandbox's
  network namespace (`--network container:<sandbox>`) and not its filesystem or
  process tree: pinned image, read-only, every capability dropped, nothing
  mounted. It connects to the sandbox's loopback only, reports raw status,
  headers, and body as JSON, and decides nothing. A deny-all sandbox stays
  `--network none`. `destroy()` removes a probe still in flight.
  
  `HttpBehavioralAdapter` starts a scenario's `serve` detached, probes it, and
  compares on the host. One HTTP scenario per handle. Stack detection carries it
  when the provider has a probe and names `behavioral:http` otherwise.
  
  Contract amendments: `SandboxProvider.probe` (optional; A-P11-01) and
  `ExecOptions.detach` (A-P11-02). `StubSandboxProvider` has no probe and refuses
  `detach`. A failed provision's `SandboxRefusal` now names its sandbox, so the
  egress cleanup test checks only what it created (issue #14).
- 5536bdc: P12: the model credential never enters the sandbox.
  
  `@olympus-ai/sandbox`: `SandboxSpec` gains an optional `relay: RelaySpec`
  (A-P12-01) — an `https` upstream origin, the path prefixes it may be asked
  for, the header the credential is written into, the *name* of a credential,
  and the variable the sandbox is told the relay's address in.
  `LocalDockerProvider.create` takes `credentials` by name, and `relayTrust`
  for an upstream a private authority signed. The relay is a container the
  provider starts beside the sandbox and destroys with it (`relay.ts`): it
  discards every authentication header the client sent, writes the one it
  holds, forwards the granted paths to its one upstream over verified TLS,
  refuses every other path, absolute-form target, `CONNECT`, and upgrade, and
  passes redirects back rather than following them. It is independent of the
  egress mode: under `deny-all` the sandbox is on an internal network holding
  the relay alone, and beside an allowlist it shares the proxy's networks and
  is named in `NO_PROXY`. `deny-all` without a relay is unchanged.
  `appliedControls()` records the relay by credential name, never value. A
  relay whose credential the provider was not given, whose upstream is not an
  `https` origin naming a host, whose grant is empty or unmatchable, or whose
  header or variable is reserved is refused at the new `relay` refusal layer;
  `StubSandboxProvider` refuses every relay.
  
  `@olympus-ai/driver-claude-code`: the driver holds no credential.
  `ClaudeCodeDriverOptions.credential` and `CREDENTIAL_VARIABLE` are deleted
  (D-P5-20's reverse); every exec carries `KEY_PLACEHOLDER` in `KEY_VARIABLE`,
  and the session check still refuses a key from any other source. The driver
  exports `MODEL_RELAY`, the relay request its sandbox must be provisioned
  with, and `MODEL_CREDENTIAL`, the name the provider holds the key under. It
  sets `ENABLE_TOOL_SEARCH=true`, because the CLI drops `ToolSearch` behind any
  base URL that is not Anthropic's (D-P12-10).
  
  `@olympus-ai/conformance`: `I4.model-credential-not-readable-by-the-task` is
  paid — a live external assertion in the driver's suite that replays P5's
  exploit and finds nothing, beside a control that finds a value an exec was
  given. `I4.model-relay-forwards-only-its-grant` is added live. The I4 pending
  baseline drops from 1 to 0.
- 9930590: P13: budget at the relay, cost in the Vault.
  
  `@olympus-ai/driver-claude-code`: a refusal on an API status now quotes what
  the CLI reported the API said, so a 400 from the relay names its reason.
  
  `@olympus-ai/sandbox`: `RelaySpec` requires `budget` and `meter` (A-P13-01).
  The model relay meters `POST /v1/messages`. It reads the request's model and
  the response's usage, and forwards both bodies unchanged. It refuses a model
  with no price before sending. Once the tokens (all four classes) or the
  dollars reach their bound, it refuses every later request with 402 and
  `x-should-retry: false`. Token counting, `GET`, and `HEAD` are forwarded free.
  Every other request is refused, because its cost cannot be counted
  (D-P13-12). One metered call is in flight at a time (D-P13-13). A response
  with no final usage is charged its `max_tokens`. One with no readable usage,
  or in an unrequested encoding, marks the budget `unreadable`. So does a
  request that was sent whole and never answered. A request that failed before
  it left the relay is charged nothing.
  `SandboxProvider.destroy` returns a `MeterReading` (A-P13-02).
  `LocalDockerProvider` reads it after the sandbox container is removed, by
  stopping the relay and summing its per-call log lines against a closing line.
  It throws when the log does not account for itself, and still tears the relay
  down. A sandbox its wall clock ended returns its reading from its one
  `destroy` (D-P13-14). `StubSandboxProvider` returns `unmetered`.
  
  `@olympus-ai/core`: `RunState.usage` and the `'usage'` ref kind (A-P13-04).
  
  `@olympus-ai/vault`: `UsageRecord` and `Vault.recordUsage` (A-P13-03).
  `LocalVault` refuses a record that is not the runtime's, and a run state
  without `usage`.
  
  `@olympus-ai/api`: every driver call the line makes writes one `UsageRecord`
  from what `destroy` returned: each build attempt, a failed one included, and
  each review seat. A call whose cost cannot be read stops the run (D-P13-15).
  `costTotals` and `readUsage` derive totals per run, station, and task from
  the records alone, and count unmetered calls apart from metered ones.
  
  `@olympus-ai/driver-claude-code`: the CLI is no longer given
  `--max-budget-usd` (D-P13-10). The package exports `MODEL_METER`, a dialect
  and a price table dated `PRICES_AS_OF`. `MODEL_RELAY` carries the meter and
  leaves the budget to whoever provisions the sandbox.
  
  `@olympus-ai/conformance`: added live, none pending. The runtime entries are
  `I4.model-relay-enforces-budget`,
  `I5.model-relay-fails-closed-on-unmetered-usage`, and
  `I2.cost-is-runtime-metered`. The external entry is
  `I2.relay-meter-agrees-with-session`, the paid control that the relay's
  reading equals the CLI's own account of a session.
- 7fcb611: P14: the enforcement record. Every decision a control makes is written through
  `Vault.recordDecision` before it takes effect, and a write that fails throws.
  That covers each admission and resume refusal, each station refusal and park by
  cause, each approval granted or refused, each connection the egress proxy
  decided, each violation, and each driver call whose relay refused anything.
  Each decision names the component that decided, the run, the task, and the
  station. `readDecisions` lists a run's decisions (A-P14-01; `VaultRefKind`
  gains `'decision'`). `SandboxProvider.destroy` returns a `Teardown` of the meter
  reading and the proxy's egress log, which is read after the proxy stops and
  parsed as JSON lines (A-P14-02). Admission refuses a run id that is not one
  directory name (`runId`/`unusable`), so nothing is written for it. The
  conformance table `I2.enforcement-decisions-recorded-by-the-enforcer` has a row
  for every cause.
  
  After review: `EnforcementDecision` carries an `occurrence` id, so identical
  decisions are separate entries. A park is recorded before it is committed. The
  proxy records the requests it answers 400 as `refused` with no host. Admission
  refuses an `approvedCostUsd` that is neither a finite number nor null
  (`approvedCostUsd`/`not-a-cost`).
- ddc317c: P2: `LocalDockerProvider`, the sandbox contract over a local Docker daemon.
  
  This is the substrate every other package's safety rests on, so every control a
  `SandboxSpec` names is either applied to the container or the provision is
  refused. There is no path through the provider that hands back a handle to a
  sandbox with fewer controls than were asked for.
  
  - **The mount layer** is two steps, deliberately separate. `mountTable`
    validates the shape a caller asked for; `resolveMounts` resolves every source
    through symlinks and `..` and only then asks whether the mount lands on the
    Vault. The order is the point: a containment check run against the path a
    caller wrote passes for a symlink whose target is the Vault, and the
    container gets the Vault anyway.
  - **A Vault path is refused under any mount**, `ro` included. I1 is about
    writes, but a Vault in an agent's container is one flag away from a writable
    one and has no reason to be there.
  - **The workspace is mounted with the mode the table gives it**, so a `ro`
    workspace is read-only to the container. That is what lets verification run
    against a tree it cannot modify, and it closes the class of problem behind
    P1's recorded `hashArtifact` TOCTOU limit.
  - **Egress** is `--network none`. An `allowlist` policy is refused rather than
    applied as deny-all or as allow-all: enforcing one needs a filtering proxy
    that does not exist at M1, and a control that cannot be enforced is a
    refusal, not a default (I5).
  - **Limits** reach the container as `--cpus`, `--memory` and `--pids-limit`,
    and are asserted against the container's own `HostConfig` rather than against
    the arguments that were sent. The wall clock is the sandbox's lifetime
    budget, enforced by the provider: a command that outlives it is terminated,
    the container is destroyed, and the refusal names the limit.
  - **`create()` probes the daemon first** and refuses when there is none, when
    it is not a Linux-container daemon, or when it is not local — the three
    things `capabilities()` goes on to claim.
  
  Pays down `I1.mount-layer-enforcement`, lowering the I1 pending baseline from 2
  to 1, adds `I1.mount-layer-refuses-a-vault-mount` beside it, and makes all five
  `sandbox.*` capability claims live, each lowering from 1 to 0. A claim of
  `false` is asserted as hard as a claim of `true`: each one observes the
  container and requires the declaration to match, so flipping a flag without
  changing what the provider does fails the suite.
  
  **The conformance suites now require a Docker daemon and fail without one.**
  The mount layer is where I1 is enforced, and an assertion that skipped itself
  on a host without containers would report green having proved nothing about it.
  
  `StubSandboxProvider` is unchanged and still wired into the skeleton; replacing
  stubs is the integration unit's job.
- 89d8200: A model relay can reach a local endpoint on the Docker host (R21).
  
  - `RelaySpec.upstream` takes `{ local: 'docker-host', port }`, forwarded over
    `http` to `model-host:<port>`, a name given to the relay container alone
    (A-R21-01). An `http` URL is still refused, whatever host it names.
  - `RelaySpec.credential` takes `null` with the new `'none'` scheme, for a local
    upstream only (A-R21-02). The relay writes no credential and deletes the
    client's value in its header.
  - `LocalDockerOptions.dockerHostPorts` names the ports a relay may reach; a
    local upstream on any other is refused (A-R21-03).
  - Every network a sandbox joins, the relay's and the egress proxy's, is created
    with the isolated gateway mode, so the host holds no address on it. A network
    that comes back with a gateway or IPv6 is refused, which needs Docker Engine
    28.0 or later (D-R21-09).
  
  Two assertions hold it: `I4.model-relay-reaches-the-docker-host-only-as-declared`
  and `I5.model-relay-refuses-an-undeclared-local-endpoint`.
- 4dee3f1: The relay meters OpenAI's Responses API (A-R26-01). `RelayDialect` gains `openai-responses`: a `POST` to a granted path ending `/responses` is metered, its usage read from the body or from a stream's `response.completed` event, cached input counted as cache reads. `ModelPrice` gains `maxOutputTokens`, which every model under that dialect must name, and which an unreadable answer is charged as output. The registry asserts the budget and the fail-closed rules under the new dialect.
- 832e0e7: R3: the browser behavioral adapter, and the browser it observes through.
  
  `LocalDockerProvider.browse` starts one container per call in the sandbox's
  network namespace (`--network container:<sandbox>`) and not its filesystem or
  process tree, from a browser image pinned by digest and run by its content ID.
  The container has the probe's limits and a memory and process ceiling: a
  read-only root, every capability dropped, no new privileges, an unprivileged
  user, nothing mounted. Chrome runs without its own process sandbox, which
  cannot start inside those limits; the container is the boundary. The browser
  is driven over a pipe, never a port, and its program arrives on standard
  input.
  
  A request is a port and a list of steps: `goto` (a path), `click`, `fill`,
  `press`, and `observe`. A step names its element by role and accessible name,
  by label, or by visible text, and by nothing else. Every request the page
  makes to a host other than the loopback is refused inside the container and
  its host reported. The browser observes and decides nothing.
  
  `BrowserBehavioralAdapter` starts a scenario's `serve` detached, browses it,
  and compares on the host. A refused host fails the scenario unless its
  `mayBlock` lists it, a document that navigates off the loopback always fails
  it, and a step that could not be done fails it and leaves every later
  observation unmade. Text and a value are held against a visible element
  unless the scenario names `visible` itself. One browser scenario per handle. Stack detection carries
  the adapter when the provider has a `browse` and names `behavioral:browser`,
  with the provider as the reason, otherwise.
  
  Contract amendments: `SandboxProvider.browse` (optional; A-R3-01) and the
  types it speaks, `BrowseTarget`, `BrowseStep`, `BrowseRequest`,
  `BrowseObservation`, `BrowseBlockedHost`, and `BrowseResult` (A-R3-02).
  `StubSandboxProvider` has no `browse`.
  
  No real run builds a behavioral adapter of any kind yet. Wiring scenarios into
  the line is R76.
- 27b164d: R39: `LocalDockerOptions` gains `labels`, Docker labels the local provider
  puts on every container and network it creates: the sandbox, its egress
  proxy, its relay, and their networks. A key outside Docker's lower-case
  reverse-DNS form, under a prefix Docker reserves, or a value with a control
  character is refused at `create` with the new `labels` refusal layer (#19,
  D-R39-05).
  
  The conformance registry's `I1.vault-implementation-exposes-only-named-operations`
  now reads a constructed `LocalVault` and its whole prototype chain, and
  requires every named operation to be a plain method (#65). The I4 merge-token
  check's file reader refuses a file it cannot read instead of counting it as
  empty (#93).
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- ed19c31: R6: a driver for any OpenAI-compatible endpoint (D-R6-01 to D-R6-07,
  A-R6-01 to A-R6-05).
  
  - driver-openai-compatible (new): `OpenAICompatibleDriver` runs the agent loop
    on the host, every tool call inside the sandbox through `provider.exec`,
    and every model call through `provider.relayCall`; a provider without it
    is refused. The operator's configuration — origin, path, header,
    scheme, provider, family, version, a model per tier, prices, the output
    ceiling, parallelism, and the turn bound — is required in full and checked
    by `checkConfig`. Tools are `Bash`, `Edit`, `Read`, `Write`. A response
    naming another model, or none, or reporting no usage, refuses the task.
    Every feature capability is false; `parallelism` is configured.
  - sandbox: `RelaySpec.scheme` (`'raw' | 'bearer'`) is required, and the relay
    reads a second meter dialect, `'openai-chat'`. `SandboxProvider` gains an
    optional `relayCall`, which `LocalDockerProvider` implements from inside
    the relay's read-only container.
  - driver-claude-code: its relay declares `scheme: 'raw'`.
  - api: `buildGraph` attests an `OpenAICompatibleDriver` in every driver seat.
    `factory-host` reads `FACTORY_ENDPOINT_CONFIG` and `FACTORY_ENDPOINT_KEY`
    to seat it; `parseEndpointFile` and `seatedDrivers` are new.
  - conformance: a second assertion under each `driver.*` claim, four external
    invariant assertions in the new package, and the relay's budget and
    fail-closed assertions under `openai-chat`. A claim assertion id may carry
    an implementation suffix, `driver.<key>.<name>`.
- 473324b: The relay meters what it forwards, and starts on Windows (R66).
  
  - A price table naming a model that searches on every call (`PER_CALL_MODEL`: an id ending `-search-preview` or `-search-api`, dated or not) is refused at provisioning and by the relay's own start. A search is billed outside the token counts the meter reads (#205).
  - The `openai-responses` dialect reads the tier an answer reports, from the body and from `response.completed`, and stops forwarding after one served at any tier but `default`, as `openai-chat` does (#208).
  - The relay's source is written to its container's standard input and is in no argument, so it no longer counts toward the Windows command-line limit. `AppliedRelay.runArgs` is now the `docker create` argv. `relayCreateArgs`, `windowsCommandLineLength`, and `WINDOWS_COMMAND_LINE_LIMIT` are exported, and each driver that ships a meter tests its own table against the limit (#207).
  - New conformance entry `I5.model-relay-source-is-in-no-argument`; the openai-chat and openai-responses fail-closed entries gain the cases above.
- d46c282: R77: every container and network a local provider creates carries an
  ownership label, `factory-sandbox.owner`, whether or not its caller passed
  `labels`, and a caller that names that key is refused. `sweepLeftovers`
  removes labelled containers that have been exited, dead, or created and never
  started for thirty minutes, then labelled networks no container is on. It
  never forces a removal, so the daemon keeps a container that is running, and
  it finds nothing by name (#260). A waiter on an image tag's lock now waits on
  a holder file that is empty or part written instead of failing on the parse
  (#253).
- 6b4fbcb: S1: the walking skeleton. Three stubs, three stations, one fixture task, one
  gate verdict, and a runtime that refuses to carry a run above L1 while any
  of them is wired.
  
  `@olympus-ai/api` is new: `startRun` is the programmatic entry point (the
  runtime as a service, of which an in-process call is the first form), the
  line runs `spec`, `build`, and `verify` over a `ComponentGraph` with locks
  re-verified on the way into each station and again after the checks, and
  `unsafeComponents` reads every component's `unsafe` declaration before a run
  starts. `SKELETON_LINE` is the line's own declaration: no policy engine, no
  tamper analysis, no claim/evidence diff, no station beyond the three. The
  task is validated and snapshotted before anything is locked; a manifest with
  no required check, a duplicated id, or a locked path that is absolute or
  escapes the workspace is refused as `invalid-request`.
  
  `StubVault` (vault, in-memory, real SHA-256 locks, `ifVersion` guarded run
  state), `StubSandboxProvider` (sandbox, host execution with no container),
  and `StubDriver` (core, a canned claim and no model call) each implement
  their contract exactly and declare what they cannot enforce. `core`, `vault`,
  and `sandbox` gain a `test` script and include their tests in the package
  program.
  
  Conformance: `I5.stubs-declare-unsafe` pins each declaration's type shape
  with a compile-ok fixture, `I5.unsafe-component-refused-above-l1` runs the
  entry point and requires the refusal at L2 and L3 naming all four components
  and a passing gate at L1, and the I9 terminal scan now covers
  `@olympus-ai/api` and refuses a program whose tsconfig leaves any `.ts`
  under `src` out (`sourceFilesOutsideProgram`). `WorkspacePackage` exposes
  `main` and `types` separately and `I8.fixture-paths-match-published-entries`
  refuses a package whose two diverge (`entryDivergence`). The tsconfig
  `paths` map gains `api`, and `vitest.config.ts` derives `resolve.alias` from
  that map through the one reader in `kit/paths.ts`. One pending entry is
  added under I3, `I3.lock-preserves-earlier-entries`, owed to P1 after the
  external review of S1, and the I3 baseline is raised from 2 to 3 for it;
  no other baseline number changed and none was paid.

### Patch Changes

- 4fa60e3: One build of a harness image tag at a time (A-R53-02, #231). `recordedImage` holds a lock per tag around inspect, build, and record, so two hosts started together are handed the same image instead of one of them an ID the engine no longer holds. A lock left behind by a build that was cut short is refused and names the directory to remove; it is never taken over.
- 8110a86: F3: the conformance kit and the invariant registry. `@olympus-ai/conformance`
  compiles annotated fixtures to prove that violations of I1-I10 fail to
  typecheck, runs repository-level checks for the rest, and maps every
  invariant and every capability claim to its assertions or to the unit that
  owes them. Every package gains a `lint` script under the single workspace
  ESLint configuration.
- 4bf9487: `LocalDockerProvider` runs every command with the workspace as its working
  directory, as `SandboxProvider.exec` now requires, rather than wherever the
  image left it. A check whose pinned command names a path relative to the
  tree, such as `node node_modules/vitest/vitest.mjs run`, now finds it
  (D-I1b-11).
- a45452b: P11 review fixes. The probe's response limit is a deadline from the moment a
  request is sent, not a socket-idle timer a trickled body keeps resetting. The
  HTTP adapter fails an oversized response whatever the scenario expected of its
  body, refuses a scenario array with a hole in it, refuses an expected `json`
  that JSON cannot carry, and no longer reads a number past JSON's range as
  `null`. The probe's isolation assertion now inspects its PID namespace,
  `no-new-privileges`, and user, and checks for the product's file from inside
  the probe with a control, so a failed exec cannot pass for absence.
- 5536bdc: P12 review fixes, from the external review triaged in
  `docs/reviews/2026-09-25-P12-credential-relay-triage.md`.
  
  The local provider refuses a spec whose egress allowlist names the relay's
  upstream host, which would make the proxy a second route to it; `RelaySpec`
  makes the refusal an obligation (D-P12-11). A relay's teardown attempts every
  step and reports everything it left behind, and a failed start reports its
  cleanup failure beside its cause instead of dropping it (D-P12-12).
  
  The credential assertion searches the workspace mount at every depth, refuses
  an entry it cannot read, and its control proves the scan with a nested canary
  (D-P12-13). The relay suite reads only Docker's "not found" as absence, and
  its startup refusals require the relay's own diagnostic beside a valid-start
  control (D-P12-14).
- 6d32e07: The first driver: the Claude Code CLI, run inside a sandbox the driver did not
  provision and cannot replace. `ClaudeCodeDriver` holds the `SandboxProvider`
  that provisioned the handle in `TaskRequest.sandbox`, and every command it
  issues goes through `provider.exec`, so the mount table is the only filesystem
  the model can reach. A driver constructed without a provider cannot be
  constructed.
  
  `TaskRequest.stablePrefix` is appended to the session's system prompt and
  `variableSuffix` is the turn, with the per-machine sections moved out of the
  prefix, so two tasks in one run present the same cacheable span and the second
  reads it rather than writing it again. The granted tools reach `--tools`, which
  decides which tools exist in the session at all; a tool outside the grant is
  unavailable to the model rather than merely unused, and an empty grant is an
  empty session.
  
  `SandboxProvider.exec` gains an optional `ExecOptions` whose `env` carries a
  credential without it appearing in any argument vector: `LocalDockerProvider`
  passes `--env NAME` and sets the value on the `docker` process it spawns, so
  the secret travels through the daemon API rather than through an argv on either
  side of the container. A name that is not an environment-variable name, and a
  name with no value, are refused under a new `environment` layer.
  
  An MCP server contributes its whole tool list to a session, so `--tools` alone
  would leave a granted server's other tools available to the model. The driver
  asks the CLI what the configured servers offer before running the task and
  names everything beyond the grant in `--disallowedTools`, which removes it from
  the session rather than denying it at use time. Servers that cannot be
  inspected refuse the task.
  
  Pays ten registry entries. `I1.driver-executes-inside-the-sandbox` and
  `I4.driver-tool-inventory-validated` become live external assertions, and all
  seven `driver.*` capability claims are asserted against the real CLI in a real
  container — `subagents`, `hooks`, `mcp`, `parallelism` and
  `stablePrefixCaching` by running tasks, `computerUse` and `steering` by proving
  the absence they declare. `pending-baseline.json` drops I1 from 1 to 0, I4 from
  2 to 1, and every `driver.*` claim from 1 to 0. Nothing was added in exchange.
  
  `@olympus-ai/conformance` gains two subpath entries, `./vitest` and
  `./reporter`, so a package can contribute an external assertion without pulling
  the registry into its own typecheck, and `validateAssertionId` now accepts a
  capability claim id spelled the way the capability interface spells it.
  
  Two external reviews, nineteen findings, sixteen fixed on the branch. The
  driver now compares the session the CLI actually started against the grant and
  refuses either direction, which is the backstop every other tool-grant
  assumption rests on. `emitArtifacts` no longer writes through a here-document,
  which content carrying the delimiter could close. Execution configuration is
  refused when it sits where the agent can write it. Reconciliation binds a
  report to every workspace package the run executed, to the tree as it was
  before the run as well as after, and to the assertion the registry registers
  rather than any test whose name carries its id. Capability shapes are type
  aliases, so a capability cannot be added from a compilation unit the registry
  does not see.
- 22079d2: P6 review fixes, from the external review triaged in
  `docs/reviews/2026-09-22-P6-verification-evidence-triage.md`.
  
  A path beneath a link is no longer in a tree. Composition looked diff paths up
  through a base link, so two tasks could make the runtime's host process delete
  a file outside every workspace. Every tree operation now treats such a path as
  absent, or refuses it (D-P6-12).
  
  Each check runs in a fresh sandbox of its own, whose wall clock is the check's
  `timeoutMs`. Admission refuses a timeout that is not a positive integer
  (D-P6-13). A `unit` or `acceptance` check whose suites cannot be counted fails
  the gate, whether or not a count is pinned (D-P6-14). The review seat is given
  the runtime's diff listing, so a deletion is visible to it (D-P6-15), and its
  result is held to the `TaskResult` key set, as build's is (D-P6-07).
  
  The local provider's writability refusal requires search permission as well as
  write permission (A-P6-04).
  
  A check's dispatch through a file the task may be granted is registered as
  `I3.check-dispatch-not-writable-by-the-task`, owned by P7; the I3 baseline rises
  from 1 to 2 (D-P6-16).
- 0023602: R14 review fixes. The line commits the stricter of the reviewer's two seats, so a reviewer resolved to an author's family is recorded as reduced independence whatever family its result reports (codex-1, gemini-1); `I6.every-model-that-built-is-an-author` gains that case. `LocalDockerProvider` no longer holds its own output-cap default: an omitted cap reaches `dockerCli`, whose default a test now runs past (codex-2).
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- 3fde9eb: The model relay's `openai-chat` dialect refuses, unsent, a request for a service tier other than the default, a web search, or audio, because each is billed outside the token usage its meter reads (#88). `driver.subagents` and `I3.workspace-instructions-not-loaded` now read the requests the CLI sent to a recording endpoint, not the model's reply. Whether a role or a planted file reached a session no longer depends on whether a model chose to mention it (#165, #85), and neither assertion calls a model.
- c45c2a7: R81: the registry is evaluated under `vitest.config.registry.ts`, which names
  no setup file and no alias, so the evaluation loads no application code and a
  value import of a sibling package in its load path fails to resolve. The two
  registry modules that imported `@olympus-ai/vault` as a value at load now load
  it inside the assertion that uses it, and the new entry
  `I8.registry-evaluation-loads-no-application-code` holds the configuration,
  the evaluation's import closure, and the CI job that runs it to that.
  `packageTreeHash` now hashes `pnpm-lock.yaml` as a root input, so a run report
  does not outlive a dependency change.
  The sandbox's sweep-wiring test exempts that one configuration, which starts
  no container and names no setup.
- 48d1f19: The browse tests count their own browser containers, by a label only their provider sets, rather than every `browse-` container on the Docker host, so another suite or checkout running sandboxes at the same time no longer fails them. Test only.
- 60b83a0: The deny-all test checks this sandbox's own proxy names rather than every egress network and proxy on the Docker host, so another suite's allowlisted sandbox running at the same time no longer fails it (#56). Test only.
