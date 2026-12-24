# Triage of R51's external reviews, 2026-12-21

Both reviews of R51 (the Go adapter set) counted:

| Family | Model | Ingestion (floor 96,878) | Outcome |
|---|---|---|---|
| codex | gpt-6-astra | 141,450 | counted |
| gemini | gemini-4-neon | 144,006 | counted |

The Gemini run's first request, at the flex tier, ran out of time. The standard-tier request after it is the one that counted. Neither family was rerun.

**Counts.**

| Family | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|
| Codex | 11 | 9 | 2 | 0 |
| Gemini | 12 | 6 | 6 | 0 |

- **Raised by both families:** three defects, plus a fourth that the two families raised in part:
  - architecture feature tags (codex-1, gemini-3);
  - an `if` statement's assignment (codex-4, gemini-4);
  - a nested module (codex-9, gemini-6);
  - in part, a skip or exit reached other than by a direct call (codex-2, gemini-5).
- **How the findings were checked:** each was tested in a fresh-context pass that had not seen the code written. Where a finding could be run, it was run through the reader, or in the pinned Go image (go1.27.5). That pass's answer is evidence for the verdict below; it is not the verdict.
- **Owned elsewhere:**
  - codex-7 belongs to R46b.
  - Gemini's framing note belongs to R50.
- **Rejected:** one part of gemini-10 (`break` and `continue` are counted) and one sub-point of gemini-12.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 / gemini-3 | `//go:build !amd64.v1` hides a test file the reader counts | both | holds | fixed, c33a1163 |
| codex-2 | `stop := t.SkipNow; stop()` skips unseen, and the reporter drops a subtest's skip | codex (gemini-5 in part) | holds | fixed, adec9e3d, 4ef85774 |
| codex-3 | `type M = testing.M; func TestMain(m *M)` is no marker | codex | holds | fixed, adec9e3d |
| codex-4 / gemini-4 | `if got := want; got != want` reads like `if got := Product(); …` | both | holds | fixed, adec9e3d |
| codex-5 | a string literal argument's spaces are collapsed | codex | holds | fixed, adec9e3d |
| codex-6 | an example's output comment is not an assertion | codex | holds | fixed, adec9e3d |
| codex-7 | the release binds carried workspace packages by name, not bytes | codex | holds in part | recorded, owner R46b |
| codex-8 | a refused stack is dropped when another stack is read | codex | holds | fixed, 75e43e73 |
| codex-9 / gemini-6 | a nested module's test files get no left-out marker | both | holds | fixed, c33a1163 |
| codex-10 | the no-package-code entry's markers cannot witness a downloaded module | codex | holds | fixed, 9a9e9cfb |
| codex-11 | the Go init entry recomputes the manifest instead of reading it | codex | holds in part | fixed, 3a5eb0a0 |
| gemini-1 | a test value's name declared again hides its calls | gemini | holds in part | fixed, adec9e3d |
| gemini-2 | `replace(` with no space is passed over | gemini | holds | fixed, 75e43e73 |
| gemini-5 | an exit by value, `syscall.Exit`, or a skip through an interface is no marker | gemini (codex-2 in part) | holds in part | fixed, adec9e3d |
| gemini-7 | readiness builds a refused Go tree without the adapter's variables | gemini | holds in part | fixed, 0d23fed9 |
| gemini-8 | a `t.Run` in a helper is neither counted nor refused | gemini | holds | fixed, adec9e3d |
| gemini-9 | a downloaded version with capitals is falsely refused | gemini | holds | fixed, 7d0ac99b |
| gemini-10 | coverage omits break/continue and the profile's block starts | gemini | holds in part | comment fixed, 4ef85774; the rest rejected |
| gemini-11 | a constraint after code is read; a second `//go:build` is passed over | gemini | holds in part | fixed, c33a1163 |
| gemini-12 | the conformance entries miss an acceptance check, a nested module and `// +build` | gemini | holds in part | fixed, 3a5eb0a0; one sub-point rejected |

## The findings

### codex-1 and gemini-3: architecture feature tags

**Checked.** The pass ran this in the pinned image on linux/amd64. A test file under `//go:build !amd64.v1` was never compiled by `go test`, but the reader counted it with no marker. A file under `amd64.v1` was marked as left out.

`go list -f '{{context.ToolTags}}'` was then run in the image under six values of GOARCH. Besides the feature level, it prints the experiments the toolchain was built with, such as `goexperiment.jsonv2`. Those hide a file in the same way, a route neither review named.

**Changed.** `tagHolds` holds exactly the image's tool tags for each architecture. A dotted tag on an architecture whose tags were not read is refused. The adapters tests cover a feature level, an experiment, a higher level, another architecture, and the refusal.

### codex-2: a method value, and a subtest's skip

**Checked.** With `stop := t.SkipNow; stop()` in a helper, the reader recorded no skip and the assertion was unchanged. In go1.27.5, a subtest that called the helper reported `skip`, its parent passed, and the package passed. `goOutcomes` dropped every event whose name holds `/`.

**Changed.**
- A test value's method taken without a call is refused. `b.N` is a field and is not refused; re-measuring found it in four cobra files.
- A subtest's `skip` event keeps its parent from counting as passed.
- A subtest of a test that no named file declares is no outcome.

### codex-3: TestMain and tests under an alias

**Checked.** With `type M = testing.M; func TestMain(m *M) {}`, the reader gave no marker. In real Go the package exited 0 and `TestA` never ran.

The go command's `isTestFunc` reads the parameter type by name alone, either `*M` or `*x.M`, so a test under an alias is a test there too.

**Changed.**
- Any `TestMain` that the go command does not take as a test is a marker.
- A `Test` or `Fuzz` function the go command would run, whose type the parse cannot tell is testing's, is refused.

### codex-4 and gemini-4: an `if` statement's assignment

**Checked.** The two forms recorded identical guards, because `guards()` read only the condition.

**Changed.** The assignment the `if` makes before its condition is part of the guard text, for an `else` branch as well.

### codex-5: a literal handed whole

**Checked.** `"a  b"` and `"a b"` read the same as arguments. `flatText` protected only the literals below the node it was given.

**Changed.** A string or rune handed in whole is kept as written.

### codex-6: examples

**Checked.** `// Output: correct` and `// Unordered output: wrong` gave the same empty assertion list.

**Changed.** An example's output comment is recorded as its assertion:
- its mode (`Output` or `Unordered output`) as the operator;
- its text as `go/doc` reads it, across lines;
- the example's name as the subject.

### codex-7: the release's workspace packages (R46b's commit 02bafb66)

**Checked.** `assertCarriedTree` compares bytes for third-party entries only. For the workspace's own packages it checks the names alone. `release.yml` rebuilds from the tagged commit, but only once CI's gate is green on it. No workspace package has a `prepack` script. "Not bound to the code CI tested" therefore overstates it: the bytes come from a rebuild of the tested commit, not from CI's artifacts.

**Outcome.** Recorded, with R46b as the owner. R46b is open, and the release code and this change are its own. R51 does not touch the release.

### codex-8: a refused stack

**Checked.** Two runs gave silent sets:
- `go.mod` beside a package.json declaring vitest and jest gave the Go set with no reason.
- vitest beside a `go.mod` with a `go.work` gave the vitest set with no reason.

The base did the same for Node.js and Python.

**Changed.** A stack whose manifest declares a framework the set refuses is still declared, so the set is refused and both stacks are named. This applies to every pair of stacks. A stack that declares no framework is still absent: neither vitest nor jest in a package.json, or pytest undeclared.

### codex-9 and gemini-6: a nested module

**Checked.** Test files under `sub/go.mod` got no marker, because the condition could never be true.

**Changed.** A `go.mod` above a file's module root makes the file "in a module of its own". Both the adapters tests and the left-out entry gained the case. The entry was seen failing with the check removed.

### codex-10: the no-package-code entry

**Checked.** The installer copies only `go.mod` and `go.sum` into its work directory. The marker files are therefore never in the sandbox, and go-cmp writes none.

**Changed.** The entry asserts the installer's steps are exactly `mkdir -p .gomodcache` and `go mod download`. It was seen failing with a `go test` step added. The title now says the markers are the repository's.

### codex-11: the init entry

**Checked.** The entry called `stackManifest()` again instead of reading the manifest `init` wrote. The reviewer's further claim, that removing the write would pass every entry, does not hold: the Node init entry runs a line over the written manifest.

**Changed.** The entry reads `outcome.manifest` back.

### gemini-1: a test value's name declared again

**Checked.** At a function's top level, `t := noopT{}` does not compile, so the example as written fails. In a nested block, in a `var` in an inner block, or as a function literal's parameter, the reader recorded `t.Fatal` as before. In Go, the nested-block form passes with a broken check.

**Changed.** A `DefName` that rebinds a test value is refused, and so is a function literal's parameter that takes a test value's name without being one.

### gemini-2: go.mod's lexer

**Checked.**
- `go mod edit -json` accepts `replace(` and `require(`.
- `parseGoMod` returned no replacements, and an outside-tree `replace(` was admitted.
- Go reads `../x//c` as `../x`.

**Changed.** The tokenizer follows the toolchain's lexer:
- `(` and `)` are tokens of their own;
- a word ends at `//`;
- other punctuation is refused;
- a directive go.mod does not hold is refused, never passed over.

### gemini-5: exits and skips other than by a direct call

**Checked.** Every listed form gave no marker. Their effects differ:
- an `os.Exit` taken as a value panics in a test, so the test fails;
- `syscall.Exit(0)` exits 0, so a unit check passes;
- a helper that skips through an interface leaves a unit check passing.

The named map type route was already recorded as a known gap.

**Changed.**
- `os.Exit`, `runtime.Goexit` and `syscall.Exit` are markers wherever they are named, including package-level declarations.
- A skip on a receiver that is not a test value is a marker, in a test file or a file importing `testing`. This adds noise, recorded in the decisions file.
- Package-level function literals are read as functions.

### gemini-7: readiness for a refused tree

**Checked.** For a refused tree, `goSpec` dropped the adapter's variables. The pass's further claims do not hold:
- the image already sets `GOTOOLCHAIN=local` and reports cgo off;
- the ceiling is L0 whatever the build says, since the adapter probe is absent.

**Changed.** The build takes the adapter's variables in every case. The readiness entry gained a vendored tree. It was seen failing first with "inconsistent vendoring", then passing.

### gemini-8: subtests in a helper

**Checked.** A helper ranging `t.Run` over a computed list was neither refused nor counted. The same code in a test function is refused.

**Changed.** Every function with a test value, and every package-level function literal with one, is read for subtests. A `t.Run` outside a test function is refused. Over cobra and gin, the refusal count stays 6 of 57.

### gemini-9: versions with capitals

**Checked.** For `v1.0.0-RC1`, Go 1.27.5 wrote `v1.0.0-!r!c1.mod`, and the check refused the install.

**Changed.** The version is unescaped as the path is.

### gemini-10: coverage

**Checked.**
- **`break` and `continue`:** `@lezer/go` parses both as `GotoStatement`, which is already counted. This part does not hold and is rejected.
- **The header comment:** it said the profile's block starts are obligations, but the code counts statement lines only, as R51's own record decided. This part holds.

**Changed.** The header comment now says what counts.

### gemini-11: constraint lines

**Checked.**
- **A constraint after code:** after `/* c */ package a`, a `// +build ignore` was read as a constraint, but `go test` builds the file. The result is a noisy marker, not a hidden file.
- **A second `//go:build`:** the go command refuses the file.

**Changed.**
- Reading stops at code after a block comment on the same line.
- A second `//go:build` is refused.

### gemini-12: the conformance entries

**Checked.**
- `I5.go-start-cannot-be-redirected-by-the-tree` exercised only a unit check.
- The left-out entry had no nested module and no `// +build` case.
- `I3.go-run-reaches-integrate` runs with an empty `go.sum`.

**Changed.**
- The start entry also asserts the variables on an acceptance check's reporter invocation. It was seen failing with those options dropped.
- The left-out entry gained both cases.

**Rejected:** the empty `go.sum` sub-point. Installing from a `go.sum` that pins a module is what `I3.go-install-writes-only-what-go-sum-holds` and `I3.go-install-runs-no-package-code` cover, in the same image.

### Gemini's framing note

A unit check is judged by its exit code. A test process that exits 0 without running its tests therefore passes it, and that is true of every stack.

**Outcome.** Recorded, with R50 as the owner: a runner the change cannot reach is what makes a check's outcome the runtime's. R51 closes the Go routes the reviews constructed by reading them statically.

## After the fixes

- The adapters, api and readiness tests pass.
- Each conformance entry a fix touched passes, and the ones whose behaviour changed were seen failing first.
- `local-check preflight` and `full` are run once, after the last fix.
- The bundle stays committed, and its SHA-256 matches the review prompt.
