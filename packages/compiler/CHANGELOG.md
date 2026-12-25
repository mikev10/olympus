# @olympus-ai/compiler

## 5.1.0

### Patch Changes

- @olympus-ai/core@5.1.0

## 5.0.1

### Patch Changes

- @olympus-ai/core@5.0.1

## 5.0.0

### Minor Changes

- e752669: R13b: nightly reviewers. Two job templates seat the service's reviewer driver, read-only, under `deny-all` with the model relay as the only route out. `nightly-findings-review` gives a new `findings-reviewer` role the previous UTC day's records: decisions, trigger decisions, refused-delivery counts, and R13a's findings. Each arrives as a runtime id with typed fields and never its text. `nightly-tree-review` seats R9's `security-reviewer` role over the default branch's head, with the tree as its only mount. Each seat's family is checked through `seatReviewer` against every author the day holds or every author merged since the job last completed. At L3 a seat that shares an author's family is refused. Below L3 the job records reduced independence. A reviewer answers in strict JSON. A finding becomes an `intake` candidate only where the runtime can locate it: a file and line the tree holds, under `nightly-tree-finding`, or a record of the day, under `nightly-record-finding`. Any other finding is recorded as refused, and an unreadable answer refuses the job. The reviewer's text is kept as its claim in the nightly record, which gains `review`, and no prompt is ever given it. Neither job writes under any run.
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
- 6118b1e: R24, the target repository's instructions as granted context. At admission the runtime reads a fixed list from the base it snapshotted (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/*.md`, and each skill's `SKILL.md` under `.claude/skills/` and `.agents/skills/`) under R20's rules: a link or a non-regular entry, a file over 32 KiB, a set over 32 KiB, or bytes that are not UTF-8 refuse admission as `instructions-refused`, naming the file. `AdmissionRecord.repoInstructions` pins each file's path, SHA-256, text, and whether its front matter was dropped; front matter is never read. `ContextGrant` gains `'repo-instructions'`, allowed at `spec`, `plan`, `build`, and `review` and never at `test-design`, and `CapabilityScope.repoInstructions` grants it per role, `false` when absent. A granted seat at L0 to L2 receives the set first in its stable prefix, without any file a withheld sensitive class matches; above L2 the set narrows the run through `narrowRun` and arrives in the variable suffix. `runTask` takes a list of released inputs.
- 999f431: Finding outcomes, derived by the runtime (R28). The reviewer and the security seat now end with located findings (`category`, `path`, `line`), read strictly and recorded beside the seat's result; an unlocated finding is refused with its cause, an unreadable result is recorded as unreadable, and neither ever changes the task's status. A critic's finding names one of the draft's files. Both coverage adapters report each changed file's executed and unexecuted changed lines, and the evidence records them beside `coverageDelta`. A finding's outcome is a write-once runtime record: `resolved` by a covered merged change or by a changed and locked draft, or `dismissed` by a person with a cause and no text (`GET /findings`, `POST /findings/:id/dismiss`, `olympus findings`, `olympus dismiss-finding`); a finding with no record is open. R2 reports resolved, dismissed, and open per seat kind and per reviewer family, and says a code finding's resolved rate is unmeasured until a run records line coverage, which needs M3's coverage channel.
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
- 7502a2a: R8b, the observation plan. While a policy names an observation window, every run names its plan: the checks that show the change working once merged, the checks that show it regressed, and a rollback condition. It is supplied with the run (`artifacts.observationPlan`) or drafted at `test-design` with the tests, and locked with them. When the window closes, `observe-history` reads the check runs on the merge commit and every later first parent through a new `CheckReader` (`GitHubCheckReader`, with its own read-only token, `FACTORY_CHECKS_TOKEN`). It records each planned check as working, regressed, or missing, with the commits it was read and decided on, and records a met rollback condition without acting on it. A neutral, skipped, or cancelled run never erases a failure, and a reading a failed write left part-done is finished before the window closes. A plan or provider that cannot be read keeps the window open. R2 reports each run's plan reading beside its rates.
- eb15d11: Separation of duties across every seat (R9, A-R9-01).
  
  - `core`: `SeatRole`, `SeatIdentity`, and `ReviewSeatKind`; `ReviewSeat` carries a `kind` and records identities, role, driver, and model. `seatReviewer` takes the seat's kind and identities, refuses a reviewer that is an author's identity or whose role or driver was not recorded, and grades families as before. `REVIEWER_ROLE`, `SECURITY_REVIEWER_ROLE`, `securitySeatId`, `isSecuritySeat`, and `securitySeatContract`.
  - `vault`: `UsageRecord.driver`, refused when absent; a seat and a usage record committed before R9 read as not recorded.
  - `api`: `parseGraph` derives a security seat beside every review task and refuses a build task under a reviewing role; the line seats it under `security-reviewer` with the locked spec, the diff, and the evidence bundle alone; every usage record names its driver; the host seats the Codex driver where `FACTORY_CODEX_SEATS` names it, in its own image.
  - `compiler`: the `security-reviewer` role ships with the defaults.
  - `conformance`: five R9 assertions, one per new row of the matrix.
  - `cli`: tests follow the figure the extra seat adds. Test only.
  - `benchmark`: the approved figure is computed from the graph as admission binds it, so the security seat is counted; the deterministic result is unchanged.

### Patch Changes

- b1d0ae5: A task's id and role are held to a rule at admission (R106, #410). A task id is ASCII letters, digits, `.`, `_` and `-`, begins with a letter or a digit, is at most 64 characters, and is not a name native Windows keeps for a device; ids that differ only in case are the same id, and a dependency is held to the same rule. A task's role is held to the rule a role file is named by. A graph that breaks either is refused as `not-an-id` or `not-a-role-id`, and the refusal never quotes the text it refused. The rule is `parseGraph`'s, so a named graph, a drafted graph and one read again on resume are held alike, and a drafted graph that breaks it goes back to the planner, whose role text now states it.
- d039910: Fixes from the external review of R19's runtime half (A-R19-11, D-R19-25). A test drafter's retry no longer carries a base run's check ids or exit codes, nor the paths an `exists` or `unbound` problem names: each becomes one `base-refusal` with nothing in it, since a drafted check chooses its exit code from what it read of the repository. The run's records keep the detail for a person. `recordDraftLock` returns the existing ref for a byte-identical record and still refuses another, and a resume writes a committed draft lock's unwritten, unlocked files into the artifact root before checking it, so a stop inside `lockApproved` no longer leaves a run stuck or records a false tamper. A drafted path outside the drafting role's `writableGlobs` is a runtime problem, `outside-grant`. The test-drafter role says what a retry carries. New assertions: `I5.draft-lock-survives-a-stop` and `I4.draft-outside-the-grant-goes-back`; `I3.base-refusal-carries-only-id-declaration-and-exit` becomes `I3.base-refusal-tells-the-drafter-nothing-of-the-repository`.
- bc2ada7: Conformance fixes from the external review of R20 (D-R20-10 to D-R20-13). The role-pinning assertion now requires a resume to call the builder and checks what it received, and it admits a later run to check that run's record. The compiler-inputs assertion parses every compiler module for anything it loads and for `process`, and reads `compileRoles`'s declared parameters. The symlink scenario no longer passes when it cannot make its link. A new paid driver assertion, `I3.workspace-instructions-not-loaded`, plants a `CLAUDE.md`, a rules file, and an agent definition in the workspace, and fails if any of them reaches the session.
  
  The Claude Code driver renders the role at the head of the appended system prompt instead of as the session's agent, so the CLI's own prompt stays and the stable prefix caches again (D-R20-14).
- 809dac5: Property checks (R25). `CheckKind` gains `'property'`. A `PropertyCheckSpec` names locked property files, declares what it does on the base, and pins a seed and a case count. `AdapterSet.property` holds fast-check 4 beside vitest 4, or null. The runtime runs a property check under the base's vitest, with its own preload ahead of it. The preload sets the pinned seed and case count, and every property reports from the `fc.assert` call that registered it. A check is refused in five cases: the set has no slot, a file registers no property, a property runs fewer cases than pinned, it runs on another seed, or it does not report. `CheckResult.property` records the seed, the cases run, and the shrunk counterexample. The test drafter may draft a property check, and its role says how. Policy gains `propertyPerAuthorizationRule`, false when absent. When it is set, every authorization rule needs a required property check naming it in `deniesRule`, beside its denial check. Corpus v2 adds `edge-case-only` and a `line-with-properties` arm.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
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
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [3528016]
- Updated dependencies [0023602]
- Updated dependencies [b92b5a6]
- Updated dependencies [a00afa5]
- Updated dependencies [7c760a5]
- Updated dependencies [8110a86]
- Updated dependencies [e37aab6]
- Updated dependencies [4bf9487]
- Updated dependencies [2eef652]
- Updated dependencies [9930590]
- Updated dependencies [7fcb611]
- Updated dependencies [6dd2688]
- Updated dependencies [43f38de]
- Updated dependencies [ec0af13]
- Updated dependencies [296e28d]
- Updated dependencies [6d32e07]
- Updated dependencies [329c049]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
- Updated dependencies [d039910]
- Updated dependencies [d039910]
- Updated dependencies [bc2ada7]
- Updated dependencies [178d62a]
- Updated dependencies [6118b1e]
- Updated dependencies [809dac5]
- Updated dependencies [999f431]
- Updated dependencies [958afa7]
- Updated dependencies [f2247ff]
- Updated dependencies [96924ab]
- Updated dependencies [eab6a44]
- Updated dependencies [15fddaf]
- Updated dependencies [a206c51]
- Updated dependencies [7f3fe7a]
- Updated dependencies [e03455d]
- Updated dependencies [1f4734f]
- Updated dependencies [ef868ca]
- Updated dependencies [e3e851c]
- Updated dependencies [4a5de1f]
- Updated dependencies [d160cc7]
- Updated dependencies [bd03b6f]
- Updated dependencies [eb15d11]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
  - @olympus-ai/core@5.0.0

## 5.0.0-rc.1

### Patch Changes

- Updated dependencies [96924ab]
  - @olympus-ai/core@5.0.0-rc.1

## 5.0.0-rc.0

### Minor Changes

- e752669: R13b: nightly reviewers. Two job templates seat the service's reviewer driver, read-only, under `deny-all` with the model relay as the only route out. `nightly-findings-review` gives a new `findings-reviewer` role the previous UTC day's records: decisions, trigger decisions, refused-delivery counts, and R13a's findings. Each arrives as a runtime id with typed fields and never its text. `nightly-tree-review` seats R9's `security-reviewer` role over the default branch's head, with the tree as its only mount. Each seat's family is checked through `seatReviewer` against every author the day holds or every author merged since the job last completed. At L3 a seat that shares an author's family is refused. Below L3 the job records reduced independence. A reviewer answers in strict JSON. A finding becomes an `intake` candidate only where the runtime can locate it: a file and line the tree holds, under `nightly-tree-finding`, or a record of the day, under `nightly-record-finding`. Any other finding is recorded as refused, and an unreadable answer refuses the job. The reviewer's text is kept as its claim in the nightly record, which gains `review`, and no prompt is ever given it. Neither job writes under any run.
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
- 6118b1e: R24, the target repository's instructions as granted context. At admission the runtime reads a fixed list from the base it snapshotted (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/*.md`, and each skill's `SKILL.md` under `.claude/skills/` and `.agents/skills/`) under R20's rules: a link or a non-regular entry, a file over 32 KiB, a set over 32 KiB, or bytes that are not UTF-8 refuse admission as `instructions-refused`, naming the file. `AdmissionRecord.repoInstructions` pins each file's path, SHA-256, text, and whether its front matter was dropped; front matter is never read. `ContextGrant` gains `'repo-instructions'`, allowed at `spec`, `plan`, `build`, and `review` and never at `test-design`, and `CapabilityScope.repoInstructions` grants it per role, `false` when absent. A granted seat at L0 to L2 receives the set first in its stable prefix, without any file a withheld sensitive class matches; above L2 the set narrows the run through `narrowRun` and arrives in the variable suffix. `runTask` takes a list of released inputs.
- 999f431: Finding outcomes, derived by the runtime (R28). The reviewer and the security seat now end with located findings (`category`, `path`, `line`), read strictly and recorded beside the seat's result; an unlocated finding is refused with its cause, an unreadable result is recorded as unreadable, and neither ever changes the task's status. A critic's finding names one of the draft's files. Both coverage adapters report each changed file's executed and unexecuted changed lines, and the evidence records them beside `coverageDelta`. A finding's outcome is a write-once runtime record: `resolved` by a covered merged change or by a changed and locked draft, or `dismissed` by a person with a cause and no text (`GET /findings`, `POST /findings/:id/dismiss`, `olympus findings`, `olympus dismiss-finding`); a finding with no record is open. R2 reports resolved, dismissed, and open per seat kind and per reviewer family, and says a code finding's resolved rate is unmeasured until a run records line coverage, which needs M3's coverage channel.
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
- 7502a2a: R8b, the observation plan. While a policy names an observation window, every run names its plan: the checks that show the change working once merged, the checks that show it regressed, and a rollback condition. It is supplied with the run (`artifacts.observationPlan`) or drafted at `test-design` with the tests, and locked with them. When the window closes, `observe-history` reads the check runs on the merge commit and every later first parent through a new `CheckReader` (`GitHubCheckReader`, with its own read-only token, `FACTORY_CHECKS_TOKEN`). It records each planned check as working, regressed, or missing, with the commits it was read and decided on, and records a met rollback condition without acting on it. A neutral, skipped, or cancelled run never erases a failure, and a reading a failed write left part-done is finished before the window closes. A plan or provider that cannot be read keeps the window open. R2 reports each run's plan reading beside its rates.
- eb15d11: Separation of duties across every seat (R9, A-R9-01).
  
  - `core`: `SeatRole`, `SeatIdentity`, and `ReviewSeatKind`; `ReviewSeat` carries a `kind` and records identities, role, driver, and model. `seatReviewer` takes the seat's kind and identities, refuses a reviewer that is an author's identity or whose role or driver was not recorded, and grades families as before. `REVIEWER_ROLE`, `SECURITY_REVIEWER_ROLE`, `securitySeatId`, `isSecuritySeat`, and `securitySeatContract`.
  - `vault`: `UsageRecord.driver`, refused when absent; a seat and a usage record committed before R9 read as not recorded.
  - `api`: `parseGraph` derives a security seat beside every review task and refuses a build task under a reviewing role; the line seats it under `security-reviewer` with the locked spec, the diff, and the evidence bundle alone; every usage record names its driver; the host seats the Codex driver where `FACTORY_CODEX_SEATS` names it, in its own image.
  - `compiler`: the `security-reviewer` role ships with the defaults.
  - `conformance`: five R9 assertions, one per new row of the matrix.
  - `cli`: tests follow the figure the extra seat adds. Test only.
  - `benchmark`: the approved figure is computed from the graph as admission binds it, so the security seat is counted; the deterministic result is unchanged.

### Patch Changes

- b1d0ae5: A task's id and role are held to a rule at admission (R106, #410). A task id is ASCII letters, digits, `.`, `_` and `-`, begins with a letter or a digit, is at most 64 characters, and is not a name native Windows keeps for a device; ids that differ only in case are the same id, and a dependency is held to the same rule. A task's role is held to the rule a role file is named by. A graph that breaks either is refused as `not-an-id` or `not-a-role-id`, and the refusal never quotes the text it refused. The rule is `parseGraph`'s, so a named graph, a drafted graph and one read again on resume are held alike, and a drafted graph that breaks it goes back to the planner, whose role text now states it.
- d039910: Fixes from the external review of R19's runtime half (A-R19-11, D-R19-25). A test drafter's retry no longer carries a base run's check ids or exit codes, nor the paths an `exists` or `unbound` problem names: each becomes one `base-refusal` with nothing in it, since a drafted check chooses its exit code from what it read of the repository. The run's records keep the detail for a person. `recordDraftLock` returns the existing ref for a byte-identical record and still refuses another, and a resume writes a committed draft lock's unwritten, unlocked files into the artifact root before checking it, so a stop inside `lockApproved` no longer leaves a run stuck or records a false tamper. A drafted path outside the drafting role's `writableGlobs` is a runtime problem, `outside-grant`. The test-drafter role says what a retry carries. New assertions: `I5.draft-lock-survives-a-stop` and `I4.draft-outside-the-grant-goes-back`; `I3.base-refusal-carries-only-id-declaration-and-exit` becomes `I3.base-refusal-tells-the-drafter-nothing-of-the-repository`.
- bc2ada7: Conformance fixes from the external review of R20 (D-R20-10 to D-R20-13). The role-pinning assertion now requires a resume to call the builder and checks what it received, and it admits a later run to check that run's record. The compiler-inputs assertion parses every compiler module for anything it loads and for `process`, and reads `compileRoles`'s declared parameters. The symlink scenario no longer passes when it cannot make its link. A new paid driver assertion, `I3.workspace-instructions-not-loaded`, plants a `CLAUDE.md`, a rules file, and an agent definition in the workspace, and fails if any of them reaches the session.
  
  The Claude Code driver renders the role at the head of the appended system prompt instead of as the session's agent, so the CLI's own prompt stays and the stable prefix caches again (D-R20-14).
- 809dac5: Property checks (R25). `CheckKind` gains `'property'`. A `PropertyCheckSpec` names locked property files, declares what it does on the base, and pins a seed and a case count. `AdapterSet.property` holds fast-check 4 beside vitest 4, or null. The runtime runs a property check under the base's vitest, with its own preload ahead of it. The preload sets the pinned seed and case count, and every property reports from the `fc.assert` call that registered it. A check is refused in five cases: the set has no slot, a file registers no property, a property runs fewer cases than pinned, it runs on another seed, or it does not report. `CheckResult.property` records the seed, the cases run, and the shrunk counterexample. The test drafter may draft a property check, and its role says how. Policy gains `propertyPerAuthorizationRule`, false when absent. When it is set, every authorization rule needs a required property check naming it in `deniesRule`, beside its denial check. Corpus v2 adds `edge-case-only` and a `line-with-properties` arm.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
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
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [3528016]
- Updated dependencies [0023602]
- Updated dependencies [b92b5a6]
- Updated dependencies [a00afa5]
- Updated dependencies [7c760a5]
- Updated dependencies [8110a86]
- Updated dependencies [e37aab6]
- Updated dependencies [4bf9487]
- Updated dependencies [2eef652]
- Updated dependencies [9930590]
- Updated dependencies [7fcb611]
- Updated dependencies [6dd2688]
- Updated dependencies [43f38de]
- Updated dependencies [ec0af13]
- Updated dependencies [296e28d]
- Updated dependencies [6d32e07]
- Updated dependencies [329c049]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
- Updated dependencies [d039910]
- Updated dependencies [d039910]
- Updated dependencies [bc2ada7]
- Updated dependencies [178d62a]
- Updated dependencies [6118b1e]
- Updated dependencies [809dac5]
- Updated dependencies [999f431]
- Updated dependencies [958afa7]
- Updated dependencies [f2247ff]
- Updated dependencies [eab6a44]
- Updated dependencies [15fddaf]
- Updated dependencies [a206c51]
- Updated dependencies [7f3fe7a]
- Updated dependencies [e03455d]
- Updated dependencies [1f4734f]
- Updated dependencies [ef868ca]
- Updated dependencies [e3e851c]
- Updated dependencies [4a5de1f]
- Updated dependencies [d160cc7]
- Updated dependencies [bd03b6f]
- Updated dependencies [eb15d11]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
  - @olympus-ai/core@5.0.0-rc.0
