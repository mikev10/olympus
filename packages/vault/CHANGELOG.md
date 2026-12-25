# @olympus-ai/vault

## 5.1.0

### Patch Changes

- @olympus-ai/core@5.1.0
  - @olympus-ai/integrity@5.1.0
  - @olympus-ai/sandbox@5.1.0

## 5.0.1

### Patch Changes

- @olympus-ai/core@5.0.1
  - @olympus-ai/integrity@5.0.1
  - @olympus-ai/sandbox@5.0.1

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
- 22079d2: A-P6-02: `EvidenceBundle` gains `unstarted: readonly UnstartedCheck[]`, one
  `{ checkId, reason }` per check that produced no result. `CheckResult.exitCode`
  stays a real process's exit code and is never invented. Pays
  `I2.unstarted-check-is-in-the-evidence`.
- 22079d2: A-P6-03: `EvidenceBundle` gains `baseTreeSha256`, `diff: readonly DiffEntry[]`,
  and `diffSha256`, so a bundle names the exact tree its checks ran over: the
  admitted base and the cumulative diff. `AdmissionRecord` gains
  `baseTreeSha256` and `unavailableControls`, the controls the run's adapter set
  lacks, which a resume reads rather than having restated.
- 3528016: A-P9-01: `RunState` gains `cancelled: RunCancellation | null` and `StationRefusal` a `cancelled` arm. The station machine refuses every step of a cancelled run, and `LocalVault` refuses a stored state without the field.
- 3528016: A-P9-02: `RunState` gains `halted: RunHalt | null` and `StationRefusal` a `halted` arm. The API server commits a halt when a drive ends in an error, the station machine refuses every step of a halted run, and `LocalVault` refuses a stored state without the field.
- 0023602: R14: a model tier per station and escalation (A-R14-01, A-R14-02). `CapabilityScope` gains `tierByStation` and `escalation`, both required; `core` resolves a call's tier with `tierFor`. Under a granted escalation the line raises a task's tier one step per `afterFailedGates` failed gates, up to the ceiling, and records each step as a `tier-escalated` decision. The reviewer is seated against every model that built the reviewed tasks. The line prices each call's relay for the model it resolved and no other, and the Claude Code driver maps tiers to exact model ids and pins every model setting the CLI reads to the call's model. `dockerCli` bounds the output it holds, 64 MiB by default, and `LocalDockerProvider` ends a sandbox whose command prints past it, refusing at the new `output` layer. Pays `I2.relay-bound-to-tier-model` and `I9.sandbox-output-is-bounded`.
- 2dc1f11: A-R2-01: `IntegrationMerged` gains `mergedAt`, GitHub's merge time, read back
  from the pull request after the merge or from the one a resume finds already
  merged; the local Vault refuses a merge record without one. A-R2-02: `Vault`
  gains `listRuns()`, every run the store holds any record for, a run refused at
  admission included. The conformance registry adds `I2.vault-lists-every-run`,
  and the integrate assertion checks the recorded merge time.
- 4cf6c6c: A finding's outcome is named for what the runtime proves (A-R28-02). `FindingOutcome`'s `resolved` is now `addressed`, and R2's per-seat and per-family `resolved` rate is now `addressed`: a runtime-observed change reached the cited place, never proof that the cited problem is fixed. A record still saying `resolved` is refused. The assertions that said `resolved` say `addressed`.
- b0a143a: Admission above L0 refuses when no readiness scan ran (A-R40-02). `AdmissionRefusal` gains `readiness-unscanned`; a run above L0 whose request carries no scan port, or whose record holds no scan, is refused at admission and on resume rather than admitted on the policy terms alone. The adapter-controls check now runs before the readiness check, so an L3 run lacking a control still names it. The benchmark passes its runs a declared L2 scan port.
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
- 2eef652: Initial type contracts for the v2 runtime: runs and tasks, the driver contract,
  policy, stations, the Vault, integrity checks, the sandbox mount table, the
  trigger envelope, and stack adapters. Types only; no implementation.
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
- 0cc8f46: R10, the trust ratchet. Within a run, capability only narrows. Policy classifies sensitive paths by class (`sensitivePaths`), grants a role the classes it may read (`sensitiveGrants`, none by default), and declares per role a `narrowed` scope of tools, egress, and level ceiling, each refused at validation when wider than the role's own. The trigger policy names, per kind, a trust below which an admitted run is narrowed (`narrowBelow`). A run is narrowed at admission when its author is below that trust or a seated role holds a sensitive grant; one seating a role with no narrowed scope, or asking a level above a narrowed ceiling, is refused. Later input sources call `narrowRun`, which records `capability-narrowed`, commits `RunState.narrowed`, and only then releases the input into a request whose sandbox was built from the narrowed scope. The narrowing is never cleared, and every later exit reads its approval at the narrowed level. A sensitive path is left out of every tree a model is handed unless its role is granted the class in a run narrowed at admission; verification still sees the full tree, and a write to a sensitive path is refused. A policy with none of the new keys admits exactly as before.
- c69f4dd: A deploy status names who posted it, and a subscription lists the producers it lets through (R111, #436). The `deploy-status` schema gains a sixth field, `producer`, which the GitHub extractor derives from the status's creator in the signed body: `app:<slug>` for a GitHub App's bot (type `Bot`, login `<slug>[bot]`), `user:<login>` for a person. A creator of any other type, a bot login of any other form, or a value outside the class is refused as a schema defect. A `deploy-status` subscription must list `producers`, at least one, and a status from any other producer is ignored with nothing extracted; producers compare without regard to case, as GitHub compares logins. The key is refused on every other kind. `app:github-actions`, which every workflow posts as, cannot be listed in any case, and a status from it is ignored whatever a subscription lists, since a change can add a workflow. The `deploy` observation records its producer, and the store refuses a `deploy` record without one. A policy with a `deploy-status` subscription must add `producers` to validate.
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
- 6f1da42: R15: checks run on the base before build. `CheckSpec` splits by kind: an
  acceptance check must declare `onBase: 'fails' | 'passes'`, a behavioral check
  may, and no other kind can. Admission refuses an undeclared acceptance check,
  a declaration on another kind, and a manifest with no required declared check
  declared `'fails'`. At the `test-design` exit the line runs every declared
  check over a fresh read-only copy of the base with no egress, before any
  driver is invoked, records the results once through the new
  `Vault.recordBaseRun` (read back with `readBaseRun`, `VaultRefKind`
  `'base-run'`), and refuses the exit with the new `StationRefusal` reason
  `'base-mismatch'` when a check does not do what it declared, does not start,
  or runs over suites that cannot be counted. A resume judges the stored record
  and runs nothing again. `EvidenceBundle` gains a required `baseRun` reference.
- 6f1da42: R15 review fixes. A `unit` or `acceptance` check pins no command: the
  runtime starts the base's installed test framework through the new
  `TestFrameworkAdapter.runner`, `invocation`, and `selectSuites`, over exactly
  the locked tests an acceptance check names (`AcceptanceCheckSpec.tests`) or
  every configured suite for a `UnitCheckSpec`, and records as the suite count
  what that runner was made to load. Admission refuses a suite check that pins
  a command, an unknown kind, and named tests the base's framework would not run
  exactly (`not-applicable`, `not-a-kind`, `not-runnable`, `unbound`). What a
  task writes under `node_modules` is not carried into the tree the checks run
  over; `EvidenceBundle.notCarried` records it by package and it escalates
  `integrate`. `LocalVault` refuses a base record whose result lacks a suite
  count or carries a non-integer exit code.
- 49ae3fe: R16, bug-fix intake. `TemplateId` gains `'bug-fix'`, valid on `issue` alone, which records a candidate as `intake-candidate` does; `TriggerPolicy.runTemplates` lists the templates a person's own run may name, none when absent. `RunRequest.template` names a run's template, a run from a candidate takes the candidate's, and the admission record holds it. `Intent` is a union: free text, or a bug fix's `steps`, `actual`, and `expected`, each required and named when missing; a bug-fix run drafts both its spec and its tests and is refused with either supplied. `SpecPart` gains `defect`, which the runtime writes from the intent record and the draft must hold byte for byte, and `reproduction`, which the drafter writes. A check may declare `reproduces: true` beside `onBase: 'fails'`; a bug fix's drafted tests need a required one, and no supplied check and no other run may declare one. The Vault gains `dismissCandidate`, `IntakeEntry.dismissed`, and the closed `DismissalCause`, spending the same mark an admission does; `POST /intake/:id/dismiss` takes a cause and no text, and a dismissed candidate admits no run. The run report names the template and the candidate's issue.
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
- 2dc1f11: R2 review fixes. The vault types gain `NoRunState` and the package exports
  `isNoRunState`; both vaults reject `readRunState` with it where a run has no
  state. `outcomes()` refuses where a run's state cannot be read rather than
  reading it as absent, reads a merged run's integrate grant as spent, takes the
  review refusal rate over finished runs, and prices the estimate only from tasks
  that have ended. `GET /outcomes` takes `from` and `to` only as ISO times with a
  zone.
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
- 6118b1e: R24, the target repository's instructions as granted context. At admission the runtime reads a fixed list from the base it snapshotted (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/*.md`, and each skill's `SKILL.md` under `.claude/skills/` and `.agents/skills/`) under R20's rules: a link or a non-regular entry, a file over 32 KiB, a set over 32 KiB, or bytes that are not UTF-8 refuse admission as `instructions-refused`, naming the file. `AdmissionRecord.repoInstructions` pins each file's path, SHA-256, text, and whether its front matter was dropped; front matter is never read. `ContextGrant` gains `'repo-instructions'`, allowed at `spec`, `plan`, `build`, and `review` and never at `test-design`, and `CapabilityScope.repoInstructions` grants it per role, `false` when absent. A granted seat at L0 to L2 receives the set first in its stable prefix, without any file a withheld sensitive class matches; above L2 the set narrows the run through `narrowRun` and arrives in the variable suffix. `runTask` takes a list of released inputs.
- 999f431: Finding outcomes, derived by the runtime (R28). The reviewer and the security seat now end with located findings (`category`, `path`, `line`), read strictly and recorded beside the seat's result; an unlocated finding is refused with its cause, an unreadable result is recorded as unreadable, and neither ever changes the task's status. A critic's finding names one of the draft's files. Both coverage adapters report each changed file's executed and unexecuted changed lines, and the evidence records them beside `coverageDelta`. A finding's outcome is a write-once runtime record: `resolved` by a covered merged change or by a changed and locked draft, or `dismissed` by a person with a cause and no text (`GET /findings`, `POST /findings/:id/dismiss`, `olympus findings`, `olympus dismiss-finding`); a finding with no record is open. R2 reports resolved, dismissed, and open per seat kind and per reviewer family, and says a code finding's resolved rate is unmeasured until a run records line coverage, which needs M3's coverage channel.
- 1a34231: R29: a Python adapter set. pytest 8.4+ and 9, selected when `pyproject.toml` or a requirements file declares it and its version pinned by the lockfile, enumerates suites by pytest's own collection rules read statically and reads assertions, skip markers, and cases from a parse on the host; a config, conftest hook, or plugin that changes collection is refused, naming it. coverage.py's JSON report gives changed-line coverage. Python's config files are protected. `AdapterSet` names its dependency trees and its check image (A-R29-01); `DependencyInstaller.invocation` and `InstallRecord.invocation` become `steps` (A-R29-02), and uv (`uv.lock`) and pip (hashed `requirements.txt`) installs make a copied virtualenv and build nothing. Checks of a Python repository run in the image its install ran in, a task's writes to `.venv`, `site-packages`, or `__pycache__` are never carried, and readiness can clear a Python repository past L0.
- 958afa7: A deploy's result is an observation (R30). `deploy-status` is a new trigger kind read from GitHub's `deployment_status` event: five typed fields, a closed set of final states, and an environment a subscription must list. It takes `observe-signal` and no other template, so it records a `deploy` signal against the change whose commit it names and never a candidate. An observation plan may name an environment, refused at admission where no enabled subscription lists it and judged at the window's close from recorded signals alone. The outcomes count failed deploy signals apart, in no rate.
- f2247ff: A review panel (R31, #112). A policy's optional `reviewPanel` names one model family for each seat at `review`, two or three, seat one first; absent or null, `review` seats one reviewer as before. The host names the driver of each later seat as it names every seat, `reviewer2` and `reviewer3`, and admission refuses, before a base is taken, a seat with no driver, a driver whose family is not the seat's, and two seats that are one reviewer. `parseGraph` derives each later seat beside its review task as `<review>.panel-<n>`, from the seat count every `GraphBinding` now carries (`reviewSeatsOf(policy)`), so the worst case prices every seat. Each seat is graded against every author and recorded as one seat is; a seat whose driver resolves, or whose result reports, a family other than its seat's is refused as `panel-seat-family`. At the exit from `review` the runtime writes one panel record per review task from the seats' findings records, which the Vault holds to its sources (`recordReviewPanel`, `readReviewPanel`), and `review` does not exit without it (`panel-missing`). `requiresPanel` is now valid at `review`. No finding changes a task's status.
- 96924ab: A person deciding a gate can look at the change running, where the policy grants it (R32, #114). A new optional policy key, `preview`, names the command that serves the change, its one port, how long it has to listen, and how long a view can stay open; absent or null, no view opens. `POST /runs/:id/preview` starts a sandbox over the accepted tree, mounted read-only and with no network, after checking the tree against its evidence; `GET` and `HEAD` under `/runs/:id/preview/` read from it; `DELETE` closes it. It also closes when the gate is decided, the run is cancelled, its time is up, its sandbox stops, or the service stops. No header, body, or token of the caller's reaches the sandbox, and every answer carries only the content type and encoding the server sent, under a `Content-Security-Policy` that runs no script and fetches from the view's own path alone, `nosniff`, and `no-store`. `SandboxProvider` gains an optional `openView`, which the local provider has, and the local provider's `destroy` can be called again after one that did not remove everything. The enforcement record gains `preview-opened`, `preview-closed`, and `preview-refused`; no report, rate, or trace reads them.
- eab6a44: R34: dependencies installed by the runtime from the lockfile. Policy gains `installRegistries` (A-R34-01); adapters declare `DependencyInstaller` for npm and pnpm (A-R34-02); evidence and the base record carry an `InstallRecord`. Before the base run and before any check of a task, the runtime installs the tree's lockfile in a sandbox of its own, with egress to the granted registries alone and no lifecycle scripts, and the checks run over that install with no egress. A lockfile without hashes, several, an unsupported one, a manifest with none, or no registry granted is refused, naming the cause.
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
- 01aedb5: R40: admission enforces the readiness ceiling. A-R40-01 adds the
  `readiness-refused` admission refusal and the `readiness` term on
  `AdmissionRecord` (scanned, or not scanned and why). `RunRequest.readiness`
  takes a scan port; a run asked above its base commit's ceiling is refused
  before its cost is asked for, naming the probe that holds it. The host's
  scanner gains `ceilingAt`, cached by checkout, commit, and protected paths,
  and rescanned when branch protection no longer reads as recorded. R1's
  negative fixtures now require `absent` with the intended failure named, so an
  `indeterminate` probe no longer passes one (#38).
- fce6b5d: The enforcement record keeps its order, is read whole, and holds no credential a file was named for (R41).
  
  - Status, a retry, and outcomes take the latest decision from the order the Vault recorded, not from the time each carries, so a host clock that steps backward no longer shows an older failure (#164). A decision stored before the Vault kept that order is listed by its time, then its hash.
  - The Vault gains `readEvidence`, `readAdmission`, and `readViolations`, each finding a record whether or not run state references it. Outcomes counts a bundle written and never committed as an attempt with no verdict, reported as `safety.unjudgedAttempts` and left out of every rate, and names the stack of a run that was admitted and stopped before its first state (#59).
  - A resume gives a violation stored before a stop the decision it lacked, and adopts a bundle a stopped verify wrote instead of running the checks again, so one attempt is one bundle (#24).
  - A sandbox with an egress proxy is recorded when it starts (`egress-opened`) and when its verdicts are written (`egress-closed`, with the proxy's count). Outcomes reports a sandbox opened and never closed under `safety.egressNeverClosed` (#24). A sandbox whose provider returns no proxy log is not closed. An approval's wait is paired with its grant by the order recorded.
  - Where a run declares a secret scan, the names of the files a task changed go through it before any record names one. A name its rules match fails the task's gate as a new finding, and every record written holds the name with the secret's fingerprint in its place (#44). `SecurityScanner` gains an optional `secrets`; a secret scanner without it cannot scan names, and its task's attempt is spent rather than recorded.
- 82fff79: npm and pnpm workspaces install from their root lockfile (R45, #138). A link is admitted only to a workspace member the lockfile declares, never under a name a package installed from the registry depends on, and never where the base's lockfile holds no such link, so a change cannot add a workspace package. Every manifest an install reads is a copy with its `scripts` removed, since npm runs a linked package's `prepare` despite `--ignore-scripts`; pnpm installs with `--config.hoist-workspace-packages=false`; a test runner that resolves out of the install is refused. `LockedPackage` gains `link`, `DependencyInstaller` gains `stripped`, and `InstallRecord` gains `links`. After the install, each package's own manifest is read and one that depends on a linked name is refused, since the lockfile's dependency fields are the change's to write; a declared link the install did not write is refused; a pnpm importer outside the tree is refused.
- 1f4734f: The nightly sweep audits Python lockfiles, and a scanner with no rule is refused before it scans (R47, #120, #97).
  
  - `uv.lock` and a hashed `requirements.txt` are audited by osv-scanner 2.2.2, pinned by digest, against `api.osv.dev`. `AuditStack` and the nightly record's audited stack gain `uv` and `pip`. The audit's sandbox holds the lockfile alone, so an `osv-scanner.toml` in the repository cannot suppress a finding, and a report that omits a package the lockfile pins is refused.
  - `DependencyAuditor` declares `advisoryHost`. A policy's `advisoryHost` may be `registry.npmjs.org` or `api.osv.dev`, and an audit whose policy names the other auditor's host is refused before a sandbox is provisioned.
  - `SecurityScanner` declares `rulesProblem`. A security check or a nightly scanner whose pinned rules hold no rule is refused: a manifest's check at admission, a policy file's nightly scanner at load, and any nightly scanner before its sandbox is provisioned. A gitleaks configuration with no rules and no `[extend] useDefault = true` used to complete with nothing found over any tree.
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- e3e851c: A refused run says so, and a spent budget parks at once (R58, #181, #193, A-R58-01). `ParkCause` gains `budget-spent`, with a `parked` refusal that names the bound reached (`tokens` or `cost`) and its limit, and `TaskAttempts` gains `budgetSpent`, written with the park. A driver call that fails after its relay's meter reports the budget spent and a request refused parks the task without a retry. A call that still returns a result is judged on it, and the task's next attempt is refused as the same park (A-R58-02, #248). The `station-refused` decision gains an optional `stateVersion`, and `RunStanding` gains `refused`: a run whose last drive a station refused, with nothing committed since, reads refused with the station, the refusal, and its time, from the decision record. The report's `GateOutcome` gains `refused`. Three conformance entries and a decision-table row hold these changes.
- 4a5de1f: Drafting at `plan` (R5a, A-R5a-01 to A-R5a-06). A run admitted with `'draft'` for its task graph seats a planner at `plan`, under the role `planner`, with a critic under `plan-critic` and the rubric `plan.md`. The planner reads the locked spec and the repository, never the intent, and writes `.drafts/<run id>/graph.json`: build tasks only, each stating its `objective`. The runtime adds one review task over all of them, and the draft goes through `plan`'s gate under the drafted floor. The approved bytes are locked before any task exists.
  
  - core: `DraftStation` and `AgentStation` gain `plan`, with rows in `STATION_CONTRACTS`, `CRITIC_CONTRACTS`, `DRAFT_ROLES`, `DRAFT_STATIONS` and `SEAT_TASK_IDS`. `Task` gains `objective: string | null`. `PolicyDocument` gains `planning?: { maxBuildTasks, roles }` and the resolved `Policy.planning` is that or `null`; validation refuses zero tasks, an empty or repeated role list, a role with no scope at `build`, and a reviewing role. A rejection at `plan` carries notes, as at `spec`.
  - vault: `AdmissionRecord.artifacts.taskGraph` is `{ source: 'supplied', file }` or `{ source: 'drafted', bound }`. A record written before this holds the bare file and is read as supplied. Draft, critic, lock and rubric records accept `plan`.
  - api: `RequestedArtifacts.taskGraph` takes `'draft'`, refused under a policy with no `planning`. Admission reads the bound instead of a graph: every allowed role must be compiled, scoped at `build`, and admitted for the trigger, and the worst-case cost is the bound's, which is the figure approval is compared with. `DraftingDrivers` gains `planner` and `planCritic`, and the host's endpoint seats gain both. A builder is given its own task's objective and those of the tasks it depends on. The report shows each drafted task's objective. `parseDraftedGraph`, `boundGraph`, `graphDraftPath`, `taskGraphGrant` and `OBJECTIVE_MAX_BYTES` are exported.
  - cli: `create --draft-plan`, in place of `--graph`. `draft <run id> plan` prints the drafted graph.
  - compiler: the roles `planner` and `plan-critic` ship beside the others.
  - conformance: sixteen entries in `registry/planning.ts`, each shown failing with what it guards removed.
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
- cb5fdf1: R63: a run writes nothing into the working copy it was admitted from, and the
  acceptance tests it drafted ship with its change.
  
  - An approved draft is written into the run's base under the workspace store
    and locked there. Before, it was also written into the working copy, where
    the files stayed after the run and the project's own test command picked
    them up (#201).
  - The host's Vault resolves a run's locked paths in that run's base.
    `LocalVault` and `StubVault` take the artifact root as a path or as a
    function of the run id; `artifactRoots(workspaces)` is the function a host
    passes. An admitted artifact edited in the working copy after admission is
    no longer read and is no tamper; the same change in the base is one.
  - `runStanding`, `runReport`, and `loadLine` take the workspace store after
    the Vault, and `approveStation`, `rejectDraft`, and `cancelRun` take it as
    `workspaces` in their request, since each re-reads admitted artifacts from
    the base.
  - `integrate` pushes the drafted, locked acceptance tests as a commit of
    their own on the base commit, with the accepted diff as the commit over it,
    and the pull request's description names that commit and each file's locked
    hash (#198). A test whose bytes in the verified tree are not the locked
    ones, or that the accepted diff changes, stops the push before anything is
    written. `OpenRequest` gains `lockedTests`.
- d46c282: `readDecisions` lists a run's decisions in the order they were recorded. Of two decisions carrying the same `decidedAt`, the later in the list was written last, so a reader taking the latest no longer depends on content hashes. The local Vault keeps the order beside the records; a record stored before this is listed first.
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
- d039910: Fixes from the external review of R19's runtime half (A-R19-11, D-R19-25). A test drafter's retry no longer carries a base run's check ids or exit codes, nor the paths an `exists` or `unbound` problem names: each becomes one `base-refusal` with nothing in it, since a drafted check chooses its exit code from what it read of the repository. The run's records keep the detail for a person. `recordDraftLock` returns the existing ref for a byte-identical record and still refuses another, and a resume writes a committed draft lock's unwritten, unlocked files into the artifact root before checking it, so a stop inside `lockApproved` no longer leaves a run stuck or records a false tamper. A drafted path outside the drafting role's `writableGlobs` is a runtime problem, `outside-grant`. The test-drafter role says what a retry carries. New assertions: `I5.draft-lock-survives-a-stop` and `I4.draft-outside-the-grant-goes-back`; `I3.base-refusal-carries-only-id-declaration-and-exit` becomes `I3.base-refusal-tells-the-drafter-nothing-of-the-repository`.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [22079d2]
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
- Updated dependencies [90779a3]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [cc8ce88]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [0023602]
- Updated dependencies [6f1da42]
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
- Updated dependencies [fce6b5d]
- Updated dependencies [7fa207d]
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
  - @olympus-ai/integrity@5.0.0
  - @olympus-ai/sandbox@5.0.0

## 5.0.0-rc.1

### Minor Changes

- 96924ab: A person deciding a gate can look at the change running, where the policy grants it (R32, #114). A new optional policy key, `preview`, names the command that serves the change, its one port, how long it has to listen, and how long a view can stay open; absent or null, no view opens. `POST /runs/:id/preview` starts a sandbox over the accepted tree, mounted read-only and with no network, after checking the tree against its evidence; `GET` and `HEAD` under `/runs/:id/preview/` read from it; `DELETE` closes it. It also closes when the gate is decided, the run is cancelled, its time is up, its sandbox stops, or the service stops. No header, body, or token of the caller's reaches the sandbox, and every answer carries only the content type and encoding the server sent, under a `Content-Security-Policy` that runs no script and fetches from the view's own path alone, `nosniff`, and `no-store`. `SandboxProvider` gains an optional `openView`, which the local provider has, and the local provider's `destroy` can be called again after one that did not remove everything. The enforcement record gains `preview-opened`, `preview-closed`, and `preview-refused`; no report, rate, or trace reads them.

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
- Updated dependencies [cc8ce88]
- Updated dependencies [96924ab]
  - @olympus-ai/integrity@5.0.0-rc.1
  - @olympus-ai/core@5.0.0-rc.1
  - @olympus-ai/sandbox@5.0.0-rc.1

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
- 22079d2: A-P6-02: `EvidenceBundle` gains `unstarted: readonly UnstartedCheck[]`, one
  `{ checkId, reason }` per check that produced no result. `CheckResult.exitCode`
  stays a real process's exit code and is never invented. Pays
  `I2.unstarted-check-is-in-the-evidence`.
- 22079d2: A-P6-03: `EvidenceBundle` gains `baseTreeSha256`, `diff: readonly DiffEntry[]`,
  and `diffSha256`, so a bundle names the exact tree its checks ran over: the
  admitted base and the cumulative diff. `AdmissionRecord` gains
  `baseTreeSha256` and `unavailableControls`, the controls the run's adapter set
  lacks, which a resume reads rather than having restated.
- 3528016: A-P9-01: `RunState` gains `cancelled: RunCancellation | null` and `StationRefusal` a `cancelled` arm. The station machine refuses every step of a cancelled run, and `LocalVault` refuses a stored state without the field.
- 3528016: A-P9-02: `RunState` gains `halted: RunHalt | null` and `StationRefusal` a `halted` arm. The API server commits a halt when a drive ends in an error, the station machine refuses every step of a halted run, and `LocalVault` refuses a stored state without the field.
- 0023602: R14: a model tier per station and escalation (A-R14-01, A-R14-02). `CapabilityScope` gains `tierByStation` and `escalation`, both required; `core` resolves a call's tier with `tierFor`. Under a granted escalation the line raises a task's tier one step per `afterFailedGates` failed gates, up to the ceiling, and records each step as a `tier-escalated` decision. The reviewer is seated against every model that built the reviewed tasks. The line prices each call's relay for the model it resolved and no other, and the Claude Code driver maps tiers to exact model ids and pins every model setting the CLI reads to the call's model. `dockerCli` bounds the output it holds, 64 MiB by default, and `LocalDockerProvider` ends a sandbox whose command prints past it, refusing at the new `output` layer. Pays `I2.relay-bound-to-tier-model` and `I9.sandbox-output-is-bounded`.
- 2dc1f11: A-R2-01: `IntegrationMerged` gains `mergedAt`, GitHub's merge time, read back
  from the pull request after the merge or from the one a resume finds already
  merged; the local Vault refuses a merge record without one. A-R2-02: `Vault`
  gains `listRuns()`, every run the store holds any record for, a run refused at
  admission included. The conformance registry adds `I2.vault-lists-every-run`,
  and the integrate assertion checks the recorded merge time.
- 4cf6c6c: A finding's outcome is named for what the runtime proves (A-R28-02). `FindingOutcome`'s `resolved` is now `addressed`, and R2's per-seat and per-family `resolved` rate is now `addressed`: a runtime-observed change reached the cited place, never proof that the cited problem is fixed. A record still saying `resolved` is refused. The assertions that said `resolved` say `addressed`.
- b0a143a: Admission above L0 refuses when no readiness scan ran (A-R40-02). `AdmissionRefusal` gains `readiness-unscanned`; a run above L0 whose request carries no scan port, or whose record holds no scan, is refused at admission and on resume rather than admitted on the policy terms alone. The adapter-controls check now runs before the readiness check, so an L3 run lacking a control still names it. The benchmark passes its runs a declared L2 scan port.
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
- 2eef652: Initial type contracts for the v2 runtime: runs and tasks, the driver contract,
  policy, stations, the Vault, integrity checks, the sandbox mount table, the
  trigger envelope, and stack adapters. Types only; no implementation.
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
- 0cc8f46: R10, the trust ratchet. Within a run, capability only narrows. Policy classifies sensitive paths by class (`sensitivePaths`), grants a role the classes it may read (`sensitiveGrants`, none by default), and declares per role a `narrowed` scope of tools, egress, and level ceiling, each refused at validation when wider than the role's own. The trigger policy names, per kind, a trust below which an admitted run is narrowed (`narrowBelow`). A run is narrowed at admission when its author is below that trust or a seated role holds a sensitive grant; one seating a role with no narrowed scope, or asking a level above a narrowed ceiling, is refused. Later input sources call `narrowRun`, which records `capability-narrowed`, commits `RunState.narrowed`, and only then releases the input into a request whose sandbox was built from the narrowed scope. The narrowing is never cleared, and every later exit reads its approval at the narrowed level. A sensitive path is left out of every tree a model is handed unless its role is granted the class in a run narrowed at admission; verification still sees the full tree, and a write to a sensitive path is refused. A policy with none of the new keys admits exactly as before.
- c69f4dd: A deploy status names who posted it, and a subscription lists the producers it lets through (R111, #436). The `deploy-status` schema gains a sixth field, `producer`, which the GitHub extractor derives from the status's creator in the signed body: `app:<slug>` for a GitHub App's bot (type `Bot`, login `<slug>[bot]`), `user:<login>` for a person. A creator of any other type, a bot login of any other form, or a value outside the class is refused as a schema defect. A `deploy-status` subscription must list `producers`, at least one, and a status from any other producer is ignored with nothing extracted; producers compare without regard to case, as GitHub compares logins. The key is refused on every other kind. `app:github-actions`, which every workflow posts as, cannot be listed in any case, and a status from it is ignored whatever a subscription lists, since a change can add a workflow. The `deploy` observation records its producer, and the store refuses a `deploy` record without one. A policy with a `deploy-status` subscription must add `producers` to validate.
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
- 6f1da42: R15: checks run on the base before build. `CheckSpec` splits by kind: an
  acceptance check must declare `onBase: 'fails' | 'passes'`, a behavioral check
  may, and no other kind can. Admission refuses an undeclared acceptance check,
  a declaration on another kind, and a manifest with no required declared check
  declared `'fails'`. At the `test-design` exit the line runs every declared
  check over a fresh read-only copy of the base with no egress, before any
  driver is invoked, records the results once through the new
  `Vault.recordBaseRun` (read back with `readBaseRun`, `VaultRefKind`
  `'base-run'`), and refuses the exit with the new `StationRefusal` reason
  `'base-mismatch'` when a check does not do what it declared, does not start,
  or runs over suites that cannot be counted. A resume judges the stored record
  and runs nothing again. `EvidenceBundle` gains a required `baseRun` reference.
- 6f1da42: R15 review fixes. A `unit` or `acceptance` check pins no command: the
  runtime starts the base's installed test framework through the new
  `TestFrameworkAdapter.runner`, `invocation`, and `selectSuites`, over exactly
  the locked tests an acceptance check names (`AcceptanceCheckSpec.tests`) or
  every configured suite for a `UnitCheckSpec`, and records as the suite count
  what that runner was made to load. Admission refuses a suite check that pins
  a command, an unknown kind, and named tests the base's framework would not run
  exactly (`not-applicable`, `not-a-kind`, `not-runnable`, `unbound`). What a
  task writes under `node_modules` is not carried into the tree the checks run
  over; `EvidenceBundle.notCarried` records it by package and it escalates
  `integrate`. `LocalVault` refuses a base record whose result lacks a suite
  count or carries a non-integer exit code.
- 49ae3fe: R16, bug-fix intake. `TemplateId` gains `'bug-fix'`, valid on `issue` alone, which records a candidate as `intake-candidate` does; `TriggerPolicy.runTemplates` lists the templates a person's own run may name, none when absent. `RunRequest.template` names a run's template, a run from a candidate takes the candidate's, and the admission record holds it. `Intent` is a union: free text, or a bug fix's `steps`, `actual`, and `expected`, each required and named when missing; a bug-fix run drafts both its spec and its tests and is refused with either supplied. `SpecPart` gains `defect`, which the runtime writes from the intent record and the draft must hold byte for byte, and `reproduction`, which the drafter writes. A check may declare `reproduces: true` beside `onBase: 'fails'`; a bug fix's drafted tests need a required one, and no supplied check and no other run may declare one. The Vault gains `dismissCandidate`, `IntakeEntry.dismissed`, and the closed `DismissalCause`, spending the same mark an admission does; `POST /intake/:id/dismiss` takes a cause and no text, and a dismissed candidate admits no run. The run report names the template and the candidate's issue.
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
- 2dc1f11: R2 review fixes. The vault types gain `NoRunState` and the package exports
  `isNoRunState`; both vaults reject `readRunState` with it where a run has no
  state. `outcomes()` refuses where a run's state cannot be read rather than
  reading it as absent, reads a merged run's integrate grant as spent, takes the
  review refusal rate over finished runs, and prices the estimate only from tasks
  that have ended. `GET /outcomes` takes `from` and `to` only as ISO times with a
  zone.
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
- 6118b1e: R24, the target repository's instructions as granted context. At admission the runtime reads a fixed list from the base it snapshotted (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/*.md`, and each skill's `SKILL.md` under `.claude/skills/` and `.agents/skills/`) under R20's rules: a link or a non-regular entry, a file over 32 KiB, a set over 32 KiB, or bytes that are not UTF-8 refuse admission as `instructions-refused`, naming the file. `AdmissionRecord.repoInstructions` pins each file's path, SHA-256, text, and whether its front matter was dropped; front matter is never read. `ContextGrant` gains `'repo-instructions'`, allowed at `spec`, `plan`, `build`, and `review` and never at `test-design`, and `CapabilityScope.repoInstructions` grants it per role, `false` when absent. A granted seat at L0 to L2 receives the set first in its stable prefix, without any file a withheld sensitive class matches; above L2 the set narrows the run through `narrowRun` and arrives in the variable suffix. `runTask` takes a list of released inputs.
- 999f431: Finding outcomes, derived by the runtime (R28). The reviewer and the security seat now end with located findings (`category`, `path`, `line`), read strictly and recorded beside the seat's result; an unlocated finding is refused with its cause, an unreadable result is recorded as unreadable, and neither ever changes the task's status. A critic's finding names one of the draft's files. Both coverage adapters report each changed file's executed and unexecuted changed lines, and the evidence records them beside `coverageDelta`. A finding's outcome is a write-once runtime record: `resolved` by a covered merged change or by a changed and locked draft, or `dismissed` by a person with a cause and no text (`GET /findings`, `POST /findings/:id/dismiss`, `olympus findings`, `olympus dismiss-finding`); a finding with no record is open. R2 reports resolved, dismissed, and open per seat kind and per reviewer family, and says a code finding's resolved rate is unmeasured until a run records line coverage, which needs M3's coverage channel.
- 1a34231: R29: a Python adapter set. pytest 8.4+ and 9, selected when `pyproject.toml` or a requirements file declares it and its version pinned by the lockfile, enumerates suites by pytest's own collection rules read statically and reads assertions, skip markers, and cases from a parse on the host; a config, conftest hook, or plugin that changes collection is refused, naming it. coverage.py's JSON report gives changed-line coverage. Python's config files are protected. `AdapterSet` names its dependency trees and its check image (A-R29-01); `DependencyInstaller.invocation` and `InstallRecord.invocation` become `steps` (A-R29-02), and uv (`uv.lock`) and pip (hashed `requirements.txt`) installs make a copied virtualenv and build nothing. Checks of a Python repository run in the image its install ran in, a task's writes to `.venv`, `site-packages`, or `__pycache__` are never carried, and readiness can clear a Python repository past L0.
- 958afa7: A deploy's result is an observation (R30). `deploy-status` is a new trigger kind read from GitHub's `deployment_status` event: five typed fields, a closed set of final states, and an environment a subscription must list. It takes `observe-signal` and no other template, so it records a `deploy` signal against the change whose commit it names and never a candidate. An observation plan may name an environment, refused at admission where no enabled subscription lists it and judged at the window's close from recorded signals alone. The outcomes count failed deploy signals apart, in no rate.
- f2247ff: A review panel (R31, #112). A policy's optional `reviewPanel` names one model family for each seat at `review`, two or three, seat one first; absent or null, `review` seats one reviewer as before. The host names the driver of each later seat as it names every seat, `reviewer2` and `reviewer3`, and admission refuses, before a base is taken, a seat with no driver, a driver whose family is not the seat's, and two seats that are one reviewer. `parseGraph` derives each later seat beside its review task as `<review>.panel-<n>`, from the seat count every `GraphBinding` now carries (`reviewSeatsOf(policy)`), so the worst case prices every seat. Each seat is graded against every author and recorded as one seat is; a seat whose driver resolves, or whose result reports, a family other than its seat's is refused as `panel-seat-family`. At the exit from `review` the runtime writes one panel record per review task from the seats' findings records, which the Vault holds to its sources (`recordReviewPanel`, `readReviewPanel`), and `review` does not exit without it (`panel-missing`). `requiresPanel` is now valid at `review`. No finding changes a task's status.
- eab6a44: R34: dependencies installed by the runtime from the lockfile. Policy gains `installRegistries` (A-R34-01); adapters declare `DependencyInstaller` for npm and pnpm (A-R34-02); evidence and the base record carry an `InstallRecord`. Before the base run and before any check of a task, the runtime installs the tree's lockfile in a sandbox of its own, with egress to the granted registries alone and no lifecycle scripts, and the checks run over that install with no egress. A lockfile without hashes, several, an unsupported one, a manifest with none, or no registry granted is refused, naming the cause.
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
- 01aedb5: R40: admission enforces the readiness ceiling. A-R40-01 adds the
  `readiness-refused` admission refusal and the `readiness` term on
  `AdmissionRecord` (scanned, or not scanned and why). `RunRequest.readiness`
  takes a scan port; a run asked above its base commit's ceiling is refused
  before its cost is asked for, naming the probe that holds it. The host's
  scanner gains `ceilingAt`, cached by checkout, commit, and protected paths,
  and rescanned when branch protection no longer reads as recorded. R1's
  negative fixtures now require `absent` with the intended failure named, so an
  `indeterminate` probe no longer passes one (#38).
- fce6b5d: The enforcement record keeps its order, is read whole, and holds no credential a file was named for (R41).
  
  - Status, a retry, and outcomes take the latest decision from the order the Vault recorded, not from the time each carries, so a host clock that steps backward no longer shows an older failure (#164). A decision stored before the Vault kept that order is listed by its time, then its hash.
  - The Vault gains `readEvidence`, `readAdmission`, and `readViolations`, each finding a record whether or not run state references it. Outcomes counts a bundle written and never committed as an attempt with no verdict, reported as `safety.unjudgedAttempts` and left out of every rate, and names the stack of a run that was admitted and stopped before its first state (#59).
  - A resume gives a violation stored before a stop the decision it lacked, and adopts a bundle a stopped verify wrote instead of running the checks again, so one attempt is one bundle (#24).
  - A sandbox with an egress proxy is recorded when it starts (`egress-opened`) and when its verdicts are written (`egress-closed`, with the proxy's count). Outcomes reports a sandbox opened and never closed under `safety.egressNeverClosed` (#24). A sandbox whose provider returns no proxy log is not closed. An approval's wait is paired with its grant by the order recorded.
  - Where a run declares a secret scan, the names of the files a task changed go through it before any record names one. A name its rules match fails the task's gate as a new finding, and every record written holds the name with the secret's fingerprint in its place (#44). `SecurityScanner` gains an optional `secrets`; a secret scanner without it cannot scan names, and its task's attempt is spent rather than recorded.
- 82fff79: npm and pnpm workspaces install from their root lockfile (R45, #138). A link is admitted only to a workspace member the lockfile declares, never under a name a package installed from the registry depends on, and never where the base's lockfile holds no such link, so a change cannot add a workspace package. Every manifest an install reads is a copy with its `scripts` removed, since npm runs a linked package's `prepare` despite `--ignore-scripts`; pnpm installs with `--config.hoist-workspace-packages=false`; a test runner that resolves out of the install is refused. `LockedPackage` gains `link`, `DependencyInstaller` gains `stripped`, and `InstallRecord` gains `links`. After the install, each package's own manifest is read and one that depends on a linked name is refused, since the lockfile's dependency fields are the change's to write; a declared link the install did not write is refused; a pnpm importer outside the tree is refused.
- 1f4734f: The nightly sweep audits Python lockfiles, and a scanner with no rule is refused before it scans (R47, #120, #97).
  
  - `uv.lock` and a hashed `requirements.txt` are audited by osv-scanner 2.2.2, pinned by digest, against `api.osv.dev`. `AuditStack` and the nightly record's audited stack gain `uv` and `pip`. The audit's sandbox holds the lockfile alone, so an `osv-scanner.toml` in the repository cannot suppress a finding, and a report that omits a package the lockfile pins is refused.
  - `DependencyAuditor` declares `advisoryHost`. A policy's `advisoryHost` may be `registry.npmjs.org` or `api.osv.dev`, and an audit whose policy names the other auditor's host is refused before a sandbox is provisioned.
  - `SecurityScanner` declares `rulesProblem`. A security check or a nightly scanner whose pinned rules hold no rule is refused: a manifest's check at admission, a policy file's nightly scanner at load, and any nightly scanner before its sandbox is provisioned. A gitleaks configuration with no rules and no `[extend] useDefault = true` used to complete with nothing found over any tree.
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- e3e851c: A refused run says so, and a spent budget parks at once (R58, #181, #193, A-R58-01). `ParkCause` gains `budget-spent`, with a `parked` refusal that names the bound reached (`tokens` or `cost`) and its limit, and `TaskAttempts` gains `budgetSpent`, written with the park. A driver call that fails after its relay's meter reports the budget spent and a request refused parks the task without a retry. A call that still returns a result is judged on it, and the task's next attempt is refused as the same park (A-R58-02, #248). The `station-refused` decision gains an optional `stateVersion`, and `RunStanding` gains `refused`: a run whose last drive a station refused, with nothing committed since, reads refused with the station, the refusal, and its time, from the decision record. The report's `GateOutcome` gains `refused`. Three conformance entries and a decision-table row hold these changes.
- 4a5de1f: Drafting at `plan` (R5a, A-R5a-01 to A-R5a-06). A run admitted with `'draft'` for its task graph seats a planner at `plan`, under the role `planner`, with a critic under `plan-critic` and the rubric `plan.md`. The planner reads the locked spec and the repository, never the intent, and writes `.drafts/<run id>/graph.json`: build tasks only, each stating its `objective`. The runtime adds one review task over all of them, and the draft goes through `plan`'s gate under the drafted floor. The approved bytes are locked before any task exists.
  
  - core: `DraftStation` and `AgentStation` gain `plan`, with rows in `STATION_CONTRACTS`, `CRITIC_CONTRACTS`, `DRAFT_ROLES`, `DRAFT_STATIONS` and `SEAT_TASK_IDS`. `Task` gains `objective: string | null`. `PolicyDocument` gains `planning?: { maxBuildTasks, roles }` and the resolved `Policy.planning` is that or `null`; validation refuses zero tasks, an empty or repeated role list, a role with no scope at `build`, and a reviewing role. A rejection at `plan` carries notes, as at `spec`.
  - vault: `AdmissionRecord.artifacts.taskGraph` is `{ source: 'supplied', file }` or `{ source: 'drafted', bound }`. A record written before this holds the bare file and is read as supplied. Draft, critic, lock and rubric records accept `plan`.
  - api: `RequestedArtifacts.taskGraph` takes `'draft'`, refused under a policy with no `planning`. Admission reads the bound instead of a graph: every allowed role must be compiled, scoped at `build`, and admitted for the trigger, and the worst-case cost is the bound's, which is the figure approval is compared with. `DraftingDrivers` gains `planner` and `planCritic`, and the host's endpoint seats gain both. A builder is given its own task's objective and those of the tasks it depends on. The report shows each drafted task's objective. `parseDraftedGraph`, `boundGraph`, `graphDraftPath`, `taskGraphGrant` and `OBJECTIVE_MAX_BYTES` are exported.
  - cli: `create --draft-plan`, in place of `--graph`. `draft <run id> plan` prints the drafted graph.
  - compiler: the roles `planner` and `plan-critic` ship beside the others.
  - conformance: sixteen entries in `registry/planning.ts`, each shown failing with what it guards removed.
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
- cb5fdf1: R63: a run writes nothing into the working copy it was admitted from, and the
  acceptance tests it drafted ship with its change.
  
  - An approved draft is written into the run's base under the workspace store
    and locked there. Before, it was also written into the working copy, where
    the files stayed after the run and the project's own test command picked
    them up (#201).
  - The host's Vault resolves a run's locked paths in that run's base.
    `LocalVault` and `StubVault` take the artifact root as a path or as a
    function of the run id; `artifactRoots(workspaces)` is the function a host
    passes. An admitted artifact edited in the working copy after admission is
    no longer read and is no tamper; the same change in the base is one.
  - `runStanding`, `runReport`, and `loadLine` take the workspace store after
    the Vault, and `approveStation`, `rejectDraft`, and `cancelRun` take it as
    `workspaces` in their request, since each re-reads admitted artifacts from
    the base.
  - `integrate` pushes the drafted, locked acceptance tests as a commit of
    their own on the base commit, with the accepted diff as the commit over it,
    and the pull request's description names that commit and each file's locked
    hash (#198). A test whose bytes in the verified tree are not the locked
    ones, or that the accepted diff changes, stops the push before anything is
    written. `OpenRequest` gains `lockedTests`.
- d46c282: `readDecisions` lists a run's decisions in the order they were recorded. Of two decisions carrying the same `decidedAt`, the later in the list was written last, so a reader taking the latest no longer depends on content hashes. The local Vault keeps the order beside the records; a record stored before this is listed first.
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
- d039910: Fixes from the external review of R19's runtime half (A-R19-11, D-R19-25). A test drafter's retry no longer carries a base run's check ids or exit codes, nor the paths an `exists` or `unbound` problem names: each becomes one `base-refusal` with nothing in it, since a drafted check chooses its exit code from what it read of the repository. The run's records keep the detail for a person. `recordDraftLock` returns the existing ref for a byte-identical record and still refuses another, and a resume writes a committed draft lock's unwritten, unlocked files into the artifact root before checking it, so a stop inside `lockApproved` no longer leaves a run stuck or records a false tamper. A drafted path outside the drafting role's `writableGlobs` is a runtime problem, `outside-grant`. The test-drafter role says what a retry carries. New assertions: `I5.draft-lock-survives-a-stop` and `I4.draft-outside-the-grant-goes-back`; `I3.base-refusal-carries-only-id-declaration-and-exit` becomes `I3.base-refusal-tells-the-drafter-nothing-of-the-repository`.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [22079d2]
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
- Updated dependencies [90779a3]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [0023602]
- Updated dependencies [6f1da42]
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
- Updated dependencies [fce6b5d]
- Updated dependencies [7fa207d]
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
  - @olympus-ai/integrity@5.0.0-rc.0
  - @olympus-ai/sandbox@5.0.0-rc.0
