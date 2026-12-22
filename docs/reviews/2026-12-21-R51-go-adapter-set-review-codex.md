# External review of R51, codex, 2026-12-21

The Codex family's review of R51, the Go adapter set, over the unit's bundle. The triage of this review and of the Gemini family's is `2026-12-21-R51-go-adapter-set-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 (architecture feature tags), codex-4 (an `if` statement's assignment) and codex-9 (a nested module) were raised by Gemini too (gemini-3, gemini-4, gemini-6); codex-2 overlaps gemini-5 in part (skips reached other than by a direct call). codex-3, codex-5, codex-6, codex-7, codex-8, codex-10 and codex-11 were raised by Codex alone.
- **Date:** 2026-12-21
- **Bundle:** `2026-12-21-R51-go-adapter-set-review-bundle.txt`, SHA-256 `e79d03d3763b8e47b2dbcd619c9dcc1ae3263d1115db42f836fb50f61624f011`, base `56618dc5` (`reviewed/R126`), head `3dbec1b7` (the unit branch after `v2`, carrying R46b's 02bafb66, was merged in). Every new file in full and every modified file as a function-context diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` excluded. Prompt: `2026-12-21-R51-go-adapter-set-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context, and that it looked up official Go documentation and Go's test-loader source only, with no project or author search; it also said local command execution was blocked. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3 and 5 are answered by the numbered findings; item 4 is answered (no TypeScript escape found; Go aliases and method values named instead); item 6 names four mechanisms as sound; item 7 says the framing is appropriate.
- **Citations:** line numbers are positions in the bundle's files, hints and not locations in the repository.

---

BASE: 56618dc5  
HEAD: 3dbec1b7  
scripts/test/release-tree.test.ts  
f83317285c631c95b255a340a7682ce8

Prior context: none. Lookups: official Go documentation and Go’s test-loader source only; no project or author searches. I reviewed the inline bundle. Local command execution was blocked, so I could not verify its SHA-256 or run reproductions.

The test-file edits below concern ordinary repository suites. Editing a locked acceptance file directly remains subject to the separate byte-level tamper check.

1. **`packages/adapters/src/go/parse.ts:167` — factually wrong — high — architecture feature tags can hide tests while discovery counts them.**

   On amd64, add `//go:build !amd64.v1` to an existing test file. `tagHolds` treats `amd64.v1` as false, so discovery includes the file and reports no exclusion marker. Go considers that feature tag true and excludes the file. Keep another ordinary package/test so the unit command succeeds. The static cases and assertions remain unchanged, and unit checks do not use the outcome reporter.

   Conversely, a legitimate `//go:build amd64.v1` file is incorrectly reported as excluded. Go documents these feature tags and their cumulative behavior. [Go build constraints](https://pkg.go.dev/cmd/go#hdr-Build_constraints)

   **Resolve:** model and pin architecture-feature settings alongside GOARCH, and compare discovery against the pinned toolchain for positive and negated feature tags. **Confidence: high.**

2. **`packages/adapters/src/test-report.ts:379`; `packages/adapters/src/go/tests.ts:373` — factually wrong — high — skipped subtests can become a passing acceptance outcome without a skip finding.**

   The reporter unconditionally discards every terminal event whose test name contains `/`. Meanwhile, the reader permits a test value as a selector receiver even when the selector is stored rather than called.

   In a helper called by a locked acceptance subtest, insert:

   ```go
   stop := t.SkipNow
   stop()
   ```

   Leave the existing checks below it. The reader records no skip: `t.SkipNow` is not a call, and `stop()` has no tracked receiver. The subtest produces a genuine skip event, which the reporter discards; its parent and package can pass. This requires no forged report. [Go’s SkipNow behavior](https://pkg.go.dev/testing#T.SkipNow)

   **Resolve:** refuse or track method-value escapes, and reconcile all expected subtests with terminal outcomes. Missing, skipped, duplicate and undeclared subtests must not disappear from judgment. **Confidence: high.**

3. **`packages/adapters/src/go/tests.ts:421` — factually wrong — high — a valid type alias bypasses the `TestMain` marker.**

   Add this to a test file:

   ```go
   type M = testing.M

   func TestMain(m *M) {}
   ```

   `testKind` recognizes qualified `*testing.M`, but not the local alias `*M`. Consequently, this function produces no `TestMain` marker. Go’s loader accepts `*M`; the generated main calls this function and then exits using `m`’s exit code. Returning without calling `m.Run()` can therefore make the unit command exit successfully without executing its tests. The adapter still enumerates their declarations.

   This is a gap in the explicitly promised `TestMain` tripwire, independent of the deferred trusted-runner work. [Go test-loader and generated-main source](https://go.dev/src/cmd/go/internal/load/test.go)

   **Resolve:** recognize aliases or refuse test-shaped declarations whose types cannot be resolved. Add this construction to the marker conformance entry. **Confidence: high.**

4. **`packages/adapters/src/go/tests.ts:395` — factually wrong — high — assertion records omit an `if` initializer that determines the assertion’s subject.**

   Change:

   ```go
   if got := Product(); got != want {
       t.Fatal("wrong")
   }
   ```

   to:

   ```go
   if got := want; got != want {
       t.Fatal("wrong")
   }
   ```

   The recorded subject, guard, operator and arguments are identical: `got`, `got != want`, `Fatal`, `"wrong"`. The test passes without calling the product. `guards()` selects only the expression immediately before the block and drops the initializer.

   **Resolve:** include the initializer in the assertion’s structural record, or refuse this form until it can be represented. This particular loss needs no general reachability analysis to detect. **Confidence: high.**

5. **`packages/adapters/src/go/parse.ts:79` — factually wrong — high — normalization changes literal argument contents.**

   `flatText` protects descendant string/rune nodes, but does not protect the supplied node itself. When an assertion argument is a string literal, its contents go through whitespace and punctuation normalization.

   For example, changing:

   ```go
   equal(t, Product(), "a  b")
   ```

   to:

   ```go
   equal(t, Product(), "a b")
   ```

   produces identical recorded arguments. A product incorrectly returning one space can now pass without a weakening finding. Raw-string newlines and punctuation spacing have similar collisions.

   **Resolve:** preserve literal nodes themselves before normalizing code between literals. Test differing literal values as well as harmless source reformatting. **Confidence: high.**

6. **`packages/adapters/src/go/tests.ts:427` — factually wrong — high — executable examples have no recorded assertion.**

   Examples are counted when `hasOutput()` finds an output comment, but the expected output and ordered/unordered comparison mode are never recorded as assertions.

   Keep `fmt.Println(Product())` and the example’s name unchanged, then change `// Output: correct` to the incorrect result the product currently returns. The example now passes; its case remains present and its assertion list remains empty. Changing `Output:` to `Unordered output:` similarly weakens ordering without a finding.

   **Resolve:** represent example output and comparison mode as assertions and compare them across revisions. **Confidence: high.**

7. **`scripts/release-tree.ts:386`; `scripts/release-pack.ts:296` — unclear — high — workspace membership is checked, but workspace payloads are not bound to the code CI tested.**

   The new check establishes that the expected scoped directory names are present. Byte comparisons subsequently apply only to third-party packages.

   Replace a carried workspace package’s implementation while retaining its name and dependency manifest: `assertCarriedTree` accepts it, and `assertInstalledTree` has no independent expected workspace contents. A workspace `prepack` step that rewrites generated implementation code provides a concrete route during packing. The later staged-versus-unpacked comparison begins after those package lifecycle steps, so it preserves the rewritten bytes. A change outside the installed-host smoke test’s exercised paths can remain unnoticed.

   **Resolve:** bind workspace package contents to independently recorded, tested build artifacts, and verify those contents in both the tarball and installed tree. The name-set check is useful but establishes a narrower property. **Confidence: high about the missing comparison; the bundle does not show an independent CI artifact binding that would close it.**

8. **`packages/adapters/src/detect.ts:254` — factually wrong — medium — an unsupported second declaration is silently discarded when another stack succeeds.**

   `declared` contains successful adapters, rather than declared stacks. A valid Go module beside a `package.json` declaring both vitest and jest gets a null Node adapter; the successful Go adapter then wins at line 265, discarding the Node refusal.

   The reverse also occurs: a valid Node adapter can win while a present Go module is refused for `go.work` or a newer Go version. The detector therefore does not consistently refuse an ambiguous or unsupported multi-stack tree.

   **Resolve:** distinguish absence from an explicit but unsupported declaration, and preserve the latter as a refusal even when another adapter succeeds. Extend conformance beyond two independently supported declarations. **Confidence: high.**

9. **`packages/adapters/src/go/discovery.ts:108` — factually wrong — medium — nested-module exclusion is lost when producing skip markers.**

   `moduleRootOf(file)` returns the containing module root. But `moduleRootOf(root)` starts at `dirname(root)`, so the comparison against `root` cannot identify an ordinary nested module.

   Consequently, `goSourceFiles` excludes a nested module’s tests, while `whyLeftOut` can report those same tests as included. Add a test under an already-existing nested module: it is absent from the runnable suites and receives no nested-module exclusion marker.

   **Resolve:** inspect ancestors of the containing module directly, or reuse discovery’s recorded exclusion reason. Add a nested-module case to conformance. **Confidence: high.**

10. **`packages/conformance/src/registry/go-docker.ts:234` — factually wrong — medium — the no-package-code assertion’s marker fixture cannot witness downloaded code execution.**

    The marker-bearing `.go` files belong to the input repository. The installer copies only `go.mod` and `go.sum`; those marker files never enter its work directory. The downloaded module is go-cmp, which contains none of these markers.

    Thus the marker-absence portion is vacuous for downloaded code. An installer regression that runs downloaded package tests can still download successfully, leave none of the three markers, and satisfy this entry. Checking that extraction occurred does not make the marker witness effective.

    **Resolve:** use a downloaded fixture whose executed code leaves an observable marker, with a positive control proving that execution produces it, or independently enforce the installer’s permitted command set. **Confidence: high about the fixture gap.**

11. **`packages/conformance/src/registry/go.ts:167` — factually wrong — medium — the init assertion checks the manifest factory rather than the manifest init wrote.**

    Removing the manifest write from `initSetup`, or writing a different manifest, leaves this assertion passing: it reads the policy file but gets rules by calling `stackManifest()` again.

    It is also unnecessarily sensitive to harmless serialization changes: the policy assertions require exact YAML substrings even though the policy is subsequently parsed.

    **Resolve:** read and validate `outcome.manifest`, and assert registry/protected-path values from the parsed policy. Exercise the written Go rule against a positive fixture. **Confidence: high.**

Several narrower mechanisms look sound in the supplied code:

- **Environment composition:** `go/framework.ts:48` supplies restrictive build settings, and `verification.ts:153` merges them into suite execution. Caller variables are trusted under the stated model, so their precedence is not an agent-controlled bypass.
- **Shell argument handling:** the Go reporter passes the report path and command as positional arguments rather than interpolating repository text into shell code.
- **Explicit failure handling:** `parse.ts:50` rejects parser errors; `test-report.ts:398` rejects missing top-level terminal events. These are real fail-closed checks, although they do not cover the omissions above.
- **Release membership:** `release-tree.ts:377` checks both unexpected and missing workspace names, with positive and negative tests. That specific set-equality property is supported.

I found no demonstrated TypeScript cast, declaration-merging, augmentation or generic-erasure escape available to this repository agent. The runtime and its callers are trusted here; a cast in a conformance fixture does not itself grant the agent control of them. Go’s type aliases and method values, however, expose concrete reader gaps.

The adversarial framing is appropriate. Its universal guarantees exceed what source comparison and an in-process reporter establish, but that does not excuse the locally detectable omissions above. I have not counted the explicitly deferred whole-run forgery, mutation-testing or trusted-runner work as missing deliverables.