# External review of R46b, codex, 2026-12-24

The external review of R46b (the first v2 publish): the retry window of the published drive, its test, and two changes that rode in the range (the review bundle generator's changelog exclusion and the 5.0.1 version bump). Triaged in `2026-12-24-R46b-first-v2-publish-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`. This is the third Codex run on this bundle: the first two failed on the ChatGPT account's usage limit (`.attempt-1`, `.attempt-2`).
- **Cross-family agreement:** codex-1 with gemini-1, codex-2 with gemini-2, codex-3 with gemini-3; codex-4 alone.
- **Date:** 2026-12-26 (bundle of 2026-12-24)
- **Bundle:** `2026-12-24-R46b-first-v2-publish-review-bundle.txt`, SHA-256 `0279dfb9d6769909ab9ed939f0f80c7df3a4b218feebadde889a14120056372f`, base `958a5e2a` (`reviewed/R128`), head `c6dffc31` (unit/r46b with v2 merged in). New files in full and modified files as function-context diffs, except `.claude/skills/review-request/SKILL.md`, which went in whole (D-R46b-08); `docs/decisions/`, `docs/reviews/`, `docs/plan/`, `pnpm-lock.yaml` and `CHANGELOG.md` files excluded. Prompt: `2026-12-24-R46b-first-v2-publish-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said none of either, and that local file access was blocked. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3, 6 and 7 answered; items 4 and 5 answered briefly in prose (no escape hatch found; no configuration finding).
- **Citations:** line numbers are positions in the bundle's new side, treated as hints.

---

Prior context: none. External lookups: none. I reviewed the inline bundle; local file access was blocked, so I did not independently verify its SHA-256.

BASE: reviewed/R128  
HEAD: c6dffc31  
packages/vault/package.json  
5f75161a976f21551ddea0aa59720b79

1. **`.claude/skills/review-request/SKILL.md:97` — factually wrong — high — Filename exclusions allow executable code to disappear from both reviews.**

   A file named `scripts/CHANGELOG.md` can contain a shell program invoked with `bash scripts/CHANGELOG.md`. Its extension does not prevent execution. Likewise, executable source can live under `docs/plan/`. The generator excludes these files without inspecting their contents or uses, and the expected-section calculation applies the same exclusions. Both counts therefore agree while the executable content reaches neither reviewer. A changed invocation might be visible, but the implementation it executes is absent; subsequent implementation-only changes can be completely excluded.

   **Resolution:** Do not treat a basename or directory as evidence that content is non-executable or generated. Include excluded changes in a separate review artifact, or enforce independently checked restrictions on their contents and use. Splitting oversized reviews preserves coverage.

   Confidence: high. This is a coverage bypass, not proof that any supplied changelog contains code.

2. **`.claude/skills/review-request/SKILL.md:95` — factually wrong — high — Deleted checks are excluded from both the bundle and its completeness calculation.**

   Both enumerations use `--diff-filter=ACMR`, omitting deletions. Delete a test file containing a capability’s only executable assertion: its removed assertions never appear in the bundle, and the expected-section count decreases alongside the actual count. The stat listing can disclose that a deletion occurred, but neither reviewer receives the deleted code needed to assess the lost coverage.

   This directly matters to the stated requirement that a shrunken suite be refused. It is an existing defect in the supplied generator, rather than a consequence of adding `CHANGELOG.md`.

   **Resolution:** Include deletions and their base-side contents or deletion diffs. Compare structured file identities and statuses against the complete change inventory, rather than only counting sections.

   Confidence: high.

3. **`packages/conformance/test/registry-install.test.ts:106` — factually wrong — medium — The new assertion measures declared constants, not the retry behavior.**

   Keep the exported constants at `20` and `30_000`, but accidentally retain `10` as the installer’s default attempt count, cap its loop at ten attempts, or remove `await` from the inter-attempt delay. The new assertion still passes at `570_000 > 360_000`, although actual attempts can finish before the edge cache expires. Similarly, replacing exhaustion’s rejection with a successful return does not affect this assertion.

   These are concrete mutations that this test cannot detect, **not demonstrated defects in the current loop**. The bundle shows neither `installFromRegistry`’s implementation nor the published-drive caller. The visible existing test exercises an immediately fatal integrity error with explicitly supplied retry parameters; it does not establish default wiring or eventual exhaustion.

   **Resolution:** Exercise the actual production defaults with controlled time and a registry fixture that remains unavailable through the cache interval. Assert attempt timestamps, eventual success after visibility, and rejection when every attempt fails. Include the loop and caller in the review material.

   Confidence: high about the new test’s blind spot; current runtime correctness remains unassessable from this bundle.

4. **`packages/conformance/test/registry-install.test.ts:110` — a tradeoff I would have made differently — low — The assertion rejects schedules that outlast the cache but lack the chosen additional margin.**

   With `REGISTRY_TRIES = 12` and `REGISTRY_WAIT_MS = 30_000`, attempts occur nominally through 330 seconds. That outlasts a 300-second cache, yet the assertion fails because it requires more than 360 seconds. With 13 attempts, the final attempt is at 360 seconds and strict `>` still rejects it.

   This is **not a violation of the explicitly stated “exceeds 300 seconds plus two waits” policy**: the assertion implements that policy correctly. It does mean the test cannot also be described as failing *only* settings that do not outlast the cache. Conflating those properties makes a harmless scheduling change look like a correctness regression.

   **Resolution:** Separate the necessary cache-window condition from the deliberately stronger margin policy, and test actual scheduling for both.

   Confidence: high.

The numeric change itself is sound under the assumed schedule: 20 attempts with 19 awaited 30-second gaps span 570 seconds. The assertion is not tautological—it rejects the former ten-attempt setting—but it does not establish that this schedule executes. The section count is likewise not universally tautological; it can detect some omissions, but cannot challenge omissions defined by its own exclusion rules.

All 15 supplied package manifests consistently change line 3 from `5.0.0` to `5.0.1`. Their shown internal dependencies remain `workspace:*`; no stale explicit internal version appears. The bundle does not establish that no additional, unchanged workspace manifest exists.

No concrete TypeScript cast, declaration-merging, generic-erasure, or predicate bypass is demonstrated here. Nor does the supplied runtime excerpt establish an actual error-to-success path.

The framing is useful for bundle coverage and regression resistance. For the retry change, the sharper question is whether trusted execution actually uses the declared schedule and rejects exhaustion. Repository-controlled assertions alone cannot establish that, and the omitted loop prevents a verdict on the most important fail-closed property.