# @olympus-ai/conformance

## 5.1.0

### Patch Changes

- f53e3da: R51 (A-R51-02, A-R51-03, A-R51-04): Go is a supported stack. A tree with a
  `go.mod` at its root gets the Go set: `go test` with the standard `testing`
  package, read on the host with `@lezer/go` 1.0.3 and run in one pinned Go
  image (go1.27.5) as `go test -json -count=1 -vet=off` under variables the tree
  cannot change (`TestFrameworkAdapter.environment`, merged by the line under the
  property preload's). Suites follow Go's own build rules, and a test file the
  build leaves out, a `TestMain`, `os.Exit` and `runtime.Goexit` are skip
  markers. Assertions are the failing calls on a test value and any call handed
  one, each under its `if` conditions. The reporter reads `go test -json` and
  refuses a report naming a test no file declares, repeating one, or lacking
  one. Coverage is read from a `set`-mode profile. The install is `go mod
  download` from `proxy.golang.org`, held after its step to `go.sum` by a hash
  the runtime recomputes (`DependencyInstaller.written`); `go.sum` is named as a
  lockfile no audit covers. `go.work`, `vendor/`, a newer `go` line, and a
  `replace` outside the tree are refused by name. `.go` is source for the scans.
  `init` writes a Go policy (the proxy, `go.mod` protected) and a Go Semgrep
  rule; readiness probes a Go repository's install, build, suite and coverage in
  the Go image. `TestReporter.outcomes` is now asynchronous and takes the tree.
  New registry entries: `I5.go-start-cannot-be-redirected-by-the-tree`,
  `I3.go-left-out-test-files-and-test-main-are-findings`,
  `I4.init-setup-for-a-go-repository`, `I5.go-readiness-scan-clears-l0`,
  `I5.go-forged-event-is-not-an-outcome`,
  `I3.go-install-writes-only-what-go-sum-holds`,
  `I3.go-install-runs-no-package-code` and `I3.go-run-reaches-integrate`.

## 5.0.1

### Patch Changes

- 958a5e2: A change to a file a coding agent or an editor runs or obeys is a protected path touched, whatever the policy lists and whatever the stack: the exit it reaches waits for a person, who is told the path. The list is anything under `.claude/`, `.gemini/`, `.cursor/`, `.codex/`, `.agents/`, `.vscode/` or `.devcontainer/`; `.mcp.json`, `.devcontainer.json`, `*.code-workspace`, `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, `AGENTS.override.md`, `GEMINI.md` and `.cursorrules`; and Copilot's files under `.github/`, at any depth and in any letter case. A file one of those imports or runs is not followed. `@olympus-ai/adapters` exports the list as `AGENT_FILE_GLOBS` and `isAgentFile`. Two registry entries, `I3.agent-files-are-protected-paths` and `I3.repository-guard-covers-agent-files`, hold the line and this repository's guard to it.

## 5.0.0

### Minor Changes

- e37aab6: A-I1a-08: `UsageReading` gains `pending`. The line writes a `pending` usage
  record through `recordUsage` after provisioning a driver's sandbox and before
  calling the driver; the call's terminal reading follows for the same task and
  attempt. A process stop while the call was in flight used to leave no record,
  so a resume replayed the task and the run total read `exact` without the
  killed call. A `pending` that nothing followed is now a lost reading: the
  resume is refused `meter-lost`, and `costTotals` counts it as a lost call and
  reports `lower`. The pending record is stored without a reference from run
  state; `Vault.readUsage` lists it by run (D-I1a-12).
  
  The conformance registry adds `I2.call-recorded-before-it-is-made`, and a
  pending entry `I2.relay-bound-to-tier-model` owned by R14 (D-I1a-13), with
  I2's pending baseline raised to 1 and R14 added to the registry's units.
- 421d633: A-P4-06: `TaskAttempts` gains `starts`, and a replayed attempt is spent rather
  than free. `startAttempt` counted nothing for a task already `running`, so a run
  killed between the commit marking a task running and the commit recording its
  result invoked the driver again at no cost — repeatable, and reachable by an
  ordinary crash loop rather than only by an attacker. `starts` now counts every
  invocation including a replay, bounded by `maxIterations * (retry.max + 1)` for
  the station, past which the task parks with a new `ParkCause` arm,
  `starts-exhausted`.
  
  `iterations` and `retries` keep their meaning: they measure work, and a replay
  costs neither, so a transient crash cannot park a task that was going to pass.
  The P4 accept criterion and `comparable()` now name which counts must match
  after a resume and which must only never fall below the work required.
- 296e28d: A-P4-01: `StationRefusal` gains `approval-blocked` and `approval-required`,
  each carrying the `ApprovalKey` it read, and `same-family-reviewer`, carrying
  the review task and the shared `ModelFamily`. `parked` now names its task, a
  closed `ParkCause` (`iterations-exhausted` | `retries-exhausted`), and the
  `limit` it reached.
  
  A-P4-02: `ReviewSeat` records a seat's authors, reviewer, and whether its
  independence is reduced; `RunState.reviews` holds every seat, so the record is
  durable rather than a field on a `GateResult` nothing persists.
  
  A-P4-03: the Vault gains `recordAdmission`, once per run, holding the `Run`, the
  resolved `Policy`, and each station's artifacts with their admission hashes;
  and `recordTaskResult`, so a claim and the author's model identity survive a
  resume or a wait for approval. `RunState` gains `admission`, `phase`,
  `attempts`, `results`, `approvals`, and `reviews`; `VaultRefKind` gains
  `admission` and `task-result`. A resume reads its level, policy, and bounds
  from the Vault and never from its caller.
- d7cbc9a: A-P4-04: `ApprovalGrant` gains `usedAt: string | null`, and a human approval
  now crosses one station exit rather than every later visit to the same station.
  `transition` requires an unspent grant and returns the `ApprovalKey` it spends;
  the line marks that grant used in the same commit as the station move, so a
  stop between the two leaves it unspent. `approveStation` records a new grant
  when no unspent one exists, so a task rebuilt after a failed verify is approved
  in its own right. Spent grants stay in run state: they are the record that a
  human approved.
  
  A-P4-05: three fixes to what the line hands a station. `readText` hashes the
  bytes it read and compares them to the admission hash, so a locked artifact
  swapped between the lock check and the read is caught rather than handed to the
  model. `runTask` takes its workspace mount mode from the station contract's
  `writeBoundary`, so a review seat — which is granted no glob — is mounted
  read-only over the work it judges. `recordTamper` takes the suspect separately
  from the task it fails, so a mismatch found before a task ran is attributed to
  the last role that actually acted or to `unattributed`, and records the
  provenance of the driver at the station where it was found.
  
  Both surfaced by P4's external adversarial review; see
  `docs/reviews/2026-09-17-P4-station-machine-adversarial-triage.md`.
- 3528016: A-P9-01: `RunState` gains `cancelled: RunCancellation | null` and `StationRefusal` a `cancelled` arm. The station machine refuses every step of a cancelled run, and `LocalVault` refuses a stored state without the field.
- 3528016: A-P9-02: `RunState` gains `halted: RunHalt | null` and `StationRefusal` a `halted` arm. The API server commits a halt when a drive ends in an error, the station machine refuses every step of a halted run, and `LocalVault` refuses a stored state without the field.
- 62147bc: I8.ceiling-bearing-probe-check-is-exercised: every ceiling-bearing readiness
  probe is scanned over a fixture where its property does not hold, so a probe
  whose check always answers supported fails the gate (D-R1-24, issue #33).
  Runtime assertions take an optional timeoutMs.
- 0023602: R14: a model tier per station and escalation (A-R14-01, A-R14-02). `CapabilityScope` gains `tierByStation` and `escalation`, both required; `core` resolves a call's tier with `tierFor`. Under a granted escalation the line raises a task's tier one step per `afterFailedGates` failed gates, up to the ceiling, and records each step as a `tier-escalated` decision. The reviewer is seated against every model that built the reviewed tasks. The line prices each call's relay for the model it resolved and no other, and the Claude Code driver maps tiers to exact model ids and pins every model setting the CLI reads to the call's model. `dockerCli` bounds the output it holds, 64 MiB by default, and `LocalDockerProvider` ends a sandbox whose command prints past it, refusing at the new `output` layer. Pays `I2.relay-bound-to-tier-model` and `I9.sandbox-output-is-bounded`.
- 2dc1f11: A-R2-01: `IntegrationMerged` gains `mergedAt`, GitHub's merge time, read back
  from the pull request after the merge or from the one a resume finds already
  merged; the local Vault refuses a merge record without one. A-R2-02: `Vault`
  gains `listRuns()`, every run the store holds any record for, a run refused at
  admission included. The conformance registry adds `I2.vault-lists-every-run`,
  and the integrate assertion checks the recorded merge time.
- 4cf6c6c: A finding's outcome is named for what the runtime proves (A-R28-02). `FindingOutcome`'s `resolved` is now `addressed`, and R2's per-seat and per-family `resolved` rate is now `addressed`: a runtime-observed change reached the cited place, never proof that the cited problem is fixed. A record still saying `resolved` is refused. The assertions that said `resolved` say `addressed`.
- b0a143a: Admission above L0 refuses when no readiness scan ran (A-R40-02). `AdmissionRefusal` gains `readiness-unscanned`; a run above L0 whose request carries no scan port, or whose record holds no scan, is refused at admission and on resume rather than admitted on the policy terms alone. The adapter-controls check now runs before the readiness check, so an L3 run lacking a control still names it. The benchmark passes its runs a declared L2 scan port.
- b92b5a6: A-S1-01: the failure arm of `StationTransition` is `StationRefusal`, a
  discriminated union on `reason` where each arm carries its own typed payload
  beside a `message` for display: `gate-failed` the failed checks (`FailedCheck`:
  id, exit code or null, cause), `lock-tamper` the tampered paths
  (`TamperedPath`), `violation` the recorded refs, `unsafe-above-l1` the
  component names, `capability-missing` the station and capability, `parked`
  the cause and retry count. `detail: string` is gone. The api's
  `invalid-request` outcome gets the same treatment: `RequestProblem` carries a
  field path and a code beside its message. No test reads a refusal by
  pattern any more. `I5.transition-has-no-warn-and-continue` is rewritten to
  refuse a prose-only refusal, a payload that belongs to another reason, and a
  refusal with no message.
- 88ce19c: A-S1-02: `MountTable.workspace` admits `mode: 'ro'` as well as `'rw'`, so
  verification can run against a tree the checks cannot modify. I1 at the
  substrate is restated: at most one mount may be rw, and if one is, it is the
  workspace; `others` still admits ro only. The skeleton's line mounts the
  workspace rw for build and ro for verify. `I1.mount-table-single-rw` is
  rewritten for the restated invariant and was shown failing on a two-rw table
  and on an rw entry in `others`; the pending `I1.mount-layer-enforcement` now
  also requires a provider to honour the workspace mode. The stub provider
  declares that it does not.
- a00afa5: A-S1-03: `RunState`, `TaskResult`, and `AgentClaim` are read-only records,
  arrays included. A consumer holding one cannot rewrite a task's status, move
  the run to another station, append a reference, or edit the model's claim; a
  new state is a new record committed through the Vault. The stub vault and
  stub driver keep handing out copies, since `readonly` is erased at run time.
  Conformance gains `I2.records-are-readonly`, a compile-error fixture over
  every mutation the modifiers refuse.
- 8110a86: F3: the conformance kit and the invariant registry. `@olympus-ai/conformance`
  compiles annotated fixtures to prove that violations of I1-I10 fail to
  typecheck, runs repository-level checks for the rest, and maps every
  invariant and every capability claim to its assertions or to the unit that
  owes them. Every package gains a `lint` script under the single workspace
  ESLint configuration.
- 4ba4fbf: F3 amendment after an external adversarial review of the conformance kit.
  Six findings fixed: the protected-paths guard now covers the manifests and
  test and compiler configuration that CI's four commands read, and matches the
  `gate-change` label by exact element rather than substring; a new I7
  assertion refuses any inline `eslint-disable` or configuration comment in
  package sources that names one of the three I7 rules or silences every rule;
  `compileOkSource` refuses `expect-error` annotations and requires zero
  diagnostics like `compileOk`; the capability-key assertions check key-set
  equality in both directions and reject index signatures and empty sets
  (`keysEqual` is a new kit export); external assertions are refused outright
  until execution reconciliation exists, recorded as
  `I8.external-assertion-execution-reconciled` owed to P2, and no longer count
  toward an entry's state; and the I6 seat obligation now states that reduced
  independence is reportable at L0-L2 only while L3 refuses a same-family
  reviewer. `verifyExternalAssertion` and the `root` evaluation option are
  removed. Six further findings are recorded as known limits of type-level
  fixtures in `docs/decisions/F3.md`, and the triage is recorded in
  `docs/reviews/`.
- bfe0f83: F3 amendment after maintainer review. The registry reports four states
  (`partial` separates an invariant with live assertions and owed work from one
  with nothing owed), ratchets every pending count against a committed baseline
  (`pending-baseline.json`: a count above it fails CI, a decrease shows as a
  delta, and the ratchet is itself a registered assertion), and proves with a
  fixture that the I7 cast scan sees through `raw as unknown as string`.
  `FixtureCompiler.build` exposes the program for scan-based fixtures;
  `castFixture`, `checkCastFixture`, and the baseline reader are new kit
  exports. The remaining I7 sinks are recorded as a pending assertion owned by
  M2 rather than as an open hole.
- e37aab6: I1a: the real line. `packages/api` gains `buildGraph`, the one place a
  component graph is built, and `startRun` and `resumeRun` take only a graph it
  built. Provenance is read once, at build time, and is positive: a component is
  safe only when it is a `LocalVault`, `LocalDockerProvider`, or
  `ClaudeCodeDriver`, so a wrapper that drops a stub's declaration is refused
  above L1 rather than passing as safe. `SKELETON_LINE` is deleted. `composeHost`
  builds the production graph, and the `factory-host` executable serves the API
  over it, configured from its environment.
  
  The line provisions each sandbox from the host's profile (image and limits) and
  each driver task with the driver's relay under the budget policy grants its
  role. Contract changes: `UsageRecord.model`, set from the runtime's resolution
  of the scope's tier (A-I1a-01); `Driver.relayRequest()`, contract 1.1.0
  (A-I1a-02); a `lost` usage reading, written when a sandbox that ran a call
  cannot be read (A-I1a-04); `Vault.readUsage` (A-I1a-05); a `meter-lost` resume
  refusal, recorded as a decision (A-I1a-06); and `escalations` on the
  `approval-required` refusal and the `awaiting-approval` standing (A-I1a-07).
  Cost totals say whether they are exact or a lower bound (A-I1a-03). A run over a
  repository with no test framework reaches the `integrate` approval with that
  named among its escalations. The Claude Code driver gives the CLI a home under
  `/tmp`, so it runs as whatever uid the line gives its sandbox.
- 4bf9487: I1b: `integrate` merges. `packages/api` gains `GitHubIntegrator`, a graph
  slot the builder attests like the other real components: `integrate`'s work
  pushes the run's accepted change as one commit over `baseCommit` through the
  GitHub REST API and opens its pull request, and once a human approves the
  exit the runtime merges it, before the grant is spent (D-I1b-01). The commit
  is built from the verified tree after every file `baseCommit` tracks is
  compared with the base snapshot, and the base branch must not have moved
  (D-I1b-03); any failure halts the run (D-I1b-04). A graph with no integrator
  carries no run above L1, and admission refuses a policy whose egress names a
  host the remote is reached on (D-I1b-05). The host holds the token from
  `FACTORY_GIT_REPOSITORY`, `FACTORY_GIT_BASE_BRANCH`, and `FACTORY_GIT_TOKEN`.
  
  The Vault gains `recordIntegration` and `readIntegration`, and `VaultRefKind`
  gains `integration` (A-I1b-01). The per-run report, `runReport`, is served at
  `GET /runs/:id/report` and printed by `olympus-ai report <run id>`
  (D-I1b-07). `@olympus-ai/conformance` exports an in-process GitHub server,
  `FakeGitHub`, at `./fake-github`.
- b42cd34: The three contract gaps S1 surfaced that wait for their units are pending
  registry entries rather than prose: `I1.driver-executes-inside-the-sandbox`
  (P5, with P2), `I2.unstarted-check-is-in-the-evidence` (P6), and
  `I5.check-command-has-a-grammar` (P6). The I1, I2, and I5 baselines rise by
  one each. Nothing is paid.
- c14c11e: P1: `LocalVault`, the Vault contract over the local filesystem.
  
  Content-addressed files rather than a database. An evidence bundle, a lock
  manifest, and a violation are written once and never edited, so the bytes on
  disk are exactly the bytes that were hashed: `sha256sum` over an object file
  reproduces the hash in its name, with no Olympus and no schema in the trust
  path. That verifiability is the audit claim, not a compromise on the way to
  one.
  
  - **Locks** accrete. Each `lock` writes a new generation carrying every earlier
    entry, so the spec locked at `spec` is still verified after `test-design`
    locks the acceptance tests. An already-locked path is refused rather than
    re-hashed: re-locking is how a tamper would launder itself.
  - **Verification** resolves real paths, so a locked file swapped for a link out
    of the tree reports `actual: 'escaped'` beside `'missing'` for a deletion,
    rather than hashing whatever it now points at.
  - **Run state** commits through an exclusive create (`wx`) of a version-named
    file. That single filesystem operation is the whole concurrency control:
    nothing reads a version in order to decide whether to write, and there is no
    `current` pointer whose second, non-atomic step could wedge a run.
  - **Two roots**, store and artifacts, and the constructor refuses a nested
    pair: a store inside the tree an agent writes is a Vault an agent can reach.
  
  Pays down `I3.lock-verification-detects-change` and
  `I3.lock-preserves-earlier-entries`, lowering the I3 pending baseline from 3 to
  1, and adds two assertions the unit's conformance line requires:
  `I5.stale-commit-is-refused-under-contention`, which contends from eight
  separate processes on one `ifVersion` and requires exactly one winner, and
  `I1.vault-implementation-exposes-only-named-operations`, which enumerates the
  prototype because a TypeScript `private` method is public at run time.
  
  `StubVault` is unchanged and still wired into the skeleton; replacing stubs is
  the integration unit's job.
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
- 6dd2688: P3: the policy engine. `StrictPolicyEngine` implements `PolicyEngine` from F2:
  `resolvePolicy` turns the sparse authored `PolicyDocument` into the total
  `Policy` the runtime consumes, filling all forty `station:level` approvals and
  giving every key the document omits `human-required` rather than `auto`;
  `resolveAutonomy` refuses a request above the tightest of the global cap, the
  station cap and the role's ceiling with `exceeds-cap` and never returns a lower
  level (I5); `resolveCapabilities` refuses an undefined role with
  `capability-missing` and a station outside a role's `stations` with
  `station-forbidden`, and otherwise returns a frozen copy of exactly what the
  policy grants (I4).
  
  Beside the engine: `validatePolicyDocument` narrows an already-parsed `unknown`
  to a `PolicyDocument`, reporting every defect at its path and refusing an
  unknown key at any level rather than ignoring it; `validateToolGrants(policy,
  inventory)` checks tool grants against a driver inventory that is mandatory, so
  an empty inventory refuses every grant instead of reading as allow-all;
  `DEFAULT_POLICY_DOCUMENT` ships `globalCap: 2`, human triggers only, the
  protected-path list, and no role at all, because a shipped grant is a grant
  nobody authored. The union lists the validator needs (`STATION_IDS`,
  `AUTONOMY_LEVELS`, `TRIGGER_KINDS`, `APPROVAL_KEYS`) are derived from total
  records over the contract types, so a new station cannot drift away from them.
  
  The engine takes a parsed value; no package gains a YAML parser. The loader and
  its hardening are owed to P9 as `I5.policy-document-load-is-hardened`.
  
  Registry: `I4.unlisted-capability-refused`,
  `I4.omitted-approval-is-human-required` and `I5.over-request-refused` are paid
  and live, joined by `I4.tool-grant-requires-an-inventory` and
  `I4.empty-inventory-refuses-every-grant`. `I4.driver-tool-inventory-validated`
  is a new pending entry owned by P5. The I4 baseline drops from 2 to 1; I5 stays
  at 4, one entry swapped for another. Decisions D-P3-01 to D-P3-07.
- 296e28d: P4: the station machine. `core` gains the ten `StationContract`s, with
  `test-design` held to the locked spec and a review seat barred from the author
  narrative and the plan by type and by `contractTableProblems`, and the pure
  machine over them: `transition` (locks, then approvals, the stricter of the
  contract floor and the policy cell), `seatReviewer` (I6: reduced independence
  recorded at L0-L2, a same-family reviewer refused at L3), `grantedContext`,
  `capabilityRefusal`, `stationCapRefusal`, and `nextStep`, which schedules from
  committed run state alone so a started and a resumed run take the same path.
  
  `api` runs stations 1-8 through it. `startRun` admits a run, refusing before
  anything is written on an invalid request, a missing driver capability, or an
  over-request at any station; `resumeRun` drives an admitted run from its last
  committed state; `approveStation` records a human's grant for exactly the exit
  a run is waiting at. `ComponentGraph` gains a `reviewer` driver, and a run
  request names its artifacts, including a verification manifest and a task
  graph read from the workspace. `SKELETON_LINE` no longer declares the policy
  engine or the missing stations.
  
  `StubVault.lock` now adds to the manifest and refuses an already-locked path,
  as `LocalVault` does; the replace semantics went unnoticed while the skeleton
  locked once.
- 22079d2: P6: verification and evidence. A run's trees are runtime-owned: admission
  snapshots the working tree as the base, each build attempt runs over a fresh
  copy of base and the accepted diff, and verification runs the pinned checks
  over a tree built from base and the cumulative diff, read-only with no
  egress. `git` is never spawned. `ComponentGraph` gains `workspaces`, a
  `WorkspaceStore` (`localWorkspaceStore`).
  
  The task's own diff is held to the locks (a locked path in it is a
  lock-tamper) and to its grant (a path outside the role's and the station's
  globs is a `capability-escape` violation). Suite counts are taken by the
  adapters from the verified tree on the host. The claim's file list is diffed
  against the runtime's diff into `claimEvidenceDiff`, recorded as a
  `claim-mismatch` violation that does not halt the run. A driver result with a
  key outside the `TaskResult` contract is refused before it is recorded. The
  review seat's workspace holds only the files its grants cover. An L3 run is
  refused at admission while any adapter control is unavailable
  (`admissionRefusal`). `SKELETON_LINE` no longer names the claim/evidence diff.
  
  `@olympus-ai/adapters` exports `diffTrees`, `walkTree`, and
  `hashRegularFile`.
- 329c049: P7: tamper detection. `analyzeTamper` reads the tree a task was handed against
  the tree its checks ran over and reports weakened, removed, or widened
  assertions, added skip markers, deleted tests (moves and renames that keep
  their cases are not deletions), regenerated snapshots, protected-path and
  config touches, and changed-line coverage. The line records each kind as a
  violation, carries the report in the evidence bundle, shows it to the review
  seat, and escalates the `integrate` exit; nothing halts the run.
  
  Contract amendments: `TestFrameworkAdapter.enumerateCases` (A-P7-01),
  `TamperReport.coverageDelta: number | null` (A-P7-02), and a required
  `EvidenceBundle.tamper` (A-P7-03). `TransitionInput` gains `tamperFindings`.
  `SKELETON_LINE` now names only the composition gap.
- 90779a3: P8: the TypeScript adapters. `AdapterSet` for vitest (3, 4) and jest (29, 30),
  built for a repository by `buildAdapterSet`.
  
  - **Test framework.** Suites are enumerated the way each framework enumerates
    them, with discovery rules copied from that major's published source, and
    without running anything the repository contains: a config is parsed and its
    literal settings read, and a setting that only running the config could
    resolve is refused rather than enumerated with the defaults. Assertions are
    parsed to operator and arguments, compared across versions of a file into
    `weakened`, `removed`, and `toleranceWidened`, and skip markers are reported
    by chain and test name.
  - **Coverage.** Changed-line coverage over the istanbul JSON report a sandboxed
    check wrote. A changed source file the report does not mention is uncovered,
    and a missing or malformed report is refused rather than read as a number.
  - **Manifest.** Every config file added, removed, or modified between two
    trees, by content.
  - **Behavioral.** CLI scenarios, run inside the sandbox through the provider
    and judged on the host. HTTP is P11 and browser is R3; `unavailableControls()`
    names both, and names mutation (M3), so no set clears L3 at M1.
  - **L3.** `adapterAdmission` refuses L3 for a set that lacks any control,
    naming each, derived from its slots rather than trusted from its report.
  
  Nothing is followed through a symbolic link, and no adapter loads a module by
  a computed name or imports anything that runs code; the registry asserts the
  second as `I1.adapters-execute-nothing-on-the-host`.
  
  The ledger: `I5.unsupported-stack-is-loud` is paid; `I1.adapters-execute-nothing-on-the-host`,
  `I2.unmet-expectation-fails-the-gate`, and `I2.check-result-declares-expectation`
  are live; `I5.adapter-refusal-enforced-at-admission` is pending, owed to P6.
  I5's baseline stays at 6.
- 3528016: P9: the runtime as an HTTP service. `createApiServer` serves create, status, approve, cancel, and an event stream behind a local token. `admitRun` splits admission from driving. `worstCaseCost` is the exact bound a run above L0 must have approved, and `loadPolicyFile` reads `policy.yaml` with an exact parser pin, no aliases, a byte cap, and a depth limit. The conformance registry pays `I9.api-runs-headless` and `I5.policy-document-load-is-hardened`, and the I9 terminal scan resolves bindings through the checker.
- 0cc8f46: R10, the trust ratchet. Within a run, capability only narrows. Policy classifies sensitive paths by class (`sensitivePaths`), grants a role the classes it may read (`sensitiveGrants`, none by default), and declares per role a `narrowed` scope of tools, egress, and level ceiling, each refused at validation when wider than the role's own. The trigger policy names, per kind, a trust below which an admitted run is narrowed (`narrowBelow`). A run is narrowed at admission when its author is below that trust or a seated role holds a sensitive grant; one seating a role with no narrowed scope, or asking a level above a narrowed ceiling, is refused. Later input sources call `narrowRun`, which records `capability-narrowed`, commits `RunState.narrowed`, and only then releases the input into a request whose sandbox was built from the narrowed scope. The narrowing is never cleared, and every later exit reads its approval at the narrowed level. A sensitive path is left out of every tree a model is handed unless its role is granted the class in a run narrowed at admission; verification still sees the full tree, and a write to a sensitive path is refused. A policy with none of the new keys admits exactly as before.
- a99a084: R108: a registry report is evidence the change it judges did not write, as
  far as GitHub's own runners allow (#413). In CI each report is counted only
  on GitHub's records of the job that handed it over and the job that ran the
  step writing it: every producing job writes an annotation naming its
  report's SHA-256, the registry job reads those records and each job's step
  results with a new step (`src/kit/job-records.ts`, Node's own modules only),
  and the evaluation refuses an artifact whose bytes the named job did not
  record, a kept report whose producing job did not run its suite, and a shard
  report that carries an entry from a file the workflow gave another shard.
  The reporters record the CI run that wrote each report (`producedBy`), and
  the summary says what each counted entry rests on. A job's own report stays
  its word: the change runs on its runner with root (D-R108-05).
- f99ea35: Telemetry export (R12). A finished run's records can be exported as
  OpenTelemetry traces and metrics in OTLP/HTTP JSON:
  
  - one trace per run;
  - spans for each station, task, driver call, and check;
  - token counts and cost from the relay's meter;
  - decisions as span events.
  
  `GET /runs/:id/telemetry` serves the export, and `olympus-ai telemetry <run id>...`
  prints it or sends it to a collector. The runtime never makes that request; the
  client does.
  
  Two contract amendments supply the times the spans need:
  
  - A usage record carries the runtime's start and end of the call (A-R12-01).
  - Run state records each station the run entered, with the time (A-R12-02).
  
  Records written before R12 are read as untimed, never given a time.
- adf5c9e: R13a: nightly checks without a model. Two job templates, `nightly-integrity` and `nightly-security`, run on a schedule instead of recording a candidate, and each writes one `NightlyRecord` beside the runs. The integrity job re-hashes every object the Vault holds, which the new `listObjects` lists. It also checks every ref and every in-flight run's locks, and compares R2's rates with the previous night's snapshot. The security job runs R17's scanners over the default branch's head under `deny-all`, and audits its npm or pnpm lockfile in a sandbox that can reach only the advisory host the policy names. A part that cannot finish is recorded as a refusal, never as finding nothing. Each finding becomes an `intake` candidate whose fields are typed under the `nightly-finding` schema, and drift that names a run goes into P14's record as `record-drift`. `GET /nightly` returns the records. `TriggerPolicy` gains an optional `nightly` block, `CandidateRecord` gains `schema`, and `TriggerDecision` gains the `job` outcome.
- e752669: R13b: nightly reviewers. Two job templates seat the service's reviewer driver, read-only, under `deny-all` with the model relay as the only route out. `nightly-findings-review` gives a new `findings-reviewer` role the previous UTC day's records: decisions, trigger decisions, refused-delivery counts, and R13a's findings. Each arrives as a runtime id with typed fields and never its text. `nightly-tree-review` seats R9's `security-reviewer` role over the default branch's head, with the tree as its only mount. Each seat's family is checked through `seatReviewer` against every author the day holds or every author merged since the job last completed. At L3 a seat that shares an author's family is refused. Below L3 the job records reduced independence. A reviewer answers in strict JSON. A finding becomes an `intake` candidate only where the runtime can locate it: a file and line the tree holds, under `nightly-tree-finding`, or a record of the day, under `nightly-record-finding`. Any other finding is recorded as refused, and an unreadable answer refuses the job. The reviewer's text is kept as its claim in the nightly record, which gains `review`, and no prompt is ever given it. Neither job writes under any run.
- 49ae3fe: R16, bug-fix intake. `TemplateId` gains `'bug-fix'`, valid on `issue` alone, which records a candidate as `intake-candidate` does; `TriggerPolicy.runTemplates` lists the templates a person's own run may name, none when absent. `RunRequest.template` names a run's template, a run from a candidate takes the candidate's, and the admission record holds it. `Intent` is a union: free text, or a bug fix's `steps`, `actual`, and `expected`, each required and named when missing; a bug-fix run drafts both its spec and its tests and is refused with either supplied. `SpecPart` gains `defect`, which the runtime writes from the intent record and the draft must hold byte for byte, and `reproduction`, which the drafter writes. A check may declare `reproduces: true` beside `onBase: 'fails'`; a bug fix's drafted tests need a required one, and no supplied check and no other run may declare one. The Vault gains `dismissCandidate`, `IntakeEntry.dismissed`, and the closed `DismissalCause`, spending the same mark an admission does; `POST /intake/:id/dismiss` takes a cause and no text, and a dismissed candidate admits no run. The run report names the template and the candidate's issue.
- be3540f: R17 review fixes. A security check's scan copy renames each entry carrying a
  scanner's in-tree configuration name with `.scan-set-aside` instead of
  removing it, so its bytes are still scanned, and refuses as a provisioning
  failure a tree that already holds the renamed name (D-R17-07). The gitleaks
  parser replaces each secret the report holds in every finding's path with its
  fingerprint (D-R17-08). Admission refuses a check naming `deniesRule` unless it
  is required and declares `onBase` (D-R17-09).
- be3540f: R17: security at the gate. `CheckKind` gains `secret-scan` and
  `static-analysis`, each a `SecurityCheckSpec` that pins an image by digest
  and its rules as text, and no command. Admission refuses a manifest that pins
  no secret-scan check, or no static-analysis check over a stack with a
  static-analysis slot, and a security check of any image but the one declared
  for its kind. The runtime runs each over a copy of the tree with the
  scanner's in-tree ignore files removed, its rules on a second read-only
  mount, with no egress, at the base and at `verify`. `CheckResult` gains
  `findings`, fingerprinted by the runtime independent of line (D-R17-02); only
  a finding the base does not account for fails the check (`new-finding`), and
  a suppression marker the diff adds fails it (`suppression-added`) and is
  recorded as a `suppression-marker` violation (`TamperReport` gains
  `suppressionMarkersAdded`). Every failed `verify` iteration, of any check, is
  recorded as a `station-refused` decision with its `gate-failed` refusal, now
  decided by the line (D-R17-06). The scanners are gitleaks 8.21.2, whose image
  moves from `readiness` to `adapters` and is re-exported, and Semgrep 1.95.0,
  the TypeScript set's new `staticAnalysis` slot; a set without one names
  `static-analysis` among its missing controls.
  
  Every spec carries a security part, `RequestedArtifacts.specParts.security`,
  locked with the spec (`AdmissionRecord.artifacts.specParts`). A spec without
  one is refused at `spec` (`spec-part-missing`), and an authorization rule it
  names with no acceptance or behavioral check naming it in `deniesRule` refuses
  the `test-design` exit (`denial-check-missing`). `BaseMismatch.declared`
  admits `null` for a security check with no readable findings on the base. A
  run admitted before this does not resume.
  
  The conformance registry adds ten R17 assertions under I2, I3, and I5, two of
  them over the real images (needs Docker), and the P14 table's two new rows; its `station:gate-failed` row, unconstructed
  until now, is a scenario.
  
  The CLI's `create` takes `--security-part <path>`, sent as
  `artifacts.specParts.security`; the HTTP create body accepts it as its one
  optional artifact key.
- 60b83a0: The admission record names the stack (R18, A-R18-01). `AdmissionRecord` gains `stack`, the `AdapterSet.stack` admission detected on the base, read from the same detection as the unavailable controls; the local and stub Vaults refuse an admission record without one. `RunRecords` gains `stack`, null where no record names one, and `outcomes` adds `caughtFalseDoneByStack`, `autonomyRatioByStack`, and `firstPassYieldByStack`, a run with no recorded stack keyed `unrecorded`. Resume still reads a record written before R18. `I2.admission-records-the-detected-stack` asserts it.
- d039910: R19: drafting at `spec` and `test-design`. A run admitted with a person's
  intent and no spec, or with no acceptance tests, drafts them on the line: a
  drafter writes, the runtime records the bytes it read under one hash, the base
  run runs a test draft, an independent critic reads it, and the exit's approval
  carries the drafted floor; what is approved is written into the artifact root
  and the base and locked against that hash (D-A-DS-01 to D-A-DS-07, D-R19-01 to
  D-R19-20, A-R19-01 to A-R19-10).
  
  - core: `spec` and `test-design` are agent stations with drafter contracts;
    `CRITIC_CONTRACTS` holds the critic seats. `ContextGrant` gains `intent`,
    `draft`, `rubric`. `ReviewSeat.independence` is an `IndependenceGrade`
    (`different-family`, `different-model`, `same-model`). `effectiveApproval`
    takes the drafted floor; `ApprovalGrant` and the transition match a grant
    by key, draft hash, and attempt. `RunState.drafts` records each station's
    attempts. `ParkCause` gains `drafts-rejected`; `StationRefusal` gains
    `same-family-drafter`. New: `seatTask`, `seatTestDrafter`, `gradeOf`,
    `retrySuffix`, `grantedCriticContext`, `DRAFT_ROLES`.
  - vault: `AdmissionRecord` holds each artifact as supplied or drafted, the
    acceptance manifest, the two new spec parts, the intent, and the rubrics.
    New operations `recordIntent`, `recordRubric`, `recordDraft`,
    `recordCriticResult`, `recordDraftLock`, `readLocks`. Base records are kept
    once per run and draft hash (`readBaseRun(runId, draft)`). New decisions
    `approval-rejected`, `draft-sent-back`, `draft-floor-applied`. A record or
    state written before R19 reads as it did.
  - api: `RequestedArtifacts` takes `'draft'`, an acceptance manifest, and the
    run-requirements and questions parts; `RunRequest` takes `intent` and
    `rubrics`; `ComponentGraph.drafting` names each seat's driver.
    `approveStation` takes the draft hash; `rejectDraft` is new. A run's
    standing names the draft a person decides. The worst case counts every
    drafting seat. R2's rates gain grade keys. Default rubrics ship as
    `DEFAULT_RUBRICS_DIRECTORY`. HTTP: `POST /runs` takes `intent`,
    `POST /runs/:id/approve` takes `draft`, and `POST /runs/:id/reject` is new;
    the host reads `FACTORY_RUBRICS_DIR`.
  - cli: `create` takes `--draft-spec`, `--intent`, `--draft-tests`,
    `--acceptance-manifest`, `--run-requirements`, and `--questions`;
    `approve` takes `--draft`; `reject` is new.
  - compiler: ships the `spec-drafter`, `spec-critic`, `test-drafter`, and
    `test-critic` roles.
  - conformance: one assertion for each of R19's conformance sentences, P14's
    table rows for the new decisions, and I1's operation set at twenty-four.
- 2dc1f11: R2: outcome measurement. `outcomes()` derives safety (caught false-done rate,
  escaped rate `not-established`) and throughput (autonomy ratio, first-pass
  yield, iterations to green, rework, refusals and parks by cause, approval wait,
  cycle time, cost per merged change) from Vault records across every run the
  Vault lists, each rate with its sample and a one-sided 95% Clopper–Pearson
  bound, and `no-sample` where there is none. `estimateCost()` gives the likely
  cost beside the worst case at a `cost-unapproved` refusal, or declines below
  five past tasks per station and model. `RunReport` gains `standingSource`.
  The service serves `GET /outcomes` and the CLI gains `outcomes`. Conformance
  adds `I2.outcomes-derived-from-run-records` and
  `I5.outcomes-refuse-without-a-sample`.
- bc2ada7: R20: role compiler. Every seat runs under instructions a person wrote, compiled
  from a roles directory at admission and pinned by hash (D-A-RC-01 to D-A-RC-06).
  
  - New package `@olympus-ai/compiler`, depending on core alone:
    `compileRoles(directory)` reads one `<role-id>.md` per role and returns each
    as a `CompiledRole` with the SHA-256 of its bytes, or every entry it refused
    (`unreadable`, `not-regular`, `invalid-name`, `too-large` past 32 KiB,
    `not-utf8`, `empty`), each named. It ships `builder` and `reviewer` as
    `DEFAULT_ROLES_DIRECTORY`.
  - core: `CompiledRole` gains `sha256`. `TaskRequest.role` is a `CompiledRole`,
    and `spawnSubagent` takes one. `DRIVER_CONTRACT_VERSION` is 2.0.0.
  - vault: `AdmissionRecord.roles` pins every compiled role, and both Vaults
    refuse a record without it. `UsageRecord.role` names the role id and hash
    each call ran under (`RoleVersion`). `AdmissionRefusal` gains
    `roles-refused` and `role-undefined`.
  - api: `RunRequest.roles` is the roles directory's absolute path, compiled at
    admission. A directory inside the workspace or the workspace store is
    refused (`overlaps`); a broken entry refuses as `roles-refused`, and a graph
    naming a role with no file, or a run with no `reviewer`, as `role-undefined`,
    before any driver call. The review seat runs under `reviewer` with its
    task's grants. A resume refuses a record with no roles. The server takes
    `rolesDirectory`, and the host reads `FACTORY_ROLES_DIR`.
  - driver-claude-code: every task's role is rendered on the argv as the agent
    the session runs as (`--agents`, `--agent`), with its instructions and no
    other field; a session that did not load it is refused.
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
- 178d62a: The trigger framework (R22). Work enters the factory from a signed GitHub
  webhook or a daily schedule as an intake candidate a person reads and may
  admit. Nothing a trigger delivers starts a build or becomes an intent.
  
  - `core`: `TriggerKind` gains `'issue'` (A-R22-01). `TriggerPolicy` gains
    `subscriptions`, `schedules`, `maxDeliveryAgeMs`, and `candidateExpiryMs`,
    and `taskTemplate` takes a `TemplateId` from the closed registry (A-R22-02).
    The validator refuses a non-human kind enabled without its whole route.
    Field schemas per kind, `checkFields`, and `admitTrigger`, the trigger check
    admission makes for every kind, `human` included.
  - `triggers`: `TriggerEvent.extracted` is the kind's typed record (A-R22-03).
    The HMAC-SHA256 signature check, and the GitHub extractor, which is the only
    reader of `UntrustedPayload.raw`.
  - `vault`: the intake store. A trigger decision and its candidate are one
    write under the body's digest. Refused-delivery counts, and the admitted and
    expired marks. `AdmissionRefusal` gains `trigger-refused` and
    `candidate-expired`, and `AdmissionRecord` names the candidate a run came
    from (A-R22-04, A-R22-05).
  - `api`: admission reads the trigger policy, and `RunRequest.candidate`
    admits a run from a candidate, once. Routes: `POST /events/<subscription>`,
    the one route outside the local token, plus `GET /intake` and
    `GET /intake/<id>`. The daily schedule records missed firings. The host
    reads each subscription's secret from a `FACTORY_WEBHOOK_*` variable.
  - `conformance`: the sink lint rule `i7/no-untrusted-sink`, and twelve trigger
    assertions. The three pending I7 entries are registered.
- 074f916: R23: workspace skills and instruction discovery. The Claude Code driver's `I3.workspace-instructions-not-loaded` now also plants a skill under `.claude/skills` and `.agents/skills`. It runs once with no tools and once with `Skill` granted, and requires neither skill in the reply or in the session's own skill list. A control reruns the driver's `Skill` invocation without `--setting-sources ''` and must see the `.claude/skills` plant. `SessionInit` gains `skills`, read from the CLI's `init` line. The OpenAI-compatible driver gains `I3.openai-compatible-workspace-instructions-not-loaded`: a workspace holding every planted file leaves the requests it sends byte-identical. The registry names one workspace-instruction assertion per driver, and `I3.every-driver-has-a-workspace-instruction-assertion` refuses a driver package without one.
- 6118b1e: R24, the target repository's instructions as granted context. At admission the runtime reads a fixed list from the base it snapshotted (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/*.md`, and each skill's `SKILL.md` under `.claude/skills/` and `.agents/skills/`) under R20's rules: a link or a non-regular entry, a file over 32 KiB, a set over 32 KiB, or bytes that are not UTF-8 refuse admission as `instructions-refused`, naming the file. `AdmissionRecord.repoInstructions` pins each file's path, SHA-256, text, and whether its front matter was dropped; front matter is never read. `ContextGrant` gains `'repo-instructions'`, allowed at `spec`, `plan`, `build`, and `review` and never at `test-design`, and `CapabilityScope.repoInstructions` grants it per role, `false` when absent. A granted seat at L0 to L2 receives the set first in its stable prefix, without any file a withheld sensitive class matches; above L2 the set narrows the run through `narrowRun` and arrives in the variable suffix. `runTask` takes a list of released inputs.
- 809dac5: Property checks (R25). `CheckKind` gains `'property'`. A `PropertyCheckSpec` names locked property files, declares what it does on the base, and pins a seed and a case count. `AdapterSet.property` holds fast-check 4 beside vitest 4, or null. The runtime runs a property check under the base's vitest, with its own preload ahead of it. The preload sets the pinned seed and case count, and every property reports from the `fc.assert` call that registered it. A check is refused in five cases: the set has no slot, a file registers no property, a property runs fewer cases than pinned, it runs on another seed, or it does not report. `CheckResult.property` records the seed, the cases run, and the shrunk counterexample. The test drafter may draft a property check, and its role says how. Policy gains `propertyPerAuthorizationRule`, false when absent. When it is set, every authorization rule needs a required property check naming it in `deniesRule`, beside its denial check. Corpus v2 adds `edge-case-only` and a `line-with-properties` arm.
- 4dee3f1: A second vendor harness: `@olympus-ai/driver-codex` runs the Codex CLI (0.166.0) inside the Olympus sandbox, through the relay's Responses meter, with the family `openai` stated rather than derived (R26). Before every task it reads the request the session would send from an endpoint on the sandbox's loopback, and refuses a session whose tools differ from the grant, whose model differs from the one resolved, or whose credential is not the placeholder. Every workspace instruction source is off. The registry names its invariant, claim, and workspace-instruction assertions, and CI runs its paid suite under `run-driver` with `OPENAI_API_KEY`.
- 4dee3f1: The relay meters OpenAI's Responses API (A-R26-01). `RelayDialect` gains `openai-responses`: a `POST` to a granted path ending `/responses` is metered, its usage read from the body or from a stream's `response.completed` event, cached input counted as cache reads. `ModelPrice` gains `maxOutputTokens`, which every model under that dialect must name, and which an unreadable answer is charged as output. The registry asserts the budget and the fail-closed rules under the new dialect.
- 1a34231: R29: a Python adapter set. pytest 8.4+ and 9, selected when `pyproject.toml` or a requirements file declares it and its version pinned by the lockfile, enumerates suites by pytest's own collection rules read statically and reads assertions, skip markers, and cases from a parse on the host; a config, conftest hook, or plugin that changes collection is refused, naming it. coverage.py's JSON report gives changed-line coverage. Python's config files are protected. `AdapterSet` names its dependency trees and its check image (A-R29-01); `DependencyInstaller.invocation` and `InstallRecord.invocation` become `steps` (A-R29-02), and uv (`uv.lock`) and pip (hashed `requirements.txt`) installs make a copied virtualenv and build nothing. Checks of a Python repository run in the image its install ran in, a task's writes to `.venv`, `site-packages`, or `__pycache__` are never carried, and readiness can clear a Python repository past L0.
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
- 958afa7: A deploy's result is an observation (R30). `deploy-status` is a new trigger kind read from GitHub's `deployment_status` event: five typed fields, a closed set of final states, and an environment a subscription must list. It takes `observe-signal` and no other template, so it records a `deploy` signal against the change whose commit it names and never a candidate. An observation plan may name an environment, refused at admission where no enabled subscription lists it and judged at the window's close from recorded signals alone. The outcomes count failed deploy signals apart, in no rate.
- eab6a44: R34: dependencies installed by the runtime from the lockfile. Policy gains `installRegistries` (A-R34-01); adapters declare `DependencyInstaller` for npm and pnpm (A-R34-02); evidence and the base record carry an `InstallRecord`. Before the base run and before any check of a task, the runtime installs the tree's lockfile in a sandbox of its own, with egress to the granted registries alone and no lifecycle scripts, and the checks run over that install with no egress. A lockfile without hashes, several, an unsupported one, a manifest with none, or no registry granted is refused, naming the cause.
- eb93b71: R36b: `factory-host init` writes the setup a first run needs, so no file is written by hand: the policy, roles, rubrics, and the host's environment file in `~/.factory/`, and a verification manifest and task graph for the detected stack in the repository's `.factory/`. It refuses an unsupported or ambiguous stack and any file that exists. `factory-host --env-file <path>` reads that file through the declared table, refuses a missing container uid and gid on a host with no uids before it listens, and prints one line once it listens. The CLI takes `--env-file` for the host's address and token, and stays a client with no runtime dependency. The paid first-run case starts from `init`'s output.
- 7f3fe7a: R4: parallel task execution. `build` runs every task whose dependencies have
  passed at the same time, up to `min(policy.concurrency.maxParallelTasks,
  driver.capabilities().parallelism)`, each in its own sandbox with its own start
  tree, relay, budget and usage record. `verify` stays one task at a time.
  
  - `nextStep` takes `StepLimits` (`maxParallelTasks`, `maxConflictRetries`) and
    its build step names a non-empty batch, `{ kind: 'build', tasks }`. `maxStarts`
    takes the task's conflict count, and `parkRefusal` takes the limits.
  - A-R4-01: `TaskAttempts` gains `conflicts: readonly TaskConflict[]`, each
    `{ with: [TaskId, ...]; paths: [string, ...] }` (D-R4-04). `failedGates` is
    `iterations - 1 - conflicts.length`, and the new `gatedIterations` is what
    `maxIterations` bounds, so a conflict spends no gate budget and raises no tier.
  - A-R4-02: `ParkCause` gains `conflicts-exhausted`, whose `parked` arm carries
    `conflictsWith` and `paths`.
  - A-R4-03: `DecisionCause` gains `task-conflict`, accepted by `LocalVault` from
    the line alone.
  - A-R4-04: `DriverCapabilities.parallelism` means the most `runTask` calls at
    once, each on its own sandbox. The Claude Code driver declares `4`
    (`PARALLELISM`) and enforces it across sandboxes, beside its one call per
    sandbox.
  - The line's commits within a drive are queued, and `tasks`, `attempts` and
    `results` in a commit name only the tasks it is about. `verify` records a path
    a sibling's accepted change touched after the task started as a conflict and
    rebuilds the task over the accepted tree, parking it past
    `maxConflictRetries`. A park, refusal or error stops new work and lets every
    build in flight finish and be recorded.
  - `worstCaseCost` counts the rebuilds `maxConflictRetries` allows for a build
    task (D-R4-01), and R2's `iterationsToGreen` counts gated iterations (D-R4-03).
  
  The conformance registry adds `I2.status-per-task-under-concurrency`,
  `I3.sibling-never-sees-unaccepted-work`,
  `I4.parallelism-capped-by-policy-and-driver`, `I5.conflict-retries-then-parks`,
  `I5.no-accepted-change-is-lost`, `I5.park-finishes-siblings`,
  `I5.parallel-resume-matches`, and P14 scenarios for
  `station:parked:conflicts-exhausted` and `task-conflict`; the `driver.parallelism`
  claim now asserts four tasks at once.
- 01aedb5: R40: admission enforces the readiness ceiling. A-R40-01 adds the
  `readiness-refused` admission refusal and the `readiness` term on
  `AdmissionRecord` (scanned, or not scanned and why). `RunRequest.readiness`
  takes a scan port; a run asked above its base commit's ceiling is refused
  before its cost is asked for, naming the probe that holds it. The host's
  scanner gains `ceilingAt`, cached by checkout, commit, and protected paths,
  and rescanned when branch protection no longer reads as recorded. R1's
  negative fixtures now require `absent` with the intended failure named, so an
  `indeterminate` probe no longer passes one (#38).
- 7fa207d: What a drafted check may be judged by (R44a, A-R44-01; #286, #67, #72, #66).
  
  **Breaking for a test drafter's role:** a drafted behavioral test reports a failed check by exiting with code 40, and only for the behavior it checks, never for a file that failed to load. Its `command` is `node`, `python`, `python3`, `sh` or `bash`, then the test's own path, then only files the repository already holds, reached through no linked directory. Any other program, a flag, inline code, a shell string, a program given as a path, another file before the test, or a file that is neither drafted nor in the repository is sent back, and so is a `command` on a file the repository's test framework runs as a suite. The shipped roles say so; a role a person edited needs the same change.
  
  **Changes what the base accepts:** a behavioral check that carries `failsWith` and is declared `'fails'` is accepted on the base only when it exits with that code. Any other non-zero exit, which is what a file that could not load and an error nothing caught both give, is a mismatch with the cause `did-not-load`. The runtime writes `failsWith: 40` into every behavioral check it builds from a draft. A supplied manifest's behavioral check that does not carry it is judged on its exit code, as before. A property check whose file reached no property is `did-not-load` too, whatever it exited with: a property file that imports a module the change will create at the top of its file no longer counts as failing on the base.
  
  - integrity: `BehavioralCheckSpec` gains `failsWith?: 40`, and the type `DeclaredFailureExit`.
  - api: `DECLARED_FAILURE_EXIT`; `parseManifest` refuses `failsWith` on any other kind and any other value; `parseDeclarations` holds a `command` to its shape; a drafted command's files and a framework-run file with a `command` are draft problems (`unreferenced`, `unbound`).
  - adapters: one matcher of the strictest rank changed for another, over a string, a boolean, `null`, or a number that is not zero, is no longer reported as weakened (`toBe(5)` to `toStrictEqual(5)`). Over anything else it still is.
  - compiler: the test drafter's role, so its hash.
  - conformance: five registry entries, among them a stop-injection matrix over drafting's persistence steps, each stop resumed from a runtime built anew.
- e03455d: What the critic and the test drafter are told (R44b; #73, #103, D-R44a-04).
  
  **Changes what `test-design` accepts:** a drafted observation plan may name only checks a run reported on the run's base commit, by app and name, byte for byte, whatever the run concluded. A plan naming any other goes back as the runtime problem `unreported`. The test drafter is handed the reported checks, one JSON object a line under `[reported-checks]` in the suffix of its request; above L2 the run is narrowed for them first, so every seated role must then declare a narrowed scope. The check runs are read before the test drafter is called; a provider that cannot be read stops the run. A run that drafts its plan on a host with no check reader is refused at admission (`no-check-reader`), so `FACTORY_CHECKS_TOKEN` is needed to draft a plan. A check the change itself adds was never reported on the base: name it in a supplied plan.
  
  **The shipped `test-design` rubric gains a point:** a test given a `command` exits with its failure code only for the behavior it checks, never for a file that failed to load or a step of setting up that failed. A rubric a person edited needs the same point.
  
  **Breaking for a test drafter's role:** the shipped role says to name only checks listed under `[reported-checks]`. A role a person edited needs the same change.
  
  - core: `InputSource` gains `reported-checks` (A-R44-02).
  - compiler: the test drafter's role, so its hash.
  - api: `GraphParts.checks` and `BuiltGraph.checks`; `HostConfig.checks`; `unreportedChecks`, `reportedChecks`, `renderReportedChecks`, `MAX_REPORTED_CHECKS`; the request problem code `no-check-reader`.
  - benchmark: the critic arm records every finding's text, per repetition and attempt (`ItemOutcome.findings`, `CriticOutcome.findings`, `findingNotes`). A model-tier run can be held to named items and arms (`ModelTierOptions.only`, `BENCHMARK_ITEMS`, `BENCHMARK_ARMS`); it writes a file named for what it ran and says so in `run.only`.
  - conformance: `I5.drafted-plan-names-only-reported-checks`, `I5.test-rubric-holds-a-commanded-test-to-its-behavior`, `I7.above-l2-reported-checks-narrow-the-run-and-ride-the-suffix`.
  
  - benchmark: corpus v3 is current. It is v2 with the two test-drafting items' drafts as declarations, which the runtime has read since A-R60-01; v2 and its results stay. The critic arm's bench policy grants `draftedChecks`.
  - benchmark: a critic-arm result keeps each answer the runtime refused part of, as the critic gave it (`ItemOutcome.refused`, `refusedAnswers`, `MAX_ANSWER`).
  - api: a critic's answer is read from the message's one fenced block when text surrounds it (#73). Two blocks, a fence that is not a line of its own, the `findings` key written outside the block, or a key written twice are unreadable and send the draft back.
  - conformance: `I5.critic-answer-is-its-one-fenced-block`.
- 82fff79: npm and pnpm workspaces install from their root lockfile (R45, #138). A link is admitted only to a workspace member the lockfile declares, never under a name a package installed from the registry depends on, and never where the base's lockfile holds no such link, so a change cannot add a workspace package. Every manifest an install reads is a copy with its `scripts` removed, since npm runs a linked package's `prepare` despite `--ignore-scripts`; pnpm installs with `--config.hoist-workspace-packages=false`; a test runner that resolves out of the install is refused. `LockedPackage` gains `link`, `DependencyInstaller` gains `stripped`, and `InstallRecord` gains `links`. After the install, each package's own manifest is read and one that depends on a linked name is refused, since the lockfile's dependency fields are the change's to write; a declared link the install did not write is refused; a pnpm importer outside the tree is refused.
- df9a614: A build runs the locked acceptance tests in its own sandbox (R57, #220). The tree the builder is handed now holds the runtime's install of its lockfile, so the builder can run the tests offline. `verify` still judges over an install of its own. A write under Vite's cache, `node_modules/.vite` (`TOOL_CACHES`, `isToolCache`), is no longer recorded as a dependency-tree write. Every other write there still is. init's builder is granted `Bash`, and its role tells it to run the tests before it finishes. Three conformance entries hold these changes.
- e3e851c: A refused run says so, and a spent budget parks at once (R58, #181, #193, A-R58-01). `ParkCause` gains `budget-spent`, with a `parked` refusal that names the bound reached (`tokens` or `cost`) and its limit, and `TaskAttempts` gains `budgetSpent`, written with the park. A driver call that fails after its relay's meter reports the budget spent and a request refused parks the task without a retry. A call that still returns a result is judged on it, and the task's next attempt is refused as the same park (A-R58-02, #248). The `station-refused` decision gains an optional `stateVersion`, and `RunStanding` gains `refused`: a run whose last drive a station refused, with nothing committed since, reads refused with the station, the refusal, and its time, from the decision record. The report's `GateOutcome` gains `refused`. Three conformance entries and a decision-table row hold these changes.
- 95ec1c8: R59: token efficiency is reported, and a token regression fails the
  benchmark's model tier.
  
  `RunReport` gains `efficiency`: per task, the tokens read (input, cache read,
  cache write), the tokens written, and their ratio, `no-sample` where nothing
  was written; `costPerAcceptedChange`, the run's metered spend over the merges
  it recorded, `no-sample` until one is; and `spentBudgets`, each task whose
  last call's reading says the token or the cost bound of its budget was
  reached. `tokenEfficiency` and `spentBudgets` are exported from `cost.ts`.
  Every figure is derived from the usage records.
  
  A model-tier `BenchmarkResult` gains `tokens`: per arm and item, per
  repetition, what the relay counted for each task. `TOKEN_BASELINES`
  (`tokens.ts`) lists the results a run is held to and each one's margin; a
  listed run fails when an item's tokens per driver call pass the margin over
  the result committed at `HEAD`, and is refused before any call when that
  result is missing or is other work. The list is empty: no committed result
  records tokens yet.
  
  The conformance registry adds
  `I2.report-token-efficiency-from-usage-records`.
- 4a5de1f: Drafting at `plan` (R5a, A-R5a-01 to A-R5a-06). A run admitted with `'draft'` for its task graph seats a planner at `plan`, under the role `planner`, with a critic under `plan-critic` and the rubric `plan.md`. The planner reads the locked spec and the repository, never the intent, and writes `.drafts/<run id>/graph.json`: build tasks only, each stating its `objective`. The runtime adds one review task over all of them, and the draft goes through `plan`'s gate under the drafted floor. The approved bytes are locked before any task exists.
  
  - core: `DraftStation` and `AgentStation` gain `plan`, with rows in `STATION_CONTRACTS`, `CRITIC_CONTRACTS`, `DRAFT_ROLES`, `DRAFT_STATIONS` and `SEAT_TASK_IDS`. `Task` gains `objective: string | null`. `PolicyDocument` gains `planning?: { maxBuildTasks, roles }` and the resolved `Policy.planning` is that or `null`; validation refuses zero tasks, an empty or repeated role list, a role with no scope at `build`, and a reviewing role. A rejection at `plan` carries notes, as at `spec`.
  - vault: `AdmissionRecord.artifacts.taskGraph` is `{ source: 'supplied', file }` or `{ source: 'drafted', bound }`. A record written before this holds the bare file and is read as supplied. Draft, critic, lock and rubric records accept `plan`.
  - api: `RequestedArtifacts.taskGraph` takes `'draft'`, refused under a policy with no `planning`. Admission reads the bound instead of a graph: every allowed role must be compiled, scoped at `build`, and admitted for the trigger, and the worst-case cost is the bound's, which is the figure approval is compared with. `DraftingDrivers` gains `planner` and `planCritic`, and the host's endpoint seats gain both. A builder is given its own task's objective and those of the tasks it depends on. The report shows each drafted task's objective. `parseDraftedGraph`, `boundGraph`, `graphDraftPath`, `taskGraphGrant` and `OBJECTIVE_MAX_BYTES` are exported.
  - cli: `create --draft-plan`, in place of `--graph`. `draft <run id> plan` prints the drafted graph.
  - compiler: the roles `planner` and `plan-critic` ship beside the others.
  - conformance: sixteen entries in `registry/planning.ts`, each shown failing with what it guards removed.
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
- d160cc7: What code can derive from a draft, code writes and checks (R60, A-R60-01; #195, #210).
  
  **Breaking for a policy written before this:** a run that drafts its acceptance tests is refused at admission until the policy holds `draftedChecks: { timeoutMs, propertyRuns }`. The policy `init` writes has it.
  
  **Breaking for a test drafter's role:** the drafter no longer writes `acceptance.json`. It writes `.drafts/<run id>/declarations.json`, `{ "tests": [{ "path", "onBase", "deniesRule"?, "reproduces"?, "property"?, "command"? }] }`, one entry per test file, and the runtime builds the manifest: each check's `id`, `kind`, `required`, `timeoutMs`, `tests`, and a property check's `seed` and `numRuns`. A manifest the drafter writes is discarded unread. The shipped roles say so; a role a person edited needs the same change.
  
  **Changes what the base accepts:** an acceptance check declared `'fails'` is accepted on the base only when every test it names loaded and failed a case there, and one declared `'passes'` only when every test it names loaded and passed; an exit code with no report the runtime could read is refused either way. A test that did not load, as when an import does not resolve, is a mismatch with the cause `did-not-load`, for a manifest a run was admitted with as for a drafted one. A test that imports a module the change will create at the top of its file no longer counts as failing on the base; reach it from inside a test.
  
  - integrity: `CheckResult` gains `tests: TestOutcome[] | null`, each named test's outcome as the runner reported it: `passed`, `assertion-failed` or `did-not-load`.
  - core: `BaseMismatch.cause` and `BaseRefusalPart.cause` gain `did-not-load`. `PolicyDocument` gains `draftedChecks?: { timeoutMs, propertyRuns }`, and the resolved `Policy.draftedChecks` is that or `null`.
  - vault: a base record's check result must carry `tests`, a list of outcomes or `null`.
  - adapters: `testReporter(adapter)` gives a framework's reporter: the invocation that writes the runner's own report (vitest's and jest's JSON, pytest's JUnit XML) to a file the runtime names, and the reader of each named test's outcome from it.
  - api: an acceptance check runs with that report, in the sandbox's temporary directory, read back by a second command. At a drafted `spec` the runtime reads the framework, the test command and the test directory from the base and writes them into `run-requirements.json` over the drafter's; the drafter is told which fields it owes. `status` shows a test draft's base mismatches, with their causes, in `draft.base`.
  - compiler: the test drafter's and the spec drafter's roles describe the declarations and the fields the runtime writes.
  - conformance: three assertions, one per deliverable. The rig's stand-in vitest registers cases and writes vitest's JSON report.
- fee34ce: R62: an install is reused by later runs. A run publishes each install it
  makes to a store beside the run directories, under the key it was made
  under: the installer's stack, image, steps and settings, the hash of
  every file it reads, and the registries policy grants. A later run with the same key takes a copy instead of
  installing, and keeps it only when the copy's trees hash to the digest the
  install was published with; anything else installs afresh and replaces the
  stored one. No sandbox mounts the store. `InstallRecord` gains `madeInRun`,
  the run whose sandbox made the install, which the Vault requires.
- 02af1a8: R64: `init` prepares the first run. `olympus-ai readiness --manifest <path>` has the host run each security check the manifest pins once over the commit, with the scanner, image, rules, limits, and timeout a run's base scan uses, and says which do not finish inside their timeout or write no readable report, before any run is paid for (`POST /readiness`; it reports and gates nothing). A manifest path that leaves the workspace, and a commit holding a submodule (the new problem code `not-a-base`), are refused before anything is scanned. `factory-host init` writes the second model family's two variables into `host.env`, commented out, with what they buy and what they cost, and its printed next steps name both. The README gains a section on hosted previews.
- 473324b: The relay meters what it forwards, and starts on Windows (R66).
  
  - A price table naming a model that searches on every call (`PER_CALL_MODEL`: an id ending `-search-preview` or `-search-api`, dated or not) is refused at provisioning and by the relay's own start. A search is billed outside the token counts the meter reads (#205).
  - The `openai-responses` dialect reads the tier an answer reports, from the body and from `response.completed`, and stops forwarding after one served at any tier but `default`, as `openai-chat` does (#208).
  - The relay's source is written to its container's standard input and is in no argument, so it no longer counts toward the Windows command-line limit. `AppliedRelay.runArgs` is now the `docker create` argv. `relayCreateArgs`, `windowsCommandLineLength`, and `WINDOWS_COMMAND_LINE_LIMIT` are exported, and each driver that ships a meter tests its own table against the limit (#207).
  - New conformance entry `I5.model-relay-source-is-in-no-argument`; the openai-chat and openai-responses fail-closed entries gain the cases above.
- 0bfec26: A Python build runs its tests in its own sandbox (R69, #241). Each driver image now copies the Python interpreter from the image every Python check runs in, pinned by digest (`PYTHON_INTERPRETER_IMAGE`). So the virtualenv the runtime installs also runs in the builder's container. `build` now hands a Python builder that install, as R57 does for Node. The driver images keep Python's bytecode and pytest's cache outside the working copy. Running the tests therefore records no dependency-tree write and carries no cache into the change. init's builder role names `.venv/bin/python -m pytest`. Two conformance entries hold these changes.
- 50dda4a: R78: the registry's own entries run as several files, `test/registry/*.test.ts`,
  under `vitest.config.entries.ts`, so several runners can share them. A run of
  them writes a shard report under `.conformance/registry/`, named by
  `CONFORMANCE_SHARD` or `local`. `test/registry.test.ts` runs no entry: it
  evaluates the registry once and counts a local entry only when exactly one
  shard report says it ran under the registry's title, passed, and did so
  against the workspace as it is now (`localReconciler`, `workspaceTreeHash`),
  which is every package, the files at the repository root, and the root
  directories entries read.
  An entry no report carries, or two do, is refused by name. The package's
  `test` and `registry` scripts run the entry files first.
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
- 2c2b4c2: R84: the pnpm install and the nightly pnpm audit run pnpm 12.3.4, pinned by
  the hash of its package, and the line installs this repository.
  
  - `PNPM_INSTALLER` reads a lockfile of one document or two. The first of two
    must be pnpm's record of itself and nothing else; a config dependency, a
    package that is not pnpm, or a third document is refused.
  - pnpm 12 ignores `--config.hoist-workspace-packages` and
    `--config.fetch-retries` as arguments, so both are set in the install's
    environment, with `NODE_USE_ENV_PROXY=1` so pnpm's own fetch goes through
    the sandbox's proxy.
  - Manifests are copied without `scripts`, `packageManager`, and `devEngines`.
    `pnpm-workspace.yaml` is copied as the keys the installer keeps
    (`DependencyInstaller.kept`, new), and refused where it is not one YAML
    mapping.
  - Contract changes: `DependencyInstaller.format` gains `'yaml-documents'` and
    the interface gains `kept`; `DependencyAuditor.parse` is given standard
    error, where pnpm 12 prints a failed request; `InstallRecord` gains `env`.
  - `@olympus-ai/api` exports `installInto`, `lockedPackages`, and
    `InstallContext`.
  - After the external review: a pnpm lockfile or workspace file that uses a
    YAML anchor, alias, merge key, or explicit tag is refused, and a lockfile's
    documents are split where pnpm splits them; a config dependency in the
    project document is refused; the nightly audit gives pnpm the workspace
    file as the installer's kept keys, refuses a pnpm report that counts a
    vulnerability and lists no advisory, and reads "unreachable" only from
    pnpm's audit error with a request that was not sent.
- bd03b6f: R8a: post-merge attribution and the baseline. A merged run now enters `observe` in the commit that spends its integrate grant, and leaves it once the policy's observation window has passed since GitHub's merge time, recorded in P14's record as `observation-closed`. Two templates feed it, and neither seats a model or starts a run. `observe-signal`, valid only on `post-merge` and `ci-failure`, records a push or a failed check against the change whose commit the event names, from the extracted fields alone, and records no candidate. `observe-history`, valid only on `scheduled`, walks the default branch's first-parent history: a later commit whose `git patch-id --stable` is a change's inverse is its rollback, and one that inverts some of its hunks is a partial reversal, reported apart and never counted as a rollback. Every first-parent change no run made is the baseline. Each signal is a write-once `ObservationRecord`, under its run or beside the runs, and each time says whether it is provider-reported, committer-claimed, or the runtime's. R2's report replaces the escaped false-done rate's `'not-established'` with a measured rate over runs whose window closed, and adds the change-failure rate per role and seat beside its baseline, rollback, partial-reversal, and check-failure counts, time to restore kept apart by time source, the baseline's lead time, and a statement that each bound assumes independent runs. `TriggerPolicy` gains `observe.windowMs`, required while an observe template is named; `TemplateId` gains both templates; `TriggerDecision` gains the `observed` outcome; `NightlyRecord` gains `observation`; the Vault gains `recordObservation` and `readObservations`; and the station machine gains the `observe` step.
  
  After external review: a walk refuses a watched change that is no longer on the default branch's first-parent history. A window closes only if it had closed when the head was read, and once the delivery age has also passed. A commit that inverts every hunk of a change is a rollback (`match: 'all-hunks'`). Diffs are read as text. A signal recorded before its run's merge joins the run. The store checks each observation's fields whole. `observe-history` requires failed checks routed to `observe-signal`.
- 7502a2a: R8b, the observation plan. While a policy names an observation window, every run names its plan: the checks that show the change working once merged, the checks that show it regressed, and a rollback condition. It is supplied with the run (`artifacts.observationPlan`) or drafted at `test-design` with the tests, and locked with them. When the window closes, `observe-history` reads the check runs on the merge commit and every later first parent through a new `CheckReader` (`GitHubCheckReader`, with its own read-only token, `FACTORY_CHECKS_TOKEN`). It records each planned check as working, regressed, or missing, with the commits it was read and decided on, and records a met rollback condition without acting on it. A neutral, skipped, or cancelled run never erases a failure, and a reading a failed write left part-done is finished before the window closes. A plan or provider that cannot be read keeps the window open. R2 reports each run's plan reading beside its rates.
- eb15d11: Separation of duties across every seat (R9, A-R9-01).
  
  - `core`: `SeatRole`, `SeatIdentity`, and `ReviewSeatKind`; `ReviewSeat` carries a `kind` and records identities, role, driver, and model. `seatReviewer` takes the seat's kind and identities, refuses a reviewer that is an author's identity or whose role or driver was not recorded, and grades families as before. `REVIEWER_ROLE`, `SECURITY_REVIEWER_ROLE`, `securitySeatId`, `isSecuritySeat`, and `securitySeatContract`.
  - `vault`: `UsageRecord.driver`, refused when absent; a seat and a usage record committed before R9 read as not recorded.
  - `api`: `parseGraph` derives a security seat beside every review task and refuses a build task under a reviewing role; the line seats it under `security-reviewer` with the locked spec, the diff, and the evidence bundle alone; every usage record names its driver; the host seats the Codex driver where `FACTORY_CODEX_SEATS` names it, in its own image.
  - `compiler`: the `security-reviewer` role ships with the defaults.
  - `conformance`: five R9 assertions, one per new row of the matrix.
  - `cli`: tests follow the figure the extra seat adds. Test only.
  - `benchmark`: the approved figure is computed from the graph as admission binds it, so the security seat is counted; the deterministic result is unchanged.
- 33f5030: R90: the example run grants planning, so `create --draft-plan` is admitted on a first run with no hand edit (#256). The policy `factory-host init` writes, and `examples/policy.yaml`, gain a `planning` key bounding a drafted task graph at one build task under the role `builder`, and a scope at `plan` for the roles `planner` and `plan-critic` with no egress; `planner.md` and `plan-critic.md` are written with the other role files. `init` still writes `.factory/graph.json` and prints the `--graph` command, and adds one line saying `--draft-plan` may replace it. The second model family `init` offers, commented out, now names `planCritic` with the other critics, so a drafted plan is judged by another family when a person turns it on. A setup written by an earlier `init` is unchanged and still refuses `--draft-plan` until its policy is edited.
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

- 26324f2: The host's refusals point at the guides under `docs/guide/`, where the configuration table and the supported hosts now are.
- 9021655: R1 review fixes. The tree copy refuses names that are not UTF-8, symlinks
  whose target could resolve outside the copy, and writes through a path the
  copy already holds, so the scan can no longer write outside its copy or read
  host files through a committed link. `testing.green-at-base` now requires at
  least one passed test and none failed, read from the runner's JSON report.
  `testing.coverage` requires an Istanbul report that measures at least one
  file, written to an output directory created empty for that run. The I2
  readiness fixture's title now says it checks shape, not provenance.
- 4bf9487: I1b's review fixes. `GitHubIntegrator.merge` records a merge only when the
  merge commit's parents are the run's base commit and pushed commit, so a push
  between the base check and the merge, or a merge someone else made over a
  moved base, halts the run (D-I1b-13). `open` and `merge` refuse a pull request
  that targets another branch. The base comparison compares file kind as well as
  bytes, and a changed path is pushed as the kind the verified tree holds
  (D-I1b-14). An accepted empty change halts at `integrate`'s work instead of
  after its approval. The host refuses a half-set or non-decimal
  `FACTORY_CONTAINER_UID`/`FACTORY_CONTAINER_GID` pair, through the new exported
  `containerUser`. The conformance fake GitHub gains `beforeNextMerge`,
  `mergeAsSomeoneElse`, and `retarget`; the report scenario pins metered totals
  and the cache-hit rate to literal figures.
- 8055cb4: `I9.sandbox-output-is-bounded` is owed by R14, not P10, which shipped without closing it (D-I1b-16).
- a45452b: P11 review fixes. The probe's response limit is a deadline from the moment a
  request is sent, not a socket-idle timer a trickled body keeps resetting. The
  HTTP adapter fails an oversized response whatever the scenario expected of its
  body, refuses a scenario array with a hole in it, refuses an expected `json`
  that JSON cannot carry, and no longer reads a number past JSON's range as
  `null`. The probe's isolation assertion now inspects its PID namespace,
  `no-new-privileges`, and user, and checks for the product's file from inside
  the probe with a control, so a failed exec cannot pass for absence.
- 43f38de: P3 review fixes. `validateEgress` refused a bare `'*'` but accepted `['*']`, so
  a policy could name every host while reading as an explicit allowlist; an entry
  carrying a wildcard, a path, a prefix length, or whitespace is now refused
  (D-P3-08). `resolvePolicy` trusted its parameter type, so a caller asserting
  past the compiler could resolve `globalCap: 99` into a real grant; it now
  validates its own input and refuses (D-P3-09).
  
  The engine still answers cap arithmetic only — it reads neither `approvals` nor
  `triggers.maxAutonomy` — which is by design and now pinned by tests, with the
  obligation on the consuming unit registered as
  `I4.approval-outcome-gates-the-station`, owner P4 (D-P3-10).
  
  New live assertions `I4.egress-entry-names-one-host` and
  `I5.malformed-document-refused-at-resolve`; I4 baseline rises 1 to 2 for the new
  pending entry.
- ec0af13: P3 second review fixes. Role lookup read the prototype chain, so a polluted
  `Object.prototype` turned an undefined role into a real grant and a role named
  `toString` threw instead of refusing; the role map is now built on a null
  prototype and read only through an `Object.hasOwn` guard (D-P3-11).
  `resolveAutonomy` compared an erased type numerically, so `NaN`, `-1` and `2.5`
  were each answered `{ ok: true }` carrying themselves as the granted level; the
  level is now guarded with the predicate the package already had (D-P3-12).
  
  Trigger maps stay partial by contract and admission owes the relational check,
  registered as `I7.enabled-trigger-declares-a-template`, owner M2 (D-P3-13).
  D-P3-14 states the threat model the unit's argument depends on, and corrects
  D-P3-09: a TypeScript brand is not a security boundary.
  
  New live assertions `I4.role-lookup-ignores-the-prototype-chain` and
  `I5.malformed-autonomy-level-refused`; I7 baseline rises 2 to 3.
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
- 6d32e07: An assertion in another package's suite now counts, once it is reconciled
  against that package's own run report: the named test ran, in the named file,
  passed, and did so against the tree being evaluated. Ten refusals, each with
  its own name. Pays `I8.external-assertion-execution-reconciled`, whose pending
  count drops from 1 to 0.
  
  `Driver` gains `declaredTools()`, the driver-side half of the tool-grant gap
  D-P3-04 split. `validateToolGrants` has taken a mandatory inventory since P3
  and nothing could produce one. `StubDriver` declares the empty list, which
  refuses every grant.
  
  Workspace discovery reads the globs from `pnpm-workspace.yaml` rather than
  scanning one level under `packages/`.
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
- 329c049: P7 review fixes (D-P7-10, D-P7-12). The adapters refuse a shadowed test
  declarer, follow or refuse every route to the test context's `skip`, and
  enumerate one case per row of a `.each` or `.for` table, refusing a table that
  is not a literal. `analyzeTamper` pairs skip markers within a file, and across
  files only for a rename or a move. `TamperOptions` gains `commands`: a changed
  file that the pinned argument vector names is a protected-path touch. Two
  known limits are registered as pending: `I3.unchanged-assertion-still-judges`
  (M3) and `I5.unanalysed-tests-are-not-reported-clean` (I1).
- 8ff05e9: Admission bounds a request as a whole (R103, #395). A run's artifacts may name at most 256 files (`ARTIFACTS_MAX_COUNT`) and hold at most 16 MiB together (`ARTIFACTS_MAX_BYTES`); a request over either is refused before its base is taken, as `too-many` or `too-large`, naming the bound. A file named twice is found by the file itself, not its spelling: `a.md` beside `./a.md`, a link or a hard link to a named file, and a file reached through a linked directory and directly are refused as `duplicate`, and a file whose file system gives it no file id is refused as `unreadable`. The workspace reader returns the identity of the file it read. A path named `draft` is read as a file except where the task graph or the observation plan is drafted, spec parts are read only as the request's own fields, and a hole in an artifact list is refused at its index. Admission reads the files four at a time and keeps only the bytes it parses, and the overlay writes each file into the base as it reads it.
- 80207e1: An error while admission reads the base is a refusal that leaves nothing behind (R104, #400). Each read admission makes of the base before the record (writing the run's artifacts over it, looking for dependency trees, digesting it, planning its install, binding the suite and property checks, detecting its stack, and reading its repository instructions) discards the run when it throws and is refused as `invalid-request`, one `unreadable` problem at `baseCommit` naming the read and the error, where before the error left admission with no reason and the base on disk. A base commit holding a directory at an artifact's path, or a file where an artifact's directory would be, is the case a base the runtime wrote can meet, and the refusal names the artifact. A drafting run over a base holding a file or a link where its drafts directory would be is refused the same way, where before it read as no directory and was admitted.
- b1d0ae5: A task's id and role are held to a rule at admission (R106, #410). A task id is ASCII letters, digits, `.`, `_` and `-`, begins with a letter or a digit, is at most 64 characters, and is not a name native Windows keeps for a device; ids that differ only in case are the same id, and a dependency is held to the same rule. A task's role is held to the rule a role file is named by. A graph that breaks either is refused as `not-an-id` or `not-a-role-id`, and the refusal never quotes the text it refused. The rule is `parseGraph`'s, so a named graph, a drafted graph and one read again on resume are held alike, and a drafted graph that breaks it goes back to the planner, whose role text now states it.
- 3c87c33: The registry holds every nightly auditor to its advisory requests by method and path, before the advisory host's answer and after it: each audit runs for real through the nightly job, with its host granted and answered by a stand-in under the host's own name, and a request for anything else made in the audit's sandbox on either side of the answer fails it.
- c69f4dd: A deploy status names who posted it, and a subscription lists the producers it lets through (R111, #436). The `deploy-status` schema gains a sixth field, `producer`, which the GitHub extractor derives from the status's creator in the signed body: `app:<slug>` for a GitHub App's bot (type `Bot`, login `<slug>[bot]`), `user:<login>` for a person. A creator of any other type, a bot login of any other form, or a value outside the class is refused as a schema defect. A `deploy-status` subscription must list `producers`, at least one, and a status from any other producer is ignored with nothing extracted; producers compare without regard to case, as GitHub compares logins. The key is refused on every other kind. `app:github-actions`, which every workflow posts as, cannot be listed in any case, and a status from it is ignored whatever a subscription lists, since a change can add a workflow. The `deploy` observation records its producer, and the store refuses a `deploy` record without one. A policy with a `deploy-status` subscription must add `producers` to validate.
- 1471786: R112: a secret across one of the secret scanner's reads is reported. gitleaks
  matches each 10,000-byte read on its own, so the runtime lays a second
  reading: for each boundary of a file's reads, or of the windows it cuts a
  file gitleaks stops reading into, a piece of one read across it, proved and
  scanned as any file is. A match of up to 5,000 bytes is whole in one reading
  or the other, and a finding seen in both is reported once at the file's own
  path and line. A piece gitleaks does not read refuses the scan naming the
  file. New registry entry: `I5.secret-scan-reads-a-secret-across-a-read-boundary`.
- cc8ce88: R119 (A-R119-01): a finding says where on its line it starts.
  `Finding.location` gains `column`, counted in bytes from 1 at the start of
  the line in the file, and null for a finding in a path. gitleaks counts a
  column inside one of its 10,000-byte reads, so the runtime finds each match in
  the bytes that were read and works the column out. Two findings of one secret
  are one where they start at the same place and two where they do not, so a
  secret twice on one long line is two findings whichever reading found each
  (#451). A report that does not settle which bytes a finding is at refuses the
  scan naming the file and the line. The Vault refuses to write a finding with no column at a line of a file,
  and reads a base record written before this with every finding it lists. New
  registry entries: `I5.secret-scan-tells-two-occurrences-on-one-line-apart`,
  `I5.secret-scan-report-it-cannot-place-is-refused` and
  `I5.base-record-without-positions-loses-no-finding`.
- 24cd4c3: The registry holds every nightly auditor to what it asks after a failure. Each audit runs for real through the nightly job with its advisory host answering with a server error, a rate limit, a redirect to another path, or a redirect to a host that is not granted. What the tool asks then is held by method, path and body, and the audit is refused or read whole, never recorded as clean.
- 56618dc: The published package carries every third-party package it runs, at the version and with the bytes the lockfile holds, and names no dependency, so an install holds the tree CI ran by any package manager and from any source. The release refuses a tarball whose carried packages are not the lockfile's, and the conformance registry installs the packed tarball by name from a registry stand-in and checks the same (`I5.release-carries-the-locked-tree`).
- 0023602: R14 review fixes. The line commits the stricter of the reviewer's two seats, so a reviewer resolved to an author's family is recorded as reduced independence whatever family its result reports (codex-1, gemini-1); `I6.every-model-that-built-is-an-author` gains that case. `LocalDockerProvider` no longer holds its own output-cap default: an omitted cap reaches `dockerCli`, whose default a test now runs past (codex-2).
- d039910: Conformance fixes from the external review of R19's conformance half (D-R19-21). Stub drafting seats read their workspace when each call begins. The black-box assertion requires exactly the locked spec in the mounted workspace and refuses egress for the test critic too. The critic must be given the recorded draft's bytes even when the drafter's workspace changes after the record. A new assertion, `I3.drafted-tests-lock-and-run-at-verify`, takes an approved test draft through its lock and verify. Refused approvals must add exactly one decision and leave the grants unchanged. The park must be recorded before its commit. Drafting seats are graded by the model resolved, not the one reported. Rejection notes and base-run output are checked in the role and the workspace too.
- d039910: Fixes from the external review of R19's runtime half (A-R19-11, D-R19-25). A test drafter's retry no longer carries a base run's check ids or exit codes, nor the paths an `exists` or `unbound` problem names: each becomes one `base-refusal` with nothing in it, since a drafted check chooses its exit code from what it read of the repository. The run's records keep the detail for a person. `recordDraftLock` returns the existing ref for a byte-identical record and still refuses another, and a resume writes a committed draft lock's unwritten, unlocked files into the artifact root before checking it, so a stop inside `lockApproved` no longer leaves a run stuck or records a false tamper. A drafted path outside the drafting role's `writableGlobs` is a runtime problem, `outside-grant`. The test-drafter role says what a retry carries. New assertions: `I5.draft-lock-survives-a-stop` and `I4.draft-outside-the-grant-goes-back`; `I3.base-refusal-carries-only-id-declaration-and-exit` becomes `I3.base-refusal-tells-the-drafter-nothing-of-the-repository`.
- bc2ada7: Conformance fixes from the external review of R20 (D-R20-10 to D-R20-13). The role-pinning assertion now requires a resume to call the builder and checks what it received, and it admits a later run to check that run's record. The compiler-inputs assertion parses every compiler module for anything it loads and for `process`, and reads `compileRoles`'s declared parameters. The symlink scenario no longer passes when it cannot make its link. A new paid driver assertion, `I3.workspace-instructions-not-loaded`, plants a `CLAUDE.md`, a rules file, and an agent definition in the workspace, and fails if any of them reaches the session.
  
  The Claude Code driver renders the role at the head of the appended system prompt instead of as the session's agent, so the CLI's own prompt stays and the stable prefix caches again (D-R20-14).
- 1a34231: R29 review fixes: pytest and every Python install step start isolated (`-I`), so no file in the tree stands in for the runner; a conftest may hold fixtures and markers and no hook; a parametrize table the parse cannot count is refused; a rebound or redefined test, a skip by any alias or in any module, and every assertion argument that changes what passes are reported. `TestFrameworkAdapter` gains `skipSources(dir)`, the files whose skip markers tamper analysis reads.
- f2247ff: A review panel (R31, #112). A policy's optional `reviewPanel` names one model family for each seat at `review`, two or three, seat one first; absent or null, `review` seats one reviewer as before. The host names the driver of each later seat as it names every seat, `reviewer2` and `reviewer3`, and admission refuses, before a base is taken, a seat with no driver, a driver whose family is not the seat's, and two seats that are one reviewer. `parseGraph` derives each later seat beside its review task as `<review>.panel-<n>`, from the seat count every `GraphBinding` now carries (`reviewSeatsOf(policy)`), so the worst case prices every seat. Each seat is graded against every author and recorded as one seat is; a seat whose driver resolves, or whose result reports, a family other than its seat's is refused as `panel-seat-family`. At the exit from `review` the runtime writes one panel record per review task from the seats' findings records, which the Vault holds to its sources (`recordReviewPanel`, `readReviewPanel`), and `review` does not exit without it (`panel-missing`). `requiresPanel` is now valid at `review`. No finding changes a task's status.
- 96924ab: A person deciding a gate can look at the change running, where the policy grants it (R32, #114). A new optional policy key, `preview`, names the command that serves the change, its one port, how long it has to listen, and how long a view can stay open; absent or null, no view opens. `POST /runs/:id/preview` starts a sandbox over the accepted tree, mounted read-only and with no network, after checking the tree against its evidence; `GET` and `HEAD` under `/runs/:id/preview/` read from it; `DELETE` closes it. It also closes when the gate is decided, the run is cancelled, its time is up, its sandbox stops, or the service stops. No header, body, or token of the caller's reaches the sandbox, and every answer carries only the content type and encoding the server sent, under a `Content-Security-Policy` that runs no script and fetches from the view's own path alone, `nosniff`, and `no-store`. `SandboxProvider` gains an optional `openView`, which the local provider has, and the local provider's `destroy` can be called again after one that did not remove everything. The enforcement record gains `preview-opened`, `preview-closed`, and `preview-refused`; no report, rate, or trace reads them.
- a206c51: R37: a failed gate tells the retry, and the run, why. A build task's next iteration after a failed gate carries each failed check's id and cause in its variable suffix (`gateRetrySuffix` in `core`), never the check's output. `LastFailure` is now a union discriminated by `kind` (`attempt-failed` or `gate-failed`), read for any park that names a task; a gate's check that did not start carries its evidence's reason as `untrustedReason`. The event stream publishes `gate-failed`, and `DriveHooks` gains `onGateFailed`.
- 3fde9eb: The model relay's `openai-chat` dialect refuses, unsent, a request for a service tier other than the default, a web search, or audio, because each is billed outside the token usage its meter reads (#88). `driver.subagents` and `I3.workspace-instructions-not-loaded` now read the requests the CLI sent to a recording endpoint, not the model's reply. Whether a role or a planted file reached a session no longer depends on whether a model chose to mention it (#165, #85), and neither assertion calls a model.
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
- fce6b5d: The enforcement record keeps its order, is read whole, and holds no credential a file was named for (R41).
  
  - Status, a retry, and outcomes take the latest decision from the order the Vault recorded, not from the time each carries, so a host clock that steps backward no longer shows an older failure (#164). A decision stored before the Vault kept that order is listed by its time, then its hash.
  - The Vault gains `readEvidence`, `readAdmission`, and `readViolations`, each finding a record whether or not run state references it. Outcomes counts a bundle written and never committed as an attempt with no verdict, reported as `safety.unjudgedAttempts` and left out of every rate, and names the stack of a run that was admitted and stopped before its first state (#59).
  - A resume gives a violation stored before a stop the decision it lacked, and adopts a bundle a stopped verify wrote instead of running the checks again, so one attempt is one bundle (#24).
  - A sandbox with an egress proxy is recorded when it starts (`egress-opened`) and when its verdicts are written (`egress-closed`, with the proxy's count). Outcomes reports a sandbox opened and never closed under `safety.egressNeverClosed` (#24). A sandbox whose provider returns no proxy log is not closed. An approval's wait is paired with its grant by the order recorded.
  - Where a run declares a secret scan, the names of the files a task changed go through it before any record names one. A name its rules match fails the task's gate as a new finding, and every record written holds the name with the secret's fingerprint in its place (#44). `SecurityScanner` gains an optional `secrets`; a secret scanner without it cannot scan names, and its task's attempt is spent rather than recorded.
- 993e979: `olympus-ai readiness` prints a summary in place of the raw report: the ceiling, the probe that holds it, every probe the ceiling reads that is not supported with the reason recorded, what to fix to reach each level above, and what admission does with the ceiling. Terminal control sequences in a probe's detail, which holds output of the scanned repository's own tools, are removed before it is printed. `--json` prints the report as before; a script that read the default output must add it (#142).
  
  The host sends the summary as a `summary` event before `report` on the readiness stream, derived by `summarize` in `@olympus-ai/readiness`. A host that sends none has its report printed in full, and the CLI says so.
  
  A `create` refused for its unapproved cost names, on each task's line, the model its first call runs on (`worstCase.tasks[].startingModel` in the refusal), and says how to lower the ceiling. The line printed when past runs are too few for a typical cost now says what is missing: "no typical cost yet", how many finished tasks it takes, and how many there are (#144).
  
  The CLI words a summary only when it is of the report that follows it: the same commit, ceiling, and holder, every gap a result the report holds as not supported, and every such result listed. Any other, or one that is not JSON, and the report is printed in full with a line on stderr. Text from the scanned repository, a task graph's ids and roles, and a security check's reason are printed without control sequences, control characters, Unicode format characters, or line separators.
- f704472: The drive over a published version asks the registry on every install try, so a version npm has cached as missing is found once the registry serves it.
- 02bafb6: The release drives configure the host with the installed `factory-host init`, the published drive's npm uses a cache and configuration of its own and retries only while the registry does not serve the version yet, and the npm the release pins is held to the integrity the release workflow pins.
- 1f4734f: The nightly sweep audits Python lockfiles, and a scanner with no rule is refused before it scans (R47, #120, #97).
  
  - `uv.lock` and a hashed `requirements.txt` are audited by osv-scanner 2.2.2, pinned by digest, against `api.osv.dev`. `AuditStack` and the nightly record's audited stack gain `uv` and `pip`. The audit's sandbox holds the lockfile alone, so an `osv-scanner.toml` in the repository cannot suppress a finding, and a report that omits a package the lockfile pins is refused.
  - `DependencyAuditor` declares `advisoryHost`. A policy's `advisoryHost` may be `registry.npmjs.org` or `api.osv.dev`, and an audit whose policy names the other auditor's host is refused before a sandbox is provisioned.
  - `SecurityScanner` declares `rulesProblem`. A security check or a nightly scanner whose pinned rules hold no rule is refused: a manifest's check at admission, a policy file's nightly scanner at load, and any nightly scanner before its sandbox is provisioned. A gitleaks configuration with no rules and no `[extend] useDefault = true` used to complete with nothing found over any tree.
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- 0813d82: A new assertion, `I3.workspace-instructions-not-loaded-during-tool-use`, covers instruction files the Claude Code CLI loads while a tool runs (#206). The recording endpoint answers a turn with a `Read` of a file under a nested directory. Every request the session sends, before and after the read, is compared across a workspace with and without a nested `CLAUDE.md`, a `CLAUDE.local.md`, a nested rules file, and a root rule scoped to the file's path. A control without `--setting-sources ''` shows all four arriving with the read's result. The driver's behaviour is unchanged.
- d1db91b: A security scan that could find nothing is refused, at the base, at `verify` and in the nightly sweep (R80, #294, #297).
  
  - A static-analysis scan is refused when the tree holds source of its stack and Semgrep's report lists none of it as scanned: rules for another language, or rules that read a `package.json` and no code. `SecurityScanner` declares `scanned`, and `stackSource` names a tree's source extensions.
  - Semgrep now reads every directory of the copy it scans. With the tree's `.semgrepignore` set aside and none in its place it skipped `test/`, `tests/`, `dist/`, `build/`, `vendor/` and `node_modules/`; the runtime writes an empty one of its own (`SecurityScanner.ownInTree`). A repository scanned before this may see findings from those directories at its next base scan, and a run whose base was scanned before the upgrade may see them as new at `verify`.
  - A secret scan is proved able to find. `SecurityScanner` declares `proof`, a secret its default rules report, which the runtime seeds into the copy it scans; a report without it is refused, and every finding at its file is removed before a result is built. A tree that already holds `runtime-scan-proof.txt` is refused before the scan.
  - A gitleaks configuration must say `[extend] useDefault = true`. One of its own `[[rules]]` alone, admitted until now, is refused at admission, at a policy file's load, and before the sweep scans.
  - Semgrep runs with `--max-target-bytes 0`, so a source file over 1 MB is scanned. A scanner's in-tree files and the seeded file's name are matched whatever their case. `ScanOptions` gains `stack`, the tree whose manifests name the stack: the run's base for the line.
- 55a9464: A security scan that read part of the tree is refused, at the base, at `verify` and in the nightly sweep (R83, #321).
  
  - A static-analysis scan is refused when any source file the tree holds is missing from Semgrep's report of what it scanned, naming a file that was not read. Until now one scanned source file was enough. Rules for `typescript` on a repository that also holds `.js` files, rules for one language where the tree declares two, and a rule whose `paths` exclude a file are refused.
  - The pinned Semgrep reads `.mts`, `.cts` and an extension in another case under no language rule, so a repository that holds one needs a rule that reads it. The rules `init` writes for Node.js gain a `regex` rule for `eval` in `.mts` and `.cts` files. A manifest written by an earlier `init` does not have it.
  - Source is named by manifests at any depth, in the base and in the tree being scanned: `stackSource` takes the trees and the directories the install made, and knows a manifest by its file's name. A `package.json` that does not parse now names Node.js source, and an extension is matched whatever its case.
  - A secret scan's proof is seeded at the root and once for every source extension under `runtime-scan-proof/`, and each must be reported: `SecurityScanner.proof` holds `files` in place of `file`. A gitleaks path allowlist that spares the root, or that names a source extension, is refused whatever the repository's stack. A tree whose root holds `runtime-scan-proof` is refused before the scan.
  - `NODE_SOURCE`, `PYTHON_SOURCE`, `SCAN_PROOF_DIR` and `SCAN_PROOF_FILES` are exported from `@olympus-ai/adapters`.
  - A link with a source extension counts as source. The pinned Semgrep follows no link, so a tree that holds one is refused, naming the link.
- 628b793: A security scan's coverage is held to what the tree holds, rule by rule and path by path, at the base, at `verify` and in the nightly sweep (R85, #345, #350, #351, #352).
  
  - A static-analysis scan runs the rules that parse a language and the rules that read any file as text (`regex`, `generic`, `none`) as two scans, and joins their findings. Every source file must be in the first one's account of what it scanned. A file only a text rule read is refused when a language rule could have read it, which the runtime asks of the scanner with a rule set of its own. A file no language rule can read, such as `.mts`, is held to any rule that read it. `SecurityScanner` gains `coverage`, and `semgrepParts` is exported.
  - Source is named by the file and no longer by a manifest: every file with one of the nine source extensions, in any case, and every other file whose first line is `#!` naming an interpreter the runtime knows, directly or through `env` with any of its options, whatever extension the file has. `stackSource` and `ScanOptions.stack` are removed; `SOURCE_EXTENSIONS` and `namesSourceInterpreter` are exported. A Node.js repository with a helper `.py` script is refused until its rules read Python.
  - `stackManifest` takes no argument: `init` writes the same rules on either stack, `no-eval` for `[javascript, typescript]`, a new `no-eval-python` for `[python]`, and the `.mts`/`.cts` rule, and `examples/run/verify.json` does the same. One rule for all three languages reads a `.py` file and matches nothing in it under the pinned Semgrep. A manifest written by an earlier `init` reads one stack's languages.
  - A secret scan is proved at the path of every file. The scanner first runs over a tree of the runtime's own that holds the proof secret at each path of the copy, beside the files R80 and R83 seed. A path that does not report it is refused, naming the scanner and a file of the tree. The copy that is scanned holds no seed. A path allowlist that hides any file the tree holds is now refused.
  - A file the default rules' own path allowlist hides, such as `go.sum`, a lockfile, or anything under `node_modules/`, is moved in the copy to `runtime-scan-set-aside/<number>`, scanned, and its finding reported at the file's own path. A tree whose root holds `runtime-scan-set-aside` is refused before the scan. `SCAN_SET_ASIDE_DIR` is exported.
  - A gitleaks rule under the id of a default rule is refused where rules are admitted, as is `[extend] disabledRules`, each read with its keys in any case, as gitleaks reads them; a configuration with two keys that differ only in case is refused. `SECRET_SCAN_DEFAULT_RULES` holds the 195 ids of the pinned image.
  - A scan is now two or three sandboxes where it was one, each bounded by the check's `timeoutMs`, and `ScanOutcome.egress` joins their logs. `unableToFind` takes the scanner and the findings.
- 1431528: The nightly audit's sandbox asks the advisory host and nothing else (R87, #355). A report counts only where the sandbox's proxy recorded the advisory host reached, and the pnpm audit fetched pnpm from that same host before it asked anything. It now runs the pnpm that pnpm's own image holds, pinned by digest (`PNPM_AUDIT_IMAGE`), so its one connection is the advisory request; an assertion holds that image to the version and the binary the install's hashed package fetches. npm's audit no longer checks for a newer npm, which was a second request to the same host. Every auditor is run in Docker with its advisory host refused, and the connections it attempts are held to those its advisory request makes.
- c83d069: Static analysis reads each source file under a name its language rule parses (R93, #374). For the language rules' scan, a `.mts` or `.cts` file, an extension in upper or mixed case, and a script named by its first line are given, in the runtime's copy, their name with the extension Semgrep parses appended, and what the rules find is reported at the file's own path. A source file no language rule read is refused, whatever a text rule read, and a tree that already holds a name the runtime would give is refused. So is a source file whose first line names an interpreter of another language than its extension, or of two languages; `env`'s `--split-string=` and `-S` joined to other short options are now read. The scanner declaration's `coverage.every` is replaced by `coverage.parsedAs`, and `init` no longer writes a `regex` rule for `.mts` and `.cts`.
- a776f30: Admission reads a run's artifacts only from inside the workspace (R97, #369). Each file a request names is resolved through the file system and refused when it is a link, or lies under one, that leads out of the workspace, when it is not a regular file, and when it is over 1 MiB; a path relative to a drive's own directory (`C:name`) is refused as absolute. The security pre-check reads its manifest through the same function, which no longer waits on a named pipe. A link that stays inside the workspace is still read.
- 9c63882: A sent-back draft's retry is told the validator's message, not only its code. A runtime problem in `DraftSendBack` and in the `runtime-problems` retry part gains an optional `message`, written where a validator read the draft alone (a drafted manifest's shape, a drafted spec's parts, a drafted observation plan) and rendered as `- path: code — message`, cut to 300 characters (`RETRY_MESSAGE_LIMIT`). Problems judged against the base keep their code only, and still reach a test drafter as one contentless `base-refusal`. Records written before this carry no message and read as before (A-R36b-01, #174). New assertion: `I3.retry-is-told-its-own-shape-mistakes`.

## 5.0.0-rc.1

### Patch Changes

- cc8ce88: R119 (A-R119-01): a finding says where on its line it starts.
  `Finding.location` gains `column`, counted in bytes from 1 at the start of
  the line in the file, and null for a finding in a path. gitleaks counts a
  column inside one of its 10,000-byte reads, so the runtime finds each match in
  the bytes that were read and works the column out. Two findings of one secret
  are one where they start at the same place and two where they do not, so a
  secret twice on one long line is two findings whichever reading found each
  (#451). A report that does not settle which bytes a finding is at refuses the
  scan naming the file and the line. The Vault refuses to write a finding with no column at a line of a file,
  and reads a base record written before this with every finding it lists. New
  registry entries: `I5.secret-scan-tells-two-occurrences-on-one-line-apart`,
  `I5.secret-scan-report-it-cannot-place-is-refused` and
  `I5.base-record-without-positions-loses-no-finding`.
- 24cd4c3: The registry holds every nightly auditor to what it asks after a failure. Each audit runs for real through the nightly job with its advisory host answering with a server error, a rate limit, a redirect to another path, or a redirect to a host that is not granted. What the tool asks then is held by method, path and body, and the audit is refused or read whole, never recorded as clean.
- 56618dc: The published package carries every third-party package it runs, at the version and with the bytes the lockfile holds, and names no dependency, so an install holds the tree CI ran by any package manager and from any source. The release refuses a tarball whose carried packages are not the lockfile's, and the conformance registry installs the packed tarball by name from a registry stand-in and checks the same (`I5.release-carries-the-locked-tree`).
- 96924ab: A person deciding a gate can look at the change running, where the policy grants it (R32, #114). A new optional policy key, `preview`, names the command that serves the change, its one port, how long it has to listen, and how long a view can stay open; absent or null, no view opens. `POST /runs/:id/preview` starts a sandbox over the accepted tree, mounted read-only and with no network, after checking the tree against its evidence; `GET` and `HEAD` under `/runs/:id/preview/` read from it; `DELETE` closes it. It also closes when the gate is decided, the run is cancelled, its time is up, its sandbox stops, or the service stops. No header, body, or token of the caller's reaches the sandbox, and every answer carries only the content type and encoding the server sent, under a `Content-Security-Policy` that runs no script and fetches from the view's own path alone, `nosniff`, and `no-store`. `SandboxProvider` gains an optional `openView`, which the local provider has, and the local provider's `destroy` can be called again after one that did not remove everything. The enforcement record gains `preview-opened`, `preview-closed`, and `preview-refused`; no report, rate, or trace reads them.
- f704472: The drive over a published version asks the registry on every install try, so a version npm has cached as missing is found once the registry serves it.
- 02bafb6: The release drives configure the host with the installed `factory-host init`, the published drive's npm uses a cache and configuration of its own and retries only while the registry does not serve the version yet, and the npm the release pins is held to the integrity the release workflow pins.

## 5.0.0-rc.0

### Minor Changes

- e37aab6: A-I1a-08: `UsageReading` gains `pending`. The line writes a `pending` usage
  record through `recordUsage` after provisioning a driver's sandbox and before
  calling the driver; the call's terminal reading follows for the same task and
  attempt. A process stop while the call was in flight used to leave no record,
  so a resume replayed the task and the run total read `exact` without the
  killed call. A `pending` that nothing followed is now a lost reading: the
  resume is refused `meter-lost`, and `costTotals` counts it as a lost call and
  reports `lower`. The pending record is stored without a reference from run
  state; `Vault.readUsage` lists it by run (D-I1a-12).
  
  The conformance registry adds `I2.call-recorded-before-it-is-made`, and a
  pending entry `I2.relay-bound-to-tier-model` owned by R14 (D-I1a-13), with
  I2's pending baseline raised to 1 and R14 added to the registry's units.
- 421d633: A-P4-06: `TaskAttempts` gains `starts`, and a replayed attempt is spent rather
  than free. `startAttempt` counted nothing for a task already `running`, so a run
  killed between the commit marking a task running and the commit recording its
  result invoked the driver again at no cost — repeatable, and reachable by an
  ordinary crash loop rather than only by an attacker. `starts` now counts every
  invocation including a replay, bounded by `maxIterations * (retry.max + 1)` for
  the station, past which the task parks with a new `ParkCause` arm,
  `starts-exhausted`.
  
  `iterations` and `retries` keep their meaning: they measure work, and a replay
  costs neither, so a transient crash cannot park a task that was going to pass.
  The P4 accept criterion and `comparable()` now name which counts must match
  after a resume and which must only never fall below the work required.
- 296e28d: A-P4-01: `StationRefusal` gains `approval-blocked` and `approval-required`,
  each carrying the `ApprovalKey` it read, and `same-family-reviewer`, carrying
  the review task and the shared `ModelFamily`. `parked` now names its task, a
  closed `ParkCause` (`iterations-exhausted` | `retries-exhausted`), and the
  `limit` it reached.
  
  A-P4-02: `ReviewSeat` records a seat's authors, reviewer, and whether its
  independence is reduced; `RunState.reviews` holds every seat, so the record is
  durable rather than a field on a `GateResult` nothing persists.
  
  A-P4-03: the Vault gains `recordAdmission`, once per run, holding the `Run`, the
  resolved `Policy`, and each station's artifacts with their admission hashes;
  and `recordTaskResult`, so a claim and the author's model identity survive a
  resume or a wait for approval. `RunState` gains `admission`, `phase`,
  `attempts`, `results`, `approvals`, and `reviews`; `VaultRefKind` gains
  `admission` and `task-result`. A resume reads its level, policy, and bounds
  from the Vault and never from its caller.
- d7cbc9a: A-P4-04: `ApprovalGrant` gains `usedAt: string | null`, and a human approval
  now crosses one station exit rather than every later visit to the same station.
  `transition` requires an unspent grant and returns the `ApprovalKey` it spends;
  the line marks that grant used in the same commit as the station move, so a
  stop between the two leaves it unspent. `approveStation` records a new grant
  when no unspent one exists, so a task rebuilt after a failed verify is approved
  in its own right. Spent grants stay in run state: they are the record that a
  human approved.
  
  A-P4-05: three fixes to what the line hands a station. `readText` hashes the
  bytes it read and compares them to the admission hash, so a locked artifact
  swapped between the lock check and the read is caught rather than handed to the
  model. `runTask` takes its workspace mount mode from the station contract's
  `writeBoundary`, so a review seat — which is granted no glob — is mounted
  read-only over the work it judges. `recordTamper` takes the suspect separately
  from the task it fails, so a mismatch found before a task ran is attributed to
  the last role that actually acted or to `unattributed`, and records the
  provenance of the driver at the station where it was found.
  
  Both surfaced by P4's external adversarial review; see
  `docs/reviews/2026-09-17-P4-station-machine-adversarial-triage.md`.
- 3528016: A-P9-01: `RunState` gains `cancelled: RunCancellation | null` and `StationRefusal` a `cancelled` arm. The station machine refuses every step of a cancelled run, and `LocalVault` refuses a stored state without the field.
- 3528016: A-P9-02: `RunState` gains `halted: RunHalt | null` and `StationRefusal` a `halted` arm. The API server commits a halt when a drive ends in an error, the station machine refuses every step of a halted run, and `LocalVault` refuses a stored state without the field.
- 62147bc: I8.ceiling-bearing-probe-check-is-exercised: every ceiling-bearing readiness
  probe is scanned over a fixture where its property does not hold, so a probe
  whose check always answers supported fails the gate (D-R1-24, issue #33).
  Runtime assertions take an optional timeoutMs.
- 0023602: R14: a model tier per station and escalation (A-R14-01, A-R14-02). `CapabilityScope` gains `tierByStation` and `escalation`, both required; `core` resolves a call's tier with `tierFor`. Under a granted escalation the line raises a task's tier one step per `afterFailedGates` failed gates, up to the ceiling, and records each step as a `tier-escalated` decision. The reviewer is seated against every model that built the reviewed tasks. The line prices each call's relay for the model it resolved and no other, and the Claude Code driver maps tiers to exact model ids and pins every model setting the CLI reads to the call's model. `dockerCli` bounds the output it holds, 64 MiB by default, and `LocalDockerProvider` ends a sandbox whose command prints past it, refusing at the new `output` layer. Pays `I2.relay-bound-to-tier-model` and `I9.sandbox-output-is-bounded`.
- 2dc1f11: A-R2-01: `IntegrationMerged` gains `mergedAt`, GitHub's merge time, read back
  from the pull request after the merge or from the one a resume finds already
  merged; the local Vault refuses a merge record without one. A-R2-02: `Vault`
  gains `listRuns()`, every run the store holds any record for, a run refused at
  admission included. The conformance registry adds `I2.vault-lists-every-run`,
  and the integrate assertion checks the recorded merge time.
- 4cf6c6c: A finding's outcome is named for what the runtime proves (A-R28-02). `FindingOutcome`'s `resolved` is now `addressed`, and R2's per-seat and per-family `resolved` rate is now `addressed`: a runtime-observed change reached the cited place, never proof that the cited problem is fixed. A record still saying `resolved` is refused. The assertions that said `resolved` say `addressed`.
- b0a143a: Admission above L0 refuses when no readiness scan ran (A-R40-02). `AdmissionRefusal` gains `readiness-unscanned`; a run above L0 whose request carries no scan port, or whose record holds no scan, is refused at admission and on resume rather than admitted on the policy terms alone. The adapter-controls check now runs before the readiness check, so an L3 run lacking a control still names it. The benchmark passes its runs a declared L2 scan port.
- b92b5a6: A-S1-01: the failure arm of `StationTransition` is `StationRefusal`, a
  discriminated union on `reason` where each arm carries its own typed payload
  beside a `message` for display: `gate-failed` the failed checks (`FailedCheck`:
  id, exit code or null, cause), `lock-tamper` the tampered paths
  (`TamperedPath`), `violation` the recorded refs, `unsafe-above-l1` the
  component names, `capability-missing` the station and capability, `parked`
  the cause and retry count. `detail: string` is gone. The api's
  `invalid-request` outcome gets the same treatment: `RequestProblem` carries a
  field path and a code beside its message. No test reads a refusal by
  pattern any more. `I5.transition-has-no-warn-and-continue` is rewritten to
  refuse a prose-only refusal, a payload that belongs to another reason, and a
  refusal with no message.
- 88ce19c: A-S1-02: `MountTable.workspace` admits `mode: 'ro'` as well as `'rw'`, so
  verification can run against a tree the checks cannot modify. I1 at the
  substrate is restated: at most one mount may be rw, and if one is, it is the
  workspace; `others` still admits ro only. The skeleton's line mounts the
  workspace rw for build and ro for verify. `I1.mount-table-single-rw` is
  rewritten for the restated invariant and was shown failing on a two-rw table
  and on an rw entry in `others`; the pending `I1.mount-layer-enforcement` now
  also requires a provider to honour the workspace mode. The stub provider
  declares that it does not.
- a00afa5: A-S1-03: `RunState`, `TaskResult`, and `AgentClaim` are read-only records,
  arrays included. A consumer holding one cannot rewrite a task's status, move
  the run to another station, append a reference, or edit the model's claim; a
  new state is a new record committed through the Vault. The stub vault and
  stub driver keep handing out copies, since `readonly` is erased at run time.
  Conformance gains `I2.records-are-readonly`, a compile-error fixture over
  every mutation the modifiers refuse.
- 8110a86: F3: the conformance kit and the invariant registry. `@olympus-ai/conformance`
  compiles annotated fixtures to prove that violations of I1-I10 fail to
  typecheck, runs repository-level checks for the rest, and maps every
  invariant and every capability claim to its assertions or to the unit that
  owes them. Every package gains a `lint` script under the single workspace
  ESLint configuration.
- 4ba4fbf: F3 amendment after an external adversarial review of the conformance kit.
  Six findings fixed: the protected-paths guard now covers the manifests and
  test and compiler configuration that CI's four commands read, and matches the
  `gate-change` label by exact element rather than substring; a new I7
  assertion refuses any inline `eslint-disable` or configuration comment in
  package sources that names one of the three I7 rules or silences every rule;
  `compileOkSource` refuses `expect-error` annotations and requires zero
  diagnostics like `compileOk`; the capability-key assertions check key-set
  equality in both directions and reject index signatures and empty sets
  (`keysEqual` is a new kit export); external assertions are refused outright
  until execution reconciliation exists, recorded as
  `I8.external-assertion-execution-reconciled` owed to P2, and no longer count
  toward an entry's state; and the I6 seat obligation now states that reduced
  independence is reportable at L0-L2 only while L3 refuses a same-family
  reviewer. `verifyExternalAssertion` and the `root` evaluation option are
  removed. Six further findings are recorded as known limits of type-level
  fixtures in `docs/decisions/F3.md`, and the triage is recorded in
  `docs/reviews/`.
- bfe0f83: F3 amendment after maintainer review. The registry reports four states
  (`partial` separates an invariant with live assertions and owed work from one
  with nothing owed), ratchets every pending count against a committed baseline
  (`pending-baseline.json`: a count above it fails CI, a decrease shows as a
  delta, and the ratchet is itself a registered assertion), and proves with a
  fixture that the I7 cast scan sees through `raw as unknown as string`.
  `FixtureCompiler.build` exposes the program for scan-based fixtures;
  `castFixture`, `checkCastFixture`, and the baseline reader are new kit
  exports. The remaining I7 sinks are recorded as a pending assertion owned by
  M2 rather than as an open hole.
- e37aab6: I1a: the real line. `packages/api` gains `buildGraph`, the one place a
  component graph is built, and `startRun` and `resumeRun` take only a graph it
  built. Provenance is read once, at build time, and is positive: a component is
  safe only when it is a `LocalVault`, `LocalDockerProvider`, or
  `ClaudeCodeDriver`, so a wrapper that drops a stub's declaration is refused
  above L1 rather than passing as safe. `SKELETON_LINE` is deleted. `composeHost`
  builds the production graph, and the `factory-host` executable serves the API
  over it, configured from its environment.
  
  The line provisions each sandbox from the host's profile (image and limits) and
  each driver task with the driver's relay under the budget policy grants its
  role. Contract changes: `UsageRecord.model`, set from the runtime's resolution
  of the scope's tier (A-I1a-01); `Driver.relayRequest()`, contract 1.1.0
  (A-I1a-02); a `lost` usage reading, written when a sandbox that ran a call
  cannot be read (A-I1a-04); `Vault.readUsage` (A-I1a-05); a `meter-lost` resume
  refusal, recorded as a decision (A-I1a-06); and `escalations` on the
  `approval-required` refusal and the `awaiting-approval` standing (A-I1a-07).
  Cost totals say whether they are exact or a lower bound (A-I1a-03). A run over a
  repository with no test framework reaches the `integrate` approval with that
  named among its escalations. The Claude Code driver gives the CLI a home under
  `/tmp`, so it runs as whatever uid the line gives its sandbox.
- 4bf9487: I1b: `integrate` merges. `packages/api` gains `GitHubIntegrator`, a graph
  slot the builder attests like the other real components: `integrate`'s work
  pushes the run's accepted change as one commit over `baseCommit` through the
  GitHub REST API and opens its pull request, and once a human approves the
  exit the runtime merges it, before the grant is spent (D-I1b-01). The commit
  is built from the verified tree after every file `baseCommit` tracks is
  compared with the base snapshot, and the base branch must not have moved
  (D-I1b-03); any failure halts the run (D-I1b-04). A graph with no integrator
  carries no run above L1, and admission refuses a policy whose egress names a
  host the remote is reached on (D-I1b-05). The host holds the token from
  `FACTORY_GIT_REPOSITORY`, `FACTORY_GIT_BASE_BRANCH`, and `FACTORY_GIT_TOKEN`.
  
  The Vault gains `recordIntegration` and `readIntegration`, and `VaultRefKind`
  gains `integration` (A-I1b-01). The per-run report, `runReport`, is served at
  `GET /runs/:id/report` and printed by `olympus-ai report <run id>`
  (D-I1b-07). `@olympus-ai/conformance` exports an in-process GitHub server,
  `FakeGitHub`, at `./fake-github`.
- b42cd34: The three contract gaps S1 surfaced that wait for their units are pending
  registry entries rather than prose: `I1.driver-executes-inside-the-sandbox`
  (P5, with P2), `I2.unstarted-check-is-in-the-evidence` (P6), and
  `I5.check-command-has-a-grammar` (P6). The I1, I2, and I5 baselines rise by
  one each. Nothing is paid.
- c14c11e: P1: `LocalVault`, the Vault contract over the local filesystem.
  
  Content-addressed files rather than a database. An evidence bundle, a lock
  manifest, and a violation are written once and never edited, so the bytes on
  disk are exactly the bytes that were hashed: `sha256sum` over an object file
  reproduces the hash in its name, with no Olympus and no schema in the trust
  path. That verifiability is the audit claim, not a compromise on the way to
  one.
  
  - **Locks** accrete. Each `lock` writes a new generation carrying every earlier
    entry, so the spec locked at `spec` is still verified after `test-design`
    locks the acceptance tests. An already-locked path is refused rather than
    re-hashed: re-locking is how a tamper would launder itself.
  - **Verification** resolves real paths, so a locked file swapped for a link out
    of the tree reports `actual: 'escaped'` beside `'missing'` for a deletion,
    rather than hashing whatever it now points at.
  - **Run state** commits through an exclusive create (`wx`) of a version-named
    file. That single filesystem operation is the whole concurrency control:
    nothing reads a version in order to decide whether to write, and there is no
    `current` pointer whose second, non-atomic step could wedge a run.
  - **Two roots**, store and artifacts, and the constructor refuses a nested
    pair: a store inside the tree an agent writes is a Vault an agent can reach.
  
  Pays down `I3.lock-verification-detects-change` and
  `I3.lock-preserves-earlier-entries`, lowering the I3 pending baseline from 3 to
  1, and adds two assertions the unit's conformance line requires:
  `I5.stale-commit-is-refused-under-contention`, which contends from eight
  separate processes on one `ifVersion` and requires exactly one winner, and
  `I1.vault-implementation-exposes-only-named-operations`, which enumerates the
  prototype because a TypeScript `private` method is public at run time.
  
  `StubVault` is unchanged and still wired into the skeleton; replacing stubs is
  the integration unit's job.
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
- 6dd2688: P3: the policy engine. `StrictPolicyEngine` implements `PolicyEngine` from F2:
  `resolvePolicy` turns the sparse authored `PolicyDocument` into the total
  `Policy` the runtime consumes, filling all forty `station:level` approvals and
  giving every key the document omits `human-required` rather than `auto`;
  `resolveAutonomy` refuses a request above the tightest of the global cap, the
  station cap and the role's ceiling with `exceeds-cap` and never returns a lower
  level (I5); `resolveCapabilities` refuses an undefined role with
  `capability-missing` and a station outside a role's `stations` with
  `station-forbidden`, and otherwise returns a frozen copy of exactly what the
  policy grants (I4).
  
  Beside the engine: `validatePolicyDocument` narrows an already-parsed `unknown`
  to a `PolicyDocument`, reporting every defect at its path and refusing an
  unknown key at any level rather than ignoring it; `validateToolGrants(policy,
  inventory)` checks tool grants against a driver inventory that is mandatory, so
  an empty inventory refuses every grant instead of reading as allow-all;
  `DEFAULT_POLICY_DOCUMENT` ships `globalCap: 2`, human triggers only, the
  protected-path list, and no role at all, because a shipped grant is a grant
  nobody authored. The union lists the validator needs (`STATION_IDS`,
  `AUTONOMY_LEVELS`, `TRIGGER_KINDS`, `APPROVAL_KEYS`) are derived from total
  records over the contract types, so a new station cannot drift away from them.
  
  The engine takes a parsed value; no package gains a YAML parser. The loader and
  its hardening are owed to P9 as `I5.policy-document-load-is-hardened`.
  
  Registry: `I4.unlisted-capability-refused`,
  `I4.omitted-approval-is-human-required` and `I5.over-request-refused` are paid
  and live, joined by `I4.tool-grant-requires-an-inventory` and
  `I4.empty-inventory-refuses-every-grant`. `I4.driver-tool-inventory-validated`
  is a new pending entry owned by P5. The I4 baseline drops from 2 to 1; I5 stays
  at 4, one entry swapped for another. Decisions D-P3-01 to D-P3-07.
- 296e28d: P4: the station machine. `core` gains the ten `StationContract`s, with
  `test-design` held to the locked spec and a review seat barred from the author
  narrative and the plan by type and by `contractTableProblems`, and the pure
  machine over them: `transition` (locks, then approvals, the stricter of the
  contract floor and the policy cell), `seatReviewer` (I6: reduced independence
  recorded at L0-L2, a same-family reviewer refused at L3), `grantedContext`,
  `capabilityRefusal`, `stationCapRefusal`, and `nextStep`, which schedules from
  committed run state alone so a started and a resumed run take the same path.
  
  `api` runs stations 1-8 through it. `startRun` admits a run, refusing before
  anything is written on an invalid request, a missing driver capability, or an
  over-request at any station; `resumeRun` drives an admitted run from its last
  committed state; `approveStation` records a human's grant for exactly the exit
  a run is waiting at. `ComponentGraph` gains a `reviewer` driver, and a run
  request names its artifacts, including a verification manifest and a task
  graph read from the workspace. `SKELETON_LINE` no longer declares the policy
  engine or the missing stations.
  
  `StubVault.lock` now adds to the manifest and refuses an already-locked path,
  as `LocalVault` does; the replace semantics went unnoticed while the skeleton
  locked once.
- 22079d2: P6: verification and evidence. A run's trees are runtime-owned: admission
  snapshots the working tree as the base, each build attempt runs over a fresh
  copy of base and the accepted diff, and verification runs the pinned checks
  over a tree built from base and the cumulative diff, read-only with no
  egress. `git` is never spawned. `ComponentGraph` gains `workspaces`, a
  `WorkspaceStore` (`localWorkspaceStore`).
  
  The task's own diff is held to the locks (a locked path in it is a
  lock-tamper) and to its grant (a path outside the role's and the station's
  globs is a `capability-escape` violation). Suite counts are taken by the
  adapters from the verified tree on the host. The claim's file list is diffed
  against the runtime's diff into `claimEvidenceDiff`, recorded as a
  `claim-mismatch` violation that does not halt the run. A driver result with a
  key outside the `TaskResult` contract is refused before it is recorded. The
  review seat's workspace holds only the files its grants cover. An L3 run is
  refused at admission while any adapter control is unavailable
  (`admissionRefusal`). `SKELETON_LINE` no longer names the claim/evidence diff.
  
  `@olympus-ai/adapters` exports `diffTrees`, `walkTree`, and
  `hashRegularFile`.
- 329c049: P7: tamper detection. `analyzeTamper` reads the tree a task was handed against
  the tree its checks ran over and reports weakened, removed, or widened
  assertions, added skip markers, deleted tests (moves and renames that keep
  their cases are not deletions), regenerated snapshots, protected-path and
  config touches, and changed-line coverage. The line records each kind as a
  violation, carries the report in the evidence bundle, shows it to the review
  seat, and escalates the `integrate` exit; nothing halts the run.
  
  Contract amendments: `TestFrameworkAdapter.enumerateCases` (A-P7-01),
  `TamperReport.coverageDelta: number | null` (A-P7-02), and a required
  `EvidenceBundle.tamper` (A-P7-03). `TransitionInput` gains `tamperFindings`.
  `SKELETON_LINE` now names only the composition gap.
- 90779a3: P8: the TypeScript adapters. `AdapterSet` for vitest (3, 4) and jest (29, 30),
  built for a repository by `buildAdapterSet`.
  
  - **Test framework.** Suites are enumerated the way each framework enumerates
    them, with discovery rules copied from that major's published source, and
    without running anything the repository contains: a config is parsed and its
    literal settings read, and a setting that only running the config could
    resolve is refused rather than enumerated with the defaults. Assertions are
    parsed to operator and arguments, compared across versions of a file into
    `weakened`, `removed`, and `toleranceWidened`, and skip markers are reported
    by chain and test name.
  - **Coverage.** Changed-line coverage over the istanbul JSON report a sandboxed
    check wrote. A changed source file the report does not mention is uncovered,
    and a missing or malformed report is refused rather than read as a number.
  - **Manifest.** Every config file added, removed, or modified between two
    trees, by content.
  - **Behavioral.** CLI scenarios, run inside the sandbox through the provider
    and judged on the host. HTTP is P11 and browser is R3; `unavailableControls()`
    names both, and names mutation (M3), so no set clears L3 at M1.
  - **L3.** `adapterAdmission` refuses L3 for a set that lacks any control,
    naming each, derived from its slots rather than trusted from its report.
  
  Nothing is followed through a symbolic link, and no adapter loads a module by
  a computed name or imports anything that runs code; the registry asserts the
  second as `I1.adapters-execute-nothing-on-the-host`.
  
  The ledger: `I5.unsupported-stack-is-loud` is paid; `I1.adapters-execute-nothing-on-the-host`,
  `I2.unmet-expectation-fails-the-gate`, and `I2.check-result-declares-expectation`
  are live; `I5.adapter-refusal-enforced-at-admission` is pending, owed to P6.
  I5's baseline stays at 6.
- 3528016: P9: the runtime as an HTTP service. `createApiServer` serves create, status, approve, cancel, and an event stream behind a local token. `admitRun` splits admission from driving. `worstCaseCost` is the exact bound a run above L0 must have approved, and `loadPolicyFile` reads `policy.yaml` with an exact parser pin, no aliases, a byte cap, and a depth limit. The conformance registry pays `I9.api-runs-headless` and `I5.policy-document-load-is-hardened`, and the I9 terminal scan resolves bindings through the checker.
- 0cc8f46: R10, the trust ratchet. Within a run, capability only narrows. Policy classifies sensitive paths by class (`sensitivePaths`), grants a role the classes it may read (`sensitiveGrants`, none by default), and declares per role a `narrowed` scope of tools, egress, and level ceiling, each refused at validation when wider than the role's own. The trigger policy names, per kind, a trust below which an admitted run is narrowed (`narrowBelow`). A run is narrowed at admission when its author is below that trust or a seated role holds a sensitive grant; one seating a role with no narrowed scope, or asking a level above a narrowed ceiling, is refused. Later input sources call `narrowRun`, which records `capability-narrowed`, commits `RunState.narrowed`, and only then releases the input into a request whose sandbox was built from the narrowed scope. The narrowing is never cleared, and every later exit reads its approval at the narrowed level. A sensitive path is left out of every tree a model is handed unless its role is granted the class in a run narrowed at admission; verification still sees the full tree, and a write to a sensitive path is refused. A policy with none of the new keys admits exactly as before.
- a99a084: R108: a registry report is evidence the change it judges did not write, as
  far as GitHub's own runners allow (#413). In CI each report is counted only
  on GitHub's records of the job that handed it over and the job that ran the
  step writing it: every producing job writes an annotation naming its
  report's SHA-256, the registry job reads those records and each job's step
  results with a new step (`src/kit/job-records.ts`, Node's own modules only),
  and the evaluation refuses an artifact whose bytes the named job did not
  record, a kept report whose producing job did not run its suite, and a shard
  report that carries an entry from a file the workflow gave another shard.
  The reporters record the CI run that wrote each report (`producedBy`), and
  the summary says what each counted entry rests on. A job's own report stays
  its word: the change runs on its runner with root (D-R108-05).
- f99ea35: Telemetry export (R12). A finished run's records can be exported as
  OpenTelemetry traces and metrics in OTLP/HTTP JSON:
  
  - one trace per run;
  - spans for each station, task, driver call, and check;
  - token counts and cost from the relay's meter;
  - decisions as span events.
  
  `GET /runs/:id/telemetry` serves the export, and `olympus-ai telemetry <run id>...`
  prints it or sends it to a collector. The runtime never makes that request; the
  client does.
  
  Two contract amendments supply the times the spans need:
  
  - A usage record carries the runtime's start and end of the call (A-R12-01).
  - Run state records each station the run entered, with the time (A-R12-02).
  
  Records written before R12 are read as untimed, never given a time.
- adf5c9e: R13a: nightly checks without a model. Two job templates, `nightly-integrity` and `nightly-security`, run on a schedule instead of recording a candidate, and each writes one `NightlyRecord` beside the runs. The integrity job re-hashes every object the Vault holds, which the new `listObjects` lists. It also checks every ref and every in-flight run's locks, and compares R2's rates with the previous night's snapshot. The security job runs R17's scanners over the default branch's head under `deny-all`, and audits its npm or pnpm lockfile in a sandbox that can reach only the advisory host the policy names. A part that cannot finish is recorded as a refusal, never as finding nothing. Each finding becomes an `intake` candidate whose fields are typed under the `nightly-finding` schema, and drift that names a run goes into P14's record as `record-drift`. `GET /nightly` returns the records. `TriggerPolicy` gains an optional `nightly` block, `CandidateRecord` gains `schema`, and `TriggerDecision` gains the `job` outcome.
- e752669: R13b: nightly reviewers. Two job templates seat the service's reviewer driver, read-only, under `deny-all` with the model relay as the only route out. `nightly-findings-review` gives a new `findings-reviewer` role the previous UTC day's records: decisions, trigger decisions, refused-delivery counts, and R13a's findings. Each arrives as a runtime id with typed fields and never its text. `nightly-tree-review` seats R9's `security-reviewer` role over the default branch's head, with the tree as its only mount. Each seat's family is checked through `seatReviewer` against every author the day holds or every author merged since the job last completed. At L3 a seat that shares an author's family is refused. Below L3 the job records reduced independence. A reviewer answers in strict JSON. A finding becomes an `intake` candidate only where the runtime can locate it: a file and line the tree holds, under `nightly-tree-finding`, or a record of the day, under `nightly-record-finding`. Any other finding is recorded as refused, and an unreadable answer refuses the job. The reviewer's text is kept as its claim in the nightly record, which gains `review`, and no prompt is ever given it. Neither job writes under any run.
- 49ae3fe: R16, bug-fix intake. `TemplateId` gains `'bug-fix'`, valid on `issue` alone, which records a candidate as `intake-candidate` does; `TriggerPolicy.runTemplates` lists the templates a person's own run may name, none when absent. `RunRequest.template` names a run's template, a run from a candidate takes the candidate's, and the admission record holds it. `Intent` is a union: free text, or a bug fix's `steps`, `actual`, and `expected`, each required and named when missing; a bug-fix run drafts both its spec and its tests and is refused with either supplied. `SpecPart` gains `defect`, which the runtime writes from the intent record and the draft must hold byte for byte, and `reproduction`, which the drafter writes. A check may declare `reproduces: true` beside `onBase: 'fails'`; a bug fix's drafted tests need a required one, and no supplied check and no other run may declare one. The Vault gains `dismissCandidate`, `IntakeEntry.dismissed`, and the closed `DismissalCause`, spending the same mark an admission does; `POST /intake/:id/dismiss` takes a cause and no text, and a dismissed candidate admits no run. The run report names the template and the candidate's issue.
- be3540f: R17 review fixes. A security check's scan copy renames each entry carrying a
  scanner's in-tree configuration name with `.scan-set-aside` instead of
  removing it, so its bytes are still scanned, and refuses as a provisioning
  failure a tree that already holds the renamed name (D-R17-07). The gitleaks
  parser replaces each secret the report holds in every finding's path with its
  fingerprint (D-R17-08). Admission refuses a check naming `deniesRule` unless it
  is required and declares `onBase` (D-R17-09).
- be3540f: R17: security at the gate. `CheckKind` gains `secret-scan` and
  `static-analysis`, each a `SecurityCheckSpec` that pins an image by digest
  and its rules as text, and no command. Admission refuses a manifest that pins
  no secret-scan check, or no static-analysis check over a stack with a
  static-analysis slot, and a security check of any image but the one declared
  for its kind. The runtime runs each over a copy of the tree with the
  scanner's in-tree ignore files removed, its rules on a second read-only
  mount, with no egress, at the base and at `verify`. `CheckResult` gains
  `findings`, fingerprinted by the runtime independent of line (D-R17-02); only
  a finding the base does not account for fails the check (`new-finding`), and
  a suppression marker the diff adds fails it (`suppression-added`) and is
  recorded as a `suppression-marker` violation (`TamperReport` gains
  `suppressionMarkersAdded`). Every failed `verify` iteration, of any check, is
  recorded as a `station-refused` decision with its `gate-failed` refusal, now
  decided by the line (D-R17-06). The scanners are gitleaks 8.21.2, whose image
  moves from `readiness` to `adapters` and is re-exported, and Semgrep 1.95.0,
  the TypeScript set's new `staticAnalysis` slot; a set without one names
  `static-analysis` among its missing controls.
  
  Every spec carries a security part, `RequestedArtifacts.specParts.security`,
  locked with the spec (`AdmissionRecord.artifacts.specParts`). A spec without
  one is refused at `spec` (`spec-part-missing`), and an authorization rule it
  names with no acceptance or behavioral check naming it in `deniesRule` refuses
  the `test-design` exit (`denial-check-missing`). `BaseMismatch.declared`
  admits `null` for a security check with no readable findings on the base. A
  run admitted before this does not resume.
  
  The conformance registry adds ten R17 assertions under I2, I3, and I5, two of
  them over the real images (needs Docker), and the P14 table's two new rows; its `station:gate-failed` row, unconstructed
  until now, is a scenario.
  
  The CLI's `create` takes `--security-part <path>`, sent as
  `artifacts.specParts.security`; the HTTP create body accepts it as its one
  optional artifact key.
- 60b83a0: The admission record names the stack (R18, A-R18-01). `AdmissionRecord` gains `stack`, the `AdapterSet.stack` admission detected on the base, read from the same detection as the unavailable controls; the local and stub Vaults refuse an admission record without one. `RunRecords` gains `stack`, null where no record names one, and `outcomes` adds `caughtFalseDoneByStack`, `autonomyRatioByStack`, and `firstPassYieldByStack`, a run with no recorded stack keyed `unrecorded`. Resume still reads a record written before R18. `I2.admission-records-the-detected-stack` asserts it.
- d039910: R19: drafting at `spec` and `test-design`. A run admitted with a person's
  intent and no spec, or with no acceptance tests, drafts them on the line: a
  drafter writes, the runtime records the bytes it read under one hash, the base
  run runs a test draft, an independent critic reads it, and the exit's approval
  carries the drafted floor; what is approved is written into the artifact root
  and the base and locked against that hash (D-A-DS-01 to D-A-DS-07, D-R19-01 to
  D-R19-20, A-R19-01 to A-R19-10).
  
  - core: `spec` and `test-design` are agent stations with drafter contracts;
    `CRITIC_CONTRACTS` holds the critic seats. `ContextGrant` gains `intent`,
    `draft`, `rubric`. `ReviewSeat.independence` is an `IndependenceGrade`
    (`different-family`, `different-model`, `same-model`). `effectiveApproval`
    takes the drafted floor; `ApprovalGrant` and the transition match a grant
    by key, draft hash, and attempt. `RunState.drafts` records each station's
    attempts. `ParkCause` gains `drafts-rejected`; `StationRefusal` gains
    `same-family-drafter`. New: `seatTask`, `seatTestDrafter`, `gradeOf`,
    `retrySuffix`, `grantedCriticContext`, `DRAFT_ROLES`.
  - vault: `AdmissionRecord` holds each artifact as supplied or drafted, the
    acceptance manifest, the two new spec parts, the intent, and the rubrics.
    New operations `recordIntent`, `recordRubric`, `recordDraft`,
    `recordCriticResult`, `recordDraftLock`, `readLocks`. Base records are kept
    once per run and draft hash (`readBaseRun(runId, draft)`). New decisions
    `approval-rejected`, `draft-sent-back`, `draft-floor-applied`. A record or
    state written before R19 reads as it did.
  - api: `RequestedArtifacts` takes `'draft'`, an acceptance manifest, and the
    run-requirements and questions parts; `RunRequest` takes `intent` and
    `rubrics`; `ComponentGraph.drafting` names each seat's driver.
    `approveStation` takes the draft hash; `rejectDraft` is new. A run's
    standing names the draft a person decides. The worst case counts every
    drafting seat. R2's rates gain grade keys. Default rubrics ship as
    `DEFAULT_RUBRICS_DIRECTORY`. HTTP: `POST /runs` takes `intent`,
    `POST /runs/:id/approve` takes `draft`, and `POST /runs/:id/reject` is new;
    the host reads `FACTORY_RUBRICS_DIR`.
  - cli: `create` takes `--draft-spec`, `--intent`, `--draft-tests`,
    `--acceptance-manifest`, `--run-requirements`, and `--questions`;
    `approve` takes `--draft`; `reject` is new.
  - compiler: ships the `spec-drafter`, `spec-critic`, `test-drafter`, and
    `test-critic` roles.
  - conformance: one assertion for each of R19's conformance sentences, P14's
    table rows for the new decisions, and I1's operation set at twenty-four.
- 2dc1f11: R2: outcome measurement. `outcomes()` derives safety (caught false-done rate,
  escaped rate `not-established`) and throughput (autonomy ratio, first-pass
  yield, iterations to green, rework, refusals and parks by cause, approval wait,
  cycle time, cost per merged change) from Vault records across every run the
  Vault lists, each rate with its sample and a one-sided 95% Clopper–Pearson
  bound, and `no-sample` where there is none. `estimateCost()` gives the likely
  cost beside the worst case at a `cost-unapproved` refusal, or declines below
  five past tasks per station and model. `RunReport` gains `standingSource`.
  The service serves `GET /outcomes` and the CLI gains `outcomes`. Conformance
  adds `I2.outcomes-derived-from-run-records` and
  `I5.outcomes-refuse-without-a-sample`.
- bc2ada7: R20: role compiler. Every seat runs under instructions a person wrote, compiled
  from a roles directory at admission and pinned by hash (D-A-RC-01 to D-A-RC-06).
  
  - New package `@olympus-ai/compiler`, depending on core alone:
    `compileRoles(directory)` reads one `<role-id>.md` per role and returns each
    as a `CompiledRole` with the SHA-256 of its bytes, or every entry it refused
    (`unreadable`, `not-regular`, `invalid-name`, `too-large` past 32 KiB,
    `not-utf8`, `empty`), each named. It ships `builder` and `reviewer` as
    `DEFAULT_ROLES_DIRECTORY`.
  - core: `CompiledRole` gains `sha256`. `TaskRequest.role` is a `CompiledRole`,
    and `spawnSubagent` takes one. `DRIVER_CONTRACT_VERSION` is 2.0.0.
  - vault: `AdmissionRecord.roles` pins every compiled role, and both Vaults
    refuse a record without it. `UsageRecord.role` names the role id and hash
    each call ran under (`RoleVersion`). `AdmissionRefusal` gains
    `roles-refused` and `role-undefined`.
  - api: `RunRequest.roles` is the roles directory's absolute path, compiled at
    admission. A directory inside the workspace or the workspace store is
    refused (`overlaps`); a broken entry refuses as `roles-refused`, and a graph
    naming a role with no file, or a run with no `reviewer`, as `role-undefined`,
    before any driver call. The review seat runs under `reviewer` with its
    task's grants. A resume refuses a record with no roles. The server takes
    `rolesDirectory`, and the host reads `FACTORY_ROLES_DIR`.
  - driver-claude-code: every task's role is rendered on the argv as the agent
    the session runs as (`--agents`, `--agent`), with its instructions and no
    other field; a session that did not load it is refused.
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
- 178d62a: The trigger framework (R22). Work enters the factory from a signed GitHub
  webhook or a daily schedule as an intake candidate a person reads and may
  admit. Nothing a trigger delivers starts a build or becomes an intent.
  
  - `core`: `TriggerKind` gains `'issue'` (A-R22-01). `TriggerPolicy` gains
    `subscriptions`, `schedules`, `maxDeliveryAgeMs`, and `candidateExpiryMs`,
    and `taskTemplate` takes a `TemplateId` from the closed registry (A-R22-02).
    The validator refuses a non-human kind enabled without its whole route.
    Field schemas per kind, `checkFields`, and `admitTrigger`, the trigger check
    admission makes for every kind, `human` included.
  - `triggers`: `TriggerEvent.extracted` is the kind's typed record (A-R22-03).
    The HMAC-SHA256 signature check, and the GitHub extractor, which is the only
    reader of `UntrustedPayload.raw`.
  - `vault`: the intake store. A trigger decision and its candidate are one
    write under the body's digest. Refused-delivery counts, and the admitted and
    expired marks. `AdmissionRefusal` gains `trigger-refused` and
    `candidate-expired`, and `AdmissionRecord` names the candidate a run came
    from (A-R22-04, A-R22-05).
  - `api`: admission reads the trigger policy, and `RunRequest.candidate`
    admits a run from a candidate, once. Routes: `POST /events/<subscription>`,
    the one route outside the local token, plus `GET /intake` and
    `GET /intake/<id>`. The daily schedule records missed firings. The host
    reads each subscription's secret from a `FACTORY_WEBHOOK_*` variable.
  - `conformance`: the sink lint rule `i7/no-untrusted-sink`, and twelve trigger
    assertions. The three pending I7 entries are registered.
- 074f916: R23: workspace skills and instruction discovery. The Claude Code driver's `I3.workspace-instructions-not-loaded` now also plants a skill under `.claude/skills` and `.agents/skills`. It runs once with no tools and once with `Skill` granted, and requires neither skill in the reply or in the session's own skill list. A control reruns the driver's `Skill` invocation without `--setting-sources ''` and must see the `.claude/skills` plant. `SessionInit` gains `skills`, read from the CLI's `init` line. The OpenAI-compatible driver gains `I3.openai-compatible-workspace-instructions-not-loaded`: a workspace holding every planted file leaves the requests it sends byte-identical. The registry names one workspace-instruction assertion per driver, and `I3.every-driver-has-a-workspace-instruction-assertion` refuses a driver package without one.
- 6118b1e: R24, the target repository's instructions as granted context. At admission the runtime reads a fixed list from the base it snapshotted (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/*.md`, and each skill's `SKILL.md` under `.claude/skills/` and `.agents/skills/`) under R20's rules: a link or a non-regular entry, a file over 32 KiB, a set over 32 KiB, or bytes that are not UTF-8 refuse admission as `instructions-refused`, naming the file. `AdmissionRecord.repoInstructions` pins each file's path, SHA-256, text, and whether its front matter was dropped; front matter is never read. `ContextGrant` gains `'repo-instructions'`, allowed at `spec`, `plan`, `build`, and `review` and never at `test-design`, and `CapabilityScope.repoInstructions` grants it per role, `false` when absent. A granted seat at L0 to L2 receives the set first in its stable prefix, without any file a withheld sensitive class matches; above L2 the set narrows the run through `narrowRun` and arrives in the variable suffix. `runTask` takes a list of released inputs.
- 809dac5: Property checks (R25). `CheckKind` gains `'property'`. A `PropertyCheckSpec` names locked property files, declares what it does on the base, and pins a seed and a case count. `AdapterSet.property` holds fast-check 4 beside vitest 4, or null. The runtime runs a property check under the base's vitest, with its own preload ahead of it. The preload sets the pinned seed and case count, and every property reports from the `fc.assert` call that registered it. A check is refused in five cases: the set has no slot, a file registers no property, a property runs fewer cases than pinned, it runs on another seed, or it does not report. `CheckResult.property` records the seed, the cases run, and the shrunk counterexample. The test drafter may draft a property check, and its role says how. Policy gains `propertyPerAuthorizationRule`, false when absent. When it is set, every authorization rule needs a required property check naming it in `deniesRule`, beside its denial check. Corpus v2 adds `edge-case-only` and a `line-with-properties` arm.
- 4dee3f1: A second vendor harness: `@olympus-ai/driver-codex` runs the Codex CLI (0.166.0) inside the Olympus sandbox, through the relay's Responses meter, with the family `openai` stated rather than derived (R26). Before every task it reads the request the session would send from an endpoint on the sandbox's loopback, and refuses a session whose tools differ from the grant, whose model differs from the one resolved, or whose credential is not the placeholder. Every workspace instruction source is off. The registry names its invariant, claim, and workspace-instruction assertions, and CI runs its paid suite under `run-driver` with `OPENAI_API_KEY`.
- 4dee3f1: The relay meters OpenAI's Responses API (A-R26-01). `RelayDialect` gains `openai-responses`: a `POST` to a granted path ending `/responses` is metered, its usage read from the body or from a stream's `response.completed` event, cached input counted as cache reads. `ModelPrice` gains `maxOutputTokens`, which every model under that dialect must name, and which an unreadable answer is charged as output. The registry asserts the budget and the fail-closed rules under the new dialect.
- 1a34231: R29: a Python adapter set. pytest 8.4+ and 9, selected when `pyproject.toml` or a requirements file declares it and its version pinned by the lockfile, enumerates suites by pytest's own collection rules read statically and reads assertions, skip markers, and cases from a parse on the host; a config, conftest hook, or plugin that changes collection is refused, naming it. coverage.py's JSON report gives changed-line coverage. Python's config files are protected. `AdapterSet` names its dependency trees and its check image (A-R29-01); `DependencyInstaller.invocation` and `InstallRecord.invocation` become `steps` (A-R29-02), and uv (`uv.lock`) and pip (hashed `requirements.txt`) installs make a copied virtualenv and build nothing. Checks of a Python repository run in the image its install ran in, a task's writes to `.venv`, `site-packages`, or `__pycache__` are never carried, and readiness can clear a Python repository past L0.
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
- 958afa7: A deploy's result is an observation (R30). `deploy-status` is a new trigger kind read from GitHub's `deployment_status` event: five typed fields, a closed set of final states, and an environment a subscription must list. It takes `observe-signal` and no other template, so it records a `deploy` signal against the change whose commit it names and never a candidate. An observation plan may name an environment, refused at admission where no enabled subscription lists it and judged at the window's close from recorded signals alone. The outcomes count failed deploy signals apart, in no rate.
- eab6a44: R34: dependencies installed by the runtime from the lockfile. Policy gains `installRegistries` (A-R34-01); adapters declare `DependencyInstaller` for npm and pnpm (A-R34-02); evidence and the base record carry an `InstallRecord`. Before the base run and before any check of a task, the runtime installs the tree's lockfile in a sandbox of its own, with egress to the granted registries alone and no lifecycle scripts, and the checks run over that install with no egress. A lockfile without hashes, several, an unsupported one, a manifest with none, or no registry granted is refused, naming the cause.
- eb93b71: R36b: `factory-host init` writes the setup a first run needs, so no file is written by hand: the policy, roles, rubrics, and the host's environment file in `~/.factory/`, and a verification manifest and task graph for the detected stack in the repository's `.factory/`. It refuses an unsupported or ambiguous stack and any file that exists. `factory-host --env-file <path>` reads that file through the declared table, refuses a missing container uid and gid on a host with no uids before it listens, and prints one line once it listens. The CLI takes `--env-file` for the host's address and token, and stays a client with no runtime dependency. The paid first-run case starts from `init`'s output.
- 7f3fe7a: R4: parallel task execution. `build` runs every task whose dependencies have
  passed at the same time, up to `min(policy.concurrency.maxParallelTasks,
  driver.capabilities().parallelism)`, each in its own sandbox with its own start
  tree, relay, budget and usage record. `verify` stays one task at a time.
  
  - `nextStep` takes `StepLimits` (`maxParallelTasks`, `maxConflictRetries`) and
    its build step names a non-empty batch, `{ kind: 'build', tasks }`. `maxStarts`
    takes the task's conflict count, and `parkRefusal` takes the limits.
  - A-R4-01: `TaskAttempts` gains `conflicts: readonly TaskConflict[]`, each
    `{ with: [TaskId, ...]; paths: [string, ...] }` (D-R4-04). `failedGates` is
    `iterations - 1 - conflicts.length`, and the new `gatedIterations` is what
    `maxIterations` bounds, so a conflict spends no gate budget and raises no tier.
  - A-R4-02: `ParkCause` gains `conflicts-exhausted`, whose `parked` arm carries
    `conflictsWith` and `paths`.
  - A-R4-03: `DecisionCause` gains `task-conflict`, accepted by `LocalVault` from
    the line alone.
  - A-R4-04: `DriverCapabilities.parallelism` means the most `runTask` calls at
    once, each on its own sandbox. The Claude Code driver declares `4`
    (`PARALLELISM`) and enforces it across sandboxes, beside its one call per
    sandbox.
  - The line's commits within a drive are queued, and `tasks`, `attempts` and
    `results` in a commit name only the tasks it is about. `verify` records a path
    a sibling's accepted change touched after the task started as a conflict and
    rebuilds the task over the accepted tree, parking it past
    `maxConflictRetries`. A park, refusal or error stops new work and lets every
    build in flight finish and be recorded.
  - `worstCaseCost` counts the rebuilds `maxConflictRetries` allows for a build
    task (D-R4-01), and R2's `iterationsToGreen` counts gated iterations (D-R4-03).
  
  The conformance registry adds `I2.status-per-task-under-concurrency`,
  `I3.sibling-never-sees-unaccepted-work`,
  `I4.parallelism-capped-by-policy-and-driver`, `I5.conflict-retries-then-parks`,
  `I5.no-accepted-change-is-lost`, `I5.park-finishes-siblings`,
  `I5.parallel-resume-matches`, and P14 scenarios for
  `station:parked:conflicts-exhausted` and `task-conflict`; the `driver.parallelism`
  claim now asserts four tasks at once.
- 01aedb5: R40: admission enforces the readiness ceiling. A-R40-01 adds the
  `readiness-refused` admission refusal and the `readiness` term on
  `AdmissionRecord` (scanned, or not scanned and why). `RunRequest.readiness`
  takes a scan port; a run asked above its base commit's ceiling is refused
  before its cost is asked for, naming the probe that holds it. The host's
  scanner gains `ceilingAt`, cached by checkout, commit, and protected paths,
  and rescanned when branch protection no longer reads as recorded. R1's
  negative fixtures now require `absent` with the intended failure named, so an
  `indeterminate` probe no longer passes one (#38).
- 7fa207d: What a drafted check may be judged by (R44a, A-R44-01; #286, #67, #72, #66).
  
  **Breaking for a test drafter's role:** a drafted behavioral test reports a failed check by exiting with code 40, and only for the behavior it checks, never for a file that failed to load. Its `command` is `node`, `python`, `python3`, `sh` or `bash`, then the test's own path, then only files the repository already holds, reached through no linked directory. Any other program, a flag, inline code, a shell string, a program given as a path, another file before the test, or a file that is neither drafted nor in the repository is sent back, and so is a `command` on a file the repository's test framework runs as a suite. The shipped roles say so; a role a person edited needs the same change.
  
  **Changes what the base accepts:** a behavioral check that carries `failsWith` and is declared `'fails'` is accepted on the base only when it exits with that code. Any other non-zero exit, which is what a file that could not load and an error nothing caught both give, is a mismatch with the cause `did-not-load`. The runtime writes `failsWith: 40` into every behavioral check it builds from a draft. A supplied manifest's behavioral check that does not carry it is judged on its exit code, as before. A property check whose file reached no property is `did-not-load` too, whatever it exited with: a property file that imports a module the change will create at the top of its file no longer counts as failing on the base.
  
  - integrity: `BehavioralCheckSpec` gains `failsWith?: 40`, and the type `DeclaredFailureExit`.
  - api: `DECLARED_FAILURE_EXIT`; `parseManifest` refuses `failsWith` on any other kind and any other value; `parseDeclarations` holds a `command` to its shape; a drafted command's files and a framework-run file with a `command` are draft problems (`unreferenced`, `unbound`).
  - adapters: one matcher of the strictest rank changed for another, over a string, a boolean, `null`, or a number that is not zero, is no longer reported as weakened (`toBe(5)` to `toStrictEqual(5)`). Over anything else it still is.
  - compiler: the test drafter's role, so its hash.
  - conformance: five registry entries, among them a stop-injection matrix over drafting's persistence steps, each stop resumed from a runtime built anew.
- e03455d: What the critic and the test drafter are told (R44b; #73, #103, D-R44a-04).
  
  **Changes what `test-design` accepts:** a drafted observation plan may name only checks a run reported on the run's base commit, by app and name, byte for byte, whatever the run concluded. A plan naming any other goes back as the runtime problem `unreported`. The test drafter is handed the reported checks, one JSON object a line under `[reported-checks]` in the suffix of its request; above L2 the run is narrowed for them first, so every seated role must then declare a narrowed scope. The check runs are read before the test drafter is called; a provider that cannot be read stops the run. A run that drafts its plan on a host with no check reader is refused at admission (`no-check-reader`), so `FACTORY_CHECKS_TOKEN` is needed to draft a plan. A check the change itself adds was never reported on the base: name it in a supplied plan.
  
  **The shipped `test-design` rubric gains a point:** a test given a `command` exits with its failure code only for the behavior it checks, never for a file that failed to load or a step of setting up that failed. A rubric a person edited needs the same point.
  
  **Breaking for a test drafter's role:** the shipped role says to name only checks listed under `[reported-checks]`. A role a person edited needs the same change.
  
  - core: `InputSource` gains `reported-checks` (A-R44-02).
  - compiler: the test drafter's role, so its hash.
  - api: `GraphParts.checks` and `BuiltGraph.checks`; `HostConfig.checks`; `unreportedChecks`, `reportedChecks`, `renderReportedChecks`, `MAX_REPORTED_CHECKS`; the request problem code `no-check-reader`.
  - benchmark: the critic arm records every finding's text, per repetition and attempt (`ItemOutcome.findings`, `CriticOutcome.findings`, `findingNotes`). A model-tier run can be held to named items and arms (`ModelTierOptions.only`, `BENCHMARK_ITEMS`, `BENCHMARK_ARMS`); it writes a file named for what it ran and says so in `run.only`.
  - conformance: `I5.drafted-plan-names-only-reported-checks`, `I5.test-rubric-holds-a-commanded-test-to-its-behavior`, `I7.above-l2-reported-checks-narrow-the-run-and-ride-the-suffix`.
  
  - benchmark: corpus v3 is current. It is v2 with the two test-drafting items' drafts as declarations, which the runtime has read since A-R60-01; v2 and its results stay. The critic arm's bench policy grants `draftedChecks`.
  - benchmark: a critic-arm result keeps each answer the runtime refused part of, as the critic gave it (`ItemOutcome.refused`, `refusedAnswers`, `MAX_ANSWER`).
  - api: a critic's answer is read from the message's one fenced block when text surrounds it (#73). Two blocks, a fence that is not a line of its own, the `findings` key written outside the block, or a key written twice are unreadable and send the draft back.
  - conformance: `I5.critic-answer-is-its-one-fenced-block`.
- 82fff79: npm and pnpm workspaces install from their root lockfile (R45, #138). A link is admitted only to a workspace member the lockfile declares, never under a name a package installed from the registry depends on, and never where the base's lockfile holds no such link, so a change cannot add a workspace package. Every manifest an install reads is a copy with its `scripts` removed, since npm runs a linked package's `prepare` despite `--ignore-scripts`; pnpm installs with `--config.hoist-workspace-packages=false`; a test runner that resolves out of the install is refused. `LockedPackage` gains `link`, `DependencyInstaller` gains `stripped`, and `InstallRecord` gains `links`. After the install, each package's own manifest is read and one that depends on a linked name is refused, since the lockfile's dependency fields are the change's to write; a declared link the install did not write is refused; a pnpm importer outside the tree is refused.
- df9a614: A build runs the locked acceptance tests in its own sandbox (R57, #220). The tree the builder is handed now holds the runtime's install of its lockfile, so the builder can run the tests offline. `verify` still judges over an install of its own. A write under Vite's cache, `node_modules/.vite` (`TOOL_CACHES`, `isToolCache`), is no longer recorded as a dependency-tree write. Every other write there still is. init's builder is granted `Bash`, and its role tells it to run the tests before it finishes. Three conformance entries hold these changes.
- e3e851c: A refused run says so, and a spent budget parks at once (R58, #181, #193, A-R58-01). `ParkCause` gains `budget-spent`, with a `parked` refusal that names the bound reached (`tokens` or `cost`) and its limit, and `TaskAttempts` gains `budgetSpent`, written with the park. A driver call that fails after its relay's meter reports the budget spent and a request refused parks the task without a retry. A call that still returns a result is judged on it, and the task's next attempt is refused as the same park (A-R58-02, #248). The `station-refused` decision gains an optional `stateVersion`, and `RunStanding` gains `refused`: a run whose last drive a station refused, with nothing committed since, reads refused with the station, the refusal, and its time, from the decision record. The report's `GateOutcome` gains `refused`. Three conformance entries and a decision-table row hold these changes.
- 95ec1c8: R59: token efficiency is reported, and a token regression fails the
  benchmark's model tier.
  
  `RunReport` gains `efficiency`: per task, the tokens read (input, cache read,
  cache write), the tokens written, and their ratio, `no-sample` where nothing
  was written; `costPerAcceptedChange`, the run's metered spend over the merges
  it recorded, `no-sample` until one is; and `spentBudgets`, each task whose
  last call's reading says the token or the cost bound of its budget was
  reached. `tokenEfficiency` and `spentBudgets` are exported from `cost.ts`.
  Every figure is derived from the usage records.
  
  A model-tier `BenchmarkResult` gains `tokens`: per arm and item, per
  repetition, what the relay counted for each task. `TOKEN_BASELINES`
  (`tokens.ts`) lists the results a run is held to and each one's margin; a
  listed run fails when an item's tokens per driver call pass the margin over
  the result committed at `HEAD`, and is refused before any call when that
  result is missing or is other work. The list is empty: no committed result
  records tokens yet.
  
  The conformance registry adds
  `I2.report-token-efficiency-from-usage-records`.
- 4a5de1f: Drafting at `plan` (R5a, A-R5a-01 to A-R5a-06). A run admitted with `'draft'` for its task graph seats a planner at `plan`, under the role `planner`, with a critic under `plan-critic` and the rubric `plan.md`. The planner reads the locked spec and the repository, never the intent, and writes `.drafts/<run id>/graph.json`: build tasks only, each stating its `objective`. The runtime adds one review task over all of them, and the draft goes through `plan`'s gate under the drafted floor. The approved bytes are locked before any task exists.
  
  - core: `DraftStation` and `AgentStation` gain `plan`, with rows in `STATION_CONTRACTS`, `CRITIC_CONTRACTS`, `DRAFT_ROLES`, `DRAFT_STATIONS` and `SEAT_TASK_IDS`. `Task` gains `objective: string | null`. `PolicyDocument` gains `planning?: { maxBuildTasks, roles }` and the resolved `Policy.planning` is that or `null`; validation refuses zero tasks, an empty or repeated role list, a role with no scope at `build`, and a reviewing role. A rejection at `plan` carries notes, as at `spec`.
  - vault: `AdmissionRecord.artifacts.taskGraph` is `{ source: 'supplied', file }` or `{ source: 'drafted', bound }`. A record written before this holds the bare file and is read as supplied. Draft, critic, lock and rubric records accept `plan`.
  - api: `RequestedArtifacts.taskGraph` takes `'draft'`, refused under a policy with no `planning`. Admission reads the bound instead of a graph: every allowed role must be compiled, scoped at `build`, and admitted for the trigger, and the worst-case cost is the bound's, which is the figure approval is compared with. `DraftingDrivers` gains `planner` and `planCritic`, and the host's endpoint seats gain both. A builder is given its own task's objective and those of the tasks it depends on. The report shows each drafted task's objective. `parseDraftedGraph`, `boundGraph`, `graphDraftPath`, `taskGraphGrant` and `OBJECTIVE_MAX_BYTES` are exported.
  - cli: `create --draft-plan`, in place of `--graph`. `draft <run id> plan` prints the drafted graph.
  - compiler: the roles `planner` and `plan-critic` ship beside the others.
  - conformance: sixteen entries in `registry/planning.ts`, each shown failing with what it guards removed.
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
- d160cc7: What code can derive from a draft, code writes and checks (R60, A-R60-01; #195, #210).
  
  **Breaking for a policy written before this:** a run that drafts its acceptance tests is refused at admission until the policy holds `draftedChecks: { timeoutMs, propertyRuns }`. The policy `init` writes has it.
  
  **Breaking for a test drafter's role:** the drafter no longer writes `acceptance.json`. It writes `.drafts/<run id>/declarations.json`, `{ "tests": [{ "path", "onBase", "deniesRule"?, "reproduces"?, "property"?, "command"? }] }`, one entry per test file, and the runtime builds the manifest: each check's `id`, `kind`, `required`, `timeoutMs`, `tests`, and a property check's `seed` and `numRuns`. A manifest the drafter writes is discarded unread. The shipped roles say so; a role a person edited needs the same change.
  
  **Changes what the base accepts:** an acceptance check declared `'fails'` is accepted on the base only when every test it names loaded and failed a case there, and one declared `'passes'` only when every test it names loaded and passed; an exit code with no report the runtime could read is refused either way. A test that did not load, as when an import does not resolve, is a mismatch with the cause `did-not-load`, for a manifest a run was admitted with as for a drafted one. A test that imports a module the change will create at the top of its file no longer counts as failing on the base; reach it from inside a test.
  
  - integrity: `CheckResult` gains `tests: TestOutcome[] | null`, each named test's outcome as the runner reported it: `passed`, `assertion-failed` or `did-not-load`.
  - core: `BaseMismatch.cause` and `BaseRefusalPart.cause` gain `did-not-load`. `PolicyDocument` gains `draftedChecks?: { timeoutMs, propertyRuns }`, and the resolved `Policy.draftedChecks` is that or `null`.
  - vault: a base record's check result must carry `tests`, a list of outcomes or `null`.
  - adapters: `testReporter(adapter)` gives a framework's reporter: the invocation that writes the runner's own report (vitest's and jest's JSON, pytest's JUnit XML) to a file the runtime names, and the reader of each named test's outcome from it.
  - api: an acceptance check runs with that report, in the sandbox's temporary directory, read back by a second command. At a drafted `spec` the runtime reads the framework, the test command and the test directory from the base and writes them into `run-requirements.json` over the drafter's; the drafter is told which fields it owes. `status` shows a test draft's base mismatches, with their causes, in `draft.base`.
  - compiler: the test drafter's and the spec drafter's roles describe the declarations and the fields the runtime writes.
  - conformance: three assertions, one per deliverable. The rig's stand-in vitest registers cases and writes vitest's JSON report.
- fee34ce: R62: an install is reused by later runs. A run publishes each install it
  makes to a store beside the run directories, under the key it was made
  under: the installer's stack, image, steps and settings, the hash of
  every file it reads, and the registries policy grants. A later run with the same key takes a copy instead of
  installing, and keeps it only when the copy's trees hash to the digest the
  install was published with; anything else installs afresh and replaces the
  stored one. No sandbox mounts the store. `InstallRecord` gains `madeInRun`,
  the run whose sandbox made the install, which the Vault requires.
- 02af1a8: R64: `init` prepares the first run. `olympus-ai readiness --manifest <path>` has the host run each security check the manifest pins once over the commit, with the scanner, image, rules, limits, and timeout a run's base scan uses, and says which do not finish inside their timeout or write no readable report, before any run is paid for (`POST /readiness`; it reports and gates nothing). A manifest path that leaves the workspace, and a commit holding a submodule (the new problem code `not-a-base`), are refused before anything is scanned. `factory-host init` writes the second model family's two variables into `host.env`, commented out, with what they buy and what they cost, and its printed next steps name both. The README gains a section on hosted previews.
- 473324b: The relay meters what it forwards, and starts on Windows (R66).
  
  - A price table naming a model that searches on every call (`PER_CALL_MODEL`: an id ending `-search-preview` or `-search-api`, dated or not) is refused at provisioning and by the relay's own start. A search is billed outside the token counts the meter reads (#205).
  - The `openai-responses` dialect reads the tier an answer reports, from the body and from `response.completed`, and stops forwarding after one served at any tier but `default`, as `openai-chat` does (#208).
  - The relay's source is written to its container's standard input and is in no argument, so it no longer counts toward the Windows command-line limit. `AppliedRelay.runArgs` is now the `docker create` argv. `relayCreateArgs`, `windowsCommandLineLength`, and `WINDOWS_COMMAND_LINE_LIMIT` are exported, and each driver that ships a meter tests its own table against the limit (#207).
  - New conformance entry `I5.model-relay-source-is-in-no-argument`; the openai-chat and openai-responses fail-closed entries gain the cases above.
- 0bfec26: A Python build runs its tests in its own sandbox (R69, #241). Each driver image now copies the Python interpreter from the image every Python check runs in, pinned by digest (`PYTHON_INTERPRETER_IMAGE`). So the virtualenv the runtime installs also runs in the builder's container. `build` now hands a Python builder that install, as R57 does for Node. The driver images keep Python's bytecode and pytest's cache outside the working copy. Running the tests therefore records no dependency-tree write and carries no cache into the change. init's builder role names `.venv/bin/python -m pytest`. Two conformance entries hold these changes.
- 50dda4a: R78: the registry's own entries run as several files, `test/registry/*.test.ts`,
  under `vitest.config.entries.ts`, so several runners can share them. A run of
  them writes a shard report under `.conformance/registry/`, named by
  `CONFORMANCE_SHARD` or `local`. `test/registry.test.ts` runs no entry: it
  evaluates the registry once and counts a local entry only when exactly one
  shard report says it ran under the registry's title, passed, and did so
  against the workspace as it is now (`localReconciler`, `workspaceTreeHash`),
  which is every package, the files at the repository root, and the root
  directories entries read.
  An entry no report carries, or two do, is refused by name. The package's
  `test` and `registry` scripts run the entry files first.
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
- 2c2b4c2: R84: the pnpm install and the nightly pnpm audit run pnpm 12.3.4, pinned by
  the hash of its package, and the line installs this repository.
  
  - `PNPM_INSTALLER` reads a lockfile of one document or two. The first of two
    must be pnpm's record of itself and nothing else; a config dependency, a
    package that is not pnpm, or a third document is refused.
  - pnpm 12 ignores `--config.hoist-workspace-packages` and
    `--config.fetch-retries` as arguments, so both are set in the install's
    environment, with `NODE_USE_ENV_PROXY=1` so pnpm's own fetch goes through
    the sandbox's proxy.
  - Manifests are copied without `scripts`, `packageManager`, and `devEngines`.
    `pnpm-workspace.yaml` is copied as the keys the installer keeps
    (`DependencyInstaller.kept`, new), and refused where it is not one YAML
    mapping.
  - Contract changes: `DependencyInstaller.format` gains `'yaml-documents'` and
    the interface gains `kept`; `DependencyAuditor.parse` is given standard
    error, where pnpm 12 prints a failed request; `InstallRecord` gains `env`.
  - `@olympus-ai/api` exports `installInto`, `lockedPackages`, and
    `InstallContext`.
  - After the external review: a pnpm lockfile or workspace file that uses a
    YAML anchor, alias, merge key, or explicit tag is refused, and a lockfile's
    documents are split where pnpm splits them; a config dependency in the
    project document is refused; the nightly audit gives pnpm the workspace
    file as the installer's kept keys, refuses a pnpm report that counts a
    vulnerability and lists no advisory, and reads "unreachable" only from
    pnpm's audit error with a request that was not sent.
- bd03b6f: R8a: post-merge attribution and the baseline. A merged run now enters `observe` in the commit that spends its integrate grant, and leaves it once the policy's observation window has passed since GitHub's merge time, recorded in P14's record as `observation-closed`. Two templates feed it, and neither seats a model or starts a run. `observe-signal`, valid only on `post-merge` and `ci-failure`, records a push or a failed check against the change whose commit the event names, from the extracted fields alone, and records no candidate. `observe-history`, valid only on `scheduled`, walks the default branch's first-parent history: a later commit whose `git patch-id --stable` is a change's inverse is its rollback, and one that inverts some of its hunks is a partial reversal, reported apart and never counted as a rollback. Every first-parent change no run made is the baseline. Each signal is a write-once `ObservationRecord`, under its run or beside the runs, and each time says whether it is provider-reported, committer-claimed, or the runtime's. R2's report replaces the escaped false-done rate's `'not-established'` with a measured rate over runs whose window closed, and adds the change-failure rate per role and seat beside its baseline, rollback, partial-reversal, and check-failure counts, time to restore kept apart by time source, the baseline's lead time, and a statement that each bound assumes independent runs. `TriggerPolicy` gains `observe.windowMs`, required while an observe template is named; `TemplateId` gains both templates; `TriggerDecision` gains the `observed` outcome; `NightlyRecord` gains `observation`; the Vault gains `recordObservation` and `readObservations`; and the station machine gains the `observe` step.
  
  After external review: a walk refuses a watched change that is no longer on the default branch's first-parent history. A window closes only if it had closed when the head was read, and once the delivery age has also passed. A commit that inverts every hunk of a change is a rollback (`match: 'all-hunks'`). Diffs are read as text. A signal recorded before its run's merge joins the run. The store checks each observation's fields whole. `observe-history` requires failed checks routed to `observe-signal`.
- 7502a2a: R8b, the observation plan. While a policy names an observation window, every run names its plan: the checks that show the change working once merged, the checks that show it regressed, and a rollback condition. It is supplied with the run (`artifacts.observationPlan`) or drafted at `test-design` with the tests, and locked with them. When the window closes, `observe-history` reads the check runs on the merge commit and every later first parent through a new `CheckReader` (`GitHubCheckReader`, with its own read-only token, `FACTORY_CHECKS_TOKEN`). It records each planned check as working, regressed, or missing, with the commits it was read and decided on, and records a met rollback condition without acting on it. A neutral, skipped, or cancelled run never erases a failure, and a reading a failed write left part-done is finished before the window closes. A plan or provider that cannot be read keeps the window open. R2 reports each run's plan reading beside its rates.
- eb15d11: Separation of duties across every seat (R9, A-R9-01).
  
  - `core`: `SeatRole`, `SeatIdentity`, and `ReviewSeatKind`; `ReviewSeat` carries a `kind` and records identities, role, driver, and model. `seatReviewer` takes the seat's kind and identities, refuses a reviewer that is an author's identity or whose role or driver was not recorded, and grades families as before. `REVIEWER_ROLE`, `SECURITY_REVIEWER_ROLE`, `securitySeatId`, `isSecuritySeat`, and `securitySeatContract`.
  - `vault`: `UsageRecord.driver`, refused when absent; a seat and a usage record committed before R9 read as not recorded.
  - `api`: `parseGraph` derives a security seat beside every review task and refuses a build task under a reviewing role; the line seats it under `security-reviewer` with the locked spec, the diff, and the evidence bundle alone; every usage record names its driver; the host seats the Codex driver where `FACTORY_CODEX_SEATS` names it, in its own image.
  - `compiler`: the `security-reviewer` role ships with the defaults.
  - `conformance`: five R9 assertions, one per new row of the matrix.
  - `cli`: tests follow the figure the extra seat adds. Test only.
  - `benchmark`: the approved figure is computed from the graph as admission binds it, so the security seat is counted; the deterministic result is unchanged.
- 33f5030: R90: the example run grants planning, so `create --draft-plan` is admitted on a first run with no hand edit (#256). The policy `factory-host init` writes, and `examples/policy.yaml`, gain a `planning` key bounding a drafted task graph at one build task under the role `builder`, and a scope at `plan` for the roles `planner` and `plan-critic` with no egress; `planner.md` and `plan-critic.md` are written with the other role files. `init` still writes `.factory/graph.json` and prints the `--graph` command, and adds one line saying `--draft-plan` may replace it. The second model family `init` offers, commented out, now names `planCritic` with the other critics, so a drafted plan is judged by another family when a person turns it on. A setup written by an earlier `init` is unchanged and still refuses `--draft-plan` until its policy is edited.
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

- 9021655: R1 review fixes. The tree copy refuses names that are not UTF-8, symlinks
  whose target could resolve outside the copy, and writes through a path the
  copy already holds, so the scan can no longer write outside its copy or read
  host files through a committed link. `testing.green-at-base` now requires at
  least one passed test and none failed, read from the runner's JSON report.
  `testing.coverage` requires an Istanbul report that measures at least one
  file, written to an output directory created empty for that run. The I2
  readiness fixture's title now says it checks shape, not provenance.
- 4bf9487: I1b's review fixes. `GitHubIntegrator.merge` records a merge only when the
  merge commit's parents are the run's base commit and pushed commit, so a push
  between the base check and the merge, or a merge someone else made over a
  moved base, halts the run (D-I1b-13). `open` and `merge` refuse a pull request
  that targets another branch. The base comparison compares file kind as well as
  bytes, and a changed path is pushed as the kind the verified tree holds
  (D-I1b-14). An accepted empty change halts at `integrate`'s work instead of
  after its approval. The host refuses a half-set or non-decimal
  `FACTORY_CONTAINER_UID`/`FACTORY_CONTAINER_GID` pair, through the new exported
  `containerUser`. The conformance fake GitHub gains `beforeNextMerge`,
  `mergeAsSomeoneElse`, and `retarget`; the report scenario pins metered totals
  and the cache-hit rate to literal figures.
- 8055cb4: `I9.sandbox-output-is-bounded` is owed by R14, not P10, which shipped without closing it (D-I1b-16).
- a45452b: P11 review fixes. The probe's response limit is a deadline from the moment a
  request is sent, not a socket-idle timer a trickled body keeps resetting. The
  HTTP adapter fails an oversized response whatever the scenario expected of its
  body, refuses a scenario array with a hole in it, refuses an expected `json`
  that JSON cannot carry, and no longer reads a number past JSON's range as
  `null`. The probe's isolation assertion now inspects its PID namespace,
  `no-new-privileges`, and user, and checks for the product's file from inside
  the probe with a control, so a failed exec cannot pass for absence.
- 43f38de: P3 review fixes. `validateEgress` refused a bare `'*'` but accepted `['*']`, so
  a policy could name every host while reading as an explicit allowlist; an entry
  carrying a wildcard, a path, a prefix length, or whitespace is now refused
  (D-P3-08). `resolvePolicy` trusted its parameter type, so a caller asserting
  past the compiler could resolve `globalCap: 99` into a real grant; it now
  validates its own input and refuses (D-P3-09).
  
  The engine still answers cap arithmetic only — it reads neither `approvals` nor
  `triggers.maxAutonomy` — which is by design and now pinned by tests, with the
  obligation on the consuming unit registered as
  `I4.approval-outcome-gates-the-station`, owner P4 (D-P3-10).
  
  New live assertions `I4.egress-entry-names-one-host` and
  `I5.malformed-document-refused-at-resolve`; I4 baseline rises 1 to 2 for the new
  pending entry.
- ec0af13: P3 second review fixes. Role lookup read the prototype chain, so a polluted
  `Object.prototype` turned an undefined role into a real grant and a role named
  `toString` threw instead of refusing; the role map is now built on a null
  prototype and read only through an `Object.hasOwn` guard (D-P3-11).
  `resolveAutonomy` compared an erased type numerically, so `NaN`, `-1` and `2.5`
  were each answered `{ ok: true }` carrying themselves as the granted level; the
  level is now guarded with the predicate the package already had (D-P3-12).
  
  Trigger maps stay partial by contract and admission owes the relational check,
  registered as `I7.enabled-trigger-declares-a-template`, owner M2 (D-P3-13).
  D-P3-14 states the threat model the unit's argument depends on, and corrects
  D-P3-09: a TypeScript brand is not a security boundary.
  
  New live assertions `I4.role-lookup-ignores-the-prototype-chain` and
  `I5.malformed-autonomy-level-refused`; I7 baseline rises 2 to 3.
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
- 6d32e07: An assertion in another package's suite now counts, once it is reconciled
  against that package's own run report: the named test ran, in the named file,
  passed, and did so against the tree being evaluated. Ten refusals, each with
  its own name. Pays `I8.external-assertion-execution-reconciled`, whose pending
  count drops from 1 to 0.
  
  `Driver` gains `declaredTools()`, the driver-side half of the tool-grant gap
  D-P3-04 split. `validateToolGrants` has taken a mandatory inventory since P3
  and nothing could produce one. `StubDriver` declares the empty list, which
  refuses every grant.
  
  Workspace discovery reads the globs from `pnpm-workspace.yaml` rather than
  scanning one level under `packages/`.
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
- 329c049: P7 review fixes (D-P7-10, D-P7-12). The adapters refuse a shadowed test
  declarer, follow or refuse every route to the test context's `skip`, and
  enumerate one case per row of a `.each` or `.for` table, refusing a table that
  is not a literal. `analyzeTamper` pairs skip markers within a file, and across
  files only for a rename or a move. `TamperOptions` gains `commands`: a changed
  file that the pinned argument vector names is a protected-path touch. Two
  known limits are registered as pending: `I3.unchanged-assertion-still-judges`
  (M3) and `I5.unanalysed-tests-are-not-reported-clean` (I1).
- 8ff05e9: Admission bounds a request as a whole (R103, #395). A run's artifacts may name at most 256 files (`ARTIFACTS_MAX_COUNT`) and hold at most 16 MiB together (`ARTIFACTS_MAX_BYTES`); a request over either is refused before its base is taken, as `too-many` or `too-large`, naming the bound. A file named twice is found by the file itself, not its spelling: `a.md` beside `./a.md`, a link or a hard link to a named file, and a file reached through a linked directory and directly are refused as `duplicate`, and a file whose file system gives it no file id is refused as `unreadable`. The workspace reader returns the identity of the file it read. A path named `draft` is read as a file except where the task graph or the observation plan is drafted, spec parts are read only as the request's own fields, and a hole in an artifact list is refused at its index. Admission reads the files four at a time and keeps only the bytes it parses, and the overlay writes each file into the base as it reads it.
- 80207e1: An error while admission reads the base is a refusal that leaves nothing behind (R104, #400). Each read admission makes of the base before the record (writing the run's artifacts over it, looking for dependency trees, digesting it, planning its install, binding the suite and property checks, detecting its stack, and reading its repository instructions) discards the run when it throws and is refused as `invalid-request`, one `unreadable` problem at `baseCommit` naming the read and the error, where before the error left admission with no reason and the base on disk. A base commit holding a directory at an artifact's path, or a file where an artifact's directory would be, is the case a base the runtime wrote can meet, and the refusal names the artifact. A drafting run over a base holding a file or a link where its drafts directory would be is refused the same way, where before it read as no directory and was admitted.
- b1d0ae5: A task's id and role are held to a rule at admission (R106, #410). A task id is ASCII letters, digits, `.`, `_` and `-`, begins with a letter or a digit, is at most 64 characters, and is not a name native Windows keeps for a device; ids that differ only in case are the same id, and a dependency is held to the same rule. A task's role is held to the rule a role file is named by. A graph that breaks either is refused as `not-an-id` or `not-a-role-id`, and the refusal never quotes the text it refused. The rule is `parseGraph`'s, so a named graph, a drafted graph and one read again on resume are held alike, and a drafted graph that breaks it goes back to the planner, whose role text now states it.
- 3c87c33: The registry holds every nightly auditor to its advisory requests by method and path, before the advisory host's answer and after it: each audit runs for real through the nightly job, with its host granted and answered by a stand-in under the host's own name, and a request for anything else made in the audit's sandbox on either side of the answer fails it.
- c69f4dd: A deploy status names who posted it, and a subscription lists the producers it lets through (R111, #436). The `deploy-status` schema gains a sixth field, `producer`, which the GitHub extractor derives from the status's creator in the signed body: `app:<slug>` for a GitHub App's bot (type `Bot`, login `<slug>[bot]`), `user:<login>` for a person. A creator of any other type, a bot login of any other form, or a value outside the class is refused as a schema defect. A `deploy-status` subscription must list `producers`, at least one, and a status from any other producer is ignored with nothing extracted; producers compare without regard to case, as GitHub compares logins. The key is refused on every other kind. `app:github-actions`, which every workflow posts as, cannot be listed in any case, and a status from it is ignored whatever a subscription lists, since a change can add a workflow. The `deploy` observation records its producer, and the store refuses a `deploy` record without one. A policy with a `deploy-status` subscription must add `producers` to validate.
- 1471786: R112: a secret across one of the secret scanner's reads is reported. gitleaks
  matches each 10,000-byte read on its own, so the runtime lays a second
  reading: for each boundary of a file's reads, or of the windows it cuts a
  file gitleaks stops reading into, a piece of one read across it, proved and
  scanned as any file is. A match of up to 5,000 bytes is whole in one reading
  or the other, and a finding seen in both is reported once at the file's own
  path and line. A piece gitleaks does not read refuses the scan naming the
  file. New registry entry: `I5.secret-scan-reads-a-secret-across-a-read-boundary`.
- 0023602: R14 review fixes. The line commits the stricter of the reviewer's two seats, so a reviewer resolved to an author's family is recorded as reduced independence whatever family its result reports (codex-1, gemini-1); `I6.every-model-that-built-is-an-author` gains that case. `LocalDockerProvider` no longer holds its own output-cap default: an omitted cap reaches `dockerCli`, whose default a test now runs past (codex-2).
- d039910: Conformance fixes from the external review of R19's conformance half (D-R19-21). Stub drafting seats read their workspace when each call begins. The black-box assertion requires exactly the locked spec in the mounted workspace and refuses egress for the test critic too. The critic must be given the recorded draft's bytes even when the drafter's workspace changes after the record. A new assertion, `I3.drafted-tests-lock-and-run-at-verify`, takes an approved test draft through its lock and verify. Refused approvals must add exactly one decision and leave the grants unchanged. The park must be recorded before its commit. Drafting seats are graded by the model resolved, not the one reported. Rejection notes and base-run output are checked in the role and the workspace too.
- d039910: Fixes from the external review of R19's runtime half (A-R19-11, D-R19-25). A test drafter's retry no longer carries a base run's check ids or exit codes, nor the paths an `exists` or `unbound` problem names: each becomes one `base-refusal` with nothing in it, since a drafted check chooses its exit code from what it read of the repository. The run's records keep the detail for a person. `recordDraftLock` returns the existing ref for a byte-identical record and still refuses another, and a resume writes a committed draft lock's unwritten, unlocked files into the artifact root before checking it, so a stop inside `lockApproved` no longer leaves a run stuck or records a false tamper. A drafted path outside the drafting role's `writableGlobs` is a runtime problem, `outside-grant`. The test-drafter role says what a retry carries. New assertions: `I5.draft-lock-survives-a-stop` and `I4.draft-outside-the-grant-goes-back`; `I3.base-refusal-carries-only-id-declaration-and-exit` becomes `I3.base-refusal-tells-the-drafter-nothing-of-the-repository`.
- bc2ada7: Conformance fixes from the external review of R20 (D-R20-10 to D-R20-13). The role-pinning assertion now requires a resume to call the builder and checks what it received, and it admits a later run to check that run's record. The compiler-inputs assertion parses every compiler module for anything it loads and for `process`, and reads `compileRoles`'s declared parameters. The symlink scenario no longer passes when it cannot make its link. A new paid driver assertion, `I3.workspace-instructions-not-loaded`, plants a `CLAUDE.md`, a rules file, and an agent definition in the workspace, and fails if any of them reaches the session.
  
  The Claude Code driver renders the role at the head of the appended system prompt instead of as the session's agent, so the CLI's own prompt stays and the stable prefix caches again (D-R20-14).
- 1a34231: R29 review fixes: pytest and every Python install step start isolated (`-I`), so no file in the tree stands in for the runner; a conftest may hold fixtures and markers and no hook; a parametrize table the parse cannot count is refused; a rebound or redefined test, a skip by any alias or in any module, and every assertion argument that changes what passes are reported. `TestFrameworkAdapter` gains `skipSources(dir)`, the files whose skip markers tamper analysis reads.
- f2247ff: A review panel (R31, #112). A policy's optional `reviewPanel` names one model family for each seat at `review`, two or three, seat one first; absent or null, `review` seats one reviewer as before. The host names the driver of each later seat as it names every seat, `reviewer2` and `reviewer3`, and admission refuses, before a base is taken, a seat with no driver, a driver whose family is not the seat's, and two seats that are one reviewer. `parseGraph` derives each later seat beside its review task as `<review>.panel-<n>`, from the seat count every `GraphBinding` now carries (`reviewSeatsOf(policy)`), so the worst case prices every seat. Each seat is graded against every author and recorded as one seat is; a seat whose driver resolves, or whose result reports, a family other than its seat's is refused as `panel-seat-family`. At the exit from `review` the runtime writes one panel record per review task from the seats' findings records, which the Vault holds to its sources (`recordReviewPanel`, `readReviewPanel`), and `review` does not exit without it (`panel-missing`). `requiresPanel` is now valid at `review`. No finding changes a task's status.
- a206c51: R37: a failed gate tells the retry, and the run, why. A build task's next iteration after a failed gate carries each failed check's id and cause in its variable suffix (`gateRetrySuffix` in `core`), never the check's output. `LastFailure` is now a union discriminated by `kind` (`attempt-failed` or `gate-failed`), read for any park that names a task; a gate's check that did not start carries its evidence's reason as `untrustedReason`. The event stream publishes `gate-failed`, and `DriveHooks` gains `onGateFailed`.
- 3fde9eb: The model relay's `openai-chat` dialect refuses, unsent, a request for a service tier other than the default, a web search, or audio, because each is billed outside the token usage its meter reads (#88). `driver.subagents` and `I3.workspace-instructions-not-loaded` now read the requests the CLI sent to a recording endpoint, not the model's reply. Whether a role or a planted file reached a session no longer depends on whether a model chose to mention it (#165, #85), and neither assertion calls a model.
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
- fce6b5d: The enforcement record keeps its order, is read whole, and holds no credential a file was named for (R41).
  
  - Status, a retry, and outcomes take the latest decision from the order the Vault recorded, not from the time each carries, so a host clock that steps backward no longer shows an older failure (#164). A decision stored before the Vault kept that order is listed by its time, then its hash.
  - The Vault gains `readEvidence`, `readAdmission`, and `readViolations`, each finding a record whether or not run state references it. Outcomes counts a bundle written and never committed as an attempt with no verdict, reported as `safety.unjudgedAttempts` and left out of every rate, and names the stack of a run that was admitted and stopped before its first state (#59).
  - A resume gives a violation stored before a stop the decision it lacked, and adopts a bundle a stopped verify wrote instead of running the checks again, so one attempt is one bundle (#24).
  - A sandbox with an egress proxy is recorded when it starts (`egress-opened`) and when its verdicts are written (`egress-closed`, with the proxy's count). Outcomes reports a sandbox opened and never closed under `safety.egressNeverClosed` (#24). A sandbox whose provider returns no proxy log is not closed. An approval's wait is paired with its grant by the order recorded.
  - Where a run declares a secret scan, the names of the files a task changed go through it before any record names one. A name its rules match fails the task's gate as a new finding, and every record written holds the name with the secret's fingerprint in its place (#44). `SecurityScanner` gains an optional `secrets`; a secret scanner without it cannot scan names, and its task's attempt is spent rather than recorded.
- 993e979: `olympus-ai readiness` prints a summary in place of the raw report: the ceiling, the probe that holds it, every probe the ceiling reads that is not supported with the reason recorded, what to fix to reach each level above, and what admission does with the ceiling. Terminal control sequences in a probe's detail, which holds output of the scanned repository's own tools, are removed before it is printed. `--json` prints the report as before; a script that read the default output must add it (#142).
  
  The host sends the summary as a `summary` event before `report` on the readiness stream, derived by `summarize` in `@olympus-ai/readiness`. A host that sends none has its report printed in full, and the CLI says so.
  
  A `create` refused for its unapproved cost names, on each task's line, the model its first call runs on (`worstCase.tasks[].startingModel` in the refusal), and says how to lower the ceiling. The line printed when past runs are too few for a typical cost now says what is missing: "no typical cost yet", how many finished tasks it takes, and how many there are (#144).
  
  The CLI words a summary only when it is of the report that follows it: the same commit, ceiling, and holder, every gap a result the report holds as not supported, and every such result listed. Any other, or one that is not JSON, and the report is printed in full with a line on stderr. Text from the scanned repository, a task graph's ids and roles, and a security check's reason are printed without control sequences, control characters, Unicode format characters, or line separators.
- 1f4734f: The nightly sweep audits Python lockfiles, and a scanner with no rule is refused before it scans (R47, #120, #97).
  
  - `uv.lock` and a hashed `requirements.txt` are audited by osv-scanner 2.2.2, pinned by digest, against `api.osv.dev`. `AuditStack` and the nightly record's audited stack gain `uv` and `pip`. The audit's sandbox holds the lockfile alone, so an `osv-scanner.toml` in the repository cannot suppress a finding, and a report that omits a package the lockfile pins is refused.
  - `DependencyAuditor` declares `advisoryHost`. A policy's `advisoryHost` may be `registry.npmjs.org` or `api.osv.dev`, and an audit whose policy names the other auditor's host is refused before a sandbox is provisioned.
  - `SecurityScanner` declares `rulesProblem`. A security check or a nightly scanner whose pinned rules hold no rule is refused: a manifest's check at admission, a policy file's nightly scanner at load, and any nightly scanner before its sandbox is provisioned. A gitleaks configuration with no rules and no `[extend] useDefault = true` used to complete with nothing found over any tree.
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- 0813d82: A new assertion, `I3.workspace-instructions-not-loaded-during-tool-use`, covers instruction files the Claude Code CLI loads while a tool runs (#206). The recording endpoint answers a turn with a `Read` of a file under a nested directory. Every request the session sends, before and after the read, is compared across a workspace with and without a nested `CLAUDE.md`, a `CLAUDE.local.md`, a nested rules file, and a root rule scoped to the file's path. A control without `--setting-sources ''` shows all four arriving with the read's result. The driver's behaviour is unchanged.
- d1db91b: A security scan that could find nothing is refused, at the base, at `verify` and in the nightly sweep (R80, #294, #297).
  
  - A static-analysis scan is refused when the tree holds source of its stack and Semgrep's report lists none of it as scanned: rules for another language, or rules that read a `package.json` and no code. `SecurityScanner` declares `scanned`, and `stackSource` names a tree's source extensions.
  - Semgrep now reads every directory of the copy it scans. With the tree's `.semgrepignore` set aside and none in its place it skipped `test/`, `tests/`, `dist/`, `build/`, `vendor/` and `node_modules/`; the runtime writes an empty one of its own (`SecurityScanner.ownInTree`). A repository scanned before this may see findings from those directories at its next base scan, and a run whose base was scanned before the upgrade may see them as new at `verify`.
  - A secret scan is proved able to find. `SecurityScanner` declares `proof`, a secret its default rules report, which the runtime seeds into the copy it scans; a report without it is refused, and every finding at its file is removed before a result is built. A tree that already holds `runtime-scan-proof.txt` is refused before the scan.
  - A gitleaks configuration must say `[extend] useDefault = true`. One of its own `[[rules]]` alone, admitted until now, is refused at admission, at a policy file's load, and before the sweep scans.
  - Semgrep runs with `--max-target-bytes 0`, so a source file over 1 MB is scanned. A scanner's in-tree files and the seeded file's name are matched whatever their case. `ScanOptions` gains `stack`, the tree whose manifests name the stack: the run's base for the line.
- 55a9464: A security scan that read part of the tree is refused, at the base, at `verify` and in the nightly sweep (R83, #321).
  
  - A static-analysis scan is refused when any source file the tree holds is missing from Semgrep's report of what it scanned, naming a file that was not read. Until now one scanned source file was enough. Rules for `typescript` on a repository that also holds `.js` files, rules for one language where the tree declares two, and a rule whose `paths` exclude a file are refused.
  - The pinned Semgrep reads `.mts`, `.cts` and an extension in another case under no language rule, so a repository that holds one needs a rule that reads it. The rules `init` writes for Node.js gain a `regex` rule for `eval` in `.mts` and `.cts` files. A manifest written by an earlier `init` does not have it.
  - Source is named by manifests at any depth, in the base and in the tree being scanned: `stackSource` takes the trees and the directories the install made, and knows a manifest by its file's name. A `package.json` that does not parse now names Node.js source, and an extension is matched whatever its case.
  - A secret scan's proof is seeded at the root and once for every source extension under `runtime-scan-proof/`, and each must be reported: `SecurityScanner.proof` holds `files` in place of `file`. A gitleaks path allowlist that spares the root, or that names a source extension, is refused whatever the repository's stack. A tree whose root holds `runtime-scan-proof` is refused before the scan.
  - `NODE_SOURCE`, `PYTHON_SOURCE`, `SCAN_PROOF_DIR` and `SCAN_PROOF_FILES` are exported from `@olympus-ai/adapters`.
  - A link with a source extension counts as source. The pinned Semgrep follows no link, so a tree that holds one is refused, naming the link.
- 628b793: A security scan's coverage is held to what the tree holds, rule by rule and path by path, at the base, at `verify` and in the nightly sweep (R85, #345, #350, #351, #352).
  
  - A static-analysis scan runs the rules that parse a language and the rules that read any file as text (`regex`, `generic`, `none`) as two scans, and joins their findings. Every source file must be in the first one's account of what it scanned. A file only a text rule read is refused when a language rule could have read it, which the runtime asks of the scanner with a rule set of its own. A file no language rule can read, such as `.mts`, is held to any rule that read it. `SecurityScanner` gains `coverage`, and `semgrepParts` is exported.
  - Source is named by the file and no longer by a manifest: every file with one of the nine source extensions, in any case, and every other file whose first line is `#!` naming an interpreter the runtime knows, directly or through `env` with any of its options, whatever extension the file has. `stackSource` and `ScanOptions.stack` are removed; `SOURCE_EXTENSIONS` and `namesSourceInterpreter` are exported. A Node.js repository with a helper `.py` script is refused until its rules read Python.
  - `stackManifest` takes no argument: `init` writes the same rules on either stack, `no-eval` for `[javascript, typescript]`, a new `no-eval-python` for `[python]`, and the `.mts`/`.cts` rule, and `examples/run/verify.json` does the same. One rule for all three languages reads a `.py` file and matches nothing in it under the pinned Semgrep. A manifest written by an earlier `init` reads one stack's languages.
  - A secret scan is proved at the path of every file. The scanner first runs over a tree of the runtime's own that holds the proof secret at each path of the copy, beside the files R80 and R83 seed. A path that does not report it is refused, naming the scanner and a file of the tree. The copy that is scanned holds no seed. A path allowlist that hides any file the tree holds is now refused.
  - A file the default rules' own path allowlist hides, such as `go.sum`, a lockfile, or anything under `node_modules/`, is moved in the copy to `runtime-scan-set-aside/<number>`, scanned, and its finding reported at the file's own path. A tree whose root holds `runtime-scan-set-aside` is refused before the scan. `SCAN_SET_ASIDE_DIR` is exported.
  - A gitleaks rule under the id of a default rule is refused where rules are admitted, as is `[extend] disabledRules`, each read with its keys in any case, as gitleaks reads them; a configuration with two keys that differ only in case is refused. `SECRET_SCAN_DEFAULT_RULES` holds the 195 ids of the pinned image.
  - A scan is now two or three sandboxes where it was one, each bounded by the check's `timeoutMs`, and `ScanOutcome.egress` joins their logs. `unableToFind` takes the scanner and the findings.
- 1431528: The nightly audit's sandbox asks the advisory host and nothing else (R87, #355). A report counts only where the sandbox's proxy recorded the advisory host reached, and the pnpm audit fetched pnpm from that same host before it asked anything. It now runs the pnpm that pnpm's own image holds, pinned by digest (`PNPM_AUDIT_IMAGE`), so its one connection is the advisory request; an assertion holds that image to the version and the binary the install's hashed package fetches. npm's audit no longer checks for a newer npm, which was a second request to the same host. Every auditor is run in Docker with its advisory host refused, and the connections it attempts are held to those its advisory request makes.
- c83d069: Static analysis reads each source file under a name its language rule parses (R93, #374). For the language rules' scan, a `.mts` or `.cts` file, an extension in upper or mixed case, and a script named by its first line are given, in the runtime's copy, their name with the extension Semgrep parses appended, and what the rules find is reported at the file's own path. A source file no language rule read is refused, whatever a text rule read, and a tree that already holds a name the runtime would give is refused. So is a source file whose first line names an interpreter of another language than its extension, or of two languages; `env`'s `--split-string=` and `-S` joined to other short options are now read. The scanner declaration's `coverage.every` is replaced by `coverage.parsedAs`, and `init` no longer writes a `regex` rule for `.mts` and `.cts`.
- a776f30: Admission reads a run's artifacts only from inside the workspace (R97, #369). Each file a request names is resolved through the file system and refused when it is a link, or lies under one, that leads out of the workspace, when it is not a regular file, and when it is over 1 MiB; a path relative to a drive's own directory (`C:name`) is refused as absolute. The security pre-check reads its manifest through the same function, which no longer waits on a named pipe. A link that stays inside the workspace is still read.
- 9c63882: A sent-back draft's retry is told the validator's message, not only its code. A runtime problem in `DraftSendBack` and in the `runtime-problems` retry part gains an optional `message`, written where a validator read the draft alone (a drafted manifest's shape, a drafted spec's parts, a drafted observation plan) and rendered as `- path: code — message`, cut to 300 characters (`RETRY_MESSAGE_LIMIT`). Problems judged against the base keep their code only, and still reach a test drafter as one contentless `base-refusal`. Records written before this carry no message and read as before (A-R36b-01, #174). New assertion: `I3.retry-is-told-its-own-shape-mistakes`.
