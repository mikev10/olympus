# @olympus-ai/readiness

## 5.1.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [f53e3da]
  - @olympus-ai/adapters@5.1.0
  - @olympus-ai/core@5.1.0
  - @olympus-ai/sandbox@5.1.0

## 5.0.1

### Patch Changes

- Updated dependencies [958a5e2]
  - @olympus-ai/adapters@5.0.1
  - @olympus-ai/core@5.0.1
  - @olympus-ai/sandbox@5.0.1

## 5.0.0

### Minor Changes

- 9021655: R1: a new `readiness` package. `scan()` copies one repository's tree at one
  commit and runs seventeen probes over it. Most run in fresh sandboxes over that
  copy, and the rest are static reads or a caller-supplied branch-protection
  checker. The scan derives an autonomy ceiling of L0, L1, or L2 (never L3) and
  names the probe that holds it. `resolveWithReadiness()` applies that ceiling as
  the fourth term of the effective-level formula: it calls the policy engine
  unchanged and only ever refuses on top of the engine's own verdict. A refusal
  names every term that bound it (readiness, the global cap, the station cap, or
  the role ceiling) instead of a bare `exceeds-cap`. An unscanned repository
  passes `NOT_SCANNED`, which is an explicit state and never `undefined`.
  Nothing wires the ceiling into run creation yet.
- adf5c9e: R13a: nightly checks without a model. Two job templates, `nightly-integrity` and `nightly-security`, run on a schedule instead of recording a candidate, and each writes one `NightlyRecord` beside the runs. The integrity job re-hashes every object the Vault holds, which the new `listObjects` lists. It also checks every ref and every in-flight run's locks, and compares R2's rates with the previous night's snapshot. The security job runs R17's scanners over the default branch's head under `deny-all`, and audits its npm or pnpm lockfile in a sandbox that can reach only the advisory host the policy names. A part that cannot finish is recorded as a refusal, never as finding nothing. Each finding becomes an `intake` candidate whose fields are typed under the `nightly-finding` schema, and drift that names a run goes into P14's record as `record-drift`. `GET /nightly` returns the records. `TriggerPolicy` gains an optional `nightly` block, `CandidateRecord` gains `schema`, and `TriggerDecision` gains the `job` outcome.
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
- 1a34231: R29: a Python adapter set. pytest 8.4+ and 9, selected when `pyproject.toml` or a requirements file declares it and its version pinned by the lockfile, enumerates suites by pytest's own collection rules read statically and reads assertions, skip markers, and cases from a parse on the host; a config, conftest hook, or plugin that changes collection is refused, naming it. coverage.py's JSON report gives changed-line coverage. Python's config files are protected. `AdapterSet` names its dependency trees and its check image (A-R29-01); `DependencyInstaller.invocation` and `InstallRecord.invocation` become `steps` (A-R29-02), and uv (`uv.lock`) and pip (hashed `requirements.txt`) installs make a copied virtualenv and build nothing. Checks of a Python repository run in the image its install ran in, a task's writes to `.venv`, `site-packages`, or `__pycache__` are never carried, and readiness can clear a Python repository past L0.
- 993e979: `olympus-ai readiness` prints a summary in place of the raw report: the ceiling, the probe that holds it, every probe the ceiling reads that is not supported with the reason recorded, what to fix to reach each level above, and what admission does with the ceiling. Terminal control sequences in a probe's detail, which holds output of the scanned repository's own tools, are removed before it is printed. `--json` prints the report as before; a script that read the default output must add it (#142).
  
  The host sends the summary as a `summary` event before `report` on the readiness stream, derived by `summarize` in `@olympus-ai/readiness`. A host that sends none has its report printed in full, and the CLI says so.
  
  A `create` refused for its unapproved cost names, on each task's line, the model its first call runs on (`worstCase.tasks[].startingModel` in the refusal), and says how to lower the ceiling. The line printed when past runs are too few for a typical cost now says what is missing: "no typical cost yet", how many finished tasks it takes, and how many there are (#144).
  
  The CLI words a summary only when it is of the report that follows it: the same commit, ceiling, and holder, every gap a result the report holds as not supported, and every such result listed. Any other, or one that is not JSON, and the report is printed in full with a line on stderr. Text from the scanned repository, a task graph's ids and roles, and a security check's reason are printed without control sequences, control characters, Unicode format characters, or line separators.
- 26c825b: R43: a readiness scan installs as a run does. Every dependency tree the
  commit holds is removed, and the installer runs over a copy of the manifests
  and the lockfile with no lifecycle script, reaching only the hosts the
  policy's `installRegistries` names. `ScanOptions` takes one `registries` list
  and the `installers` to choose from; `pythonRegistries` is gone. An executed
  probe's evidence gains `refusedHosts`, the hosts its sandbox's proxy refused.
  The part of the install that needs no run moves from `api` to `adapters`
  (`planInstall`, `runInstall`, `installInput`, `lockedPackages`), and `api`
  still exports the names it exported before.

### Patch Changes

- 9021655: R1 review fixes. The tree copy refuses names that are not UTF-8, symlinks
  whose target could resolve outside the copy, and writes through a path the
  copy already holds, so the scan can no longer write outside its copy or read
  host files through a committed link. `testing.green-at-base` now requires at
  least one passed test and none failed, read from the runner's JSON report.
  `testing.coverage` requires an Istanbul report that measures at least one
  file, written to an output directory created empty for that run. The I2
  readiness fixture's title now says it checks shape, not provenance.
- 0cc8f46: R10, the trust ratchet. Within a run, capability only narrows. Policy classifies sensitive paths by class (`sensitivePaths`), grants a role the classes it may read (`sensitiveGrants`, none by default), and declares per role a `narrowed` scope of tools, egress, and level ceiling, each refused at validation when wider than the role's own. The trigger policy names, per kind, a trust below which an admitted run is narrowed (`narrowBelow`). A run is narrowed at admission when its author is below that trust or a seated role holds a sensitive grant; one seating a role with no narrowed scope, or asking a level above a narrowed ceiling, is refused. Later input sources call `narrowRun`, which records `capability-narrowed`, commits `RunState.narrowed`, and only then releases the input into a request whose sandbox was built from the narrowed scope. The narrowing is never cleared, and every later exit reads its approval at the narrowed level. A sensitive path is left out of every tree a model is handed unless its role is granted the class in a run narrowed at admission; verification still sees the full tree, and a write to a sensitive path is refused. A policy with none of the new keys admits exactly as before.
- 6118b1e: R24, the target repository's instructions as granted context. At admission the runtime reads a fixed list from the base it snapshotted (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/*.md`, and each skill's `SKILL.md` under `.claude/skills/` and `.agents/skills/`) under R20's rules: a link or a non-regular entry, a file over 32 KiB, a set over 32 KiB, or bytes that are not UTF-8 refuse admission as `instructions-refused`, naming the file. `AdmissionRecord.repoInstructions` pins each file's path, SHA-256, text, and whether its front matter was dropped; front matter is never read. `ContextGrant` gains `'repo-instructions'`, allowed at `spec`, `plan`, `build`, and `review` and never at `test-design`, and `CapabilityScope.repoInstructions` grants it per role, `false` when absent. A granted seat at L0 to L2 receives the set first in its stable prefix, without any file a withheld sensitive class matches; above L2 the set narrows the run through `narrowRun` and arrives in the variable suffix. `runTask` takes a list of released inputs.
- 1a34231: R29 review fixes: pytest and every Python install step start isolated (`-I`), so no file in the tree stands in for the runner; a conftest may hold fixtures and markers and no hook; a parametrize table the parse cannot count is refused; a rebound or redefined test, a skip by any alias or in any module, and every assertion argument that changes what passes are reported. `TestFrameworkAdapter` gains `skipSources(dir)`, the files whose skip markers tamper analysis reads.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- 01aedb5: R40 review fix (codex-2, gemini-1): every git read the readiness package
  makes passes `--no-replace-objects`, so a replace ref in the target
  repository cannot make a commit's name read as another tree between the base
  snapshot and the readiness scan.
- 9cb88b1: R89: the install's plan refuses a tree it would install into when the tree
  holds a regular file (anything but a directory or a link) under a name its
  installer writes a dependency tree under (`node_modules` for npm and pnpm;
  `.venv`, `site-packages`, `__pycache__` for Python), at any depth and in any
  case, naming the first five paths and counting the rest (#365). A run is refused at
  admission as `not-installable`, and a readiness scan reports `build.install`
  as absent with the same reason, before any install runs. Before, the run was
  admitted and its install threw placing a tree over the file.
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
- Updated dependencies [22079d2]
- Updated dependencies [329c049]
- Updated dependencies [329c049]
- Updated dependencies [90779a3]
- Updated dependencies [90779a3]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [3d0f78f]
- Updated dependencies [cc8ce88]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [0023602]
- Updated dependencies [6f1da42]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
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
- Updated dependencies [1a34231]
- Updated dependencies [1a34231]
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
- Updated dependencies [26c825b]
- Updated dependencies [7fa207d]
- Updated dependencies [e03455d]
- Updated dependencies [82fff79]
- Updated dependencies [1f4734f]
- Updated dependencies [03518f9]
- Updated dependencies [ef868ca]
- Updated dependencies [df9a614]
- Updated dependencies [e3e851c]
- Updated dependencies [4a5de1f]
- Updated dependencies [ed19c31]
- Updated dependencies [d160cc7]
- Updated dependencies [473324b]
- Updated dependencies [d46c282]
- Updated dependencies [d1db91b]
- Updated dependencies [c45c2a7]
- Updated dependencies [55a9464]
- Updated dependencies [2c2b4c2]
- Updated dependencies [628b793]
- Updated dependencies [1431528]
- Updated dependencies [9cb88b1]
- Updated dependencies [bd03b6f]
- Updated dependencies [eb15d11]
- Updated dependencies [c83d069]
- Updated dependencies [28ef2dd]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
- Updated dependencies [48d1f19]
- Updated dependencies [60b83a0]
  - @olympus-ai/core@5.0.0
  - @olympus-ai/sandbox@5.0.0
  - @olympus-ai/adapters@5.0.0

## 5.0.0-rc.1

### Patch Changes

- Updated dependencies [cc8ce88]
- Updated dependencies [96924ab]
  - @olympus-ai/adapters@5.0.0-rc.1
  - @olympus-ai/core@5.0.0-rc.1
  - @olympus-ai/sandbox@5.0.0-rc.1

## 5.0.0-rc.0

### Minor Changes

- 9021655: R1: a new `readiness` package. `scan()` copies one repository's tree at one
  commit and runs seventeen probes over it. Most run in fresh sandboxes over that
  copy, and the rest are static reads or a caller-supplied branch-protection
  checker. The scan derives an autonomy ceiling of L0, L1, or L2 (never L3) and
  names the probe that holds it. `resolveWithReadiness()` applies that ceiling as
  the fourth term of the effective-level formula: it calls the policy engine
  unchanged and only ever refuses on top of the engine's own verdict. A refusal
  names every term that bound it (readiness, the global cap, the station cap, or
  the role ceiling) instead of a bare `exceeds-cap`. An unscanned repository
  passes `NOT_SCANNED`, which is an explicit state and never `undefined`.
  Nothing wires the ceiling into run creation yet.
- adf5c9e: R13a: nightly checks without a model. Two job templates, `nightly-integrity` and `nightly-security`, run on a schedule instead of recording a candidate, and each writes one `NightlyRecord` beside the runs. The integrity job re-hashes every object the Vault holds, which the new `listObjects` lists. It also checks every ref and every in-flight run's locks, and compares R2's rates with the previous night's snapshot. The security job runs R17's scanners over the default branch's head under `deny-all`, and audits its npm or pnpm lockfile in a sandbox that can reach only the advisory host the policy names. A part that cannot finish is recorded as a refusal, never as finding nothing. Each finding becomes an `intake` candidate whose fields are typed under the `nightly-finding` schema, and drift that names a run goes into P14's record as `record-drift`. `GET /nightly` returns the records. `TriggerPolicy` gains an optional `nightly` block, `CandidateRecord` gains `schema`, and `TriggerDecision` gains the `job` outcome.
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
- 1a34231: R29: a Python adapter set. pytest 8.4+ and 9, selected when `pyproject.toml` or a requirements file declares it and its version pinned by the lockfile, enumerates suites by pytest's own collection rules read statically and reads assertions, skip markers, and cases from a parse on the host; a config, conftest hook, or plugin that changes collection is refused, naming it. coverage.py's JSON report gives changed-line coverage. Python's config files are protected. `AdapterSet` names its dependency trees and its check image (A-R29-01); `DependencyInstaller.invocation` and `InstallRecord.invocation` become `steps` (A-R29-02), and uv (`uv.lock`) and pip (hashed `requirements.txt`) installs make a copied virtualenv and build nothing. Checks of a Python repository run in the image its install ran in, a task's writes to `.venv`, `site-packages`, or `__pycache__` are never carried, and readiness can clear a Python repository past L0.
- 993e979: `olympus-ai readiness` prints a summary in place of the raw report: the ceiling, the probe that holds it, every probe the ceiling reads that is not supported with the reason recorded, what to fix to reach each level above, and what admission does with the ceiling. Terminal control sequences in a probe's detail, which holds output of the scanned repository's own tools, are removed before it is printed. `--json` prints the report as before; a script that read the default output must add it (#142).
  
  The host sends the summary as a `summary` event before `report` on the readiness stream, derived by `summarize` in `@olympus-ai/readiness`. A host that sends none has its report printed in full, and the CLI says so.
  
  A `create` refused for its unapproved cost names, on each task's line, the model its first call runs on (`worstCase.tasks[].startingModel` in the refusal), and says how to lower the ceiling. The line printed when past runs are too few for a typical cost now says what is missing: "no typical cost yet", how many finished tasks it takes, and how many there are (#144).
  
  The CLI words a summary only when it is of the report that follows it: the same commit, ceiling, and holder, every gap a result the report holds as not supported, and every such result listed. Any other, or one that is not JSON, and the report is printed in full with a line on stderr. Text from the scanned repository, a task graph's ids and roles, and a security check's reason are printed without control sequences, control characters, Unicode format characters, or line separators.
- 26c825b: R43: a readiness scan installs as a run does. Every dependency tree the
  commit holds is removed, and the installer runs over a copy of the manifests
  and the lockfile with no lifecycle script, reaching only the hosts the
  policy's `installRegistries` names. `ScanOptions` takes one `registries` list
  and the `installers` to choose from; `pythonRegistries` is gone. An executed
  probe's evidence gains `refusedHosts`, the hosts its sandbox's proxy refused.
  The part of the install that needs no run moves from `api` to `adapters`
  (`planInstall`, `runInstall`, `installInput`, `lockedPackages`), and `api`
  still exports the names it exported before.

### Patch Changes

- 9021655: R1 review fixes. The tree copy refuses names that are not UTF-8, symlinks
  whose target could resolve outside the copy, and writes through a path the
  copy already holds, so the scan can no longer write outside its copy or read
  host files through a committed link. `testing.green-at-base` now requires at
  least one passed test and none failed, read from the runner's JSON report.
  `testing.coverage` requires an Istanbul report that measures at least one
  file, written to an output directory created empty for that run. The I2
  readiness fixture's title now says it checks shape, not provenance.
- 0cc8f46: R10, the trust ratchet. Within a run, capability only narrows. Policy classifies sensitive paths by class (`sensitivePaths`), grants a role the classes it may read (`sensitiveGrants`, none by default), and declares per role a `narrowed` scope of tools, egress, and level ceiling, each refused at validation when wider than the role's own. The trigger policy names, per kind, a trust below which an admitted run is narrowed (`narrowBelow`). A run is narrowed at admission when its author is below that trust or a seated role holds a sensitive grant; one seating a role with no narrowed scope, or asking a level above a narrowed ceiling, is refused. Later input sources call `narrowRun`, which records `capability-narrowed`, commits `RunState.narrowed`, and only then releases the input into a request whose sandbox was built from the narrowed scope. The narrowing is never cleared, and every later exit reads its approval at the narrowed level. A sensitive path is left out of every tree a model is handed unless its role is granted the class in a run narrowed at admission; verification still sees the full tree, and a write to a sensitive path is refused. A policy with none of the new keys admits exactly as before.
- 6118b1e: R24, the target repository's instructions as granted context. At admission the runtime reads a fixed list from the base it snapshotted (`CLAUDE.md`, `AGENTS.md`, `.claude/rules/*.md`, and each skill's `SKILL.md` under `.claude/skills/` and `.agents/skills/`) under R20's rules: a link or a non-regular entry, a file over 32 KiB, a set over 32 KiB, or bytes that are not UTF-8 refuse admission as `instructions-refused`, naming the file. `AdmissionRecord.repoInstructions` pins each file's path, SHA-256, text, and whether its front matter was dropped; front matter is never read. `ContextGrant` gains `'repo-instructions'`, allowed at `spec`, `plan`, `build`, and `review` and never at `test-design`, and `CapabilityScope.repoInstructions` grants it per role, `false` when absent. A granted seat at L0 to L2 receives the set first in its stable prefix, without any file a withheld sensitive class matches; above L2 the set narrows the run through `narrowRun` and arrives in the variable suffix. `runTask` takes a list of released inputs.
- 1a34231: R29 review fixes: pytest and every Python install step start isolated (`-I`), so no file in the tree stands in for the runner; a conftest may hold fixtures and markers and no hook; a parametrize table the parse cannot count is refused; a rebound or redefined test, a skip by any alias or in any module, and every assertion argument that changes what passes are reported. `TestFrameworkAdapter` gains `skipSources(dir)`, the files whose skip markers tamper analysis reads.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- 01aedb5: R40 review fix (codex-2, gemini-1): every git read the readiness package
  makes passes `--no-replace-objects`, so a replace ref in the target
  repository cannot make a commit's name read as another tree between the base
  snapshot and the readiness scan.
- 9cb88b1: R89: the install's plan refuses a tree it would install into when the tree
  holds a regular file (anything but a directory or a link) under a name its
  installer writes a dependency tree under (`node_modules` for npm and pnpm;
  `.venv`, `site-packages`, `__pycache__` for Python), at any depth and in any
  case, naming the first five paths and counting the rest (#365). A run is refused at
  admission as `not-installable`, and a readiness scan reports `build.install`
  as absent with the same reason, before any install runs. Before, the run was
  admitted and its install threw placing a tree over the file.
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
- Updated dependencies [22079d2]
- Updated dependencies [329c049]
- Updated dependencies [329c049]
- Updated dependencies [90779a3]
- Updated dependencies [90779a3]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [3d0f78f]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [0023602]
- Updated dependencies [6f1da42]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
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
- Updated dependencies [1a34231]
- Updated dependencies [1a34231]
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
- Updated dependencies [26c825b]
- Updated dependencies [7fa207d]
- Updated dependencies [e03455d]
- Updated dependencies [82fff79]
- Updated dependencies [1f4734f]
- Updated dependencies [03518f9]
- Updated dependencies [ef868ca]
- Updated dependencies [df9a614]
- Updated dependencies [e3e851c]
- Updated dependencies [4a5de1f]
- Updated dependencies [ed19c31]
- Updated dependencies [d160cc7]
- Updated dependencies [473324b]
- Updated dependencies [d46c282]
- Updated dependencies [d1db91b]
- Updated dependencies [c45c2a7]
- Updated dependencies [55a9464]
- Updated dependencies [2c2b4c2]
- Updated dependencies [628b793]
- Updated dependencies [1431528]
- Updated dependencies [9cb88b1]
- Updated dependencies [bd03b6f]
- Updated dependencies [eb15d11]
- Updated dependencies [c83d069]
- Updated dependencies [28ef2dd]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
- Updated dependencies [48d1f19]
- Updated dependencies [60b83a0]
  - @olympus-ai/core@5.0.0-rc.0
  - @olympus-ai/sandbox@5.0.0-rc.0
  - @olympus-ai/adapters@5.0.0-rc.0
