# R50 — A runner the change cannot reach

**Unit:** R50 (M3, maintainer)
**Depends on:** R15 Acceptance checks run on the base before build, R29 Adapter sets beyond TypeScript, Python first
**Blocks:** nothing by the dependency table. R108 names this unit's runner as one of three routes it weighs, and the L3 canary needs the same runner.

A suite check is judged by a test framework. Three things about that
framework are the change's to choose today: which packages it is installed
from, some of the files its own process runs, and whether an exit code of 0
came with any test having run.

This unit takes those three away. The framework's packages at `verify` are
the ones the base pinned. A file the base's configuration tells the
framework's own process to run is a protected path, as the configuration
file already is. And a suite check passes on the runner's report of each
suite it was made to run, never on an exit code alone. A fourth deliverable
names what is still open as a control every stack lacks, so that no later
unit admits L3 without it.

Written by the amendment A-R50-01 (`docs/decisions/R50.md`), drafted by the
nightly agent and checked against the code on `v2` at dde52a9. The
`DECOMPOSITION.md` entry is binding where this spec is silent. The entry
also asks that a suite's verdict and a property check's reports be carried
out of the process the change's code runs in
([#216](https://github.com/mikev10/olympus/issues/216), and the third point
of #160). Nothing in the code does that, and nothing run for this spec
found a way to: "Where the unit stops for the maintainer" says what was
tried and what that half waits on.

---

## What the code holds, verified against it

Paths are under `packages/`.

| Input | Where it is | What it means here |
|---|---|---|
| At `verify` the runtime installs from the tree's lockfile, "the change's included", and replaces every dependency tree with that install | `api/src/line.ts:1888-1890` | the framework's bytes are verified against a hash, and the hash is in a file the change wrote |
| Which framework runs is read from the base | `api/src/verification.ts:80-86`; `api/src/line.ts:1892` | the kind and major are the base's; the packages are not held to it |
| A runner is refused only where its file is missing or is a link out of the install | `adapters/src/framework.ts:70-78` | nothing compares the framework's packages with the base's |
| The install already compares the tree's lockfile with the base's, for links | `api/src/install.ts:60`, `:124` | the precedent this unit follows |
| A locked package is a key, a hash and a link, with no edge to what it depends on | `adapters/src/types.ts:238-243` | what a framework depends on cannot be read from the contract as it is |
| A check's sandbox mounts the verified tree read-only with no network, and a property check's preload on a mount of its own beside it | `api/src/line.ts:1001-1005` | the runtime can already put a file of its own in a check's sandbox |
| A configuration file changed by the diff is a protected-path touch, and so is a file a pinned command names | `api/src/tamper.ts:172-177`; `adapters/src/config-files.ts:21` | `vitest.config.*` and `jest.config.*` are covered today |
| "Files a config names by path" are not listed, and are left to the policy's protected paths | `adapters/src/config-files.ts:7-10` | a `globalSetup` file is the change's to rewrite, unseen |
| A protected-path touch makes the station's exit wait for a person at every level | `core/src/station/machine.ts:148-151` | what "protected" buys here |
| The adapters read a runner's configuration without running it, and refuse a value they cannot resolve | `adapters/src/settings.ts:61`; `adapters/src/discovery.ts:42`, `:51`; `adapters/src/static.ts:18`, `:135`, `:289` | the reader this unit extends, and its rule for what it cannot read |
| The supported majors are vitest 3 and 4 and jest 29 and 30, each with rules copied from its own source | `adapters/src/versions.ts:16-17`, `:1-13` | a rule per major is how this package already works (D-P8-05) |
| A required check without an expectation passes on exit code 0 and a suite count | `api/src/gate.ts:18-35` | the runner's report is not read at the gate |
| The suite count is derived on the host from files, never from the run | `api/src/verification.ts:242-258`; `:57-70` | it says what the runner was made to load, not that anything ran |
| An acceptance check's runner writes a report of its own to a name with 16 random bytes in it, read back by a second command | `api/src/verification.ts:127-141`; `adapters/src/test-report.ts:52-54`, `:115` | the report exists for acceptance checks, and for no other kind (`verification.ts:131`) |
| That report is read for what a check did on the base, and nowhere at `verify` | `api/src/base.ts:64`; `api/src/gate.ts` reads no `tests` | the half of R60 this unit finishes |
| "A test runs in the runner's process and so can reach that file" | `adapters/src/test-report.ts:16-19` | R60 says so itself |
| The readiness scan already refuses an exit 0 with no readable report | `readiness/src/scan.ts:557`, `:634-636` | the scan is stricter than the gate |
| pytest is started in the install's interpreter, isolated, with plugin autoload off | `adapters/src/python/framework.ts:36`, `:45-46` | it still imports product modules into its one process |
| A failed check's cause is one of six | `core/src/station/types.ts:67` | none says "exited 0 and reported nothing" |
| L3 needs every control, and every set names `mutation` unavailable | `adapters/src/autonomy.ts:33-43`; `adapters/src/detect.ts:219` | where a control that is still missing is named |
| The pending entry this unit answers | `conformance/src/registry/i3.ts:322-344` | one of three pending under I3 (`conformance/pending-baseline.json`) |

## Run for this spec

On the host, outside any sandbox, with Node 22.23.5. None of it is in a
pinned image, and the unit's first step repeats each in the real sandbox.

| What was run | What it did |
|---|---|
| vitest 4.1.11, a configuration naming `globalSetup: ['./tools/gs.mjs']`, one failing test, with `--reporter=json --outputFile.json=<path>` | exit 1, and the report written |
| The same with `tools/gs.mjs` rewritten to `process.exit(0)` | exit 0, the `RUN` banner alone, and **no report file** |
| The same run under a preload that registers Node's module hooks in every process | the runner's process loaded one module of the tree through Node: the bundled configuration, written under `node_modules/.vite-temp/`. The `globalSetup` file, the test and the product module passed through no hook in any process |
| The same run under `strace -f`, counting who opened each file of the tree | two processes, the runner and one worker. The configuration, the `globalSetup` file, the test and the product module were each opened by a thread of the runner's own process. The worker opened none |
| pytest 9.1.1, one failing test importing a product module, with `--junitxml=<path>` | exit 1, and the report written |
| The same with the product module rewritten to `os._exit(0)` | exit 0, and **no report file** |

Two things follow. An exit 0 with nothing run leaves no report on either
runner, so a gate that needs the report refuses the plain form of both
routes. And vitest's own process reads every source file, the product's
included, to hand code to its worker, and evaluates what it runs itself
without Node's loader. So neither a preload nor a trace of what the process
opened can say which files it ran, and what its process runs has to be read
from its configuration.

## Where the entry and the code differ

- **"A runner provisioned outside the tree, or authenticated and held to
  the base."** Since R34 the runner is installed by the runtime and every
  package is verified against its hash, so it is authenticated. It is not
  held to the base: the lockfile it is installed from is the tree's. The
  fabricated launcher of #42's first route can no longer sit in the base's
  own `node_modules`, since nothing there is carried. What is left of that
  route is a change that pins the framework's packages differently.
- **"Every input its process loads."** The configuration file is a
  protected path already. What it names by path is not.
- **"R50's runner must also carry the verdict and the property reports out
  of that process"** (the backlog after R57). No part of the code does, and
  the runs above show why it is not a matter of where a file is put: in
  pytest the test and the product share the one process, and in vitest the
  worker that runs the product's code is what reports each result. That
  half is not specified here.
- **"The runner this unit builds is the one the scan's test probes use"**
  (D-A-BL-16). A scan reads the base alone, so there is no change whose
  pins or files could differ from it, and its probes already refuse an exit
  0 with no report. What a base's author can still do there is forge the
  report, which is the half above.

---

## Deliverables

- **The framework's packages are the base's.** At `verify`, the entries of
  the tree's lockfile that the test framework installs from, and every
  entry those depend on as the installer resolves them, are compared with
  the same set read from the base's lockfile. Where the two sets differ in
  any key or any hash, no suite check starts: each is recorded as
  unstarted, and the reason names the first entry that differs. The set is
  read from each lockfile on its own, so an entry the change adds where the
  framework would resolve it first is a difference. A security check and a
  behavioral check are not suite checks and still run.
- **How each installer's lockfile gives the set** is decided at start and
  recorded, one rule per installer the adapters declare. A lockfile that
  records what each package depends on gives the set by following those
  edges from the framework's entry. One that records none, a hashed
  `requirements.txt`, has no set smaller than the file: there every entry
  the base pinned must be unchanged, and the change may add entries. The
  unit says in the README what that leaves, which is a package the base
  did not pin that the interpreter loads by a convention of its own.
- **A file the framework's own process runs is a protected path.** The
  adapter reads the base's runner configuration as discovery reads it,
  without running it, and names two kinds of file: every module of the
  tree the configuration file imports, directly or through one it imports;
  and every file a setting names that the framework runs in its own
  process. Which settings those are is a rule per supported major, read
  from that major's published source at the unit's start and recorded with
  the file and line it was read from. For vitest it includes
  `globalSetup`, which the run above shows ending the runner's process.
  A reporter named by path, and jest's `globalSetup`, `globalTeardown` and
  reporters, are expected to be in it and are confirmed from the source
  before they are relied on. A change to a named file is reported with
  the protected paths the change touched, and the station's exit waits for
  a person, as it does for the configuration file today.
- **A configuration the adapter cannot read is refused, not guessed.** A
  setting of that rule whose value the parse cannot resolve, and an import
  whose target it cannot follow, refuse a suite check at admission with the
  discovery adapter's own `unresolvable-config`, naming the setting. A file
  named outside the repository is refused the same way.
- **A suite check passes on the runner's report.** Every suite check runs
  with the runner's built-in report written to a name the runtime chooses,
  as an acceptance check does today. A check passes only where that report
  shows each suite it was made to run as `passed`: each named test of an
  acceptance or a property check, and each suite the adapter enumerates in
  the tree for a unit check. An exit 0 with no report the runtime can read,
  with a suite missing from it, or with one that did not load, fails the
  check with a cause of its own. The base run reads a check declared to
  pass by the same rule, so both sides of the comparison are judged alike.
  The suite count stays what it is, derived on the host from files.
- **What is still open is a control every stack lacks.** Every adapter set
  names `suite-verdict` unavailable, with the reason: a suite's verdict is
  written by the process the change's code runs in. L3 is refused on every
  stack for it, as it is for `mutation`, and no set stops naming it until a
  unit can show the verdict is out of the change's reach.
- **The pending entry is replaced.** `I3.runner-process-loads-only-base-code`
  gives way to the live entries below and to one pending entry, narrower,
  for what this unit leaves: a verdict written where the change's code
  runs, and a file an installed package loads from the tree by a
  convention of its own. The I3 count in `pending-baseline.json` does not
  rise.

## Contract amendments, landed in this unit's pull request

- **A-R50-02:** `FailedCheck.cause` gains `'not-reported'`, in
  `packages/core/src/station/types.ts`: the check exited 0 and its
  runner's report does not show every suite it was made to run as passed.
  `CheckResult.tests`, in `packages/integrity/src/types.ts`, is filled for
  every suite check and not for an acceptance check alone; its type does
  not change, and its comment does.
- **A-R50-03:** `LockedPackage` gains the keys of the entries it depends
  on, as its installer resolves them, in `packages/adapters/src/types.ts`.
  Empty for a lockfile that records none.

`TestFrameworkAdapter`, `AdapterSet`, `CheckSpec`, `TamperReport`,
`EvidenceBundle`, `SandboxSpec` and the policy types stay as they are. The
reader of a configuration's own-process files is declared beside
`testReporter`, as R60's reporter was, and not on the adapter contract. A
need for any other change to a contract file stops the unit.

## Where the unit stops for the maintainer

- **A verdict the code under test cannot write (#216).** Not built. In
  every supported framework the process that runs the product's code is
  the one that says whether each test passed: the worker in vitest and
  jest, the one process in pytest. A report at a random name, a pipe, or a
  second process of the same user in the same container are all within
  that code's reach. Three directions were weighed and none is specified:
  a test of the runtime's own that must fail in every run, which catches a
  blanket forgery and not one that tells the runtime's test from the
  others; mutants of the product that the suite must kill, which is the
  pending `I3.unchanged-assertion-still-judges` and its own unit; and an
  acceptance test that reaches the product only across a boundary the
  runtime owns, which is what a behavioral scenario is and R76 wires. That
  half is a unit of its own, R136, which starts once this unit and R76
  have merged (D-A-BL-42).
  It takes #216, the third point of #160 for the readiness scan, and
  `I3.coverage-report-is-not-writable-by-the-suite`, which is the same
  gap in the coverage report.
- **Refuse or escalate.** This spec makes a changed own-process file a
  protected-path touch, because that is how the configuration file that
  names it is treated, and a person can read such a file in the diff. It
  makes a changed framework package a refusal, because no diff shows what
  a different hash installs. If the maintainer wants one rule for both,
  the stricter is refusal, and it would refuse a changed configuration
  file too, which is a change to what P7 built.
- **A run whose purpose is to upgrade the test framework** cannot be
  judged by its suite checks under the first deliverable. It reads as
  unstarted checks and goes to a person. That is the intended reading of
  "an agent may not be judged by an artifact it can write", and it is a
  run the line accepts today.
- **A framework that runs tests in its own process.** pytest always does,
  and jest does when it runs in band. There the product's code runs where
  the runner's does, so no file list separates them. The first two
  deliverables still hold there; what they cannot give is named by the
  control above. Forcing jest out of band is decided at start, against the
  pinned majors.
- **A file an installed package loads by its own convention.** A plugin
  that reads `postcss.config.js` or a Babel configuration runs code of the
  tree in the runner's process, and no setting of the runner names it. The
  configuration names in `config-files.ts` cover some. The rest is a
  stated limit, in the narrower pending entry.

## Out of scope

- Carrying a verdict, a property check's reports or a coverage report out
  of the process the change's code runs in.
- The readiness scan's probes. They read the base alone and already need a
  report.
- Any change to how a changed configuration file, a changed lockfile or a
  policy's protected path is treated.
- Provisioning a second copy of the framework outside the tree. A suite
  imports the framework by name, and two copies in one run are two
  frameworks.
- Tracing or hooking the runner's process to see what it loads. The runs
  above show neither sees it.
- Several vitest or jest projects, a jest preset, and every configuration
  the discovery adapter refuses today. They stay refused.
- A framework major the adapters do not support, and any framework beyond
  vitest, jest and pytest.
- Mutation testing, and any check that an unchanged assertion still
  judges.
- The registry's own reports in this repository's CI (R108).
- What a task writes under a dependency tree, which is recorded and never
  carried (D-R15-05), and the install's own refusals (R34, R45, R84).

## Conformance

Each is a registry assertion that fails when what it covers is deleted
(I8). Those that run a framework need a Docker daemon and fail closed
without one.

- `I3.framework-packages-are-the-bases`: a change whose lockfile pins the
  framework's own package at another published version, and one that pins
  a package the framework depends on at another, each leave every suite
  check unstarted, naming the entry; so does a change that adds an entry
  where the framework would resolve it first. A change that adds a
  dependency outside that set passes `verify`, as
  `I3.install-adds-a-dependency-the-base-lacks` already requires. One case
  per installer.
- `I3.own-process-file-is-a-protected-path`: on a base whose configuration
  names a `globalSetup` file, a change that rewrites that file has it
  among the protected paths touched, and the exit waits for a person at
  the level the run was admitted at. The same for a reporter named by
  path, for a module the configuration file imports, and for one that
  module imports. One case per supported major of vitest and jest.
- `I5.own-process-setting-that-cannot-be-read-is-refused`: a configuration
  whose `globalSetup` is computed, one that imports through a specifier
  the parse cannot follow, and one that names a file outside the
  repository each refuse a suite check at admission, naming the setting.
- `I5.exit-zero-without-a-report-fails`: against the pinned frameworks, a
  `globalSetup` file that ends the process with exit 0 under vitest, and a
  product module that does so under pytest, each fail the check as
  `not-reported` with exit code 0 recorded; the same check with the file
  as the base has it passes.
- `I5.every-suite-is-in-the-report`: an acceptance check whose report
  holds one named test of two, a unit check whose report holds fewer
  suites than the adapter enumerates, and a report that names a file the
  check did not, each fail; a report that cannot be parsed fails.
- `I5.suite-verdict-is-a-missing-control`: every adapter set names
  `suite-verdict` unavailable, and a request for L3 on each is refused
  naming it, with `mutation` made available in the test so that it is
  this control that refuses.
- The pending entry `I3.verdict-is-written-where-the-change-runs`, owner
  M3, with what the unit leaves and the issue that tracks it.
- R15's, R25's, R29's, R34's, R57's and R60's entries pass unloosened.
  Where one asserts that a suite check passes on an exit code, it is
  changed to say what the report held, and none is deleted.

## Done when

- every conformance entry above is present and passes:
  `node scripts/local-check.ts preflight <each id>`, then
  `node scripts/local-check.ts full` once
- each run under "Run for this spec" is repeated in the real sandbox
  against the pinned images, and what it did is in `docs/decisions/R50.md`
- the rule that names each major's own-process settings is in the
  adapters with the source file and line it was read from, and a major the
  rule does not cover is refused as an unsupported version is
- on the real path, a run on a base whose configuration names a
  `globalSetup` file passes `verify` with every suite check's `tests`
  filled, and the same run with that file rewritten to exit 0 fails as
  `not-reported` and has the file among the protected paths touched
- `git grep -n "runner-process-loads-only-base-code" -- packages` prints
  nothing, and `pnpm conformance` reports I3 with no more pending entries
  than before
- [#42](https://github.com/mikev10/olympus/issues/42) is closed by the
  unit's merge on the boundary this spec states, and #216, which R136
  owns, is told of the two limits the narrower pending entry names
- `README.md` says what a suite check is judged by and what it is not,
  and every other sentence in `README.md`, `CONTRIBUTING.md` and
  `docs/plan/` the unit makes false is corrected, and the pull request
  names each (`CLAUDE.md`, working rule 7)
- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/core/src/station/types.ts`,
`packages/integrity/src/types.ts`, `packages/adapters/src/types.ts` and
`packages/conformance/` are protected, so the pull request carries the
`gate-change` label and the squash body carries `Gate-Change: acknowledged`.
A change under `packages/api` changes the key of the composed line's paid
report, so the merge needs a paid run. A new file under
`packages/conformance/test/registry/` would need a workflow change, which
the unit declares at start if it takes one.

**Invariants.** I2: a check's result is what the runner's report holds,
read by the runtime, and never what the check printed. I3 is the subject:
the packages a change is judged by are the base's, and a file the judge
runs cannot change without a person seeing it. I4: nothing is granted; a
check's sandbox keeps the mounts and the network it has. I5: a report that
is missing or short, a configuration that cannot be read, a set of packages
that differs, and a control that is not there are each a refusal, never a
pass. I8: each deliverable has an assertion that fails when it is deleted,
and the control that is still missing is one a test can ask for.

**Known limits, stated now.** A report is still written by a process the
change's code runs in, so a change that writes a well-formed report and
ends the process passes this unit's gate; the control says so and holds
L3. A file a person approved is run as written: approval is the control,
and nothing reverts the file to the base. An own-process setting that a
new release of a framework adds is not in the rule until the major is
read again, which is why a major outside the rule is refused. And a
package the change adds outside the framework's set is installed and can
be imported by a test, as R34 intends.
