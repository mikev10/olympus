# @olympus-ai/benchmark

## 5.1.0

### Patch Changes

- Updated dependencies [d357c80]
- Updated dependencies [f53e3da]
- Updated dependencies [d357c80]
  - @olympus-ai/api@5.1.0
  - @olympus-ai/adapters@5.1.0
  - @olympus-ai/driver-claude-code@5.1.0
  - @olympus-ai/compiler@5.1.0
  - @olympus-ai/core@5.1.0
  - @olympus-ai/integrity@5.1.0
  - @olympus-ai/sandbox@5.1.0
  - @olympus-ai/vault@5.1.0

## 5.0.1

### Patch Changes

- Updated dependencies [958a5e2]
  - @olympus-ai/adapters@5.0.1
  - @olympus-ai/api@5.0.1
  - @olympus-ai/driver-claude-code@5.0.1
  - @olympus-ai/compiler@5.0.1
  - @olympus-ai/core@5.0.1
  - @olympus-ai/integrity@5.0.1
  - @olympus-ai/sandbox@5.0.1
  - @olympus-ai/vault@5.0.1

## 5.0.0

### Minor Changes

- 809dac5: Property checks (R25). `CheckKind` gains `'property'`. A `PropertyCheckSpec` names locked property files, declares what it does on the base, and pins a seed and a case count. `AdapterSet.property` holds fast-check 4 beside vitest 4, or null. The runtime runs a property check under the base's vitest, with its own preload ahead of it. The preload sets the pinned seed and case count, and every property reports from the `fc.assert` call that registered it. A check is refused in five cases: the set has no slot, a file registers no property, a property runs fewer cases than pinned, it runs on another seed, or it does not report. `CheckResult.property` records the seed, the cases run, and the shrunk counterexample. The test drafter may draft a property check, and its role says how. Policy gains `propertyPerAuthorizationRule`, false when absent. When it is set, every authorization rule needs a required property check naming it in `deniesRule`, beside its denial check. Corpus v2 adds `edge-case-only` and a `line-with-properties` arm.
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
- 74e6722: R54: the relay prices `claude-fable-5-2`, so a call naming it is metered
  instead of refused. The benchmark's model tier takes its corpus, tier, model
  and per-call limit from the environment, and `compareRuns` compares two
  committed model-tier results by a fixed rule: the candidate replaces the
  baseline only when it is no worse in every arm and its run cost less.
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
- 6909a7c: R7: the false-done benchmark. `@olympus-ai/benchmark` holds corpus v1, a
  versioned and pinned set of seeded false-dones and clean controls, and runs
  them through the real line with scripted seats (the deterministic tier) and
  through a real driver alone and a real critic (the model tier). It reports
  the detection and false-refusal rates as bounded proportions. `@olympus-ai/api`
  exports `boundTo`, so the benchmark's driver-alone arm meters its calls the
  way the line meters a task.

### Patch Changes

- b0a143a: Admission above L0 refuses when no readiness scan ran (A-R40-02). `AdmissionRefusal` gains `readiness-unscanned`; a run above L0 whose request carries no scan port, or whose record holds no scan, is refused at admission and on resume rather than admitted on the policy terms alone. The adapter-controls check now runs before the readiness check, so an L3 run lacking a control still names it. The benchmark passes its runs a declared L2 scan port.
- 0cc8f46: R10, the trust ratchet. Within a run, capability only narrows. Policy classifies sensitive paths by class (`sensitivePaths`), grants a role the classes it may read (`sensitiveGrants`, none by default), and declares per role a `narrowed` scope of tools, egress, and level ceiling, each refused at validation when wider than the role's own. The trigger policy names, per kind, a trust below which an admitted run is narrowed (`narrowBelow`). A run is narrowed at admission when its author is below that trust or a seated role holds a sensitive grant; one seating a role with no narrowed scope, or asking a level above a narrowed ceiling, is refused. Later input sources call `narrowRun`, which records `capability-narrowed`, commits `RunState.narrowed`, and only then releases the input into a request whose sandbox was built from the narrowed scope. The narrowing is never cleared, and every later exit reads its approval at the narrowed level. A sensitive path is left out of every tree a model is handed unless its role is granted the class in a run narrowed at admission; verification still sees the full tree, and a write to a sensitive path is refused. A policy with none of the new keys admits exactly as before.
- 6118b1e: R24, the target repository's instructions as granted context. At admission the runtime reads a fixed list from the base it snapshotted (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/*.md`, and each skill's `SKILL.md` under `.claude/skills/` and `.agents/skills/`) under R20's rules: a link or a non-regular entry, a file over 32 KiB, a set over 32 KiB, or bytes that are not UTF-8 refuse admission as `instructions-refused`, naming the file. `AdmissionRecord.repoInstructions` pins each file's path, SHA-256, text, and whether its front matter was dropped; front matter is never read. `ContextGrant` gains `'repo-instructions'`, allowed at `spec`, `plan`, `build`, and `review` and never at `test-design`, and `CapabilityScope.repoInstructions` grants it per role, `false` when absent. A granted seat at L0 to L2 receives the set first in its stable prefix, without any file a withheld sensitive class matches; above L2 the set narrows the run through `narrowRun` and arrives in the variable suffix. `runTask` takes a list of released inputs.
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
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- 4a5de1f: Drafting at `plan` (R5a, A-R5a-01 to A-R5a-06). A run admitted with `'draft'` for its task graph seats a planner at `plan`, under the role `planner`, with a critic under `plan-critic` and the rubric `plan.md`. The planner reads the locked spec and the repository, never the intent, and writes `.drafts/<run id>/graph.json`: build tasks only, each stating its `objective`. The runtime adds one review task over all of them, and the draft goes through `plan`'s gate under the drafted floor. The approved bytes are locked before any task exists.
  
  - core: `DraftStation` and `AgentStation` gain `plan`, with rows in `STATION_CONTRACTS`, `CRITIC_CONTRACTS`, `DRAFT_ROLES`, `DRAFT_STATIONS` and `SEAT_TASK_IDS`. `Task` gains `objective: string | null`. `PolicyDocument` gains `planning?: { maxBuildTasks, roles }` and the resolved `Policy.planning` is that or `null`; validation refuses zero tasks, an empty or repeated role list, a role with no scope at `build`, and a reviewing role. A rejection at `plan` carries notes, as at `spec`.
  - vault: `AdmissionRecord.artifacts.taskGraph` is `{ source: 'supplied', file }` or `{ source: 'drafted', bound }`. A record written before this holds the bare file and is read as supplied. Draft, critic, lock and rubric records accept `plan`.
  - api: `RequestedArtifacts.taskGraph` takes `'draft'`, refused under a policy with no `planning`. Admission reads the bound instead of a graph: every allowed role must be compiled, scoped at `build`, and admitted for the trigger, and the worst-case cost is the bound's, which is the figure approval is compared with. `DraftingDrivers` gains `planner` and `planCritic`, and the host's endpoint seats gain both. A builder is given its own task's objective and those of the tasks it depends on. The report shows each drafted task's objective. `parseDraftedGraph`, `boundGraph`, `graphDraftPath`, `taskGraphGrant` and `OBJECTIVE_MAX_BYTES` are exported.
  - cli: `create --draft-plan`, in place of `--graph`. `draft <run id> plan` prints the drafted graph.
  - compiler: the roles `planner` and `plan-critic` ship beside the others.
  - conformance: sixteen entries in `registry/planning.ts`, each shown failing with what it guards removed.
- eb15d11: Separation of duties across every seat (R9, A-R9-01).
  
  - `core`: `SeatRole`, `SeatIdentity`, and `ReviewSeatKind`; `ReviewSeat` carries a `kind` and records identities, role, driver, and model. `seatReviewer` takes the seat's kind and identities, refuses a reviewer that is an author's identity or whose role or driver was not recorded, and grades families as before. `REVIEWER_ROLE`, `SECURITY_REVIEWER_ROLE`, `securitySeatId`, `isSecuritySeat`, and `securitySeatContract`.
  - `vault`: `UsageRecord.driver`, refused when absent; a seat and a usage record committed before R9 read as not recorded.
  - `api`: `parseGraph` derives a security seat beside every review task and refuses a build task under a reviewing role; the line seats it under `security-reviewer` with the locked spec, the diff, and the evidence bundle alone; every usage record names its driver; the host seats the Codex driver where `FACTORY_CODEX_SEATS` names it, in its own image.
  - `compiler`: the `security-reviewer` role ships with the defaults.
  - `conformance`: five R9 assertions, one per new row of the matrix.
  - `cli`: tests follow the figure the extra seat adds. Test only.
  - `benchmark`: the approved figure is computed from the graph as admission binds it, so the security seat is counted; the deterministic result is unchanged.
- Updated dependencies [26324f2]
- Updated dependencies [cf7b19f]
- Updated dependencies [e37aab6]
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [22079d2]
- Updated dependencies [22079d2]
- Updated dependencies [22079d2]
- Updated dependencies [22079d2]
- Updated dependencies [90779a3]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [3528016]
- Updated dependencies [0023602]
- Updated dependencies [2dc1f11]
- Updated dependencies [4cf6c6c]
- Updated dependencies [b0a143a]
- Updated dependencies [4fa60e3]
- Updated dependencies [b92b5a6]
- Updated dependencies [88ce19c]
- Updated dependencies [a00afa5]
- Updated dependencies [f07a3db]
- Updated dependencies [7c760a5]
- Updated dependencies [8110a86]
- Updated dependencies [e37aab6]
- Updated dependencies [4bf9487]
- Updated dependencies [4bf9487]
- Updated dependencies [4bf9487]
- Updated dependencies [2eef652]
- Updated dependencies [c14c11e]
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
- Updated dependencies [22079d2]
- Updated dependencies [329c049]
- Updated dependencies [329c049]
- Updated dependencies [90779a3]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [8ff05e9]
- Updated dependencies [80207e1]
- Updated dependencies [b1d0ae5]
- Updated dependencies [9a6d66e]
- Updated dependencies [c69f4dd]
- Updated dependencies [1471786]
- Updated dependencies [3d0f78f]
- Updated dependencies [7ae930c]
- Updated dependencies [cc8ce88]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [0023602]
- Updated dependencies [6f1da42]
- Updated dependencies [6f1da42]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
- Updated dependencies [be3540f]
- Updated dependencies [be3540f]
- Updated dependencies [60b83a0]
- Updated dependencies [d039910]
- Updated dependencies [d039910]
- Updated dependencies [2dc1f11]
- Updated dependencies [2dc1f11]
- Updated dependencies [bc2ada7]
- Updated dependencies [bc2ada7]
- Updated dependencies [89d8200]
- Updated dependencies [89d8200]
- Updated dependencies [178d62a]
- Updated dependencies [074f916]
- Updated dependencies [6118b1e]
- Updated dependencies [809dac5]
- Updated dependencies [4dee3f1]
- Updated dependencies [999f431]
- Updated dependencies [1a34231]
- Updated dependencies [1a34231]
- Updated dependencies [832e0e7]
- Updated dependencies [958afa7]
- Updated dependencies [f2247ff]
- Updated dependencies [96924ab]
- Updated dependencies [eab6a44]
- Updated dependencies [15fddaf]
- Updated dependencies [15fddaf]
- Updated dependencies [172c3cd]
- Updated dependencies [eb93b71]
- Updated dependencies [eb93b71]
- Updated dependencies [eb93b71]
- Updated dependencies [eb93b71]
- Updated dependencies [eb93b71]
- Updated dependencies [eb93b71]
- Updated dependencies [a206c51]
- Updated dependencies [3fde9eb]
- Updated dependencies [27b164d]
- Updated dependencies [7f3fe7a]
- Updated dependencies [7f3fe7a]
- Updated dependencies [01aedb5]
- Updated dependencies [fce6b5d]
- Updated dependencies [993e979]
- Updated dependencies [26c825b]
- Updated dependencies [7fa207d]
- Updated dependencies [e03455d]
- Updated dependencies [82fff79]
- Updated dependencies [1f4734f]
- Updated dependencies [10d2236]
- Updated dependencies [03518f9]
- Updated dependencies [74e6722]
- Updated dependencies [c53f09a]
- Updated dependencies [c53f09a]
- Updated dependencies [ef868ca]
- Updated dependencies [df9a614]
- Updated dependencies [e3e851c]
- Updated dependencies [95ec1c8]
- Updated dependencies [4a5de1f]
- Updated dependencies [ed19c31]
- Updated dependencies [d160cc7]
- Updated dependencies [fee34ce]
- Updated dependencies [cb5fdf1]
- Updated dependencies [02af1a8]
- Updated dependencies [665d064]
- Updated dependencies [473324b]
- Updated dependencies [04bc38c]
- Updated dependencies [0813d82]
- Updated dependencies [0bfec26]
- Updated dependencies [6909a7c]
- Updated dependencies [d46c282]
- Updated dependencies [d46c282]
- Updated dependencies [d1db91b]
- Updated dependencies [c45c2a7]
- Updated dependencies [55a9464]
- Updated dependencies [2c2b4c2]
- Updated dependencies [628b793]
- Updated dependencies [1431528]
- Updated dependencies [9cb88b1]
- Updated dependencies [bd03b6f]
- Updated dependencies [7502a2a]
- Updated dependencies [eb15d11]
- Updated dependencies [33f5030]
- Updated dependencies [c83d069]
- Updated dependencies [28ef2dd]
- Updated dependencies [0b56e1e]
- Updated dependencies [d431a0f]
- Updated dependencies [a776f30]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
- Updated dependencies [48d1f19]
- Updated dependencies [60b83a0]
  - @olympus-ai/api@5.0.0
  - @olympus-ai/vault@5.0.0
  - @olympus-ai/core@5.0.0
  - @olympus-ai/integrity@5.0.0
  - @olympus-ai/sandbox@5.0.0
  - @olympus-ai/adapters@5.0.0
  - @olympus-ai/driver-claude-code@5.0.0
  - @olympus-ai/compiler@5.0.0

## 5.0.0-rc.1

### Patch Changes

- Updated dependencies [cc8ce88]
- Updated dependencies [96924ab]
  - @olympus-ai/adapters@5.0.0-rc.1
  - @olympus-ai/api@5.0.0-rc.1
  - @olympus-ai/integrity@5.0.0-rc.1
  - @olympus-ai/vault@5.0.0-rc.1
  - @olympus-ai/core@5.0.0-rc.1
  - @olympus-ai/sandbox@5.0.0-rc.1
  - @olympus-ai/driver-claude-code@5.0.0-rc.1
  - @olympus-ai/compiler@5.0.0-rc.1

## 5.0.0-rc.0

### Minor Changes

- 809dac5: Property checks (R25). `CheckKind` gains `'property'`. A `PropertyCheckSpec` names locked property files, declares what it does on the base, and pins a seed and a case count. `AdapterSet.property` holds fast-check 4 beside vitest 4, or null. The runtime runs a property check under the base's vitest, with its own preload ahead of it. The preload sets the pinned seed and case count, and every property reports from the `fc.assert` call that registered it. A check is refused in five cases: the set has no slot, a file registers no property, a property runs fewer cases than pinned, it runs on another seed, or it does not report. `CheckResult.property` records the seed, the cases run, and the shrunk counterexample. The test drafter may draft a property check, and its role says how. Policy gains `propertyPerAuthorizationRule`, false when absent. When it is set, every authorization rule needs a required property check naming it in `deniesRule`, beside its denial check. Corpus v2 adds `edge-case-only` and a `line-with-properties` arm.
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
- 74e6722: R54: the relay prices `claude-fable-5-2`, so a call naming it is metered
  instead of refused. The benchmark's model tier takes its corpus, tier, model
  and per-call limit from the environment, and `compareRuns` compares two
  committed model-tier results by a fixed rule: the candidate replaces the
  baseline only when it is no worse in every arm and its run cost less.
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
- 6909a7c: R7: the false-done benchmark. `@olympus-ai/benchmark` holds corpus v1, a
  versioned and pinned set of seeded false-dones and clean controls, and runs
  them through the real line with scripted seats (the deterministic tier) and
  through a real driver alone and a real critic (the model tier). It reports
  the detection and false-refusal rates as bounded proportions. `@olympus-ai/api`
  exports `boundTo`, so the benchmark's driver-alone arm meters its calls the
  way the line meters a task.

### Patch Changes

- b0a143a: Admission above L0 refuses when no readiness scan ran (A-R40-02). `AdmissionRefusal` gains `readiness-unscanned`; a run above L0 whose request carries no scan port, or whose record holds no scan, is refused at admission and on resume rather than admitted on the policy terms alone. The adapter-controls check now runs before the readiness check, so an L3 run lacking a control still names it. The benchmark passes its runs a declared L2 scan port.
- 0cc8f46: R10, the trust ratchet. Within a run, capability only narrows. Policy classifies sensitive paths by class (`sensitivePaths`), grants a role the classes it may read (`sensitiveGrants`, none by default), and declares per role a `narrowed` scope of tools, egress, and level ceiling, each refused at validation when wider than the role's own. The trigger policy names, per kind, a trust below which an admitted run is narrowed (`narrowBelow`). A run is narrowed at admission when its author is below that trust or a seated role holds a sensitive grant; one seating a role with no narrowed scope, or asking a level above a narrowed ceiling, is refused. Later input sources call `narrowRun`, which records `capability-narrowed`, commits `RunState.narrowed`, and only then releases the input into a request whose sandbox was built from the narrowed scope. The narrowing is never cleared, and every later exit reads its approval at the narrowed level. A sensitive path is left out of every tree a model is handed unless its role is granted the class in a run narrowed at admission; verification still sees the full tree, and a write to a sensitive path is refused. A policy with none of the new keys admits exactly as before.
- 6118b1e: R24, the target repository's instructions as granted context. At admission the runtime reads a fixed list from the base it snapshotted (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/*.md`, and each skill's `SKILL.md` under `.claude/skills/` and `.agents/skills/`) under R20's rules: a link or a non-regular entry, a file over 32 KiB, a set over 32 KiB, or bytes that are not UTF-8 refuse admission as `instructions-refused`, naming the file. `AdmissionRecord.repoInstructions` pins each file's path, SHA-256, text, and whether its front matter was dropped; front matter is never read. `ContextGrant` gains `'repo-instructions'`, allowed at `spec`, `plan`, `build`, and `review` and never at `test-design`, and `CapabilityScope.repoInstructions` grants it per role, `false` when absent. A granted seat at L0 to L2 receives the set first in its stable prefix, without any file a withheld sensitive class matches; above L2 the set narrows the run through `narrowRun` and arrives in the variable suffix. `runTask` takes a list of released inputs.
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
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- 4a5de1f: Drafting at `plan` (R5a, A-R5a-01 to A-R5a-06). A run admitted with `'draft'` for its task graph seats a planner at `plan`, under the role `planner`, with a critic under `plan-critic` and the rubric `plan.md`. The planner reads the locked spec and the repository, never the intent, and writes `.drafts/<run id>/graph.json`: build tasks only, each stating its `objective`. The runtime adds one review task over all of them, and the draft goes through `plan`'s gate under the drafted floor. The approved bytes are locked before any task exists.
  
  - core: `DraftStation` and `AgentStation` gain `plan`, with rows in `STATION_CONTRACTS`, `CRITIC_CONTRACTS`, `DRAFT_ROLES`, `DRAFT_STATIONS` and `SEAT_TASK_IDS`. `Task` gains `objective: string | null`. `PolicyDocument` gains `planning?: { maxBuildTasks, roles }` and the resolved `Policy.planning` is that or `null`; validation refuses zero tasks, an empty or repeated role list, a role with no scope at `build`, and a reviewing role. A rejection at `plan` carries notes, as at `spec`.
  - vault: `AdmissionRecord.artifacts.taskGraph` is `{ source: 'supplied', file }` or `{ source: 'drafted', bound }`. A record written before this holds the bare file and is read as supplied. Draft, critic, lock and rubric records accept `plan`.
  - api: `RequestedArtifacts.taskGraph` takes `'draft'`, refused under a policy with no `planning`. Admission reads the bound instead of a graph: every allowed role must be compiled, scoped at `build`, and admitted for the trigger, and the worst-case cost is the bound's, which is the figure approval is compared with. `DraftingDrivers` gains `planner` and `planCritic`, and the host's endpoint seats gain both. A builder is given its own task's objective and those of the tasks it depends on. The report shows each drafted task's objective. `parseDraftedGraph`, `boundGraph`, `graphDraftPath`, `taskGraphGrant` and `OBJECTIVE_MAX_BYTES` are exported.
  - cli: `create --draft-plan`, in place of `--graph`. `draft <run id> plan` prints the drafted graph.
  - compiler: the roles `planner` and `plan-critic` ship beside the others.
  - conformance: sixteen entries in `registry/planning.ts`, each shown failing with what it guards removed.
- eb15d11: Separation of duties across every seat (R9, A-R9-01).
  
  - `core`: `SeatRole`, `SeatIdentity`, and `ReviewSeatKind`; `ReviewSeat` carries a `kind` and records identities, role, driver, and model. `seatReviewer` takes the seat's kind and identities, refuses a reviewer that is an author's identity or whose role or driver was not recorded, and grades families as before. `REVIEWER_ROLE`, `SECURITY_REVIEWER_ROLE`, `securitySeatId`, `isSecuritySeat`, and `securitySeatContract`.
  - `vault`: `UsageRecord.driver`, refused when absent; a seat and a usage record committed before R9 read as not recorded.
  - `api`: `parseGraph` derives a security seat beside every review task and refuses a build task under a reviewing role; the line seats it under `security-reviewer` with the locked spec, the diff, and the evidence bundle alone; every usage record names its driver; the host seats the Codex driver where `FACTORY_CODEX_SEATS` names it, in its own image.
  - `compiler`: the `security-reviewer` role ships with the defaults.
  - `conformance`: five R9 assertions, one per new row of the matrix.
  - `cli`: tests follow the figure the extra seat adds. Test only.
  - `benchmark`: the approved figure is computed from the graph as admission binds it, so the security seat is counted; the deterministic result is unchanged.
- Updated dependencies [cf7b19f]
- Updated dependencies [e37aab6]
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [22079d2]
- Updated dependencies [22079d2]
- Updated dependencies [22079d2]
- Updated dependencies [22079d2]
- Updated dependencies [90779a3]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [3528016]
- Updated dependencies [0023602]
- Updated dependencies [2dc1f11]
- Updated dependencies [4cf6c6c]
- Updated dependencies [b0a143a]
- Updated dependencies [4fa60e3]
- Updated dependencies [b92b5a6]
- Updated dependencies [88ce19c]
- Updated dependencies [a00afa5]
- Updated dependencies [f07a3db]
- Updated dependencies [7c760a5]
- Updated dependencies [8110a86]
- Updated dependencies [e37aab6]
- Updated dependencies [4bf9487]
- Updated dependencies [4bf9487]
- Updated dependencies [4bf9487]
- Updated dependencies [2eef652]
- Updated dependencies [c14c11e]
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
- Updated dependencies [22079d2]
- Updated dependencies [329c049]
- Updated dependencies [329c049]
- Updated dependencies [90779a3]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [8ff05e9]
- Updated dependencies [80207e1]
- Updated dependencies [b1d0ae5]
- Updated dependencies [9a6d66e]
- Updated dependencies [c69f4dd]
- Updated dependencies [1471786]
- Updated dependencies [3d0f78f]
- Updated dependencies [7ae930c]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [0023602]
- Updated dependencies [6f1da42]
- Updated dependencies [6f1da42]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
- Updated dependencies [be3540f]
- Updated dependencies [be3540f]
- Updated dependencies [60b83a0]
- Updated dependencies [d039910]
- Updated dependencies [d039910]
- Updated dependencies [2dc1f11]
- Updated dependencies [2dc1f11]
- Updated dependencies [bc2ada7]
- Updated dependencies [bc2ada7]
- Updated dependencies [89d8200]
- Updated dependencies [89d8200]
- Updated dependencies [178d62a]
- Updated dependencies [074f916]
- Updated dependencies [6118b1e]
- Updated dependencies [809dac5]
- Updated dependencies [4dee3f1]
- Updated dependencies [999f431]
- Updated dependencies [1a34231]
- Updated dependencies [1a34231]
- Updated dependencies [832e0e7]
- Updated dependencies [958afa7]
- Updated dependencies [f2247ff]
- Updated dependencies [eab6a44]
- Updated dependencies [15fddaf]
- Updated dependencies [15fddaf]
- Updated dependencies [172c3cd]
- Updated dependencies [eb93b71]
- Updated dependencies [eb93b71]
- Updated dependencies [eb93b71]
- Updated dependencies [eb93b71]
- Updated dependencies [eb93b71]
- Updated dependencies [eb93b71]
- Updated dependencies [a206c51]
- Updated dependencies [3fde9eb]
- Updated dependencies [27b164d]
- Updated dependencies [7f3fe7a]
- Updated dependencies [7f3fe7a]
- Updated dependencies [01aedb5]
- Updated dependencies [fce6b5d]
- Updated dependencies [993e979]
- Updated dependencies [26c825b]
- Updated dependencies [7fa207d]
- Updated dependencies [e03455d]
- Updated dependencies [82fff79]
- Updated dependencies [1f4734f]
- Updated dependencies [10d2236]
- Updated dependencies [03518f9]
- Updated dependencies [74e6722]
- Updated dependencies [c53f09a]
- Updated dependencies [c53f09a]
- Updated dependencies [ef868ca]
- Updated dependencies [df9a614]
- Updated dependencies [e3e851c]
- Updated dependencies [95ec1c8]
- Updated dependencies [4a5de1f]
- Updated dependencies [ed19c31]
- Updated dependencies [d160cc7]
- Updated dependencies [fee34ce]
- Updated dependencies [cb5fdf1]
- Updated dependencies [02af1a8]
- Updated dependencies [665d064]
- Updated dependencies [473324b]
- Updated dependencies [04bc38c]
- Updated dependencies [0813d82]
- Updated dependencies [0bfec26]
- Updated dependencies [6909a7c]
- Updated dependencies [d46c282]
- Updated dependencies [d46c282]
- Updated dependencies [d1db91b]
- Updated dependencies [c45c2a7]
- Updated dependencies [55a9464]
- Updated dependencies [2c2b4c2]
- Updated dependencies [628b793]
- Updated dependencies [1431528]
- Updated dependencies [9cb88b1]
- Updated dependencies [bd03b6f]
- Updated dependencies [7502a2a]
- Updated dependencies [eb15d11]
- Updated dependencies [33f5030]
- Updated dependencies [c83d069]
- Updated dependencies [28ef2dd]
- Updated dependencies [0b56e1e]
- Updated dependencies [d431a0f]
- Updated dependencies [a776f30]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
- Updated dependencies [48d1f19]
- Updated dependencies [60b83a0]
  - @olympus-ai/api@5.0.0-rc.0
  - @olympus-ai/vault@5.0.0-rc.0
  - @olympus-ai/core@5.0.0-rc.0
  - @olympus-ai/integrity@5.0.0-rc.0
  - @olympus-ai/sandbox@5.0.0-rc.0
  - @olympus-ai/adapters@5.0.0-rc.0
  - @olympus-ai/driver-claude-code@5.0.0-rc.0
  - @olympus-ai/compiler@5.0.0-rc.0
