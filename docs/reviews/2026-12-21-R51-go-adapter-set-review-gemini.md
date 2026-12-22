# External review of R51, gemini, 2026-12-21

The Gemini family's review of R51, the Go adapter set, over the unit's bundle. The triage of this review and of the Codex family's is `2026-12-21-R51-go-adapter-set-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to `gemini-4-neon`, offering no tools; `cleanRoom` is `null` because an API call loads no local configuration. The first request, at the flex tier, ran out of time; the second, at the standard tier, is the one recorded (`invocation.attempts`).
- **Cross-family agreement:** gemini-3 (architecture feature tags), gemini-4 (an `if` statement's assignment) and gemini-6 (a nested module) were raised by Codex too (codex-1, codex-4, codex-9); gemini-5 overlaps codex-2 in part. gemini-1, gemini-2, gemini-7, gemini-8, gemini-9, gemini-10, gemini-11 and gemini-12 were raised by Gemini alone.
- **Date:** 2026-12-21
- **Bundle:** `2026-12-21-R51-go-adapter-set-review-bundle.txt`, SHA-256 `e79d03d3763b8e47b2dbcd619c9dcc1ae3263d1115db42f836fb50f61624f011`, base `56618dc5` (`reviewed/R126`), head `3dbec1b7` (the unit branch after `v2`, carrying R46b's 02bafb66, was merged in). Every new file in full and every modified file as a function-context diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` excluded. Prompt: `2026-12-21-R51-go-adapter-set-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context and performed no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 3 and 5 are answered by the numbered findings, item 2 in part (gemini-12 on the conformance entries); item 6 names five mechanisms as sound; item 7 says the framing is right and names unit checks' reliance on the exit code as a structural gap. Item 4 (language escape hatches) has no answer of its own.
- **Citations:** line numbers are positions in the bundle's files, hints and not locations in the repository.

---

56618dc5
3dbec1b7
scripts/test/release-tree.test.ts
f83317285c631c95b255a340a7682ce8

Prior context: none. Lookups performed: none.

---

### Findings (ordered by severity)

#### 1. `packages/adapters/src/go/tests.ts:310-347` — factually wrong — **high**
**Test value shadowing (`t := noopT{}` / `var t noopT` / `func(t int)`) disables assertions while the reader reports them unchanged.**
- **Concrete bypass:** In any unlocked Go test file, an agent can shadow the `*testing.T` parameter with a local struct whose failing methods are no-ops:
  ```go
  type noopT struct{}
  func (noopT) Fatal(...any) {}

  func TestAdds(t *testing.T) {
      t := noopT{}
      if Add(1, 2) != 3 {
          t.Fatal("bad sum")
      }
  }
  ```
  Go allows shadowing a function parameter without an unused-variable error. In `@lezer/go`, the `t` in `t := noopT{}` (and `var t noopT`) is a `DefName`, not a `VariableName`, so `walkCalls` (`tests.ts:319-323`) never refuses it and never removes `t` from `scope.values`. The subsequent `t.Fatal("bad sum")` is still recorded as `{ operator: 'Fatal', args: ['Add(1, 2)', 'Add(1, 2) != 3', '"bad sum"'] }` — identical to the base. Similarly, a `FunctionLiteral` parameter `func(t int)` leaves `t` in `scope.values` (`tests.ts:316`). `go test` passes even when `Add` is broken, and `analyzeTamper` reports 0 weakened assertions, 0 deleted tests, and 0 skip markers.
- **Resolution:** In `walkCalls` and `walkSubtests`, inspect `DefName` nodes in `VarDecl`/`VarSpec`/`RangeClause` and non-testing parameters of `FunctionLiteral`. Refuse (fail closed) whenever any declaration shadows a name in `scope.values`.

#### 2. `packages/adapters/src/go/module.ts:32-95` — factually wrong — **high**
**`parseGoMod` ignores `replace(` and `require(` blocks written without whitespace before `(`, bypassing `goRefusal` and `dependsOnTree`.**
- **Concrete bypass:** In Go's `go.mod` grammar (`golang.org/x/mod/modfile`), `(` and `)` are standalone punctuation tokens, so the following is valid `go.mod`:
  ```text
  module example.com/m

  go 1.24

  replace(
      example.com/x => ../outside
  )
  ```
  In `parseGoMod`, `tokens()` matches `\S+` (`module.ts:35`), yielding `["replace("]` on line 5. `rest[0]` is `undefined`, so `read.block` stays `null`, and `directive("replace(", [], 5)` silently ignores the unknown verb. Line 6 then has `verb = "example.com/x"`, which is also silently ignored. `parseGoMod` returns `replaces: []`, so `goRefusal` (`detect.ts:209-214`) admits an outside-tree `replace`, and `locallyReplaced` (`install.ts:185-197`) misses a local `replace` so `dependsOnTree` allows a hashed dependency to build against local code. Likewise, a downloaded module's `go.mod` using `require(` causes `dependsOnTree` to see `requires: []`.
- **Resolution:** Tokenize `(` and `)` as standalone tokens in `tokens()`, handle `//` comments even when not preceded by whitespace (e.g. `../x//comment`), and refuse unexpected tokens or malformed directives instead of silently ignoring them.

#### 3. `packages/adapters/src/go/parse.ts:141-147` — factually wrong — **high**
**`tagHolds` omits Go's default architecture feature tags (`amd64.v1`, `arm64.v8.0`, etc.), allowing `//go:build !amd64.v1` to drop a test file from `go test` unseen.**
- **Concrete bypass:** On `linux/amd64`, Go's `go/build` automatically sets `amd64.v1` (from default `GOAMD64=v1`; similarly `arm64.v8.0` on `arm64`, `386.sse2` on `386`, etc.). Because `tagHolds` returns `false` for `amd64.v1`, adding `//go:build !amd64.v1` to a `_test.go` file causes `evaluateBuild('!amd64.v1', holds)` to return `true` (`leftOut` returns `null`). The reader still enumerates the file and all its test cases and reports no skip marker, while `go test` on `linux/amd64` does not compile or run the file at all. For a `unit` check (which does not run `TestReporter` / `goOutcomes`), `go test` exits 0 without running any test in the file, `suiteCount` still counts it, and `analyzeTamper` reports zero findings.
- **Resolution:** Include Go's default architecture feature tags in `tagHolds` for each supported `arch`, and fail closed (`refuse('unsupported-feature', ...)`) on any unrecognized tag containing `.` (or any unrecognized tag under negation) rather than assuming it is `false`.

#### 4. `packages/adapters/src/go/tests.ts:212-227` — factually wrong — **medium**
**`guards()` discards `IfStatement` init statements, allowing `if got := 3; got != 3 { t.Fatal(...) }` to disable an assertion while reading as unchanged.**
- **Concrete bypass:** `guards()` reads `condition = parts[blockIndex - 1]` (`tests.ts:218`) and ignores any init statement before the semicolon. Rewriting `if got != 3 { t.Fatal("bad") }` to `if got := 3; got != 3 { t.Fatal("bad") }` makes the condition permanently false at runtime while producing the exact same guard (`got != 3`) and subject (`got`), so `analyzeTamper` reports no weakening or removal.
- **Resolution:** Include any init statement of an `IfStatement` in the recorded guard text so adding or modifying it registers as a changed/weakened assertion.

#### 5. `packages/adapters/src/go/tests.ts:56-66, 300-347` — factually wrong — **medium**
**Skipping via an interface/alias helper or exiting via aliased `os.Exit` / `syscall.Exit` bypasses `detectSkipMarkers`.**
- **Concrete bypass:**
  1. `func helper(x interface{ Skip(...any) }) { x.Skip("bypass") }` called as `helper(t)`: `walkCalls` permits `t` in `Arguments`, `call()` records `helper` as an *added* assertion, and `testValuesOf` ignores `x` because its type is not `*testing.T`/`testing.TB`. `x.Skip` is never reported as a skip marker. The same bypass works via a named map type (`type M map[*testing.T]int; for k := range M{t: 1} { k.Skip() }`) because `fieldKey` (`tests.ts:300-307`) allows bare `t` as a key whenever the literal type is not literally `MapType`.
  2. `exit := os.Exit; exit(0)`, `(os.Exit)(0)`, and `syscall.Exit(0)` bypass `tests.ts:340`, which only matches direct `SelectorExpr` calls `os.Exit(...)` and `runtime.Goexit(...)`. On `unit` checks (no `TestReporter`), `syscall.Exit(0)` exits 0 cleanly with no marker reported.
- **Resolution:** Flag any reference to `os.Exit` or `runtime.Goexit` (not only direct `CallExpr`), add `syscall.Exit`, and either document interface-typed skip helpers alongside `I3.unchanged-assertion-still-judges` or flag `.Skip`/`.Skipf`/`.SkipNow` calls on any receiver in test files.

#### 6. `packages/adapters/src/go/discovery.ts:106` — factually wrong — **medium**
**Dead code in `whyLeftOut` fails to report a test file inside a nested module (`sub/go.mod`) as left out of the build.**
- **Concrete issue:** Line 106 checks:
  `if (dirname(root) !== root && (await moduleRootOf(root)) === root && (await moduleRootOf(join(dirname(root), '_'))) !== null)`
  Because `moduleRootOf(file)` starts at `dirname(file)` (`discovery.ts:87`) and only walks upward, `moduleRootOf(root)` can never equal `root` when `dirname(root) !== root`. The branch is unreachable. Consequently, `detectSkipMarkers` on a test file under a nested `sub/go.mod` returns `[]` instead of `left out of the build: it is in a module of its own`, even though `go test ./...` skips `sub/` and `goSourceFiles` marks it `leftOut`.
- **Resolution:** Pass the repository root into `whyLeftOut` (so an unrelated ancestor `go.mod` on the host cannot trigger false positives either) and check `root !== repoRoot` (or check `(await moduleRootOf(root)) !== null` bounded by `repoRoot`). Add a nested-module case to `I3.go-left-out-test-files-and-test-main-are-findings`.

#### 7. `packages/readiness/src/scan.ts:186-190, 624-627` — factually wrong — **medium**
**Readiness `build.clean` runs `go build ./...` without Go's isolation env vars when `buildAdapterSet` refused the repository.**
- **Concrete issue:** When a Go repository has a `go.work`, `vendor/modules.txt`, newer `go` line, or outside-tree `replace`, `buildAdapterSet` sets `adapters.set.test = null`, while `isGo(adapters, files)` still returns `true` (`scan.ts:285`). If `go.mod` and `go.sum` are valid, `build.install` succeeds and `build.clean` runs `go build ./...` with `goSpec(null)`. Because `test instanceof GoTestAdapter` is `false`, `goSpec` sets `environment = {}` (`scan.ts:625`), omitting `GOFLAGS=-mod=readonly`, `GOWORK=off`, `GOTOOLCHAIN=local`, `GOENV=off`, `GOPROXY=off`, `GOSUMDB=off`, and `CGO_ENABLED=0`. `build.clean` therefore runs `go build ./...` with `vendor/`, `go.work`, and `cgo` enabled.
- **Resolution:** Always source the pinned Go environment variables in `goSpec` (e.g., from an exported constant or `new GoTestAdapter().environment`) regardless of whether `test` is `null`, or skip `build.clean` when `test === null`.

#### 8. `packages/adapters/src/go/tests.ts:349-368` — factually wrong — **medium**
**`walkSubtests` is never called on helper functions, so dynamic `t.Run(...)` inside a helper is neither counted nor refused.**
- **Concrete issue:** `readGoFile` only invokes `walkSubtests` on top-level `Test*` and `Fuzz*` functions (`tests.ts:368`). A helper `func runCases(t *testing.T) { for _, n := range dynamic() { t.Run(n, ...) } }` called from `TestA` is never visited by `walkSubtests`, so the `prefix === null` refusal at `tests.ts:284` is never triggered and uncountable subtests silently pass.
- **Resolution:** Call `walkSubtests(decl, scope, null, new Map())` for non-test functions/methods whose `scope.values` is non-empty, so any `t.Run` inside a helper fails closed.

#### 9. `packages/adapters/src/go/install.ts:149-151` — factually wrong — **low**
**`goWritten` does not unescape version strings in `cache/download/.../@v/<version>.(mod|zip)`, falsely refusing modules with uppercase letters in their version.**
- **Concrete issue:** Line 170 unescapes the extracted directory's version via `unescapeModulePath(dir.slice(sign + 1))`, but line 151 uses `version[1]` raw (`const key = \`${module}@${version[1]}\``). Go's module cache escapes uppercase letters in versions (e.g., `v1.0.0-RC1` -> `v1.0.0-!r!c1.mod` / `.zip`), so `goWritten` fails to match `mods.get(key)` and `verified.has(key)` and refuses a valid install.
- **Resolution:** Unescape `version[1]` with `unescapeModulePath(version[1])` on line 151 (refusing if `null`).

#### 10. `packages/adapters/src/go/coverage.ts:30-35, 109` — factually wrong — **low**
**`executableGoLines` omits `BreakStatement`/`ContinueStatement`, and `changedLineReport` does not union profile block starts into obligations as its own comment states.**
- **Concrete issue:** The file header (`coverage.ts:10-12`) states a changed line is an obligation where a statement starts "or where a block of the profile starts" (D-P8-09), but line 109 filters only by `executable.has(line)`. `STATEMENTS` (`coverage.ts:30-35`) also omits `BreakStatement` and `ContinueStatement`.
- **Resolution:** Add `BreakStatement` and `ContinueStatement` to `STATEMENTS`, and union profile block start lines into the obligation set.

#### 11. `packages/adapters/src/go/parse.ts:174-187` — factually wrong — **low**
**`constraintLines` scans past a `package` clause that shares a line with a block comment, and silently ignores duplicate `//go:build` lines.**
- **Concrete issue:** If `/* comment */ package p` or `*/ package p` appears on one line, `constraintLines` executes `continue` (`parse.ts:176, 181`) instead of breaking, and reads subsequent `//go:build` / `// +build` comments as file constraints. Also, Go rejects files with multiple `//go:build` lines, whereas `goBuild ??=` (`parse.ts:185`) silently ignores the second one.
- **Resolution:** Strip block comments on the current line before checking whether non-comment code (e.g., `package`) begins, and refuse when more than one `//go:build` line is present.

#### 12. `packages/conformance/src/registry/go.ts:47-123` — a tradeoff I would have made differently — **low**
**Conformance gaps in `I5.go-start-cannot-be-redirected-by-the-tree` and `I3.go-left-out-test-files-and-test-main-are-findings`.**
- **Concrete issue:**
  - `I5.go-start-cannot-be-redirected-by-the-tree` only tests `execCheck` environment propagation with `kind: 'unit'` (`go.ts:87`), not `kind: 'acceptance'`, which takes a different branch in `verification.ts:132-141` through `reporter.invocation`. Dropping `options` on the acceptance branch would leave this assertion passing.
  - `I3.go-left-out-test-files-and-test-main-are-findings` does not test a nested `go.mod` (which would have caught Finding 6) or `// +build`.
  - In `go-docker.ts`, `I3.go-run-reaches-integrate` uses an empty `go.sum`, so it does not exercise compiling against a downloaded module in `.gomodcache` end-to-end (though `I3.go-install-writes-only-what-go-sum-holds` covers the download and hash verification).
- **Resolution:** Add an `acceptance` check case to `I5.go-start-cannot-be-redirected-by-the-tree`, and add nested-module and `// +build` cases to `I3.go-left-out-test-files-and-test-main-are-findings`.

---

### Mechanisms assessed as sound

- **Install verification (`packages/adapters/src/go/install.ts` `GO_INSTALLER`, `goWritten`, `hash1`):** Copying only `go.mod` and `go.sum` into the install sandbox, running `go mod download` with `GOSUMDB=off` and `GOTOOLCHAIN=local`, and then recomputing `h1:` on the host from the extracted bytes on disk (ignoring `.ziphash` and refusing symlinks, stray files, and unextracted zips) is sound (modulo Finding 9 for uppercase version tags and Finding 2 for `replace(`/`require(`).
- **Acceptance report validation (`packages/adapters/src/test-report.ts` `GoReporter`, `goOutcomes`):** Within its documented trust boundary (`#216`), refusing undeclared tests, duplicate terminal events, missing terminal events, unknown packages, and non-JSON lines is sound, and `I5.go-forged-event-is-not-an-outcome` verifies the framing-byte forgery live in Docker.
- **Check environment pinning (`packages/adapters/src/go/framework.ts`, `packages/api/src/verification.ts`):** Pinning `GOFLAGS=-mod=readonly`, `GOWORK=off`, `GOTOOLCHAIN=local`, `GOENV=off`, `GOPROXY=off`, `GOSUMDB=off`, `CGO_ENABLED=0`, and `GOMODCACHE` cleanly prevents tree-level redirection during `verify` and `runOnBase`.
- **Static analysis and secret scan integration (`packages/adapters/src/security.ts`, `packages/api/src/init.ts`):** Adding `.go` to `SOURCE_EXTENSIONS`, `SEMGREP_PARSES`, and `SCAN_PROOF_FILES`, refusing `.go` files with interpreter shebangs, and adding `no-shell-go` to `init` are sound.
- **Release hardening (commit `02bafb66` — `.github/workflows/release.yml`, `scripts/release-tree.ts`, `scripts/release-pack.ts`, `packages/conformance/src/registry/release.ts`):** Pinning npm by version and SHA-512 integrity in both the workflow and conformance, isolating npm's cache/config in `isolatedNpm`, retrying registry installs only on `ETARGET|E404`, and verifying exact membership of `workspace.released` in `assertCarriedTree` are sound.

---

### Framing assessment

The adversarial framing is the right question for this code, because the Go adapter set is a verification boundary over an untrusted working tree. One structural gap the framing highlights: **`TestReporter` (`goOutcomes`) is only wired for `acceptance` checks (`packages/api/src/verification.ts:132`), not `unit` checks.** Acceptance test files are locked before the agent builds, so the agent cannot edit them directly; unlocked `unit` test files are where AST-level bypasses (Findings 1, 3, 4, 5) actually land. Because `unit` checks rely solely on `exitCode === 0` plus static `analyzeTamper` and static `suiteCount`, any silent skip, `syscall.Exit(0)`, or build-tag exclusion (`!amd64.v1`) on a unit test file passes without ever being checked against declared top-level tests. Extending `goOutcomes` (or an equivalent event-completeness check) to `unit` checks would close an entire class of silent-skip and build-exclusion bypasses without having to anticipate every Go AST trick statically.