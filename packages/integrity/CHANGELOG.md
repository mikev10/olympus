# @olympus-ai/integrity

## 5.1.0

### Patch Changes

- @olympus-ai/core@5.1.0

## 5.0.1

### Patch Changes

- @olympus-ai/core@5.0.1

## 5.0.0

### Minor Changes

- 22079d2: A-P6-01: `CheckSpec.command` becomes an argument vector, `readonly [string,
  ...string[]]`, run exactly as pinned with no shell. A check that needs one
  names it, `['sh', '-c', '…']`. A manifest whose command is a string, an empty
  vector, a blank program, or holds a non-string argument is refused at
  admission naming the field (`not-argv` or `empty`). Pays
  `I5.check-command-has-a-grammar`.
- 90779a3: A-P8-01: `CheckResult` gains a required `expectation: ExpectationOutcome | null`.
  A behavioral check's exit code is the product's, which can be 0 while the output
  is wrong and non-zero because the scenario expects an error, so when a result
  carries an expectation it is the verdict and the exit code is evidence.
  `ExpectationOutcome` is `{ held: true }` or `{ held: false, mismatches }` with at
  least one mismatch, so the verdict and its evidence cannot disagree.
  
  `FailedCheck.cause` gains `'expectation'`. The verify station's gate moves to
  `requiredShortfall` in `packages/api/src/gate.ts`, exported, and fails a
  required check whose expectation did not hold whatever its exit code. Every
  check the S1 line runs records `expectation: null` and is judged exactly as
  before. The review seat's evidence facts carry `expectationHeld` beside each
  exit code, so a reviewer is not shown a product's 0 as a pass.
- 2eef652: Initial type contracts for the v2 runtime: runs and tasks, the driver contract,
  policy, stations, the Vault, integrity checks, the sandbox mount table, the
  trigger envelope, and stack adapters. Types only; no implementation.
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
- 809dac5: Property checks (R25). `CheckKind` gains `'property'`. A `PropertyCheckSpec` names locked property files, declares what it does on the base, and pins a seed and a case count. `AdapterSet.property` holds fast-check 4 beside vitest 4, or null. The runtime runs a property check under the base's vitest, with its own preload ahead of it. The preload sets the pinned seed and case count, and every property reports from the `fc.assert` call that registered it. A check is refused in five cases: the set has no slot, a file registers no property, a property runs fewer cases than pinned, it runs on another seed, or it does not report. `CheckResult.property` records the seed, the cases run, and the shrunk counterexample. The test drafter may draft a property check, and its role says how. Policy gains `propertyPerAuthorizationRule`, false when absent. When it is set, every authorization rule needs a required property check naming it in `deniesRule`, beside its denial check. Corpus v2 adds `edge-case-only` and a `line-with-properties` arm.
- 999f431: Finding outcomes, derived by the runtime (R28). The reviewer and the security seat now end with located findings (`category`, `path`, `line`), read strictly and recorded beside the seat's result; an unlocated finding is refused with its cause, an unreadable result is recorded as unreadable, and neither ever changes the task's status. A critic's finding names one of the draft's files. Both coverage adapters report each changed file's executed and unexecuted changed lines, and the evidence records them beside `coverageDelta`. A finding's outcome is a write-once runtime record: `resolved` by a covered merged change or by a changed and locked draft, or `dismissed` by a person with a cause and no text (`GET /findings`, `POST /findings/:id/dismiss`, `olympus findings`, `olympus dismiss-finding`); a finding with no record is open. R2 reports resolved, dismissed, and open per seat kind and per reviewer family, and says a code finding's resolved rate is unmeasured until a run records line coverage, which needs M3's coverage channel.
- 7fa207d: What a drafted check may be judged by (R44a, A-R44-01; #286, #67, #72, #66).
  
  **Breaking for a test drafter's role:** a drafted behavioral test reports a failed check by exiting with code 40, and only for the behavior it checks, never for a file that failed to load. Its `command` is `node`, `python`, `python3`, `sh` or `bash`, then the test's own path, then only files the repository already holds, reached through no linked directory. Any other program, a flag, inline code, a shell string, a program given as a path, another file before the test, or a file that is neither drafted nor in the repository is sent back, and so is a `command` on a file the repository's test framework runs as a suite. The shipped roles say so; a role a person edited needs the same change.
  
  **Changes what the base accepts:** a behavioral check that carries `failsWith` and is declared `'fails'` is accepted on the base only when it exits with that code. Any other non-zero exit, which is what a file that could not load and an error nothing caught both give, is a mismatch with the cause `did-not-load`. The runtime writes `failsWith: 40` into every behavioral check it builds from a draft. A supplied manifest's behavioral check that does not carry it is judged on its exit code, as before. A property check whose file reached no property is `did-not-load` too, whatever it exited with: a property file that imports a module the change will create at the top of its file no longer counts as failing on the base.
  
  - integrity: `BehavioralCheckSpec` gains `failsWith?: 40`, and the type `DeclaredFailureExit`.
  - api: `DECLARED_FAILURE_EXIT`; `parseManifest` refuses `failsWith` on any other kind and any other value; `parseDeclarations` holds a `command` to its shape; a drafted command's files and a framework-run file with a `command` are draft problems (`unreferenced`, `unbound`).
  - adapters: one matcher of the strictest rank changed for another, over a string, a boolean, `null`, or a number that is not zero, is no longer reported as weakened (`toBe(5)` to `toStrictEqual(5)`). Over anything else it still is.
  - compiler: the test drafter's role, so its hash.
  - conformance: five registry entries, among them a stop-injection matrix over drafting's persistence steps, each stop resumed from a runtime built anew.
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

### Patch Changes

- 8110a86: F3: the conformance kit and the invariant registry. `@olympus-ai/conformance`
  compiles annotated fixtures to prove that violations of I1-I10 fail to
  typecheck, runs repository-level checks for the rest, and maps every
  invariant and every capability claim to its assertions or to the unit that
  owes them. Every package gains a `lint` script under the single workspace
  ESLint configuration.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- fce6b5d: The enforcement record keeps its order, is read whole, and holds no credential a file was named for (R41).
  
  - Status, a retry, and outcomes take the latest decision from the order the Vault recorded, not from the time each carries, so a host clock that steps backward no longer shows an older failure (#164). A decision stored before the Vault kept that order is listed by its time, then its hash.
  - The Vault gains `readEvidence`, `readAdmission`, and `readViolations`, each finding a record whether or not run state references it. Outcomes counts a bundle written and never committed as an attempt with no verdict, reported as `safety.unjudgedAttempts` and left out of every rate, and names the stack of a run that was admitted and stopped before its first state (#59).
  - A resume gives a violation stored before a stop the decision it lacked, and adopts a bundle a stopped verify wrote instead of running the checks again, so one attempt is one bundle (#24).
  - A sandbox with an egress proxy is recorded when it starts (`egress-opened`) and when its verdicts are written (`egress-closed`, with the proxy's count). Outcomes reports a sandbox opened and never closed under `safety.egressNeverClosed` (#24). A sandbox whose provider returns no proxy log is not closed. An approval's wait is paired with its grant by the order recorded.
  - Where a run declares a secret scan, the names of the files a task changed go through it before any record names one. A name its rules match fails the task's gate as a new finding, and every record written holds the name with the secret's fingerprint in its place (#44). `SecurityScanner` gains an optional `secrets`; a secret scanner without it cannot scan names, and its task's attempt is spent rather than recorded.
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

- Updated dependencies [96924ab]
  - @olympus-ai/core@5.0.0-rc.1

## 5.0.0-rc.0

### Minor Changes

- 22079d2: A-P6-01: `CheckSpec.command` becomes an argument vector, `readonly [string,
  ...string[]]`, run exactly as pinned with no shell. A check that needs one
  names it, `['sh', '-c', '…']`. A manifest whose command is a string, an empty
  vector, a blank program, or holds a non-string argument is refused at
  admission naming the field (`not-argv` or `empty`). Pays
  `I5.check-command-has-a-grammar`.
- 90779a3: A-P8-01: `CheckResult` gains a required `expectation: ExpectationOutcome | null`.
  A behavioral check's exit code is the product's, which can be 0 while the output
  is wrong and non-zero because the scenario expects an error, so when a result
  carries an expectation it is the verdict and the exit code is evidence.
  `ExpectationOutcome` is `{ held: true }` or `{ held: false, mismatches }` with at
  least one mismatch, so the verdict and its evidence cannot disagree.
  
  `FailedCheck.cause` gains `'expectation'`. The verify station's gate moves to
  `requiredShortfall` in `packages/api/src/gate.ts`, exported, and fails a
  required check whose expectation did not hold whatever its exit code. Every
  check the S1 line runs records `expectation: null` and is judged exactly as
  before. The review seat's evidence facts carry `expectationHeld` beside each
  exit code, so a reviewer is not shown a product's 0 as a pass.
- 2eef652: Initial type contracts for the v2 runtime: runs and tasks, the driver contract,
  policy, stations, the Vault, integrity checks, the sandbox mount table, the
  trigger envelope, and stack adapters. Types only; no implementation.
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
- 809dac5: Property checks (R25). `CheckKind` gains `'property'`. A `PropertyCheckSpec` names locked property files, declares what it does on the base, and pins a seed and a case count. `AdapterSet.property` holds fast-check 4 beside vitest 4, or null. The runtime runs a property check under the base's vitest, with its own preload ahead of it. The preload sets the pinned seed and case count, and every property reports from the `fc.assert` call that registered it. A check is refused in five cases: the set has no slot, a file registers no property, a property runs fewer cases than pinned, it runs on another seed, or it does not report. `CheckResult.property` records the seed, the cases run, and the shrunk counterexample. The test drafter may draft a property check, and its role says how. Policy gains `propertyPerAuthorizationRule`, false when absent. When it is set, every authorization rule needs a required property check naming it in `deniesRule`, beside its denial check. Corpus v2 adds `edge-case-only` and a `line-with-properties` arm.
- 999f431: Finding outcomes, derived by the runtime (R28). The reviewer and the security seat now end with located findings (`category`, `path`, `line`), read strictly and recorded beside the seat's result; an unlocated finding is refused with its cause, an unreadable result is recorded as unreadable, and neither ever changes the task's status. A critic's finding names one of the draft's files. Both coverage adapters report each changed file's executed and unexecuted changed lines, and the evidence records them beside `coverageDelta`. A finding's outcome is a write-once runtime record: `resolved` by a covered merged change or by a changed and locked draft, or `dismissed` by a person with a cause and no text (`GET /findings`, `POST /findings/:id/dismiss`, `olympus findings`, `olympus dismiss-finding`); a finding with no record is open. R2 reports resolved, dismissed, and open per seat kind and per reviewer family, and says a code finding's resolved rate is unmeasured until a run records line coverage, which needs M3's coverage channel.
- 7fa207d: What a drafted check may be judged by (R44a, A-R44-01; #286, #67, #72, #66).
  
  **Breaking for a test drafter's role:** a drafted behavioral test reports a failed check by exiting with code 40, and only for the behavior it checks, never for a file that failed to load. Its `command` is `node`, `python`, `python3`, `sh` or `bash`, then the test's own path, then only files the repository already holds, reached through no linked directory. Any other program, a flag, inline code, a shell string, a program given as a path, another file before the test, or a file that is neither drafted nor in the repository is sent back, and so is a `command` on a file the repository's test framework runs as a suite. The shipped roles say so; a role a person edited needs the same change.
  
  **Changes what the base accepts:** a behavioral check that carries `failsWith` and is declared `'fails'` is accepted on the base only when it exits with that code. Any other non-zero exit, which is what a file that could not load and an error nothing caught both give, is a mismatch with the cause `did-not-load`. The runtime writes `failsWith: 40` into every behavioral check it builds from a draft. A supplied manifest's behavioral check that does not carry it is judged on its exit code, as before. A property check whose file reached no property is `did-not-load` too, whatever it exited with: a property file that imports a module the change will create at the top of its file no longer counts as failing on the base.
  
  - integrity: `BehavioralCheckSpec` gains `failsWith?: 40`, and the type `DeclaredFailureExit`.
  - api: `DECLARED_FAILURE_EXIT`; `parseManifest` refuses `failsWith` on any other kind and any other value; `parseDeclarations` holds a `command` to its shape; a drafted command's files and a framework-run file with a `command` are draft problems (`unreferenced`, `unbound`).
  - adapters: one matcher of the strictest rank changed for another, over a string, a boolean, `null`, or a number that is not zero, is no longer reported as weakened (`toBe(5)` to `toStrictEqual(5)`). Over anything else it still is.
  - compiler: the test drafter's role, so its hash.
  - conformance: five registry entries, among them a stop-injection matrix over drafting's persistence steps, each stop resumed from a runtime built anew.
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

### Patch Changes

- 8110a86: F3: the conformance kit and the invariant registry. `@olympus-ai/conformance`
  compiles annotated fixtures to prove that violations of I1-I10 fail to
  typecheck, runs repository-level checks for the rest, and maps every
  invariant and every capability claim to its assertions or to the unit that
  owes them. Every package gains a `lint` script under the single workspace
  ESLint configuration.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- fce6b5d: The enforcement record keeps its order, is read whole, and holds no credential a file was named for (R41).
  
  - Status, a retry, and outcomes take the latest decision from the order the Vault recorded, not from the time each carries, so a host clock that steps backward no longer shows an older failure (#164). A decision stored before the Vault kept that order is listed by its time, then its hash.
  - The Vault gains `readEvidence`, `readAdmission`, and `readViolations`, each finding a record whether or not run state references it. Outcomes counts a bundle written and never committed as an attempt with no verdict, reported as `safety.unjudgedAttempts` and left out of every rate, and names the stack of a run that was admitted and stopped before its first state (#59).
  - A resume gives a violation stored before a stop the decision it lacked, and adopts a bundle a stopped verify wrote instead of running the checks again, so one attempt is one bundle (#24).
  - A sandbox with an egress proxy is recorded when it starts (`egress-opened`) and when its verdicts are written (`egress-closed`, with the proxy's count). Outcomes reports a sandbox opened and never closed under `safety.egressNeverClosed` (#24). A sandbox whose provider returns no proxy log is not closed. An approval's wait is paired with its grant by the order recorded.
  - Where a run declares a secret scan, the names of the files a task changed go through it before any record names one. A name its rules match fails the task's gate as a new finding, and every record written holds the name with the secret's fingerprint in its place (#44). `SecurityScanner` gains an optional `secrets`; a secret scanner without it cannot scan names, and its task's attempt is spent rather than recorded.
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
