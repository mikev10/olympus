# @olympus-ai/driver-claude-code

## 5.1.0

### Patch Changes

- @olympus-ai/core@5.1.0
  - @olympus-ai/sandbox@5.1.0

## 5.0.1

### Patch Changes

- @olympus-ai/core@5.0.1
  - @olympus-ai/sandbox@5.0.1

## 5.0.0

### Minor Changes

- 0023602: R14: a model tier per station and escalation (A-R14-01, A-R14-02). `CapabilityScope` gains `tierByStation` and `escalation`, both required; `core` resolves a call's tier with `tierFor`. Under a granted escalation the line raises a task's tier one step per `afterFailedGates` failed gates, up to the ceiling, and records each step as a `tier-escalated` decision. The reviewer is seated against every model that built the reviewed tasks. The line prices each call's relay for the model it resolved and no other, and the Claude Code driver maps tiers to exact model ids and pins every model setting the CLI reads to the call's model. `dockerCli` bounds the output it holds, 64 MiB by default, and `LocalDockerProvider` ends a sandbox whose command prints past it, refusing at the new `output` layer. Pays `I2.relay-bound-to-tier-model` and `I9.sandbox-output-is-bounded`.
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
- 074f916: R23: workspace skills and instruction discovery. The Claude Code driver's `I3.workspace-instructions-not-loaded` now also plants a skill under `.claude/skills` and `.agents/skills`. It runs once with no tools and once with `Skill` granted, and requires neither skill in the reply or in the session's own skill list. A control reruns the driver's `Skill` invocation without `--setting-sources ''` and must see the `.claude/skills` plant. `SessionInit` gains `skills`, read from the CLI's `init` line. The OpenAI-compatible driver gains `I3.openai-compatible-workspace-instructions-not-loaded`: a workspace holding every planted file leaves the requests it sends byte-identical. The registry names one workspace-instruction assertion per driver, and `I3.every-driver-has-a-workspace-instruction-assertion` refuses a driver package without one.
- 172c3cd: R36a: the shipped example runs on the real driver.
  
  - A run's base is the tree of `--base-commit`, read from git's object store,
    never a copy of the working folder: nothing untracked or ignored reaches a
    model, and a `core.autocrlf=true` checkout integrates (#148, #154). The
    run's own files join it with the bytes `create` read; one committed with
    other bytes is refused at admission.
  - Admission refuses a tool grant the seat's driver does not declare, and
    every refusal that reads the base, before the worst-case cost (#145, #150).
  - A failed driver or sandbox attempt is recorded as an `attempt-failed`
    decision with its source, layer, and first 400 characters; a retry park
    names it; the stopped standing carries `lastFailure`; the event stream
    sends `attempt-failed`; `createApiServer` takes a `log` sink (#149).
  - The drafter's request names `.drafts/<run id>/` (#151).
  - The Claude Code CLI is pinned at 2.1.310, which calls every tier's model;
    its tool inventory gains `Monitor`
    (#152).
  
  - The benchmark's seats declare the tools its policy grants, by the names a driver declares.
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
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- 0bfec26: A Python build runs its tests in its own sandbox (R69, #241). Each driver image now copies the Python interpreter from the image every Python check runs in, pinned by digest (`PYTHON_INTERPRETER_IMAGE`). So the virtualenv the runtime installs also runs in the builder's container. `build` now hands a Python builder that install, as R57 does for Node. The driver images keep Python's bytecode and pytest's cache outside the working copy. Running the tests therefore records no dependency-tree write and carries no cache into the change. init's builder role names `.venv/bin/python -m pytest`. Two conformance entries hold these changes.

### Patch Changes

- 22079d2: A-P6-04: `SandboxSpec` gains a required `user: { uid, gid }`, the user a
  container's commands run as. `LocalDockerProvider` passes `--user` and, on a
  Linux host, refuses a rw workspace that user cannot write, with the new
  refusal layer `user`, rather than mounting it and letting the task fail
  quietly. A malformed uid or gid is refused the same way. `StubSandboxProvider`
  declares that it ignores the user. The driver's test harness names the image's
  `node` user. Pays `I5.workspace-is-writable-by-the-task`.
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
- bc2ada7: Conformance fixes from the external review of R20 (D-R20-10 to D-R20-13). The role-pinning assertion now requires a resume to call the builder and checks what it received, and it admits a later run to check that run's record. The compiler-inputs assertion parses every compiler module for anything it loads and for `process`, and reads `compileRoles`'s declared parameters. The symlink scenario no longer passes when it cannot make its link. A new paid driver assertion, `I3.workspace-instructions-not-loaded`, plants a `CLAUDE.md`, a rules file, and an agent definition in the workspace, and fails if any of them reaches the session.
  
  The Claude Code driver renders the role at the head of the appended system prompt instead of as the session's agent, so the CLI's own prompt stays and the stable prefix caches again (D-R20-14).
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- 3fde9eb: The model relay's `openai-chat` dialect refuses, unsent, a request for a service tier other than the default, a web search, or audio, because each is billed outside the token usage its meter reads (#88). `driver.subagents` and `I3.workspace-instructions-not-loaded` now read the requests the CLI sent to a recording endpoint, not the model's reply. Whether a role or a planted file reached a session no longer depends on whether a model chose to mention it (#165, #85), and neither assertion calls a model.
- 7f3fe7a: The per-sandbox lock re-checks the handle after every wait, so calls queued behind a running one on the same sandbox run one at a time rather than together once it settles (external review of R4, codex-1; D-R4-09).
- 10d2236: The driver's image pins Claude Code 2.1.330, up from 2.1.310. That picks up
  the permission-boundary fixes in 2.1.321 and 2.1.325 and the CLI's support
  for newer models. Every session the driver starts sets
  `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=0`, so Code Mode stays off: it is a route
  to the tools that no grant names. A `0` in the environment holds against a
  `1` in any settings file.
- 74e6722: R54: the relay prices `claude-fable-5-2`, so a call naming it is metered
  instead of refused. The benchmark's model tier takes its corpus, tier, model
  and per-call limit from the environment, and `compareRuns` compares two
  committed model-tier results by a fixed rule: the candidate replaces the
  baseline only when it is no worse in every arm and its run cost less.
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
- 0813d82: A new assertion, `I3.workspace-instructions-not-loaded-during-tool-use`, covers instruction files the Claude Code CLI loads while a tool runs (#206). The recording endpoint answers a turn with a `Read` of a file under a nested directory. Every request the session sends, before and after the read, is compared across a workspace with and without a nested `CLAUDE.md`, a `CLAUDE.local.md`, a nested rules file, and a root rule scoped to the file's path. A control without `--setting-sources ''` shows all four arriving with the read's result. The driver's behaviour is unchanged.
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [22079d2]
- Updated dependencies [90779a3]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [3528016]
- Updated dependencies [0023602]
- Updated dependencies [4fa60e3]
- Updated dependencies [b92b5a6]
- Updated dependencies [88ce19c]
- Updated dependencies [a00afa5]
- Updated dependencies [7c760a5]
- Updated dependencies [8110a86]
- Updated dependencies [e37aab6]
- Updated dependencies [4bf9487]
- Updated dependencies [4bf9487]
- Updated dependencies [2eef652]
- Updated dependencies [c49adf3]
- Updated dependencies [a45452b]
- Updated dependencies [a45452b]
- Updated dependencies [5536bdc]
- Updated dependencies [5536bdc]
- Updated dependencies [9930590]
- Updated dependencies [7fcb611]
- Updated dependencies [ddc317c]
- Updated dependencies [6dd2688]
- Updated dependencies [43f38de]
- Updated dependencies [ec0af13]
- Updated dependencies [296e28d]
- Updated dependencies [6d32e07]
- Updated dependencies [6d32e07]
- Updated dependencies [22079d2]
- Updated dependencies [329c049]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [0023602]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
- Updated dependencies [d039910]
- Updated dependencies [d039910]
- Updated dependencies [bc2ada7]
- Updated dependencies [89d8200]
- Updated dependencies [178d62a]
- Updated dependencies [6118b1e]
- Updated dependencies [809dac5]
- Updated dependencies [4dee3f1]
- Updated dependencies [999f431]
- Updated dependencies [832e0e7]
- Updated dependencies [958afa7]
- Updated dependencies [f2247ff]
- Updated dependencies [96924ab]
- Updated dependencies [eab6a44]
- Updated dependencies [15fddaf]
- Updated dependencies [a206c51]
- Updated dependencies [3fde9eb]
- Updated dependencies [27b164d]
- Updated dependencies [7f3fe7a]
- Updated dependencies [e03455d]
- Updated dependencies [1f4734f]
- Updated dependencies [03518f9]
- Updated dependencies [ef868ca]
- Updated dependencies [e3e851c]
- Updated dependencies [4a5de1f]
- Updated dependencies [ed19c31]
- Updated dependencies [d160cc7]
- Updated dependencies [473324b]
- Updated dependencies [d46c282]
- Updated dependencies [c45c2a7]
- Updated dependencies [bd03b6f]
- Updated dependencies [eb15d11]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
- Updated dependencies [48d1f19]
- Updated dependencies [60b83a0]
  - @olympus-ai/core@5.0.0
  - @olympus-ai/sandbox@5.0.0

## 5.0.0-rc.1

### Patch Changes

- Updated dependencies [96924ab]
  - @olympus-ai/core@5.0.0-rc.1
  - @olympus-ai/sandbox@5.0.0-rc.1

## 5.0.0-rc.0

### Minor Changes

- 0023602: R14: a model tier per station and escalation (A-R14-01, A-R14-02). `CapabilityScope` gains `tierByStation` and `escalation`, both required; `core` resolves a call's tier with `tierFor`. Under a granted escalation the line raises a task's tier one step per `afterFailedGates` failed gates, up to the ceiling, and records each step as a `tier-escalated` decision. The reviewer is seated against every model that built the reviewed tasks. The line prices each call's relay for the model it resolved and no other, and the Claude Code driver maps tiers to exact model ids and pins every model setting the CLI reads to the call's model. `dockerCli` bounds the output it holds, 64 MiB by default, and `LocalDockerProvider` ends a sandbox whose command prints past it, refusing at the new `output` layer. Pays `I2.relay-bound-to-tier-model` and `I9.sandbox-output-is-bounded`.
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
- 074f916: R23: workspace skills and instruction discovery. The Claude Code driver's `I3.workspace-instructions-not-loaded` now also plants a skill under `.claude/skills` and `.agents/skills`. It runs once with no tools and once with `Skill` granted, and requires neither skill in the reply or in the session's own skill list. A control reruns the driver's `Skill` invocation without `--setting-sources ''` and must see the `.claude/skills` plant. `SessionInit` gains `skills`, read from the CLI's `init` line. The OpenAI-compatible driver gains `I3.openai-compatible-workspace-instructions-not-loaded`: a workspace holding every planted file leaves the requests it sends byte-identical. The registry names one workspace-instruction assertion per driver, and `I3.every-driver-has-a-workspace-instruction-assertion` refuses a driver package without one.
- 172c3cd: R36a: the shipped example runs on the real driver.
  
  - A run's base is the tree of `--base-commit`, read from git's object store,
    never a copy of the working folder: nothing untracked or ignored reaches a
    model, and a `core.autocrlf=true` checkout integrates (#148, #154). The
    run's own files join it with the bytes `create` read; one committed with
    other bytes is refused at admission.
  - Admission refuses a tool grant the seat's driver does not declare, and
    every refusal that reads the base, before the worst-case cost (#145, #150).
  - A failed driver or sandbox attempt is recorded as an `attempt-failed`
    decision with its source, layer, and first 400 characters; a retry park
    names it; the stopped standing carries `lastFailure`; the event stream
    sends `attempt-failed`; `createApiServer` takes a `log` sink (#149).
  - The drafter's request names `.drafts/<run id>/` (#151).
  - The Claude Code CLI is pinned at 2.1.310, which calls every tier's model;
    its tool inventory gains `Monitor`
    (#152).
  
  - The benchmark's seats declare the tools its policy grants, by the names a driver declares.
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
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- 0bfec26: A Python build runs its tests in its own sandbox (R69, #241). Each driver image now copies the Python interpreter from the image every Python check runs in, pinned by digest (`PYTHON_INTERPRETER_IMAGE`). So the virtualenv the runtime installs also runs in the builder's container. `build` now hands a Python builder that install, as R57 does for Node. The driver images keep Python's bytecode and pytest's cache outside the working copy. Running the tests therefore records no dependency-tree write and carries no cache into the change. init's builder role names `.venv/bin/python -m pytest`. Two conformance entries hold these changes.

### Patch Changes

- 22079d2: A-P6-04: `SandboxSpec` gains a required `user: { uid, gid }`, the user a
  container's commands run as. `LocalDockerProvider` passes `--user` and, on a
  Linux host, refuses a rw workspace that user cannot write, with the new
  refusal layer `user`, rather than mounting it and letting the task fail
  quietly. A malformed uid or gid is refused the same way. `StubSandboxProvider`
  declares that it ignores the user. The driver's test harness names the image's
  `node` user. Pays `I5.workspace-is-writable-by-the-task`.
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
- bc2ada7: Conformance fixes from the external review of R20 (D-R20-10 to D-R20-13). The role-pinning assertion now requires a resume to call the builder and checks what it received, and it admits a later run to check that run's record. The compiler-inputs assertion parses every compiler module for anything it loads and for `process`, and reads `compileRoles`'s declared parameters. The symlink scenario no longer passes when it cannot make its link. A new paid driver assertion, `I3.workspace-instructions-not-loaded`, plants a `CLAUDE.md`, a rules file, and an agent definition in the workspace, and fails if any of them reaches the session.
  
  The Claude Code driver renders the role at the head of the appended system prompt instead of as the session's agent, so the CLI's own prompt stays and the stable prefix caches again (D-R20-14).
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- 3fde9eb: The model relay's `openai-chat` dialect refuses, unsent, a request for a service tier other than the default, a web search, or audio, because each is billed outside the token usage its meter reads (#88). `driver.subagents` and `I3.workspace-instructions-not-loaded` now read the requests the CLI sent to a recording endpoint, not the model's reply. Whether a role or a planted file reached a session no longer depends on whether a model chose to mention it (#165, #85), and neither assertion calls a model.
- 7f3fe7a: The per-sandbox lock re-checks the handle after every wait, so calls queued behind a running one on the same sandbox run one at a time rather than together once it settles (external review of R4, codex-1; D-R4-09).
- 10d2236: The driver's image pins Claude Code 2.1.330, up from 2.1.310. That picks up
  the permission-boundary fixes in 2.1.321 and 2.1.325 and the CLI's support
  for newer models. Every session the driver starts sets
  `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=0`, so Code Mode stays off: it is a route
  to the tools that no grant names. A `0` in the environment holds against a
  `1` in any settings file.
- 74e6722: R54: the relay prices `claude-fable-5-2`, so a call naming it is metered
  instead of refused. The benchmark's model tier takes its corpus, tier, model
  and per-call limit from the environment, and `compareRuns` compares two
  committed model-tier results by a fixed rule: the candidate replaces the
  baseline only when it is no worse in every arm and its run cost less.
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
- 0813d82: A new assertion, `I3.workspace-instructions-not-loaded-during-tool-use`, covers instruction files the Claude Code CLI loads while a tool runs (#206). The recording endpoint answers a turn with a `Read` of a file under a nested directory. Every request the session sends, before and after the read, is compared across a workspace with and without a nested `CLAUDE.md`, a `CLAUDE.local.md`, a nested rules file, and a root rule scoped to the file's path. A control without `--setting-sources ''` shows all four arriving with the read's result. The driver's behaviour is unchanged.
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [22079d2]
- Updated dependencies [90779a3]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [3528016]
- Updated dependencies [0023602]
- Updated dependencies [4fa60e3]
- Updated dependencies [b92b5a6]
- Updated dependencies [88ce19c]
- Updated dependencies [a00afa5]
- Updated dependencies [7c760a5]
- Updated dependencies [8110a86]
- Updated dependencies [e37aab6]
- Updated dependencies [4bf9487]
- Updated dependencies [4bf9487]
- Updated dependencies [2eef652]
- Updated dependencies [c49adf3]
- Updated dependencies [a45452b]
- Updated dependencies [a45452b]
- Updated dependencies [5536bdc]
- Updated dependencies [5536bdc]
- Updated dependencies [9930590]
- Updated dependencies [7fcb611]
- Updated dependencies [ddc317c]
- Updated dependencies [6dd2688]
- Updated dependencies [43f38de]
- Updated dependencies [ec0af13]
- Updated dependencies [296e28d]
- Updated dependencies [6d32e07]
- Updated dependencies [6d32e07]
- Updated dependencies [22079d2]
- Updated dependencies [329c049]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [0023602]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
- Updated dependencies [d039910]
- Updated dependencies [d039910]
- Updated dependencies [bc2ada7]
- Updated dependencies [89d8200]
- Updated dependencies [178d62a]
- Updated dependencies [6118b1e]
- Updated dependencies [809dac5]
- Updated dependencies [4dee3f1]
- Updated dependencies [999f431]
- Updated dependencies [832e0e7]
- Updated dependencies [958afa7]
- Updated dependencies [f2247ff]
- Updated dependencies [eab6a44]
- Updated dependencies [15fddaf]
- Updated dependencies [a206c51]
- Updated dependencies [3fde9eb]
- Updated dependencies [27b164d]
- Updated dependencies [7f3fe7a]
- Updated dependencies [e03455d]
- Updated dependencies [1f4734f]
- Updated dependencies [03518f9]
- Updated dependencies [ef868ca]
- Updated dependencies [e3e851c]
- Updated dependencies [4a5de1f]
- Updated dependencies [ed19c31]
- Updated dependencies [d160cc7]
- Updated dependencies [473324b]
- Updated dependencies [d46c282]
- Updated dependencies [c45c2a7]
- Updated dependencies [bd03b6f]
- Updated dependencies [eb15d11]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
- Updated dependencies [48d1f19]
- Updated dependencies [60b83a0]
  - @olympus-ai/core@5.0.0-rc.0
  - @olympus-ai/sandbox@5.0.0-rc.0
