# olympus-ai

## 5.1.0

No changes in this release.

## 5.0.1

No changes in this release.

## 5.0.0

### Major Changes

- 3528016: P9: the v2 command line, a client of the runtime's HTTP API only: `create` (which shows the worst-case cost and needs it approved), `status`, `approve`, `cancel`, and `events`, against the URL given by `--url` or `FACTORY_API_URL`.

### Minor Changes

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
- 999f431: Finding outcomes, derived by the runtime (R28). The reviewer and the security seat now end with located findings (`category`, `path`, `line`), read strictly and recorded beside the seat's result; an unlocated finding is refused with its cause, an unreadable result is recorded as unreadable, and neither ever changes the task's status. A critic's finding names one of the draft's files. Both coverage adapters report each changed file's executed and unexecuted changed lines, and the evidence records them beside `coverageDelta`. A finding's outcome is a write-once runtime record: `resolved` by a covered merged change or by a changed and locked draft, or `dismissed` by a person with a cause and no text (`GET /findings`, `POST /findings/:id/dismiss`, `olympus findings`, `olympus dismiss-finding`); a finding with no record is open. R2 reports resolved, dismissed, and open per seat kind and per reviewer family, and says a code finding's resolved rate is unmeasured until a run records line coverage, which needs M3's coverage channel.
- 15fddaf: R35: v2's command line. The pending major from P9 makes its first v2 release
  5.0.0 (#54); 4.5.16 was v1's last. Adds per-command
  `--help` from the parser's own table and the `readiness` command, and ships as
  JavaScript under `dist/`.
- eb93b71: R36b: `factory-host init` writes the setup a first run needs, so no file is written by hand: the policy, roles, rubrics, and the host's environment file in `~/.factory/`, and a verification manifest and task graph for the detected stack in the repository's `.factory/`. It refuses an unsupported or ambiguous stack and any file that exists. `factory-host --env-file <path>` reads that file through the declared table, refuses a missing container uid and gid on a host with no uids before it listens, and prints one line once it listens. The CLI takes `--env-file` for the host's address and token, and stays a client with no runtime dependency. The paid first-run case starts from `init`'s output.
- 993e979: `olympus-ai readiness` prints a summary in place of the raw report: the ceiling, the probe that holds it, every probe the ceiling reads that is not supported with the reason recorded, what to fix to reach each level above, and what admission does with the ceiling. Terminal control sequences in a probe's detail, which holds output of the scanned repository's own tools, are removed before it is printed. `--json` prints the report as before; a script that read the default output must add it (#142).
  
  The host sends the summary as a `summary` event before `report` on the readiness stream, derived by `summarize` in `@olympus-ai/readiness`. A host that sends none has its report printed in full, and the CLI says so.
  
  A `create` refused for its unapproved cost names, on each task's line, the model its first call runs on (`worstCase.tasks[].startingModel` in the refusal), and says how to lower the ceiling. The line printed when past runs are too few for a typical cost now says what is missing: "no typical cost yet", how many finished tasks it takes, and how many there are (#144).
  
  The CLI words a summary only when it is of the report that follows it: the same commit, ceiling, and holder, every gap a result the report holds as not supported, and every such result listed. Any other, or one that is not JSON, and the report is printed in full with a line on stderr. Text from the scanned repository, a task graph's ids and roles, and a security check's reason are printed without control sequences, control characters, Unicode format characters, or line separators.
- c53f09a: R55 (#175): `olympus-ai draft <run id> <station>` prints the draft a person is
  asked to approve: its hash, whether it is waiting and the `approve` command
  for it, every file, and the questions part. It reads the new
  `GET /runs/:id/draft?station=<station>`, never the store. The service returns
  a draft only while its stored bytes still hash to the hash an approval names,
  and the command prints a model's text with control characters and direction
  overrides as escapes, each file line behind a margin.
- 4a5de1f: Drafting at `plan` (R5a, A-R5a-01 to A-R5a-06). A run admitted with `'draft'` for its task graph seats a planner at `plan`, under the role `planner`, with a critic under `plan-critic` and the rubric `plan.md`. The planner reads the locked spec and the repository, never the intent, and writes `.drafts/<run id>/graph.json`: build tasks only, each stating its `objective`. The runtime adds one review task over all of them, and the draft goes through `plan`'s gate under the drafted floor. The approved bytes are locked before any task exists.
  
  - core: `DraftStation` and `AgentStation` gain `plan`, with rows in `STATION_CONTRACTS`, `CRITIC_CONTRACTS`, `DRAFT_ROLES`, `DRAFT_STATIONS` and `SEAT_TASK_IDS`. `Task` gains `objective: string | null`. `PolicyDocument` gains `planning?: { maxBuildTasks, roles }` and the resolved `Policy.planning` is that or `null`; validation refuses zero tasks, an empty or repeated role list, a role with no scope at `build`, and a reviewing role. A rejection at `plan` carries notes, as at `spec`.
  - vault: `AdmissionRecord.artifacts.taskGraph` is `{ source: 'supplied', file }` or `{ source: 'drafted', bound }`. A record written before this holds the bare file and is read as supplied. Draft, critic, lock and rubric records accept `plan`.
  - api: `RequestedArtifacts.taskGraph` takes `'draft'`, refused under a policy with no `planning`. Admission reads the bound instead of a graph: every allowed role must be compiled, scoped at `build`, and admitted for the trigger, and the worst-case cost is the bound's, which is the figure approval is compared with. `DraftingDrivers` gains `planner` and `planCritic`, and the host's endpoint seats gain both. A builder is given its own task's objective and those of the tasks it depends on. The report shows each drafted task's objective. `parseDraftedGraph`, `boundGraph`, `graphDraftPath`, `taskGraphGrant` and `OBJECTIVE_MAX_BYTES` are exported.
  - cli: `create --draft-plan`, in place of `--graph`. `draft <run id> plan` prints the drafted graph.
  - compiler: the roles `planner` and `plan-critic` ship beside the others.
  - conformance: sixteen entries in `registry/planning.ts`, each shown failing with what it guards removed.
- 02af1a8: R64: `init` prepares the first run. `olympus-ai readiness --manifest <path>` has the host run each security check the manifest pins once over the commit, with the scanner, image, rules, limits, and timeout a run's base scan uses, and says which do not finish inside their timeout or write no readable report, before any run is paid for (`POST /readiness`; it reports and gates nothing). A manifest path that leaves the workspace, and a commit holding a submodule (the new problem code `not-a-base`), are refused before anything is scanned. `factory-host init` writes the second model family's two variables into `host.env`, commented out, with what they buy and what they cost, and its printed next steps name both. The README gains a section on hosted previews.

### Patch Changes

- 4cf6c6c: A finding's outcome is named for what the runtime proves (A-R28-02). `FindingOutcome`'s `resolved` is now `addressed`, and R2's per-seat and per-family `resolved` rate is now `addressed`: a runtime-observed change reached the cited place, never proof that the cited problem is fixed. A record still saying `resolved` is refused. The assertions that said `resolved` say `addressed`.
- ac6b537: `create` prints each task's share of the worst-case cost before approval: the task, its station and role, its call ceiling, the cost ceiling per call, and the total (#144). The figure to approve is unchanged.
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
- 56618dc: The published package carries every third-party package it runs, at the version and with the bytes the lockfile holds, and names no dependency, so an install holds the tree CI ran by any package manager and from any source. The release refuses a tarball whose carried packages are not the lockfile's, and the conformance registry installs the packed tarball by name from a registry stand-in and checks the same (`I5.release-carries-the-locked-tree`).
- 3616b74: The release is one package. `olympus-ai` carries every other released package inside its tarball and installs both commands, `olympus-ai` and `factory-host`; the `@olympus-ai/*` packages are private and are never published, because that npm scope belongs to someone else.
- eb15d11: Separation of duties across every seat (R9, A-R9-01).
  
  - `core`: `SeatRole`, `SeatIdentity`, and `ReviewSeatKind`; `ReviewSeat` carries a `kind` and records identities, role, driver, and model. `seatReviewer` takes the seat's kind and identities, refuses a reviewer that is an author's identity or whose role or driver was not recorded, and grades families as before. `REVIEWER_ROLE`, `SECURITY_REVIEWER_ROLE`, `securitySeatId`, `isSecuritySeat`, and `securitySeatContract`.
  - `vault`: `UsageRecord.driver`, refused when absent; a seat and a usage record committed before R9 read as not recorded.
  - `api`: `parseGraph` derives a security seat beside every review task and refuses a build task under a reviewing role; the line seats it under `security-reviewer` with the locked spec, the diff, and the evidence bundle alone; every usage record names its driver; the host seats the Codex driver where `FACTORY_CODEX_SEATS` names it, in its own image.
  - `compiler`: the `security-reviewer` role ships with the defaults.
  - `conformance`: five R9 assertions, one per new row of the matrix.
  - `cli`: tests follow the figure the extra seat adds. Test only.
  - `benchmark`: the approved figure is computed from the graph as admission binds it, so the security seat is counted; the deterministic result is unchanged.

## 5.0.0-rc.1

### Patch Changes

- 56618dc: The published package carries every third-party package it runs, at the version and with the bytes the lockfile holds, and names no dependency, so an install holds the tree CI ran by any package manager and from any source. The release refuses a tarball whose carried packages are not the lockfile's, and the conformance registry installs the packed tarball by name from a registry stand-in and checks the same (`I5.release-carries-the-locked-tree`).

## 5.0.0-rc.0

### Major Changes

- 3528016: P9: the v2 command line, a client of the runtime's HTTP API only: `create` (which shows the worst-case cost and needs it approved), `status`, `approve`, `cancel`, and `events`, against the URL given by `--url` or `FACTORY_API_URL`.

### Minor Changes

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
- 999f431: Finding outcomes, derived by the runtime (R28). The reviewer and the security seat now end with located findings (`category`, `path`, `line`), read strictly and recorded beside the seat's result; an unlocated finding is refused with its cause, an unreadable result is recorded as unreadable, and neither ever changes the task's status. A critic's finding names one of the draft's files. Both coverage adapters report each changed file's executed and unexecuted changed lines, and the evidence records them beside `coverageDelta`. A finding's outcome is a write-once runtime record: `resolved` by a covered merged change or by a changed and locked draft, or `dismissed` by a person with a cause and no text (`GET /findings`, `POST /findings/:id/dismiss`, `olympus findings`, `olympus dismiss-finding`); a finding with no record is open. R2 reports resolved, dismissed, and open per seat kind and per reviewer family, and says a code finding's resolved rate is unmeasured until a run records line coverage, which needs M3's coverage channel.
- 15fddaf: R35: v2's command line. The pending major from P9 makes its first v2 release
  5.0.0 (#54); 4.5.16 was v1's last. Adds per-command
  `--help` from the parser's own table and the `readiness` command, and ships as
  JavaScript under `dist/`.
- eb93b71: R36b: `factory-host init` writes the setup a first run needs, so no file is written by hand: the policy, roles, rubrics, and the host's environment file in `~/.factory/`, and a verification manifest and task graph for the detected stack in the repository's `.factory/`. It refuses an unsupported or ambiguous stack and any file that exists. `factory-host --env-file <path>` reads that file through the declared table, refuses a missing container uid and gid on a host with no uids before it listens, and prints one line once it listens. The CLI takes `--env-file` for the host's address and token, and stays a client with no runtime dependency. The paid first-run case starts from `init`'s output.
- 993e979: `olympus-ai readiness` prints a summary in place of the raw report: the ceiling, the probe that holds it, every probe the ceiling reads that is not supported with the reason recorded, what to fix to reach each level above, and what admission does with the ceiling. Terminal control sequences in a probe's detail, which holds output of the scanned repository's own tools, are removed before it is printed. `--json` prints the report as before; a script that read the default output must add it (#142).
  
  The host sends the summary as a `summary` event before `report` on the readiness stream, derived by `summarize` in `@olympus-ai/readiness`. A host that sends none has its report printed in full, and the CLI says so.
  
  A `create` refused for its unapproved cost names, on each task's line, the model its first call runs on (`worstCase.tasks[].startingModel` in the refusal), and says how to lower the ceiling. The line printed when past runs are too few for a typical cost now says what is missing: "no typical cost yet", how many finished tasks it takes, and how many there are (#144).
  
  The CLI words a summary only when it is of the report that follows it: the same commit, ceiling, and holder, every gap a result the report holds as not supported, and every such result listed. Any other, or one that is not JSON, and the report is printed in full with a line on stderr. Text from the scanned repository, a task graph's ids and roles, and a security check's reason are printed without control sequences, control characters, Unicode format characters, or line separators.
- c53f09a: R55 (#175): `olympus-ai draft <run id> <station>` prints the draft a person is
  asked to approve: its hash, whether it is waiting and the `approve` command
  for it, every file, and the questions part. It reads the new
  `GET /runs/:id/draft?station=<station>`, never the store. The service returns
  a draft only while its stored bytes still hash to the hash an approval names,
  and the command prints a model's text with control characters and direction
  overrides as escapes, each file line behind a margin.
- 4a5de1f: Drafting at `plan` (R5a, A-R5a-01 to A-R5a-06). A run admitted with `'draft'` for its task graph seats a planner at `plan`, under the role `planner`, with a critic under `plan-critic` and the rubric `plan.md`. The planner reads the locked spec and the repository, never the intent, and writes `.drafts/<run id>/graph.json`: build tasks only, each stating its `objective`. The runtime adds one review task over all of them, and the draft goes through `plan`'s gate under the drafted floor. The approved bytes are locked before any task exists.
  
  - core: `DraftStation` and `AgentStation` gain `plan`, with rows in `STATION_CONTRACTS`, `CRITIC_CONTRACTS`, `DRAFT_ROLES`, `DRAFT_STATIONS` and `SEAT_TASK_IDS`. `Task` gains `objective: string | null`. `PolicyDocument` gains `planning?: { maxBuildTasks, roles }` and the resolved `Policy.planning` is that or `null`; validation refuses zero tasks, an empty or repeated role list, a role with no scope at `build`, and a reviewing role. A rejection at `plan` carries notes, as at `spec`.
  - vault: `AdmissionRecord.artifacts.taskGraph` is `{ source: 'supplied', file }` or `{ source: 'drafted', bound }`. A record written before this holds the bare file and is read as supplied. Draft, critic, lock and rubric records accept `plan`.
  - api: `RequestedArtifacts.taskGraph` takes `'draft'`, refused under a policy with no `planning`. Admission reads the bound instead of a graph: every allowed role must be compiled, scoped at `build`, and admitted for the trigger, and the worst-case cost is the bound's, which is the figure approval is compared with. `DraftingDrivers` gains `planner` and `planCritic`, and the host's endpoint seats gain both. A builder is given its own task's objective and those of the tasks it depends on. The report shows each drafted task's objective. `parseDraftedGraph`, `boundGraph`, `graphDraftPath`, `taskGraphGrant` and `OBJECTIVE_MAX_BYTES` are exported.
  - cli: `create --draft-plan`, in place of `--graph`. `draft <run id> plan` prints the drafted graph.
  - compiler: the roles `planner` and `plan-critic` ship beside the others.
  - conformance: sixteen entries in `registry/planning.ts`, each shown failing with what it guards removed.
- 02af1a8: R64: `init` prepares the first run. `olympus-ai readiness --manifest <path>` has the host run each security check the manifest pins once over the commit, with the scanner, image, rules, limits, and timeout a run's base scan uses, and says which do not finish inside their timeout or write no readable report, before any run is paid for (`POST /readiness`; it reports and gates nothing). A manifest path that leaves the workspace, and a commit holding a submodule (the new problem code `not-a-base`), are refused before anything is scanned. `factory-host init` writes the second model family's two variables into `host.env`, commented out, with what they buy and what they cost, and its printed next steps name both. The README gains a section on hosted previews.

### Patch Changes

- 4cf6c6c: A finding's outcome is named for what the runtime proves (A-R28-02). `FindingOutcome`'s `resolved` is now `addressed`, and R2's per-seat and per-family `resolved` rate is now `addressed`: a runtime-observed change reached the cited place, never proof that the cited problem is fixed. A record still saying `resolved` is refused. The assertions that said `resolved` say `addressed`.
- ac6b537: `create` prints each task's share of the worst-case cost before approval: the task, its station and role, its call ceiling, the cost ceiling per call, and the total (#144). The figure to approve is unchanged.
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
- 3616b74: The release is one package. `olympus-ai` carries every other released package inside its tarball and installs both commands, `olympus-ai` and `factory-host`; the `@olympus-ai/*` packages are private and are never published, because that npm scope belongs to someone else.
- eb15d11: Separation of duties across every seat (R9, A-R9-01).
  
  - `core`: `SeatRole`, `SeatIdentity`, and `ReviewSeatKind`; `ReviewSeat` carries a `kind` and records identities, role, driver, and model. `seatReviewer` takes the seat's kind and identities, refuses a reviewer that is an author's identity or whose role or driver was not recorded, and grades families as before. `REVIEWER_ROLE`, `SECURITY_REVIEWER_ROLE`, `securitySeatId`, `isSecuritySeat`, and `securitySeatContract`.
  - `vault`: `UsageRecord.driver`, refused when absent; a seat and a usage record committed before R9 read as not recorded.
  - `api`: `parseGraph` derives a security seat beside every review task and refuses a build task under a reviewing role; the line seats it under `security-reviewer` with the locked spec, the diff, and the evidence bundle alone; every usage record names its driver; the host seats the Codex driver where `FACTORY_CODEX_SEATS` names it, in its own image.
  - `compiler`: the `security-reviewer` role ships with the defaults.
  - `conformance`: five R9 assertions, one per new row of the matrix.
  - `cli`: tests follow the figure the extra seat adds. Test only.
  - `benchmark`: the approved figure is computed from the graph as admission binds it, so the security seat is counted; the deterministic result is unchanged.
