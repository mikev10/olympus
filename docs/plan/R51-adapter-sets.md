# R51 — Adapter sets after Python

**Unit:** R51 (M3, maintainer)
**Depends on:** R29 Adapter sets beyond TypeScript, Python first; R47 Security scanning beyond TypeScript
**Blocks:** nothing by the dependency table.

P8 shipped the TypeScript adapters and R29 the Python ones. A repository in
any other stack gets a set with no test adapter, readiness derives `L0` for
it, and `init` refuses it, which is correct and leaves the line serving two
stacks ([#113](https://github.com/mikev10/olympus/issues/113)).

This unit adds one stack, and this spec takes Go: `go test` and the
standard `testing` package, installed from `go.mod` and `go.sum`. It
delivers what R29 delivered for Python and no more: the set, its install,
its check image, its reporter, its place in the security scan's proof, and
readiness and `init` for it. What R47, R69 and R45 added to Python after
R29 is named in the out-of-scope list, each as a limit the README states.

Written by the amendment A-R51-01 (`docs/decisions/R51.md`), drafted by the
nightly agent and checked against the code on `v2` at 3616b74. The
`DECOMPOSITION.md` entry is binding where this spec is silent. The entry
leaves one thing to the unit's start: which stack is next. This spec
recommends Go and is written for it. "What every stack supplies" below
holds whichever stack is taken. Everything after it is Go's, and an answer
other than Go replaces those sections by an amendment before the unit
starts.

---

## What the code holds, verified against it

Paths are under `packages/`.

| Input | Where it is | What it means here |
|---|---|---|
| A set is built for one of two stacks, by a local `'node' \| 'python' \| null`, and a tree that declares a framework of each is refused | `adapters/src/detect.ts:185-208` | a third stack is a third arm here, and the refusal of two becomes a refusal of any two |
| The set's `stack` is its test adapter's, or `unsupported` | `detect.ts:88`; `adapters/src/python/framework.ts:42` | what a run records (R18) comes from the adapter: `pytest@8` today |
| Coverage, the dependency trees and the check image are each chosen by that local stack | `detect.ts:217`, `:246`, `:247` | three more arms |
| The static-analysis slot is filled where the tree has a `package.json` or is a Python project, and the reason given otherwise names three languages | `detect.ts:231-234`, `:244-245` | a Go tree gets no scanner today, and admission requires a pinned check of one only where the slot is filled (`adapters/src/types.ts:135-141`) |
| Property checks are Node.js's alone, and their absence is a reason and not a missing control | `detect.ts:236-237`; `types.ts:142-148` | a stack may ship without one |
| The test adapter's contract: a `runner` "relative to the repository root: the copy the repository installed", an `invocation` that returns an argument vector and nothing else, suites by file, and `missingRunner` | `types.ts:10-59` | Go's runner is the image's toolchain, not a file of the tree, and its unit of selection is a package |
| A suite check's command is the adapter's invocation over the check's files, and a check that names files is bound only where the adapter would run exactly those | `api/src/verification.ts:108-114`, `:171-200` | what "exactly the named files" means for a package of several test files is this unit's to fix |
| A suite check is given an environment only by the property adapter | `api/src/line.ts:645`, `:1948`; `sandbox/src/types.ts:266-268` | the adapter has no place to state variables its runner must be started under |
| An acceptance check's outcomes are read from a report the runner writes to a file the runtime names, by a reporter chosen by the adapter's class | `verification.ts:117-140`; `adapters/src/test-report.ts:32-54` | a fourth reporter; `go test` writes its report to standard output |
| A pinned coverage check is refused by the line, since no report from a read-only check reaches the host | `api/src/line.ts:1776-1789` | the coverage adapter is read by readiness and by the kit, as Python's is |
| The config files whose change is a protected path touched are one list, with Python's on three lines | `adapters/src/config-files.ts:25-28` | Go's join it |
| Dependency trees are named per stack and found at any depth | `adapters/src/trees.ts:9-12`; `types.ts:149-154` | Go's install needs a directory of its own name inside the tree |
| An installer is a declaration: a lockfile, the files copied into its sandbox, an image, argument vectors, an environment, and `packages(document)`, which lists what the lockfile pins from its text alone | `types.ts:260-316`; the four at `adapters/src/install.ts:387` | `go.sum` holds hashes and not the list of what an install writes: run 9 |
| `InstallStack` is a union of four | `types.ts:221` | a fifth member is a contract amendment on a protected path |
| The Vault's install record holds its stack as a string | `vault/src/types.ts:61-62` | no Vault type changes for an install |
| Python's installer and check image: one image by digest, two installers, their environment, and what a failed install's output names | `adapters/src/python/install.ts:16`, `:108-154`, `:100-106` | the shape Go's follows |
| The scan's source extensions are Node.js's and Python's, a proof file is written for each, and one set names what Semgrep parses | `adapters/src/security.ts:404-409`, `:460`, `:510` | a `.go` file is not source to the scan today, so a scan that could read no Go is not refused for it |
| The runtime writes an empty `.semgrepignore` of its own | `security.ts:576-579` | what makes Semgrep read `_test.go` files: run 18 |
| Readiness probes a tree as Python's or as Node.js's, by the adapter's class and the files at the root | `readiness/src/scan.ts:167-190`, `:262-266`, `:543-569`, `:620-624` | a third branch for each probe |
| `init` writes a policy for `'node' \| 'python'`, and its refusal lists the supported stacks | `api/src/init.ts:180-187`, `:216-218` | a third |
| The stack kit is a table of two rows that four entries run over; a fifth, on dependency trees, holds a fixed list of paths and the two Python installers by name and does not read the table (`:272-291`); four more entries are Python's own | `conformance/src/registry/stacks.ts:85-152`, `:171-180`, `:182`, `:202`, `:221`, `:244`, `:273`; `:294`, `:349`, `:432`, `:469` | a third row, and the Go entries beside Python's |
| The dependency audit is declared for four stacks, and the Vault's record of one names the same four | `adapters/src/audit.ts:348`; `types.ts:169`; `vault/src/types.ts:1143` | not this unit's: run 17 |
| Each driver's image copies the Python check image's interpreter, by digest, so a builder can run the locked tests | `drivers/claude-code/src/image.ts:38`; `drivers/codex/src/image.ts:38`; `api/src/line.ts:1716-1730` | not this unit's |
| A drafted behavioral command may start with `node`, `python`, `python3`, `sh` or `bash` | `api/src/declarations.ts:64` | not this unit's; a drafted Go test with no command is an ordinary suite check |
| The README says which stacks `init` reads | `README.md:575-577` | a sentence this unit makes false |

## What every stack supplies

Read from the table above. A stack is supported when all of these hold, and
not before (R29's entry: "partial support" is out of scope).

1. An arm in `buildAdapterSet`, with each gap named, and a refusal where
   the tree declares a second stack's framework.
2. A `TestFrameworkAdapter` whose every method reads the tree on the host
   and runs nothing of it (`I1.adapters-execute-nothing-on-the-host`).
3. A reporter for it in `testReporter`.
4. A `CoverageAdapter` whose executable lines come from the parse as well
   as from the report, so a report can add obligations and never remove one.
5. Its config files in the manifest adapter's list.
6. Its dependency trees, and an installer in `INSTALLERS` whose every
   written byte is held to a hash the lockfile records, running no code of
   any package.
7. A check image pinned by digest where the host profile's cannot run it.
8. Its source extensions in the scan's list, with a proof file, so a scan
   that could not read the language is refused.
9. The install, suite, coverage and tamper probes in readiness.
10. `init` for it.
11. A row in the stack kit, and an entry of its own for a run that reaches
    `integrate`.

## Run for this spec

On this host, Linux 6.18, as root, with go1.24.7 linux/amd64 and Node
22.23.5, in scratch directories outside the checkout. Nothing is
committed. Runs 17 and 18 used the pinned images by digest, on a Docker
daemon 29.10.1 started in the container for them: osv-scanner from ghcr.io
through this session's proxy, and Semgrep through `mirror.gcr.io` because
Docker Hub refused an anonymous pull. No Go check image was pulled, and
nothing here ran through the runtime.

| | What was run | What it did |
|---|---|---|
| 1 | `go test -json ./...` over a package with a passing, a skipped and a failing test, a table of two subtests, and a second package with no test file | one event per test with `pass`, `skip` or `fail`; subtests as `TestTable/one`; the package with no test file as a package-level `skip`; exit 1 |
| 2 | In the same run, a test that prints `--- PASS: TestFails`, a `=== RUN` and `--- PASS` pair for a name no test has, and a whole JSON event, each as a plain line; and the same pair behind the byte `0x16` | the plain lines and the JSON line are output and nothing else. The pair behind `0x16` is read as a test: **`pass` for `TestInvented2`, which does not exist** |
| 3 | A package whose `TestMain` prints three lines behind `0x16` and exits 0 without calling `m.Run()`, beside a `TestReal` that calls `t.Fatal` | `pass` for `TestReal`, `pass` for the package, exit 0. **The report of a Go test run is whatever the test process prints** |
| 4 | A test that calls `os.Exit(0)` | `fail`, with `unexpected call to os.Exit(0) during test` |
| 5 | A failing test in each of: a file with `//go:build never`; `calc_windows_test.go`; `_hidden_test.go`; a `_test.go` file under `testdata/` and under `_skipdir/` | none ran and nothing in the report names one. `go list` gives the first two as `IgnoredGoFiles` and does not list the others |
| 6 | Under `CGO_ENABLED=0`: a source file that imports `"C"`, alone and then beside a `//go:build !cgo` file that defines the same name. And a test file that imports `"C"`, with cgo off and on | the source file is left out of the build. Alone, the package does not build (`undefined: One`); with the other file, the tests run over that one. The test file fails the build either way: `use of cgo in test ... not supported` |
| 7 | `go test -coverprofile` with `-covermode=set` over the two packages | `mode: set`, then one line per block as `<import path>/<file>:<line>.<col>,<line>.<col> <statements> <count>`. Paths are import paths, not tree paths. The package with no test file is in the profile with every block at 0 |
| 8 | A directory holding only `go.mod` and `go.sum`, with `GOMODCACHE` inside it, `GOFLAGS=-mod=readonly`, `GOSUMDB=off`, `GOTOOLCHAIN=local`, `GOWORK=off`, `GOENV=off`: `go mod download` | three requests to `proxy.golang.org` for the one module (`.mod`, `.info`, `.zip`), exit 0, `go.sum` unchanged. The cache holds two roots, `cache/` and the module's own path. Extracted directories are mode 555 and files 444; with `-modcacherw` directories are 755 and files still 444. This module's tree holds no link and no executable file. Then `go test ./...` with `GOPROXY=off` passes |
| 9 | The same with the module's zip line taken out of `go.sum`, and again with `go.sum` empty | **exit 0 both times, the module downloaded and extracted, `go.sum` unchanged.** `go mod verify` then prints `all modules verified`. Only the build refuses: `go test` under `-mod=readonly` stops with `[setup failed]` and asks for `go get` |
| 10 | The same `go.sum` as run 9 with `GOSUMDB` left at its default | the toolchain asks `sum.golang.org` directly for tiles, a second host, and `go.sum` stays as it was |
| 11 | A `go.sum` whose zip hash is changed | `SECURITY ERROR`, `This download does NOT match an earlier download recorded in go.sum`, exit 1 |
| 12 | A `go` line of 1.99: under `GOTOOLCHAIN=local`, and under `auto` | local: `go.mod requires go >= 1.99 (running go 1.24.7; GOTOOLCHAIN=local)`. auto: **`go: downloading go1.99.0`**, a toolchain the tree named. A `toolchain go1.99.0` line under `local` is not acted on, and the tests run |
| 13 | A `vendor/modules.txt` and a vendored copy of the dependency with other code, written into the tree; and a `go.work` that replaces the dependency with a directory of the tree | under default flags each is what the test is built from, and the test fails on the substituted code. Under `-mod=readonly`, and under `GOWORK=off`, the module cache is used and the test passes |
| 14 | Two runs of one passing package | the second prints `(cached)`: the test did not run |
| 15 | `go test -run '^(TestAdd\|TestSkipped)$' ./calc` | those two and no other |
| 16 | A test file with a `go vet` finding (`%d` given a string) | `[build failed]` for the package, with no test run; with `-vet=off` the tests run |
| 17 | The pinned osv-scanner (`adapters/src/audit.ts:24`) with the arguments of `audit.ts:265`, over a `go.mod` requiring `golang.org/x/text` v0.3.0 | reads `go.mod` and reports 8 advisories for the module, every group of them marked `called: false`, and **exits 0**. It adds a package `stdlib` at `1.21.99`, from the `go` line, with 78 advisories. Given `go.sum` it says `could not determine extractor` |
| 18 | The pinned Semgrep (`adapters/src/security.ts:150`, 1.95.0) with the runtime's arguments (`security.ts:585-586`) and no network, over `run.go` and `run_test.go`, with a rule of `languages: [go]` | parses Go and reports the seeded call. With its default ignore list it scans `run.go` alone. With an empty `.semgrepignore`, which the runtime writes, it scans both |
| 19 | `npm view @lezer/go` | 1.0.3, depending on `@lezer/lr`, `@lezer/common` and `@lezer/highlight`, the three `@lezer/python` already brings |
| 20 | `node scripts/driver-report-key.ts` for the two drivers and `api`, before and after one line added to `adapters/src/trees.ts`. The edit was reverted | `api`'s key changed. Neither driver's did |
| 21 | A `go.mod` whose one requirement is replaced by a directory, inside the tree and then outside it, with `go.sum` empty and `GOPROXY=off` | the tests build from that directory and pass both times, and `go mod download` writes nothing |

## Where the entry and the code differ

- **"Which stack is next is decided when the unit starts."** #113 gives the
  order by expected demand: Python, then Go, then others. Go is also the
  stack the runs fit best. Its install runs no code of any package (run 8:
  a download and an extraction), where Python needed two steps and a
  refusal of every source build to get there. `go.sum` is a hash for every
  module. And the one grammar a host parse needs brings no package the
  lockfile does not already hold (run 19). This spec takes Go.
- **"Adapter sets", in the plural, in one unit.** R29's entry says one unit
  per stack and that later stacks take their own ids. R51 is one stack.
  What #113 asks beyond it has no unit, and "Where the unit stops for the
  maintainer" says what is recommended for the issue.
- **A full set is more than R29's entry lists.** Since R29 merged, R47 gave
  Python a dependency audit, R69 put its interpreter in the drivers' images
  and R45 installed workspaces. None is in R29's entry and none is in this
  unit. Each is a limit of the Go set until a unit owns it.
- **The contract assumes a runner the repository installed.**
  `TestFrameworkAdapter.runner` is "the copy the repository installed of the
  framework it declares" (`types.ts:12-17`). Go's test framework is its
  toolchain, which the check image holds. And a correct start needs
  variables (runs 9, 12, 13) that `invocation` cannot return and the line
  passes for no adapter but the property one.
- **A lockfile that does not say what is installed.** `packages(document)`
  must list every package the lockfile pins. `go.sum` lists hashes for more
  modules than a build uses, and run 9 shows an install writing a module it
  holds no line for, with nothing in the toolchain refusing.
- **A report on standard output, from the process under test.** The three
  reporters read a file the runner writes. `go test -json` prints, and runs
  2 and 3 show the test process deciding what it says. That the same is
  true of a file the test process could write is
  [#216](https://github.com/mikev10/olympus/issues/216), which R136 owns.
  For Go it takes three lines.

---

## Deliverables

**The set.**

- `buildAdapterSet` gains Go: a tree with a `go.mod` at its root. Its
  `stack` is `gotest@<major>.<minor>` of the check image's toolchain, the
  version that compiles and runs the tests. A tree that also declares
  vitest, jest or pytest is refused as two stacks are today, in the same
  words.
- A tree whose `go` line asks for a newer Go than the check image's gets
  `test: null` with the reason naming both versions (run 12). So does a
  tree with a `go.work`, and one with `vendor/modules.txt`: under the
  variables below neither is read, so the suite a check ran would not be
  the suite the repository's own build runs (run 13). Each is refused by
  name and is a limit in the README.

**The test adapter**, for `go test` and the standard `testing` package.

- *Suites* are `_test.go` files, enumerated by Go's own rules read
  statically: the module's packages, files whose build constraints and
  name suffixes hold for the check image's platform, no file or directory
  whose name begins with `_` or `.`, and nothing under `testdata`. A
  `_test.go` file those rules leave out is not a suite, and it is a skip
  marker on the package it sits in, by name (run 5).
- *A check that names files* runs the packages that hold them, with `-run`
  anchored to the top-level tests those files declare (run 15).
  `selectSuites` returns every `_test.go` file of those packages, so a
  check is bound only where it names all of them: every test file of a
  package is compiled into the one binary the named tests run in, and its
  `init` and `TestMain` run with them.
- *Cases* are `Test*` functions of the signature `go test` runs, `Fuzz*`
  functions (their seed corpus runs as a test), `Example*` functions with
  an output comment, and each `t.Run` with a literal name, qualified as
  the report names it (`TestTable/one`). Run 1 shows the first and the
  last; the unit shows a fuzz test and an example running in the check
  image before it counts either. A `t.Run` whose name is not a
  literal is counted from its table where the table is a composite literal
  in the same function with a literal name in every row. Any other is
  refused, naming the file and line, as a parametrize table the parse
  cannot count is (`adapters/src/python/tests.ts:348`).
- *Assertions* are the calls that can fail a test: `Error`, `Errorf`,
  `Fatal`, `Fatalf`, `Fail` and `FailNow` on a test's own `testing.T`,
  `B`, `F` or `TB`, each with the condition of every `if` that encloses
  it; and any call that hands that value to a function of another package
  (`assert.Equal(t, got, want)`), by the function's qualified name and its
  other arguments. The second form needs no list of libraries. A file that
  stores the value where the parse cannot follow it is refused.
- *Skip markers:* `Skip`, `Skipf` and `SkipNow`; a `TestMain`, which
  decides whether any test of its package runs (run 3); `os.Exit` and
  `runtime.Goexit` in any file of the module; and a build constraint or a
  name that takes a test file out of the build (run 5). `skipSources` is
  every `.go` file of the module, since any function handed the test
  value can skip. `testing.Short` is not one: the invocation never passes
  `-short`.
- *The invocation* is `go test -json -count=1 -vet=off` over packages
  (runs 14 and 16: a cached pass is a test that did not run, and a vet
  finding would read as a failed build). It is started under
  `GOFLAGS=-mod=readonly`, `GOWORK=off`, `GOTOOLCHAIN=local`, `GOENV=off`,
  `GOPROXY=off`, `GOSUMDB=off`, `CGO_ENABLED=0`, `GOMODCACHE` at the
  install's tree, and `GOCACHE` and `GOTMPDIR` outside the working copy.
  Runs 9, 10, 12, 13 and 14 show what the module variables and `-count=1`
  are there for, and the unit's first test of the adapter shows runs 12
  and 13 failing without them. `CGO_ENABLED=0` keeps a C compiler, and the
  flags a `#cgo` line hands it, out of a check; no run here shows that
  one, and the unit's first check does.
- *`missingRunner`* names an install that is not there, and a toolchain
  that is not on the check image's path.
- Everything is read with `@lezer/go`, pinned at one exact version, on the
  host, with nothing run.

**The reporter.** Outcomes come from `go test -json`: a named file passed
when every top-level test it declares has a `pass` event and its package
has one; it failed where one has `fail`; a package that did not build is
every named file of it failing to load; and a report that names a test no
named file declares, holds a second terminal event for one test, or lacks
a named test, is not an outcome (`null`, which a caller refuses on). The
last rule turns run 2 into a refusal. It does not close run 3, and the
README says so with #216.

**Coverage.** Changed-line coverage from a `set`-mode profile, mapped from
import paths to tree paths through the module path in `go.mod` (run 7).
Executable lines are taken from the parse as well as from the profile's
blocks.

**The manifest adapter.** `go.mod`, `go.sum`, `go.work`, `go.work.sum`,
`vendor/modules.txt`, and the files of a toolchain's or a linter's
configuration the unit lists at start, join `config-files.ts`.

**The install.**

- One installer, stack `go`, lockfile `go.sum`, manifest `go.mod`, format
  `text`, both files copied and nothing else, in the check image. Its tree
  is one directory at the root, proposed as `.gomodcache`, and Go's
  dependency trees are that name.
- Its step is `go mod download`, under the variables of run 8 with the
  proxy as the registry. `init` grants `proxy.golang.org` and no checksum
  host, since `GOSUMDB=off` asks none (runs 8 and 10).
- `packages` lists every module `go.sum` holds a zip hash for, with that
  hash, and refuses a line it cannot read. It is given the lockfile alone
  (`types.ts:313`), so what `go.mod` says is judged where the set is
  built: a `replace` to a directory is a dependency built from files no
  hash covers and no install wrote (run 21). One that leaves the tree is
  refused. One to a directory of the tree is the change's own code, and
  is admitted only where no module the install writes depends on the
  replaced path, the rule R45 holds a workspace link to
  (`types.ts:231-236`).
- **What the install wrote is held to `go.sum` after the step, by the
  runtime.** For every module in the tree it reads the hash the toolchain
  recorded beside the zip, and refuses the install unless `go.sum` holds
  that module, version and hash. Run 9 is the test shown failing first.
  Whether this is a last step in the install's own sandbox or a method the
  installer contract gains is fixed at start, and it is in place before
  any check runs over the tree.
- `failure` names a hash that did not match (run 11), a `go` line the
  image cannot serve (run 12), and a registry that could not be reached.

**The check image.** One Go toolchain image, pinned by digest, the same
for the install and for every check of the stack. The unit records which
`go` lines it serves.

**The scan.** `.go` joins the source extensions with a proof file, and
Semgrep's parsed set. The static-analysis slot is filled for a Go tree,
and its reason for a tree of no stack names four languages. `init`'s
example rule set gains a rule of `languages: [go]`.

**Readiness.** The pinned-manifest, install, build, suite, coverage and
tamper probes answer for a Go tree, in the check image, so a scan can
clear one past `L0`. A committed `go.sum` with no `go.mod`, and a `go.mod`
with none, are named.

**`init`.** A Go repository gets a policy with the proxy as its install
registry and `go.mod` as a protected path, and the refusal for no stack
names Go among the supported.

**Documents.** The README and the getting-started documents say Go is
supported, by what, and what is not: every limit named in this spec.

## Contract amendments, landed in this unit's pull request

- **A-R51-02:** `InstallStack` gains `'go'`
  (`packages/adapters/src/types.ts:221`).
- **A-R51-03:** the test adapter can state the environment its invocation
  is started under, and what `runner` means for a framework the check
  image holds. Proposed: an `environment` on `TestFrameworkAdapter`, empty
  for the three existing adapters, which the line merges under the
  property adapter's at `line.ts:645` and `:1948`. The alternative is an
  invocation that begins with the image's `env`, which changes no type and
  leaves the variables out of what a reader of the adapter sees. The unit
  records which it took and why.
- If the install's check after the step is a method of
  `DependencyInstaller`, that is **A-R51-04**, in the same file.

No type in `core`, `vault`, `integrity` or `sandbox` changes. A need for
one stops the unit.

## Where the unit stops for the maintainer

- **Which stack.** This spec takes Go. Merging the amendment is the
  answer. A different stack replaces every section after "What every
  stack supplies".
- **A package's test files are bound together.** A drafted acceptance test
  is one file, and under this spec a check that names it is bound only
  where it is its package's only test file, or the others are locked with
  it. In practice the drafter puts a new test in a package of its own, or
  the run is refused at admission, saying why. Naming a file and running
  its package's other tests unlocked would be weaker, and running one file
  alone is not something `go test` does for a file that needs its
  package. If the first run of the unit's own fixture shows this refusing
  ordinary repositories wholesale, the unit stops and says so.
- **Subtests the parse cannot count are refused.** Many real suites build
  their tables at run time. The rule follows Python's, and the unit counts
  how many test files of two public Go repositories it refuses before
  anything is merged, and puts the count in its record. A count that makes
  the set unusable is the maintainer's to weigh against a deleted row the
  tamper check would not see.
- **The report is the test process's word** (runs 2 and 3). The unit
  builds the reporter's refusals and the `TestMain` marker and stops
  there. It does not build a verdict written outside the test process,
  which is R136's.
- **A module that needs a private proxy or a checksum host** is refused
  by name, and neither is granted by this unit. **cgo is off** in every
  check: a package that builds only with it does not build, which fails
  the check and is not a refusal by name (run 6). If the unit's fixture
  shows a way to name it before a check runs, it does.
- **#113 after this unit.** Recommended: R51's merge closes it, and a
  stack after Go is asked for by an issue of its own, since an issue is
  one thing that can be finished (`WORKFLOW.md`, "Issues: what stays
  open", rule 6).

## Out of scope

- A second stack, and any test framework for Go that is not `go test`
  with the standard `testing` package (ginkgo's own runner among them).
  A library that is handed the test value is read as the assertions
  deliverable says and is not otherwise known.
- **A dependency audit for Go.** Run 17: the pinned scanner reads
  `go.mod`, exits 0 with advisories found, marks each uncalled, and adds
  the standard library at a version taken from the `go` line and not from
  the toolchain that builds. What a Go audit reports is a unit of its own,
  as Python's was (R47). Until then the nightly audit names a Go lockfile
  as one it does not audit, and the README says so.
- **A builder that runs the Go tests in its own sandbox.** The drivers'
  images hold no Go toolchain, and one is 240 to 290 MB on disk. As for
  Python between R29 and R69, `verify` runs the tests and the builder
  cannot. `init`'s builder role says so for a Go repository.
- Workspaces (`go.work`) and vendored dependencies: refused by name.
- cgo, and any build that runs a compiler other than Go's: a check runs
  with it off.
- Benchmarks, and fuzzing beyond a fuzz test's seed corpus.
- Property checks and mutation testing for Go.
- A drafted behavioral command that starts with `go`
  (`api/src/declarations.ts:64`). The list stays closed.
- A coverage check on the line, which no stack has
  (`api/src/line.ts:1776-1789`).
- The runner the change cannot reach (R50), for any stack.
- Hosts a build or a generation step may reach (R88).

## Conformance

Each entry is in `packages/conformance/`, shown failing first where it
holds new behaviour. Those that start a container need a Docker daemon.

- **The kit's third row.** `STACKS` gains Go, and the four entries that
  run over every stack pass for it unchanged in their assertions:
  controls, tampering reported (an assertion weakened, a test skipped, a
  case deleted), and changed lines measured and reported.
- **`I3.no-stack-dependency-tree-is-carried` gains Go.** It does not run
  over the table: it holds a fixed list of paths and names the Python
  installers. So a third row leaves it untouched, and it would pass with
  Go's tree carried. The unit adds a path under Go's tree to the paths it
  holds as dependency-tree writes, and the Go installer to the installers
  whose trees it checks, shown failing before Go's tree is named.
- **`I5.unsupported-stack-refuses`** still holds for a tree of no stack,
  and a tree declaring Go and one other is refused.
- **The host runs nothing.** `I1.adapters-execute-nothing-on-the-host`
  covers the Go adapter: a tree whose `init`, `TestMain` and `go:generate`
  line would each write a file leaves none after every adapter method.
- **Files the build leaves out are named.** Each of run 5's five is a
  skip marker on its package, and adding one to a head is a tamper
  finding.
- **`TestMain` is a marker.** Run 3's file, added to a head, is a finding.
- **A forged event is not an outcome.** Run 2's test, in a named file,
  makes the reporter return no outcome, and the check is refused.
- **The start cannot be redirected by the tree.** A head that writes run
  13's `vendor` directory, or its `go.work`, or run 12's `go` line, does
  not change what a check builds from: the first two are refused at the
  set, and the third never starts a download.
- **The install writes only what `go.sum` holds.** Run 9's `go.sum`, and
  an empty one, are refused after the step with the module named; run
  11's is refused with the hash named; and the install's sandbox reaches
  the proxy and no other host.
- **The install runs no package code.** A module whose every `.go` file
  would write a marker when compiled or run leaves none after the install.
- **A scan that could read no Go is refused.** The proof for `.go` fails a
  scan whose rules name no language that parses it, as it does for `.py`.
- **A run on a Go repository reaches `integrate`,** on the Docker
  provider with a stand-in builder: the runtime installs from the proxy
  in the check image, the locked acceptance test fails over the base and
  passes over the change with no egress, and the run's stack is recorded
  as `gotest@<major>.<minor>`.
- Every existing entry in `stacks.ts`, `adapters.ts`, `scan-*.ts` and
  `readiness-install.ts` passes unloosened.

## Done when

- every entry above is registered and passes:
  `pnpm conformance`
- `pnpm --filter @olympus-ai/adapters test`,
  `pnpm --filter @olympus-ai/readiness test` and
  `pnpm --filter @olympus-ai/api test` pass, with a test for each
  deliverable that was seen failing before the code that satisfies it
- each of runs 1 to 16 and 21 was repeated in the pinned check image, and
  `docs/decisions/R51.md` records each result and any that differs from
  this spec's
- `docs/decisions/R51.md` records which `go` lines the check image
  serves, the count of refused test files in two public repositories, and
  which form A-R51-03 took
- `factory-host init` on a Go fixture writes a policy that names the
  proxy and `go.mod`, and on a tree of no stack names Go in its refusal
- `olympus-ai readiness` on the Go fixture reports a ceiling above `L0`
  with a daemon, and names the probe that bound it
- the README states Go's support and every limit this spec names: the
  bound test package, uncounted subtests, `go.work`, `vendor`, cgo off,
  a private proxy, no audit, no builder-side test run, and the report as
  the test process's word
- `git diff --name-only origin/v2...HEAD`, matched against
  `.github/protected-paths.txt`, lists only the gate paths below
- [#113](https://github.com/mikev10/olympus/issues/113) is closed by the
  unit's merge or left open with what remains, as the maintainer answered
- every sentence in `README.md`, `CONTRIBUTING.md` and `docs/plan/` the
  unit makes false is corrected, and the pull request names each
  (`CLAUDE.md`, working rule 7)
- every package changed has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass,
  and `node scripts/local-check.ts full` once
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/adapters/src/types.ts` (A-R51-02, A-R51-03 and
A-R51-04 where taken), `packages/adapters/package.json` and
`pnpm-lock.yaml` (the grammar, at one exact version),
`packages/conformance/`. A need for any other protected path stops the
unit. A change under `packages/adapters` changes the key of `api`'s paid
report and of neither driver's (run 20), so the merge needs a paid run of
that one, which is the maintainer's.

**Invariants.** I5 is the one this unit leans on: every place Go would
quietly do less (a file left out of the build, a cached pass, a module no
hash covers, a toolchain the tree asks for, a tree's own copy of a
dependency) is a refusal or a named marker, and none is a warning. I3: the
install is the runtime's and is held to the lockfile after it runs, and a
check builds from that install and nothing the change wrote. I1 and I7 are
untouched. I8: each rule has an entry that fails when it is deleted. I10:
the stack's name is `go` and `gotest`, and no Greek name enters code.
I2, I4, I6 and I9 are untouched: the unit adds no status, grants only a
registry `init` writes into a policy a person approves, and changes
nothing in `core`.

**Known limits, stated now.** A Go test process can print its own report
(runs 2 and 3); the reporter refuses a report that does not add up and
names `TestMain`, and that is all until R50. A check that names a test
file is bound only with every test file of its package. A suite with
subtests the parse cannot count is refused. `go.work`, `vendor`, a
private proxy and a checksum host are refused, and a package that needs
cgo does not build. No dependency audit covers a Go lockfile. A builder
cannot run Go tests in its own sandbox. And the grammar is one more
dependency of the published package, with three under it that the
manifest does not name
([#475](https://github.com/mikev10/olympus/issues/475)).
