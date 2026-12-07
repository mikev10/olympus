# External review of R64, codex, 2026-12-07

A review of R64 (`init` prepares the first run) and of the tooling change that
rode in its commit range. Each finding is verified and answered in
`2026-12-07-R64-init-first-run-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex.
  A headless `codex exec` run under a read-only sandbox, with recorded approval
  policy `never`, in an empty scratch working directory and a scratch config
  home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The
  pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** gemini raised codex-1 (its 1), codex-2 (its 3),
  codex-3 (its 4), codex-4 (its 5) and, in part, codex-5 (its 6). codex raised
  none alone; its closing note on `skipped` entries is gemini-2.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R64-init-first-run-review-bundle.txt`, SHA-256
  `e2068449a707a0dfd58ba3c3733320e0601b916722099e90cdecfedf25ee8b25`, base
  `55a9464` (`reviewed/R83`), head `3235555` (the unit as shipped, with `v2`
  merged in). It held every new file in full and every modified file as a
  function-context diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and
  `pnpm-lock.yaml` were excluded. Prompt:
  `2026-12-07-R64-init-first-run-review-prompt.txt`.
- **Prior context and lookups:** it reported none of either, and that it ran
  no test. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3, 4, 6 and 7 were answered, and the
  tooling question. Item 5 (configuration satisfied without doing what it
  appears to do) has no section of its own.
- **Citations:** line numbers are positions in the bundle, treated as hints.
  Each finding was located by the function or declaration it describes.

---

BASE: reviewed/R83  
HEAD: 3235555  
scripts/test/local-check.test.ts  
10e8f3501df70848f1cd333ab58a0f76

I had no prior project context and performed no lookups. This review uses only the supplied bundle; I did not execute tests.

1. **packages/api/src/security-precheck.ts:95 — factually wrong — high — A workspace-relative manifest can read outside the workspace.**

   Create `verify.json` as a symlink to a host file, or make `.factory` a directory symlink and request `.factory/verify.json`. Neither absolute-path rejection nor rejection of `..` catches this. `readFile(resolve(checkout, options.manifest))` follows the link and reads its target before JSON validation.

   An external valid manifest can therefore drive the pre-check. An external non-JSON file is still read, although this code does not demonstrate disclosure of its contents. The supplied tests exercise lexical traversal, not symlink traversal.

   **Resolve:** enforce filesystem containment when opening the manifest, including ancestor links and concurrent replacement. A standalone `realpath` check followed by an ordinary read leaves a replacement race. Add tests for file links, directory links, and replacement during access.

2. **scripts/local-check.ts:287 — factually wrong — medium — Package impact selection misses dependencies reached through another module.**

   The selector requires the package name and assertion ID to occur in the same source file. For a concrete example in this bundle, `first-run-ready.ts` exercises `@olympus-ai/readiness` through API `securityPrecheck`, but does not quote that package name.

   Change readiness materialization so it includes an uncommitted file. The new security assertion would fail because its uncommitted secret becomes a finding. A change confined to the readiness package does not select this assertion through the shown relationship, and preflight does not run the API package’s tests merely because readiness changed. Existing tests elsewhere might catch that regression; this selector provides no such guarantee.

   The empty-search case also fails open: `affectedIds(ids, {}, packages)` returns `[]`, and preflight records selection as successful with “0 chosen.” Even the promised fallback for IDs absent from every source file is bypassed when `naming.length === 0`.

   **Resolve:** use explicit assertion dependencies or a conservative dependency closure covering package imports and registry helpers. Treat an unresolvable mapping as a reason to run more assertions, rather than zero. Otherwise describe this as a direct-reference heuristic, not the entries a package “can affect.”

3. **packages/cli/src/cli.ts:444 — factually wrong — medium — An empty or malformed security event is accepted as successful verification.**

   A stream containing:

   ```text
   event: security
   data: {}

   event: report
   data: {"commit":"c"}
   ```

   makes `seen.security` non-null, processes zero checks, and exits successfully. `{ "ok": false }`, `{"checks":[]}`, and a non-array `checks` value have the same problem. The casts do not validate anything, and the fallback to `[]` converts missing evidence into zero failures.

   This is a client fail-open condition, not a demonstrated repository-controlled exploit against the current server: the supplied server normally emits the validated pre-check result. However, a service regression returning an empty result would be accepted, and none of the supplied CLI cases tests that condition.

   **Resolve:** validate the security event’s runtime structure and require a successful, nonempty check collection containing the mandatory security check. Reject malformed, contradictory, or missing results.

4. **packages/conformance/src/registry/first-run-ready.ts:109 — factually wrong — medium — The security assertion does not establish that committed content was scanned or that reported measurements are genuine.**

   Its only repository secrets are deliberately excluded: one is uncommitted and one is inside `node_modules`. Consequently, a regression that scans an empty tree after dependency removal can still satisfy this assertion, provided scanner self-tests continue working. No positive finding from an ordinary committed file is required.

   It also checks neither `durationMs` nor `collectedBy`. Replacing every successful duration with zero leaves this assertion passing; the supplied unit test’s `expect.any(Number)` also accepts zero. Removing the duration would fail typechecking unless a cast concealed the omission, but supplying a fabricated number needs no cast.

   The assertion is also unnecessarily sensitive to representation: reversing the order of the two checks in `stackManifest` while preserving manifest-order execution fails its hard-coded ID-order comparison. That is harmless for the stated scanning property.

   **Resolve:** include a committed positive fixture outside excluded directories, compare expected checks with the actual manifest, and assert runtime provenance and propagation of independently controlled scanner measurements. Keep the existing negative fixtures.

   The API unit test with `committed.txt` does cover the positive-content gap; therefore the empty-tree mutation defeats this particular conformance assertion, not every supplied test.

5. **packages/conformance/src/registry/first-run-ready.ts:178 — factually wrong — medium — The second-family assertion verifies settings, not actual seating.**

   `checkStartup` returning the four seat names is its final evidence of seating. A realistic composition regression that ignores those settings and assigns the original driver to reviewer, critics, and test drafter leaves this assertion passing. It never composes the configured host or inspects its drivers.

   The explanatory text has a similar gap: replacing its explanation with “What it buys: nothing” and “What it costs: nothing” satisfies the checks at line 163. Conversely, changing those headings to equally clear “Benefits:” and “Costs:” makes it fail despite preserving the intended explanation.

   **Resolve:** either narrow the assertion’s claim to configuration acceptance or compose the host with distinguishable drivers and inspect the resulting seat families. Test the explanation’s intended content without requiring incidental heading wording.

The mechanisms I assess as sound, within the visible evidence:

- **Manifest parsing starts from `unknown`**, and security validation precedes `scanTree` (`security-precheck.ts:93–115`). No request-controlled scanner implementation is introduced here. Actual image/config validation depends on the omitted validators.
- **Result mapping distinguishes execution failure, unreadable findings, and readable findings** (`security-precheck.ts:138–145`). It does not treat a thrown scan as finished. Correct handling of exit codes and scanner reports ultimately depends on the omitted `scanTree`.
- **The route catches pre-check exceptions and emits `failed`**, and a refused pre-check returns before the general scan. It introduces no terminal dependency.
- **The generated second-family lines are comments with an empty key** (`init.ts:56`). Both unit and conformance tests exercise parsing the generated text without activating the second family.
- **Registry listing explicitly rejects process failure, a missing output file, malformed JSON, and a list with no recognized IDs** (`local-check.ts:413–421`, `:253–263`). Source-read exceptions also propagate. The demonstrated fail-open case is successful but incomplete selection, not those explicit errors.

Neither new conformance assertion is wholly tautological: deleting the underlying behavior causes observable failures. Their weaknesses are incomplete observations and wording-sensitive checks. I found no relevant declaration-merging, module-augmentation, or generic-erasure bypass in the supplied changes. The concrete TypeScript escape is the CLI’s unchecked conversion of parsed JSON into structural types; test-provider casts are not attacker capabilities under your trust model.

The adversarial framing is appropriate. Its limit is that this bundle omits `materialize`, `scanTree`, `securityProblems`, and the run’s base-scan implementation. In particular, the pre-check returns `skipped` entries without making them failures (`security-precheck.ts:112`, `:147`), but I cannot establish from this source whether those entries create a difference from a run. Resolving that requires comparing both paths on the same committed symlinks, submodules, and other unreproduced entries. I would not claim scanner-command safety or full scan parity from their shared function names alone.