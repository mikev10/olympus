# External review of R46b, gemini, 2026-12-24

The external review of R46b (the first v2 publish): the retry window of the published drive, its test, and two changes that rode in the range (the review bundle generator's changelog exclusion and the 5.0.1 version bump). Triaged in `2026-12-24-R46b-first-v2-publish-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition; the pre-run listing is the manifest's `cleanRoom`. `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, not a name Google's API service reported. Nothing was billed.
- **Cross-family agreement:** gemini-1 with codex-1, gemini-2 with codex-2, gemini-3 with codex-3; gemini-4, gemini-5, gemini-6, gemini-7 alone.
- **Date:** 2026-12-24
- **Bundle:** `2026-12-24-R46b-first-v2-publish-review-bundle.txt`, SHA-256 `0279dfb9d6769909ab9ed939f0f80c7df3a4b218feebadde889a14120056372f`, base `958a5e2a` (`reviewed/R128`), head `c6dffc31` (unit/r46b with v2 merged in). New files in full and modified files as function-context diffs, except `.claude/skills/review-request/SKILL.md`, which went in whole (D-R46b-08); `docs/decisions/`, `docs/reviews/`, `docs/plan/`, `pnpm-lock.yaml` and `CHANGELOG.md` files excluded. Prompt: `2026-12-24-R46b-first-v2-publish-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said none of either. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3, 4, 6 and 7 answered; item 5 not addressed under its own heading.
- **Citations:** line numbers are positions in the bundle's new side, treated as hints.

---

reviewed/R128
c6dffc31
packages/vault/package.json
5f75161a976f21551ddea0aa59720b79

Prior context: none. Lookups performed: none.

### Findings

1. **`.claude/skills/review-request/SKILL.md:97,179` — factually wrong — high**
   - **Bypass:** Both the bundle generator (`SKILL.md:97`) and the section-count self-check (`SKILL.md:179`) skip any path matching `docs/decisions/*|docs/reviews/*|docs/plan/*|pnpm-lock.yaml|CHANGELOG.md|*/CHANGELOG.md`. Because `*/CHANGELOG.md` matches at any depth and both loops share the exact same `case` pattern, a file named `CHANGELOG.md` placed anywhere in the repository (or any code/config file placed under `docs/decisions/`, `docs/reviews/`, or `docs/plan/`) is omitted from the review bundle while `sections` and `expected` still agree.
   - **Concrete construction:** Add `packages/compiler/roles/CHANGELOG.md`, `packages/api/rubrics/CHANGELOG.md`, or `packages/api/setup/CHANGELOG.md` (all directories listed in `package.json` `"files"`), or a script/data file named `CHANGELOG.md` referenced by `package.json` `"scripts"`/`"bin"` or `fs.readFileSync`, or a `.ts` module under `docs/decisions/` imported from `packages/`. Neither reviewer sees a byte of it, the section-count check passes, and a `packages/.../CHANGELOG.md` line in `=== CHANGED ===` blends into routine release diffs.
   - **Resolution:** Restrict the changelog exclusion to specific package-root paths (e.g., `packages/*/CHANGELOG.md|packages/drivers/*/CHANGELOG.md`) rather than `*/CHANGELOG.md` at arbitrary depth, and add a CI/generator check that refuses excluded paths inside runtime/packaged directories (`src/`, `roles/`, `rubrics/`, `setup/`, `scripts/`) or referenced by imports/`package.json`.

2. **`.claude/skills/review-request/SKILL.md:95,178` — factually wrong — high**
   - **Issue (fails open on deletions and type changes):** Both the bundle generator (`SKILL.md:95`) and the `expected` counter (`SKILL.md:178`) filter with `--diff-filter=ACMR`. Deleted files (`D`) and type-changed files (`T`, e.g., replacing a regular file with a symlink) are omitted from both loops, so `sections == expected` still passes with no diff section emitted.
   - **Concrete construction:** Delete an entire test file or guard module (e.g., `packages/conformance/test/registry-install.test.ts`). It appears only as a one-line stat in `=== CHANGED ===` (just as `.changeset/r128-agent-files-escalate.md | 7 -` does in this bundle), no section is emitted, `expected` does not count it, and reviewers cannot see what assertions or checks were removed — directly undermining the fail-closed invariant against a shrunken suite.
   - **Resolution:** Include `D` and `T` in `--diff-filter` (or drop `--diff-filter`), and remove `[ -f "$f" ] || continue` for files present at `<base>` so deleted files still emit `git diff <base>..HEAD -- "$f"`.

3. **`packages/conformance/test/registry-install.test.ts:106-111` — factually wrong — medium**
   - **Issue (tautological with respect to runtime behavior):** The window test only evaluates `(REGISTRY_TRIES - 1) * REGISTRY_WAIT_MS` on the exported constants. It never verifies that `installFromRegistry` defaults to those constants, that the release-check caller passes them, or that the retry loop actually executes `REGISTRY_TRIES` attempts spaced by `REGISTRY_WAIT_MS`. As line 102 shows (`installFromRegistry(install, config, 3, 100)`), `installFromRegistry` takes explicit `tries` and `waitMs` parameters.
   - **Concrete construction:** If the release-check caller passes hardcoded `(install, config, 10, 30_000)`, or `installFromRegistry` ignores/misuses `REGISTRY_TRIES`/`REGISTRY_WAIT_MS` (e.g., off-by-one loop bound or early return), the test still passes while the real drive fails against a 300 s edge cache.
   - **Confidence & what to check:** Medium-high. The `-W` diff of `packages/conformance/src/registry/release.ts:208-226` only shows the constant declarations, not `installFromRegistry` or its callers. Inspect `installFromRegistry` and every call site in `packages/conformance/src/registry/release.ts` to verify default wiring and loop bounds.
   - **Resolution:** Exercise `installFromRegistry` with its default arguments using a fake clock / injected sleep so the test verifies the actual number of attempts, spacing, and rejection on exhaustion without waiting 570 s.

4. **`packages/conformance/test/registry-install.test.ts:109-110` — a tradeoff I would have made differently — medium**
   - **Issue (both false-pass and false-fail cases on the inequality):** `(REGISTRY_TRIES - 1) * REGISTRY_WAIT_MS > 300_000 + 2 * REGISTRY_WAIT_MS` simplifies to `(REGISTRY_TRIES - 3) * REGISTRY_WAIT_MS > 300_000`:
     - **Broken settings that pass:**
       - No upper bound on total wall-clock duration: raising `REGISTRY_TRIES` or `REGISTRY_WAIT_MS` arbitrarily (e.g., `REGISTRY_TRIES = 4, REGISTRY_WAIT_MS = 301_000` -> 15 min) passes even if it exceeds the Vitest test timeout or CI job timeout and gets killed mid-retry.
       - No lower bound on `REGISTRY_WAIT_MS`: `REGISTRY_TRIES = 300_004, REGISTRY_WAIT_MS = 1` passes while hammering the registry at 1 ms intervals (risking rate-limiting). Degenerate negative inputs such as `REGISTRY_TRIES = 0, REGISTRY_WAIT_MS = -200_000` also pass (`200_000 > -100_000`).
     - **Harmless/beneficial changes that fail (pushing authors to weaken the test):**
       - Because the right-hand side scales with `2 * REGISTRY_WAIT_MS`, increasing `REGISTRY_WAIT_MS` to poll less aggressively inflates the required span. For example, `REGISTRY_TRIES = 4, REGISTRY_WAIT_MS = 180_000` (tries at 0m, 3m, 6m, 9m: 540 s span, two tries strictly after 300 s) fails (`540_000 > 660_000` is false); `REGISTRY_TRIES = 5, REGISTRY_WAIT_MS = 150_000` (600 s span, longer than the current 570 s) also fails (`600_000 > 600_000` is false).
       - Switching from a fixed interval to exponential backoff breaks the hardcoded `(REGISTRY_TRIES - 1) * REGISTRY_WAIT_MS` formula.
   - **Resolution:** Derive the schedule of attempt timestamps from a shared helper used by the retry loop, assert `REGISTRY_WAIT_MS` is positive and above a sensible floor (e.g., `>= 1_000`), assert the desired count of attempts strictly after `300_000` ms directly on those timestamps, and assert an upper bound below the CI/Vitest timeout.

5. **`packages/conformance/src/registry/release.ts:208-226` & `.claude/skills/review-request/SKILL.md` (Framing / Item 7) — unclear — medium**
   - **Issue:**
     - The prompt names *"The retry loop's bound: when every try fails, the release check must fail, never pass or skip"* as the first mechanism that matters most, but the `-W` diff of `packages/conformance/src/registry/release.ts` only includes lines 208–226 (the constant declarations). Neither `installFromRegistry` nor its caller is shown, so fail-closed behavior on exhaustion cannot be verified from this bundle.
     - `.claude/skills/review-request/SKILL.md` is listed as modified (`11 +-`) in `=== CHANGED ===`, yet it appears in full with no `diff --git` header or hunk markers, contradicting the prompt's statement that every modified file is shown as a unified diff and obscuring which 11 lines changed in this range.
     - For the retry window change, the two-sided question on the test is well-framed, but it omits the operational question of whether the new worst-case duration (570 s of waits plus 20 `npm install` invocations) fits inside the Vitest and CI job timeouts without being killed early.
   - **Resolution:** Include the full retry function/caller when asking reviewers to verify fail-closed retry behavior, ensure modified files always render as unified diffs, and check the CI/Vitest timeout budget alongside the 300 s floor.

6. **`.claude/skills/review-request/SKILL.md:102` — factually wrong — low**
   - **Issue:** For files not present at `<base>`, the generator runs `cat "$f"` (reading the working tree) instead of `git show "HEAD:$f"`, while modified files use `git diff <base>..HEAD` (reading from `HEAD`). Any uncommitted working-tree edit to a new file leaks into the bundle while its header claims `HEAD: <sha>`, breaking the stated reproducibility property (`SKILL.md:154-156`).
   - **Resolution:** Replace `cat "$f"` with `git show "HEAD:$f"`.

7. **`.claude/skills/review-request/SKILL.md:177-182` — a tradeoff I would have made differently — low**
   - **Issue:** The section-count, nonce, and size checks in `SKILL.md` only `echo "FAIL: ..."` (exiting 0) and depend on the operator/agent noticing and stopping. In addition, comparing only scalar counts (`sections -eq expected`) allows a dropped file (e.g., `[ -f "$f" ]` failing on a submodule or missing working-tree file) and a line matching `^===== .* =====$` inside another file to cancel each other out.
   - **Resolution:** Move bundle generation and verification into a committed script with `set -euo pipefail` that exits non-zero on any check failure, and compare the exact list of emitted section paths against the expected diff paths rather than comparing counts alone.

---

### Language-Specific Escape Hatches (Item 4)
None observed in the TypeScript diffs shown (`packages/conformance/src/registry/release.ts` and `packages/conformance/test/registry-install.test.ts` use plain numeric constants and standard assertions with no casts, `any`, `unknown`, type predicates, or module augmentations).

### Mechanisms Assessed as Sound (Item 6)
- **Workspace `package.json` version bump (`5.0.0` -> `5.0.1`):** All 15 `package.json` files in the bundle moved uniformly from `5.0.0` to `5.0.1`, and every internal `@olympus-ai/*` dependency across all 15 manifests uses `"workspace:*"` with no stale hardcoded `5.0.0` references. Only `packages/cli/package.json` (`olympus-ai`) is non-private, and its `prepublishOnly` guard is intact. *(Confidence: medium-high — root `package.json` and any other packages outside the 15 changed manifests are not in the bundle; verify with `git grep '"version"' '**/package.json'` that no workspace manifest remained at `5.0.0`.)*
- **NUL-delimited path iteration (`-z` and `IFS= read -r -d ''` in `SKILL.md:95,178`):** Correctly prevents `core.quotePath` from silently dropping non-ASCII filenames.
- **Trailing 32-hex-char nonce (`openssl rand -hex 16`) and runner-side delimiter/token-count checks (`SKILL.md`):** Sound for their stated, bounded claims (tail delivery and minimum ingestion size), with their non-claims documented accurately.
