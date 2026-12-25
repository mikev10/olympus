# @olympus-ai/adapters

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

- @olympus-ai/core@5.1.0
  - @olympus-ai/integrity@5.1.0
  - @olympus-ai/sandbox@5.1.0

## 5.0.1

### Patch Changes

- 958a5e2: A change to a file a coding agent or an editor runs or obeys is a protected path touched, whatever the policy lists and whatever the stack: the exit it reaches waits for a person, who is told the path. The list is anything under `.claude/`, `.gemini/`, `.cursor/`, `.codex/`, `.agents/`, `.vscode/` or `.devcontainer/`; `.mcp.json`, `.devcontainer.json`, `*.code-workspace`, `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, `AGENTS.override.md`, `GEMINI.md` and `.cursorrules`; and Copilot's files under `.github/`, at any depth and in any letter case. A file one of those imports or runs is not followed. `@olympus-ai/adapters` exports the list as `AGENT_FILE_GLOBS` and `isAgentFile`. Two registry entries, `I3.agent-files-are-protected-paths` and `I3.repository-guard-covers-agent-files`, hold the line and this repository's guard to it.
- @olympus-ai/core@5.0.1
  - @olympus-ai/integrity@5.0.1
  - @olympus-ai/sandbox@5.0.1

## 5.0.0

### Minor Changes

- 2eef652: Initial type contracts for the v2 runtime: runs and tasks, the driver contract,
  policy, stations, the Vault, integrity checks, the sandbox mount table, the
  trigger envelope, and stack adapters. Types only; no implementation.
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
- 90779a3: P8 review fixes, from two external reviews of the adapters (codex and gemini),
  triaged in `docs/reviews/2026-09-21-P8-adapters-triage.md`.
  
  Reading a tree: a directory a config names must now be reached without passing
  through a symbolic link, checked component by component below the repository
  root — lexical containment read as inside the repository while `roots:
  ['<rootDir>/linked/tests']` enumerated a tree outside it. A vitest `include`
  pattern that climbs out of the repository or names an absolute path is refused,
  and the glob's results are checked for containment as well. A file is read in
  bounded steps so the cap holds while the bytes arrive rather than after they are
  all buffered. A special file where a config is expected is refused instead of
  being compared as unchanged.
  
  Coverage: the report may add obligations and never remove one. The denominator
  is the union of the report's statement lines and the executable lines read from
  the head tree, so an entry with an empty statement map, or one thinned by an
  `istanbul ignore` comment, no longer scores 100%. Executable lines follow
  istanbul's instrumenter rather than TypeScript's statement list: declarator
  initialisers, arrow expression bodies, and class property initialisers.
  
  Assertions: a negation removed is a weakening, not a strengthening, and a
  negated pair that is not identical is reported rather than reasoned about. An
  existence check turned into an equality is dropped only when the new expected
  value provably satisfies the old check. Narrowing the tolerance of a negated
  approximate matcher is reported, since it lets more values through. Whitespace
  is collapsed between tokens and never inside a literal. A subject's type
  arguments are part of the assertion, and a standalone `assertType` is one.
  
  Markers: a declarer is resolved through an import rename, a `.extend(...)`
  fixture binding, parentheses, and a string key, and a destructured `skip` is
  followed under the name it was given. A declarer that escapes into a value, or
  is selected by a computed key, is refused rather than reported as a file with no
  markers.
  
  Config reading: a config that imports repository code is refused, since that
  code runs when the framework loads the config and no config change is reported
  when it changes. A known default read more than once must be copied at every
  reference. A module that mentions `module` or `exports` outside its single
  export assignment is refused.
  
  Patterns: `testRegex` and the two ignore lists are compiled to a state machine
  and matched in one pass, so cost is the pattern's size times the path's length
  rather than a power of it. Backreferences and lookaround are refused; the
  nested-quantifier shapes that were refused before are matched safely now.
  
  `ExpectationOutcome`'s arms exclude each other's evidence and its tuple is
  readonly, so a held outcome carrying mismatches, and a failed one emptied with
  `pop`, are compile errors rather than merely unusual.
  
  Not from the reviews: a coverage report keyed by Windows paths is matched
  against its `sourceRoot` by separator rather than by host. `toPosix` converts
  the separator of the host doing the reading, so on Linux the prefix kept its
  backslashes and matched nothing, and the report was refused as one about
  another tree.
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
- adf5c9e: R13a: nightly checks without a model. Two job templates, `nightly-integrity` and `nightly-security`, run on a schedule instead of recording a candidate, and each writes one `NightlyRecord` beside the runs. The integrity job re-hashes every object the Vault holds, which the new `listObjects` lists. It also checks every ref and every in-flight run's locks, and compares R2's rates with the previous night's snapshot. The security job runs R17's scanners over the default branch's head under `deny-all`, and audits its npm or pnpm lockfile in a sandbox that can reach only the advisory host the policy names. A part that cannot finish is recorded as a refusal, never as finding nothing. Each finding becomes an `intake` candidate whose fields are typed under the `nightly-finding` schema, and drift that names a run goes into P14's record as `record-drift`. `GET /nightly` returns the records. `TriggerPolicy` gains an optional `nightly` block, `CandidateRecord` gains `schema`, and `TriggerDecision` gains the `job` outcome.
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
- 809dac5: Property checks (R25). `CheckKind` gains `'property'`. A `PropertyCheckSpec` names locked property files, declares what it does on the base, and pins a seed and a case count. `AdapterSet.property` holds fast-check 4 beside vitest 4, or null. The runtime runs a property check under the base's vitest, with its own preload ahead of it. The preload sets the pinned seed and case count, and every property reports from the `fc.assert` call that registered it. A check is refused in five cases: the set has no slot, a file registers no property, a property runs fewer cases than pinned, it runs on another seed, or it does not report. `CheckResult.property` records the seed, the cases run, and the shrunk counterexample. The test drafter may draft a property check, and its role says how. Policy gains `propertyPerAuthorizationRule`, false when absent. When it is set, every authorization rule needs a required property check naming it in `deniesRule`, beside its denial check. Corpus v2 adds `edge-case-only` and a `line-with-properties` arm.
- 999f431: Finding outcomes, derived by the runtime (R28). The reviewer and the security seat now end with located findings (`category`, `path`, `line`), read strictly and recorded beside the seat's result; an unlocated finding is refused with its cause, an unreadable result is recorded as unreadable, and neither ever changes the task's status. A critic's finding names one of the draft's files. Both coverage adapters report each changed file's executed and unexecuted changed lines, and the evidence records them beside `coverageDelta`. A finding's outcome is a write-once runtime record: `resolved` by a covered merged change or by a changed and locked draft, or `dismissed` by a person with a cause and no text (`GET /findings`, `POST /findings/:id/dismiss`, `olympus findings`, `olympus dismiss-finding`); a finding with no record is open. R2 reports resolved, dismissed, and open per seat kind and per reviewer family, and says a code finding's resolved rate is unmeasured until a run records line coverage, which needs M3's coverage channel.
- 1a34231: R29: a Python adapter set. pytest 8.4+ and 9, selected when `pyproject.toml` or a requirements file declares it and its version pinned by the lockfile, enumerates suites by pytest's own collection rules read statically and reads assertions, skip markers, and cases from a parse on the host; a config, conftest hook, or plugin that changes collection is refused, naming it. coverage.py's JSON report gives changed-line coverage. Python's config files are protected. `AdapterSet` names its dependency trees and its check image (A-R29-01); `DependencyInstaller.invocation` and `InstallRecord.invocation` become `steps` (A-R29-02), and uv (`uv.lock`) and pip (hashed `requirements.txt`) installs make a copied virtualenv and build nothing. Checks of a Python repository run in the image its install ran in, a task's writes to `.venv`, `site-packages`, or `__pycache__` are never carried, and readiness can clear a Python repository past L0.
- 1a34231: R29 review fixes: pytest and every Python install step start isolated (`-I`), so no file in the tree stands in for the runner; a conftest may hold fixtures and markers and no hook; a parametrize table the parse cannot count is refused; a rebound or redefined test, a skip by any alias or in any module, and every assertion argument that changes what passes are reported. `TestFrameworkAdapter` gains `skipSources(dir)`, the files whose skip markers tamper analysis reads.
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
- eab6a44: R34: dependencies installed by the runtime from the lockfile. Policy gains `installRegistries` (A-R34-01); adapters declare `DependencyInstaller` for npm and pnpm (A-R34-02); evidence and the base record carry an `InstallRecord`. Before the base run and before any check of a task, the runtime installs the tree's lockfile in a sandbox of its own, with egress to the granted registries alone and no lifecycle scripts, and the checks run over that install with no egress. A lockfile without hashes, several, an unsupported one, a manifest with none, or no registry granted is refused, naming the cause.
- fce6b5d: The enforcement record keeps its order, is read whole, and holds no credential a file was named for (R41).
  
  - Status, a retry, and outcomes take the latest decision from the order the Vault recorded, not from the time each carries, so a host clock that steps backward no longer shows an older failure (#164). A decision stored before the Vault kept that order is listed by its time, then its hash.
  - The Vault gains `readEvidence`, `readAdmission`, and `readViolations`, each finding a record whether or not run state references it. Outcomes counts a bundle written and never committed as an attempt with no verdict, reported as `safety.unjudgedAttempts` and left out of every rate, and names the stack of a run that was admitted and stopped before its first state (#59).
  - A resume gives a violation stored before a stop the decision it lacked, and adopts a bundle a stopped verify wrote instead of running the checks again, so one attempt is one bundle (#24).
  - A sandbox with an egress proxy is recorded when it starts (`egress-opened`) and when its verdicts are written (`egress-closed`, with the proxy's count). Outcomes reports a sandbox opened and never closed under `safety.egressNeverClosed` (#24). A sandbox whose provider returns no proxy log is not closed. An approval's wait is paired with its grant by the order recorded.
  - Where a run declares a secret scan, the names of the files a task changed go through it before any record names one. A name its rules match fails the task's gate as a new finding, and every record written holds the name with the secret's fingerprint in its place (#44). `SecurityScanner` gains an optional `secrets`; a secret scanner without it cannot scan names, and its task's attempt is spent rather than recorded.
- 26c825b: R43: a readiness scan installs as a run does. Every dependency tree the
  commit holds is removed, and the installer runs over a copy of the manifests
  and the lockfile with no lifecycle script, reaching only the hosts the
  policy's `installRegistries` names. `ScanOptions` takes one `registries` list
  and the `installers` to choose from; `pythonRegistries` is gone. An executed
  probe's evidence gains `refusedHosts`, the hosts its sandbox's proxy refused.
  The part of the install that needs no run moves from `api` to `adapters`
  (`planInstall`, `runInstall`, `installInput`, `lockedPackages`), and `api`
  still exports the names it exported before.
- 82fff79: npm and pnpm workspaces install from their root lockfile (R45, #138). A link is admitted only to a workspace member the lockfile declares, never under a name a package installed from the registry depends on, and never where the base's lockfile holds no such link, so a change cannot add a workspace package. Every manifest an install reads is a copy with its `scripts` removed, since npm runs a linked package's `prepare` despite `--ignore-scripts`; pnpm installs with `--config.hoist-workspace-packages=false`; a test runner that resolves out of the install is refused. `LockedPackage` gains `link`, `DependencyInstaller` gains `stripped`, and `InstallRecord` gains `links`. After the install, each package's own manifest is read and one that depends on a linked name is refused, since the lockfile's dependency fields are the change's to write; a declared link the install did not write is refused; a pnpm importer outside the tree is refused.
- 1f4734f: The nightly sweep audits Python lockfiles, and a scanner with no rule is refused before it scans (R47, #120, #97).
  
  - `uv.lock` and a hashed `requirements.txt` are audited by osv-scanner 2.2.2, pinned by digest, against `api.osv.dev`. `AuditStack` and the nightly record's audited stack gain `uv` and `pip`. The audit's sandbox holds the lockfile alone, so an `osv-scanner.toml` in the repository cannot suppress a finding, and a report that omits a package the lockfile pins is refused.
  - `DependencyAuditor` declares `advisoryHost`. A policy's `advisoryHost` may be `registry.npmjs.org` or `api.osv.dev`, and an audit whose policy names the other auditor's host is refused before a sandbox is provisioned.
  - `SecurityScanner` declares `rulesProblem`. A security check or a nightly scanner whose pinned rules hold no rule is refused: a manifest's check at admission, a policy file's nightly scanner at load, and any nightly scanner before its sandbox is provisioned. A gitleaks configuration with no rules and no `[extend] useDefault = true` used to complete with nothing found over any tree.
- df9a614: A build runs the locked acceptance tests in its own sandbox (R57, #220). The tree the builder is handed now holds the runtime's install of its lockfile, so the builder can run the tests offline. `verify` still judges over an install of its own. A write under Vite's cache, `node_modules/.vite` (`TOOL_CACHES`, `isToolCache`), is no longer recorded as a dependency-tree write. Every other write there still is. init's builder is granted `Bash`, and its role tells it to run the tests before it finishes. Three conformance entries hold these changes.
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
- 628b793: A security scan's coverage is held to what the tree holds, rule by rule and path by path, at the base, at `verify` and in the nightly sweep (R85, #345, #350, #351, #352).
  
  - A static-analysis scan runs the rules that parse a language and the rules that read any file as text (`regex`, `generic`, `none`) as two scans, and joins their findings. Every source file must be in the first one's account of what it scanned. A file only a text rule read is refused when a language rule could have read it, which the runtime asks of the scanner with a rule set of its own. A file no language rule can read, such as `.mts`, is held to any rule that read it. `SecurityScanner` gains `coverage`, and `semgrepParts` is exported.
  - Source is named by the file and no longer by a manifest: every file with one of the nine source extensions, in any case, and every other file whose first line is `#!` naming an interpreter the runtime knows, directly or through `env` with any of its options, whatever extension the file has. `stackSource` and `ScanOptions.stack` are removed; `SOURCE_EXTENSIONS` and `namesSourceInterpreter` are exported. A Node.js repository with a helper `.py` script is refused until its rules read Python.
  - `stackManifest` takes no argument: `init` writes the same rules on either stack, `no-eval` for `[javascript, typescript]`, a new `no-eval-python` for `[python]`, and the `.mts`/`.cts` rule, and `examples/run/verify.json` does the same. One rule for all three languages reads a `.py` file and matches nothing in it under the pinned Semgrep. A manifest written by an earlier `init` reads one stack's languages.
  - A secret scan is proved at the path of every file. The scanner first runs over a tree of the runtime's own that holds the proof secret at each path of the copy, beside the files R80 and R83 seed. A path that does not report it is refused, naming the scanner and a file of the tree. The copy that is scanned holds no seed. A path allowlist that hides any file the tree holds is now refused.
  - A file the default rules' own path allowlist hides, such as `go.sum`, a lockfile, or anything under `node_modules/`, is moved in the copy to `runtime-scan-set-aside/<number>`, scanned, and its finding reported at the file's own path. A tree whose root holds `runtime-scan-set-aside` is refused before the scan. `SCAN_SET_ASIDE_DIR` is exported.
  - A gitleaks rule under the id of a default rule is refused where rules are admitted, as is `[extend] disabledRules`, each read with its keys in any case, as gitleaks reads them; a configuration with two keys that differ only in case is refused. `SECRET_SCAN_DEFAULT_RULES` holds the 195 ids of the pinned image.
  - A scan is now two or three sandboxes where it was one, each bounded by the check's `timeoutMs`, and `ScanOutcome.egress` joins their logs. `unableToFind` takes the scanner and the findings.

### Patch Changes

- 22079d2: A-P6-04: `SandboxSpec` gains a required `user: { uid, gid }`, the user a
  container's commands run as. `LocalDockerProvider` passes `--user` and, on a
  Linux host, refuses a rw workspace that user cannot write, with the new
  refusal layer `user`, rather than mounting it and letting the task fail
  quietly. A malformed uid or gid is refused the same way. `StubSandboxProvider`
  declares that it ignores the user. The driver's test harness names the image's
  `node` user. Pays `I5.workspace-is-writable-by-the-task`.
- 8110a86: F3: the conformance kit and the invariant registry. `@olympus-ai/conformance`
  compiles annotated fixtures to prove that violations of I1-I10 fail to
  typecheck, runs repository-level checks for the rest, and maps every
  invariant and every capability claim to its assertions or to the unit that
  owes them. Every package gains a `lint` script under the single workspace
  ESLint configuration.
- a45452b: P11 review fixes. The probe's response limit is a deadline from the moment a
  request is sent, not a socket-idle timer a trickled body keeps resetting. The
  HTTP adapter fails an oversized response whatever the scenario expected of its
  body, refuses a scenario array with a hole in it, refuses an expected `json`
  that JSON cannot carry, and no longer reads a number past JSON's range as
  `null`. The probe's isolation assertion now inspects its PID namespace,
  `no-new-privileges`, and user, and checks for the product's file from inside
  the probe with a control, so a failed exec cannot pass for absence.
- 329c049: P7 review fixes (D-P7-10, D-P7-12). The adapters refuse a shadowed test
  declarer, follow or refuse every route to the test context's `skip`, and
  enumerate one case per row of a `.each` or `.for` table, refusing a table that
  is not a literal. `analyzeTamper` pairs skip markers within a file, and across
  files only for a rename or a move. `TamperOptions` gains `commands`: a changed
  file that the pinned argument vector names is a protected-path touch. Two
  known limits are registered as pending: `I3.unchanged-assertion-still-judges`
  (M3) and `I5.unanalysed-tests-are-not-reported-clean` (I1).
- 3d0f78f: R113: an allowlist cannot be satisfied by text a change writes beside a
  secret (#441). A gitleaks configuration with an allowlist whose
  `regexTarget` is `match`, in any case, is now refused where rules are
  admitted, as `line` is since R94: with a match target the allowlist reads
  the rule's whole match, which for a rule like `generic-api-key` holds the
  key's name. An allowlist with no target, `secret` or `""` reads the secret
  alone and is admitted; any other target, of any type, is refused.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- 7fa207d: What a drafted check may be judged by (R44a, A-R44-01; #286, #67, #72, #66).
  
  **Breaking for a test drafter's role:** a drafted behavioral test reports a failed check by exiting with code 40, and only for the behavior it checks, never for a file that failed to load. Its `command` is `node`, `python`, `python3`, `sh` or `bash`, then the test's own path, then only files the repository already holds, reached through no linked directory. Any other program, a flag, inline code, a shell string, a program given as a path, another file before the test, or a file that is neither drafted nor in the repository is sent back, and so is a `command` on a file the repository's test framework runs as a suite. The shipped roles say so; a role a person edited needs the same change.
  
  **Changes what the base accepts:** a behavioral check that carries `failsWith` and is declared `'fails'` is accepted on the base only when it exits with that code. Any other non-zero exit, which is what a file that could not load and an error nothing caught both give, is a mismatch with the cause `did-not-load`. The runtime writes `failsWith: 40` into every behavioral check it builds from a draft. A supplied manifest's behavioral check that does not carry it is judged on its exit code, as before. A property check whose file reached no property is `did-not-load` too, whatever it exited with: a property file that imports a module the change will create at the top of its file no longer counts as failing on the base.
  
  - integrity: `BehavioralCheckSpec` gains `failsWith?: 40`, and the type `DeclaredFailureExit`.
  - api: `DECLARED_FAILURE_EXIT`; `parseManifest` refuses `failsWith` on any other kind and any other value; `parseDeclarations` holds a `command` to its shape; a drafted command's files and a framework-run file with a `command` are draft problems (`unreferenced`, `unbound`).
  - adapters: one matcher of the strictest rank changed for another, over a string, a boolean, `null`, or a number that is not zero, is no longer reported as weakened (`toBe(5)` to `toStrictEqual(5)`). Over anything else it still is.
  - compiler: the test drafter's role, so its hash.
  - conformance: five registry entries, among them a stop-injection matrix over drafting's persistence steps, each stop resumed from a runtime built anew.
- 1431528: The nightly audit's sandbox asks the advisory host and nothing else (R87, #355). A report counts only where the sandbox's proxy recorded the advisory host reached, and the pnpm audit fetched pnpm from that same host before it asked anything. It now runs the pnpm that pnpm's own image holds, pinned by digest (`PNPM_AUDIT_IMAGE`), so its one connection is the advisory request; an assertion holds that image to the version and the binary the install's hashed package fetches. npm's audit no longer checks for a newer npm, which was a second request to the same host. Every auditor is run in Docker with its advisory host refused, and the connections it attempts are held to those its advisory request makes.
- 9cb88b1: R89: the install's plan refuses a tree it would install into when the tree
  holds a regular file (anything but a directory or a link) under a name its
  installer writes a dependency tree under (`node_modules` for npm and pnpm;
  `.venv`, `site-packages`, `__pycache__` for Python), at any depth and in any
  case, naming the first five paths and counting the rest (#365). A run is refused at
  admission as `not-installable`, and a readiness scan reports `build.install`
  as absent with the same reason, before any install runs. Before, the run was
  admitted and its install threw placing a tree over the file.
- c83d069: Static analysis reads each source file under a name its language rule parses (R93, #374). For the language rules' scan, a `.mts` or `.cts` file, an extension in upper or mixed case, and a script named by its first line are given, in the runtime's copy, their name with the extension Semgrep parses appended, and what the rules find is reported at the file's own path. A source file no language rule read is refused, whatever a text rule read, and a tree that already holds a name the runtime would give is refused. So is a source file whose first line names an interpreter of another language than its extension, or of two languages; `env`'s `--split-string=` and `-S` joined to other short options are now read. The scanner declaration's `coverage.every` is replaced by `coverage.parsedAs`, and `init` no longer writes a `regex` rule for `.mts` and `.cts`.
- 28ef2dd: R94: the secret scan reads the bytes of every path it proved (#375). The
  proof gitleaks runs over before a tree is scanned now holds each file's own
  bytes with the seeded secret after them, so a file gitleaks stops reading
  for its bytes no longer passes. gitleaks 8.21.2 reads a file 10,000 bytes at
  a time and stops at any read that starts with an archive's, a PDF's or a
  font's bytes; such a file is cut, in the runtime's copy, into windows of one
  read each, and a finding in one is reported at the file's own path and
  line. A link's target text is scanned and its finding reported at the
  link's path. A gitleaks configuration with an allowlist whose `regexTarget`
  is `line` is refused where rules are admitted. `SecurityScanner.proof`
  gains `read`, the bytes the scanner reads at a time.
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

### Patch Changes

- Updated dependencies [cc8ce88]
- Updated dependencies [96924ab]
  - @olympus-ai/integrity@5.0.0-rc.1
  - @olympus-ai/core@5.0.0-rc.1
  - @olympus-ai/sandbox@5.0.0-rc.1

## 5.0.0-rc.0

### Minor Changes

- 2eef652: Initial type contracts for the v2 runtime: runs and tasks, the driver contract,
  policy, stations, the Vault, integrity checks, the sandbox mount table, the
  trigger envelope, and stack adapters. Types only; no implementation.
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
- 90779a3: P8 review fixes, from two external reviews of the adapters (codex and gemini),
  triaged in `docs/reviews/2026-09-21-P8-adapters-triage.md`.
  
  Reading a tree: a directory a config names must now be reached without passing
  through a symbolic link, checked component by component below the repository
  root — lexical containment read as inside the repository while `roots:
  ['<rootDir>/linked/tests']` enumerated a tree outside it. A vitest `include`
  pattern that climbs out of the repository or names an absolute path is refused,
  and the glob's results are checked for containment as well. A file is read in
  bounded steps so the cap holds while the bytes arrive rather than after they are
  all buffered. A special file where a config is expected is refused instead of
  being compared as unchanged.
  
  Coverage: the report may add obligations and never remove one. The denominator
  is the union of the report's statement lines and the executable lines read from
  the head tree, so an entry with an empty statement map, or one thinned by an
  `istanbul ignore` comment, no longer scores 100%. Executable lines follow
  istanbul's instrumenter rather than TypeScript's statement list: declarator
  initialisers, arrow expression bodies, and class property initialisers.
  
  Assertions: a negation removed is a weakening, not a strengthening, and a
  negated pair that is not identical is reported rather than reasoned about. An
  existence check turned into an equality is dropped only when the new expected
  value provably satisfies the old check. Narrowing the tolerance of a negated
  approximate matcher is reported, since it lets more values through. Whitespace
  is collapsed between tokens and never inside a literal. A subject's type
  arguments are part of the assertion, and a standalone `assertType` is one.
  
  Markers: a declarer is resolved through an import rename, a `.extend(...)`
  fixture binding, parentheses, and a string key, and a destructured `skip` is
  followed under the name it was given. A declarer that escapes into a value, or
  is selected by a computed key, is refused rather than reported as a file with no
  markers.
  
  Config reading: a config that imports repository code is refused, since that
  code runs when the framework loads the config and no config change is reported
  when it changes. A known default read more than once must be copied at every
  reference. A module that mentions `module` or `exports` outside its single
  export assignment is refused.
  
  Patterns: `testRegex` and the two ignore lists are compiled to a state machine
  and matched in one pass, so cost is the pattern's size times the path's length
  rather than a power of it. Backreferences and lookaround are refused; the
  nested-quantifier shapes that were refused before are matched safely now.
  
  `ExpectationOutcome`'s arms exclude each other's evidence and its tuple is
  readonly, so a held outcome carrying mismatches, and a failed one emptied with
  `pop`, are compile errors rather than merely unusual.
  
  Not from the reviews: a coverage report keyed by Windows paths is matched
  against its `sourceRoot` by separator rather than by host. `toPosix` converts
  the separator of the host doing the reading, so on Linux the prefix kept its
  backslashes and matched nothing, and the report was refused as one about
  another tree.
- adf5c9e: R13a: nightly checks without a model. Two job templates, `nightly-integrity` and `nightly-security`, run on a schedule instead of recording a candidate, and each writes one `NightlyRecord` beside the runs. The integrity job re-hashes every object the Vault holds, which the new `listObjects` lists. It also checks every ref and every in-flight run's locks, and compares R2's rates with the previous night's snapshot. The security job runs R17's scanners over the default branch's head under `deny-all`, and audits its npm or pnpm lockfile in a sandbox that can reach only the advisory host the policy names. A part that cannot finish is recorded as a refusal, never as finding nothing. Each finding becomes an `intake` candidate whose fields are typed under the `nightly-finding` schema, and drift that names a run goes into P14's record as `record-drift`. `GET /nightly` returns the records. `TriggerPolicy` gains an optional `nightly` block, `CandidateRecord` gains `schema`, and `TriggerDecision` gains the `job` outcome.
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
- 809dac5: Property checks (R25). `CheckKind` gains `'property'`. A `PropertyCheckSpec` names locked property files, declares what it does on the base, and pins a seed and a case count. `AdapterSet.property` holds fast-check 4 beside vitest 4, or null. The runtime runs a property check under the base's vitest, with its own preload ahead of it. The preload sets the pinned seed and case count, and every property reports from the `fc.assert` call that registered it. A check is refused in five cases: the set has no slot, a file registers no property, a property runs fewer cases than pinned, it runs on another seed, or it does not report. `CheckResult.property` records the seed, the cases run, and the shrunk counterexample. The test drafter may draft a property check, and its role says how. Policy gains `propertyPerAuthorizationRule`, false when absent. When it is set, every authorization rule needs a required property check naming it in `deniesRule`, beside its denial check. Corpus v2 adds `edge-case-only` and a `line-with-properties` arm.
- 999f431: Finding outcomes, derived by the runtime (R28). The reviewer and the security seat now end with located findings (`category`, `path`, `line`), read strictly and recorded beside the seat's result; an unlocated finding is refused with its cause, an unreadable result is recorded as unreadable, and neither ever changes the task's status. A critic's finding names one of the draft's files. Both coverage adapters report each changed file's executed and unexecuted changed lines, and the evidence records them beside `coverageDelta`. A finding's outcome is a write-once runtime record: `resolved` by a covered merged change or by a changed and locked draft, or `dismissed` by a person with a cause and no text (`GET /findings`, `POST /findings/:id/dismiss`, `olympus findings`, `olympus dismiss-finding`); a finding with no record is open. R2 reports resolved, dismissed, and open per seat kind and per reviewer family, and says a code finding's resolved rate is unmeasured until a run records line coverage, which needs M3's coverage channel.
- 1a34231: R29: a Python adapter set. pytest 8.4+ and 9, selected when `pyproject.toml` or a requirements file declares it and its version pinned by the lockfile, enumerates suites by pytest's own collection rules read statically and reads assertions, skip markers, and cases from a parse on the host; a config, conftest hook, or plugin that changes collection is refused, naming it. coverage.py's JSON report gives changed-line coverage. Python's config files are protected. `AdapterSet` names its dependency trees and its check image (A-R29-01); `DependencyInstaller.invocation` and `InstallRecord.invocation` become `steps` (A-R29-02), and uv (`uv.lock`) and pip (hashed `requirements.txt`) installs make a copied virtualenv and build nothing. Checks of a Python repository run in the image its install ran in, a task's writes to `.venv`, `site-packages`, or `__pycache__` are never carried, and readiness can clear a Python repository past L0.
- 1a34231: R29 review fixes: pytest and every Python install step start isolated (`-I`), so no file in the tree stands in for the runner; a conftest may hold fixtures and markers and no hook; a parametrize table the parse cannot count is refused; a rebound or redefined test, a skip by any alias or in any module, and every assertion argument that changes what passes are reported. `TestFrameworkAdapter` gains `skipSources(dir)`, the files whose skip markers tamper analysis reads.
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
- eab6a44: R34: dependencies installed by the runtime from the lockfile. Policy gains `installRegistries` (A-R34-01); adapters declare `DependencyInstaller` for npm and pnpm (A-R34-02); evidence and the base record carry an `InstallRecord`. Before the base run and before any check of a task, the runtime installs the tree's lockfile in a sandbox of its own, with egress to the granted registries alone and no lifecycle scripts, and the checks run over that install with no egress. A lockfile without hashes, several, an unsupported one, a manifest with none, or no registry granted is refused, naming the cause.
- fce6b5d: The enforcement record keeps its order, is read whole, and holds no credential a file was named for (R41).
  
  - Status, a retry, and outcomes take the latest decision from the order the Vault recorded, not from the time each carries, so a host clock that steps backward no longer shows an older failure (#164). A decision stored before the Vault kept that order is listed by its time, then its hash.
  - The Vault gains `readEvidence`, `readAdmission`, and `readViolations`, each finding a record whether or not run state references it. Outcomes counts a bundle written and never committed as an attempt with no verdict, reported as `safety.unjudgedAttempts` and left out of every rate, and names the stack of a run that was admitted and stopped before its first state (#59).
  - A resume gives a violation stored before a stop the decision it lacked, and adopts a bundle a stopped verify wrote instead of running the checks again, so one attempt is one bundle (#24).
  - A sandbox with an egress proxy is recorded when it starts (`egress-opened`) and when its verdicts are written (`egress-closed`, with the proxy's count). Outcomes reports a sandbox opened and never closed under `safety.egressNeverClosed` (#24). A sandbox whose provider returns no proxy log is not closed. An approval's wait is paired with its grant by the order recorded.
  - Where a run declares a secret scan, the names of the files a task changed go through it before any record names one. A name its rules match fails the task's gate as a new finding, and every record written holds the name with the secret's fingerprint in its place (#44). `SecurityScanner` gains an optional `secrets`; a secret scanner without it cannot scan names, and its task's attempt is spent rather than recorded.
- 26c825b: R43: a readiness scan installs as a run does. Every dependency tree the
  commit holds is removed, and the installer runs over a copy of the manifests
  and the lockfile with no lifecycle script, reaching only the hosts the
  policy's `installRegistries` names. `ScanOptions` takes one `registries` list
  and the `installers` to choose from; `pythonRegistries` is gone. An executed
  probe's evidence gains `refusedHosts`, the hosts its sandbox's proxy refused.
  The part of the install that needs no run moves from `api` to `adapters`
  (`planInstall`, `runInstall`, `installInput`, `lockedPackages`), and `api`
  still exports the names it exported before.
- 82fff79: npm and pnpm workspaces install from their root lockfile (R45, #138). A link is admitted only to a workspace member the lockfile declares, never under a name a package installed from the registry depends on, and never where the base's lockfile holds no such link, so a change cannot add a workspace package. Every manifest an install reads is a copy with its `scripts` removed, since npm runs a linked package's `prepare` despite `--ignore-scripts`; pnpm installs with `--config.hoist-workspace-packages=false`; a test runner that resolves out of the install is refused. `LockedPackage` gains `link`, `DependencyInstaller` gains `stripped`, and `InstallRecord` gains `links`. After the install, each package's own manifest is read and one that depends on a linked name is refused, since the lockfile's dependency fields are the change's to write; a declared link the install did not write is refused; a pnpm importer outside the tree is refused.
- 1f4734f: The nightly sweep audits Python lockfiles, and a scanner with no rule is refused before it scans (R47, #120, #97).
  
  - `uv.lock` and a hashed `requirements.txt` are audited by osv-scanner 2.2.2, pinned by digest, against `api.osv.dev`. `AuditStack` and the nightly record's audited stack gain `uv` and `pip`. The audit's sandbox holds the lockfile alone, so an `osv-scanner.toml` in the repository cannot suppress a finding, and a report that omits a package the lockfile pins is refused.
  - `DependencyAuditor` declares `advisoryHost`. A policy's `advisoryHost` may be `registry.npmjs.org` or `api.osv.dev`, and an audit whose policy names the other auditor's host is refused before a sandbox is provisioned.
  - `SecurityScanner` declares `rulesProblem`. A security check or a nightly scanner whose pinned rules hold no rule is refused: a manifest's check at admission, a policy file's nightly scanner at load, and any nightly scanner before its sandbox is provisioned. A gitleaks configuration with no rules and no `[extend] useDefault = true` used to complete with nothing found over any tree.
- df9a614: A build runs the locked acceptance tests in its own sandbox (R57, #220). The tree the builder is handed now holds the runtime's install of its lockfile, so the builder can run the tests offline. `verify` still judges over an install of its own. A write under Vite's cache, `node_modules/.vite` (`TOOL_CACHES`, `isToolCache`), is no longer recorded as a dependency-tree write. Every other write there still is. init's builder is granted `Bash`, and its role tells it to run the tests before it finishes. Three conformance entries hold these changes.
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
- 628b793: A security scan's coverage is held to what the tree holds, rule by rule and path by path, at the base, at `verify` and in the nightly sweep (R85, #345, #350, #351, #352).
  
  - A static-analysis scan runs the rules that parse a language and the rules that read any file as text (`regex`, `generic`, `none`) as two scans, and joins their findings. Every source file must be in the first one's account of what it scanned. A file only a text rule read is refused when a language rule could have read it, which the runtime asks of the scanner with a rule set of its own. A file no language rule can read, such as `.mts`, is held to any rule that read it. `SecurityScanner` gains `coverage`, and `semgrepParts` is exported.
  - Source is named by the file and no longer by a manifest: every file with one of the nine source extensions, in any case, and every other file whose first line is `#!` naming an interpreter the runtime knows, directly or through `env` with any of its options, whatever extension the file has. `stackSource` and `ScanOptions.stack` are removed; `SOURCE_EXTENSIONS` and `namesSourceInterpreter` are exported. A Node.js repository with a helper `.py` script is refused until its rules read Python.
  - `stackManifest` takes no argument: `init` writes the same rules on either stack, `no-eval` for `[javascript, typescript]`, a new `no-eval-python` for `[python]`, and the `.mts`/`.cts` rule, and `examples/run/verify.json` does the same. One rule for all three languages reads a `.py` file and matches nothing in it under the pinned Semgrep. A manifest written by an earlier `init` reads one stack's languages.
  - A secret scan is proved at the path of every file. The scanner first runs over a tree of the runtime's own that holds the proof secret at each path of the copy, beside the files R80 and R83 seed. A path that does not report it is refused, naming the scanner and a file of the tree. The copy that is scanned holds no seed. A path allowlist that hides any file the tree holds is now refused.
  - A file the default rules' own path allowlist hides, such as `go.sum`, a lockfile, or anything under `node_modules/`, is moved in the copy to `runtime-scan-set-aside/<number>`, scanned, and its finding reported at the file's own path. A tree whose root holds `runtime-scan-set-aside` is refused before the scan. `SCAN_SET_ASIDE_DIR` is exported.
  - A gitleaks rule under the id of a default rule is refused where rules are admitted, as is `[extend] disabledRules`, each read with its keys in any case, as gitleaks reads them; a configuration with two keys that differ only in case is refused. `SECRET_SCAN_DEFAULT_RULES` holds the 195 ids of the pinned image.
  - A scan is now two or three sandboxes where it was one, each bounded by the check's `timeoutMs`, and `ScanOutcome.egress` joins their logs. `unableToFind` takes the scanner and the findings.

### Patch Changes

- 22079d2: A-P6-04: `SandboxSpec` gains a required `user: { uid, gid }`, the user a
  container's commands run as. `LocalDockerProvider` passes `--user` and, on a
  Linux host, refuses a rw workspace that user cannot write, with the new
  refusal layer `user`, rather than mounting it and letting the task fail
  quietly. A malformed uid or gid is refused the same way. `StubSandboxProvider`
  declares that it ignores the user. The driver's test harness names the image's
  `node` user. Pays `I5.workspace-is-writable-by-the-task`.
- 8110a86: F3: the conformance kit and the invariant registry. `@olympus-ai/conformance`
  compiles annotated fixtures to prove that violations of I1-I10 fail to
  typecheck, runs repository-level checks for the rest, and maps every
  invariant and every capability claim to its assertions or to the unit that
  owes them. Every package gains a `lint` script under the single workspace
  ESLint configuration.
- a45452b: P11 review fixes. The probe's response limit is a deadline from the moment a
  request is sent, not a socket-idle timer a trickled body keeps resetting. The
  HTTP adapter fails an oversized response whatever the scenario expected of its
  body, refuses a scenario array with a hole in it, refuses an expected `json`
  that JSON cannot carry, and no longer reads a number past JSON's range as
  `null`. The probe's isolation assertion now inspects its PID namespace,
  `no-new-privileges`, and user, and checks for the product's file from inside
  the probe with a control, so a failed exec cannot pass for absence.
- 329c049: P7 review fixes (D-P7-10, D-P7-12). The adapters refuse a shadowed test
  declarer, follow or refuse every route to the test context's `skip`, and
  enumerate one case per row of a `.each` or `.for` table, refusing a table that
  is not a literal. `analyzeTamper` pairs skip markers within a file, and across
  files only for a rename or a move. `TamperOptions` gains `commands`: a changed
  file that the pinned argument vector names is a protected-path touch. Two
  known limits are registered as pending: `I3.unchanged-assertion-still-judges`
  (M3) and `I5.unanalysed-tests-are-not-reported-clean` (I1).
- 3d0f78f: R113: an allowlist cannot be satisfied by text a change writes beside a
  secret (#441). A gitleaks configuration with an allowlist whose
  `regexTarget` is `match`, in any case, is now refused where rules are
  admitted, as `line` is since R94: with a match target the allowlist reads
  the rule's whole match, which for a rule like `generic-api-key` holds the
  key's name. An allowlist with no target, `secret` or `""` reads the secret
  alone and is admitted; any other target, of any type, is refused.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- 7fa207d: What a drafted check may be judged by (R44a, A-R44-01; #286, #67, #72, #66).
  
  **Breaking for a test drafter's role:** a drafted behavioral test reports a failed check by exiting with code 40, and only for the behavior it checks, never for a file that failed to load. Its `command` is `node`, `python`, `python3`, `sh` or `bash`, then the test's own path, then only files the repository already holds, reached through no linked directory. Any other program, a flag, inline code, a shell string, a program given as a path, another file before the test, or a file that is neither drafted nor in the repository is sent back, and so is a `command` on a file the repository's test framework runs as a suite. The shipped roles say so; a role a person edited needs the same change.
  
  **Changes what the base accepts:** a behavioral check that carries `failsWith` and is declared `'fails'` is accepted on the base only when it exits with that code. Any other non-zero exit, which is what a file that could not load and an error nothing caught both give, is a mismatch with the cause `did-not-load`. The runtime writes `failsWith: 40` into every behavioral check it builds from a draft. A supplied manifest's behavioral check that does not carry it is judged on its exit code, as before. A property check whose file reached no property is `did-not-load` too, whatever it exited with: a property file that imports a module the change will create at the top of its file no longer counts as failing on the base.
  
  - integrity: `BehavioralCheckSpec` gains `failsWith?: 40`, and the type `DeclaredFailureExit`.
  - api: `DECLARED_FAILURE_EXIT`; `parseManifest` refuses `failsWith` on any other kind and any other value; `parseDeclarations` holds a `command` to its shape; a drafted command's files and a framework-run file with a `command` are draft problems (`unreferenced`, `unbound`).
  - adapters: one matcher of the strictest rank changed for another, over a string, a boolean, `null`, or a number that is not zero, is no longer reported as weakened (`toBe(5)` to `toStrictEqual(5)`). Over anything else it still is.
  - compiler: the test drafter's role, so its hash.
  - conformance: five registry entries, among them a stop-injection matrix over drafting's persistence steps, each stop resumed from a runtime built anew.
- 1431528: The nightly audit's sandbox asks the advisory host and nothing else (R87, #355). A report counts only where the sandbox's proxy recorded the advisory host reached, and the pnpm audit fetched pnpm from that same host before it asked anything. It now runs the pnpm that pnpm's own image holds, pinned by digest (`PNPM_AUDIT_IMAGE`), so its one connection is the advisory request; an assertion holds that image to the version and the binary the install's hashed package fetches. npm's audit no longer checks for a newer npm, which was a second request to the same host. Every auditor is run in Docker with its advisory host refused, and the connections it attempts are held to those its advisory request makes.
- 9cb88b1: R89: the install's plan refuses a tree it would install into when the tree
  holds a regular file (anything but a directory or a link) under a name its
  installer writes a dependency tree under (`node_modules` for npm and pnpm;
  `.venv`, `site-packages`, `__pycache__` for Python), at any depth and in any
  case, naming the first five paths and counting the rest (#365). A run is refused at
  admission as `not-installable`, and a readiness scan reports `build.install`
  as absent with the same reason, before any install runs. Before, the run was
  admitted and its install threw placing a tree over the file.
- c83d069: Static analysis reads each source file under a name its language rule parses (R93, #374). For the language rules' scan, a `.mts` or `.cts` file, an extension in upper or mixed case, and a script named by its first line are given, in the runtime's copy, their name with the extension Semgrep parses appended, and what the rules find is reported at the file's own path. A source file no language rule read is refused, whatever a text rule read, and a tree that already holds a name the runtime would give is refused. So is a source file whose first line names an interpreter of another language than its extension, or of two languages; `env`'s `--split-string=` and `-S` joined to other short options are now read. The scanner declaration's `coverage.every` is replaced by `coverage.parsedAs`, and `init` no longer writes a `regex` rule for `.mts` and `.cts`.
- 28ef2dd: R94: the secret scan reads the bytes of every path it proved (#375). The
  proof gitleaks runs over before a tree is scanned now holds each file's own
  bytes with the seeded secret after them, so a file gitleaks stops reading
  for its bytes no longer passes. gitleaks 8.21.2 reads a file 10,000 bytes at
  a time and stops at any read that starts with an archive's, a PDF's or a
  font's bytes; such a file is cut, in the runtime's copy, into windows of one
  read each, and a finding in one is reported at the file's own path and
  line. A link's target text is scanned and its finding reported at the
  link's path. A gitleaks configuration with an allowlist whose `regexTarget`
  is `line` is refused where rules are admitted. `SecurityScanner.proof`
  gains `read`, the bytes the scanner reads at a time.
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
