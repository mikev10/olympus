# External review of R73, gemini, 2026-12-25

The Gemini family's review of R73, review depth by risk class, over the unit's bundle. The triage of this review and of the Codex family's is `2026-12-24-R73-review-depth-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to `gemini-4-neon`, offering no tools; `cleanRoom` is `null` because an API call loads no local configuration. The first request was answered HTTP 503 and the second, also at the flex tier, is the one recorded (`invocation.attempts`).
- **Cross-family agreement:** gemini-2 (codex-5) and gemini-6 (codex-6) were raised by Codex too. gemini-1, gemini-3, gemini-4, gemini-5 and gemini-7 were raised by Gemini alone.
- **Date:** 2026-12-25 (UTC, as the manifest records it)
- **Bundle:** `2026-12-24-R73-review-depth-review-bundle.txt`, SHA-256 `58576ceee7372f742be7240a4342439240c27a084f3c395d85f81c0aef1bc5b1`, base `f53e3da0` (`reviewed/R51`), head `26f05f60` (the unit branch as shipped). Every new file in full and every modified file as a diff showing each changed function whole; `docs/decisions/` and `docs/plan/` are named in its change list and their contents left out. Two changes merged before the unit ride in the range: `CLAUDE.md` rule 8 and the early-release notices. Prompt: `2026-12-24-R73-review-depth-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context and performed no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 3 and 5 are answered by the numbered findings, item 2 by gemini-3 and gemini-4, item 6 names six mechanisms as sound, and item 7 calls the framing partly right and asks instead about resumes, callers that must pass a new field, and whether each entry fails when its property is removed. Item 4, language escape hatches, has no answer of its own; gemini-2's optional field is the nearest.
- **Citations:** line numbers are positions in the bundle's files, hints and not locations in the repository.

---

BASE: reviewed/R51
HEAD: 26f05f60
packages/vault/src/types.ts
536afc50691ef7ba1c048106b38d059c

Prior context: none. Lookups performed: none.

---

### Findings (ordered by severity)

#### 1. `packages/api/src/panel.ts:108-128` (specifically lines 116, 122) — **factually wrong** — **high**
- **Issue**: On resume, `panelRefusal` checks whether any panel seat still to run would duplicate a reviewer that already ran before the stop (`for (const done of ran)`), but it resolves the pending seat's driver **only at the role's starting tier** (`tierFor(resolved.scope, 'review', { iterations: 0, retries: 0, starts: 0, conflicts: [] })` at line 116), ignoring `raisedTiers(policy, role)`. The first loop (lines 79–105) was updated for R73 to check `[{ name: null, tier: start }, ...raisedTiers(policy, role)]`, but the resume loop was not.
- **Concrete construction**:
  1. Policy has a 2-seat panel, `reviewer` starting at `standard`, and a risk class raising `reviewTier` to `deep`.
  2. A change touches that class. Seat 1 runs at `deep` on `driverA` (resolving `deep` → `driverA-deep`), passes, and the process stops before seat 2 runs.
  3. On resume, the host assigns `driverC` to seat 1 and `driverA` to seat 2 (where `driverA` resolves `standard` → `driverA-standard` and `deep` → `driverA-deep`).
  4. In `panelRefusal`: the first loop compares seat 1 (`driverC`) against seat 2 (`driverA`) at both `standard` and `deep` and passes (they are distinct). The resume loop compares `done` (`driverA`, `driverA-deep`) against seat 2 (`driverA`) only at `standard` (`driverA-standard` ≠ `driverA-deep`) and passes.
  5. Seat 2 then runs at `deep` on `driverA` (`driverA-deep`) — the exact same driver and model that already ran seat 1 before the stop, violating panel distinctness.
- **Resolution**: In the `for (const done of ran)` loop, iterate over `[startingTier(policy, role), ...raisedTiers(policy, role).map((r) => r.tier)]` (just like the first loop) and refuse if any reachable tier resolves a pending seat to `was`. Add a conformance assertion covering `resumeRun` with a raised-tier class.

---

#### 2. `packages/core/src/station/machine.ts:193,228` — **a tradeoff I would have made differently** (fail-open boundary) — **medium**
- **Issue**: `TransitionInput.riskClasses` is optional (`riskClasses?: readonly string[]`) and `transition()` silently defaults it to `[]` at line 228 (`(input.riskClasses ?? [])`). If a caller invokes `transition()` at `from === 'review'` without passing `riskClasses` under a policy whose `riskClasses` declares `approval: 'human-required'`, the exit silently advances as `auto` (fails open). Contrast this with `panelsMissing` right above it in the same function (lines 215–217), which explicitly fails closed when `input.panelsMissing === undefined && input.policy.reviewPanel !== null`.
- **Concrete bypass**: Any current or future caller of `transition()` that omits `riskClasses` (a single omitted property in a refactor or new exit-checking helper) bypasses every risk class's `human-required` gate without a compile error or runtime refusal.
- **Resolution**: Mirror `panelsMissing`: when `input.from === 'review'`, if `input.riskClasses === undefined` and any class in `input.policy.riskClasses` sets `approval === 'human-required'`, refuse closed (or make `riskClasses` required when `from === 'review'`).

---

#### 3. `packages/conformance/src/registry/review-depth.ts` (`RISK_CLASS_CANNOT_LOWER_A_REVIEW`, ~lines 202–246) — **factually wrong** — **medium**
- **Issue**: The 300-iteration property loop in `RISK_CLASS_CANNOT_LOWER_A_REVIEW` only checks that `depth.seats` is within `[defaultSeats, families]`, that `tierFor(..., depth.tier)` does not lower the role's tier, and that an empty path list returns defaults. It **never checks that `depth` actually reflects the strictest of the touched classes**. Moreover, every other conformance assertion in `review-depth.ts` configures at most **one** risk class (`payments` or `gate`).
- **Realistic change that breaks the property while passing every conformance assertion**:
  - Changing `classifyReview` to take the *first* (or *last*) matching class instead of the strictest across all touched classes (e.g., replacing `tierRank(cls.reviewTier) > tierRank(tier)` with `tier === null`, or replacing `Math.max(seats, ...)` with `seats = ...`, or overwriting `approval` on a later class that omits `approval`) passes the entire conformance registry.
  - Inside `RISK_CLASS_CANNOT_LOWER_A_REVIEW` itself, a `classifyReview` that ignores `policy.riskClasses` completely and always returns defaults passes the entire 300-iteration loop.
- **Resolution**: In the 300-iteration loop, independently compute the expected strictest `tier`, `seats`, and `approval` across all matching classes for each generated `(policy, paths)` and assert exact equality on `depth`. Also add a line-level multi-class scenario (e.g., class A sets `reviewTier: 'deep'`, class B sets `reviewSeats: 2` and `approval: 'human-required'`) so strictest-wins is enforced end-to-end in the registry, not only in `packages/api/test/review-depth.test.ts`.

---

#### 4. `packages/conformance/src/registry/review-depth.ts` (`REVIEW_CLASSIFIED_BEFORE_A_SEAT`, ~lines 153–191) — **factually wrong** (tautological resume check) — **medium**
- **Issue**: The assertion claims to verify that `review-classified` "is recorded once for each accepted diff, across a stop and a resume." However, the stop in the test occurs at the `review` **exit** (`approval-required`), after all review seats have already passed. When `resumeRun` runs after `approveStation`, `nextStep` steps directly to `case 'exit':` and never enters `case 'review':` or calls `classifyAtReview`.
- **Realistic change that breaks the property while passing the assertion**: Replacing `classifiedAlready(vault, ...)` with an in-memory `Set<string>` on `LineContext` (which is lost on process restart/resume) still passes this assertion: all review seats in `startRun` share one `LineContext` (`mine.length === 1`), and `resumeRun` never calls `classifyAtReview` (`after.length === 1`).
- **Resolution**: Stop the run *mid-review* (e.g., after seat 1 passes and before seat 2 runs, or via a driver/stop between seats), then call `resumeRun` with a fresh `LineContext`, and assert that `review-classified` is still recorded exactly once for `hash`.

---

#### 5. `packages/core/src/policy/validation.ts:1060-1063`, `docs/guide/configuration.md:265`, `.changeset/r73-review-depth.md:17` — **factually wrong** — **medium**
- **Issue**: `docs/guide/configuration.md:265` states: *"A class that sets none of the three, or would lower any of them, is refused when the policy loads, so a class can add review and never remove any"* (and `.changeset/r73-review-depth.md:17` makes the same claim). In `validateRiskClasses`, `reviewSeats` below `reviewPanel.seats` and `approval: 'auto'` are refused, but `reviewTier` is **never compared against any review role's tier** (`validateRiskClasses` does not even receive `roles`).
- **Concrete configuration hazard**: A policy with `reviewer: { tier: 'deep' }` and `riskClasses: { payments: { paths: ['src/billing/**'], reviewTier: 'fast' } }` validates cleanly and loads with no error. While `tierFor` enforces the floor at runtime (so the review is not actually lowered), the class silently does nothing — contradicting both the doc's claim and the rule that a class which changes nothing is refused.
- **Resolution**: Either (a) pass `roles` into `validateRiskClasses` and refuse a `reviewTier` strictly below the lowest starting `review` tier among reviewing roles (or below every reviewing role's tier), or (b) correct `docs/guide/configuration.md` and `.changeset/r73-review-depth.md` to state accurately that `reviewTier` is a floor and is not checked against role tiers at load time.

---

#### 6. `CLAUDE.md:59` (Rule 8) — **unclear** (unlisted publish paths) — **medium**
- **Issue**: Rule 8 forbids pushing a `v*` tag, approving a deployment to the `npm` environment, and running `npm publish`, `npm unpublish`, `npm dist-tag`, or `npm deprecate`. It leaves several realistic paths to publishing unnamed in a repo that uses **pnpm workspaces + changesets** (`CLAUDE.md:50`):
  - **`pnpm publish`** and **`pnpm changeset publish` / `changeset publish`** (the primary publish commands in a pnpm+changesets workspace, neither of which is `npm publish`).
  - **`gh release create`** (or GitHub API release creation), which creates and pushes a `v*` tag on the remote without running `git push`.
  - **`gh workflow run`** (triggering a publish workflow via `workflow_dispatch`).
- **Claims vs. enforcement**: The rule is a session convention in `CLAUDE.md` rather than a technical control; it does not falsely claim CI enforcement, and its statement that an npm version number "can never be used again" is accurate for the public npm registry (even after a <72h unpublish, the version string remains blocked).
- **Resolution**: Broaden the prohibition in Rule 8 to cover any package-manager or release-tool publish (`pnpm publish`, `changeset publish`, `yarn publish`, direct registry API) and any remote tag/release/workflow trigger (`gh release create`, `gh workflow run`), stated as a general prohibition on publishing or triggering a publish by any mechanism.

---

#### 7. `packages/api/src/review-depth.ts:49` — **a tradeoff I would have made differently** — **low**
- **Issue**:
  1. `picomatch([...cls.paths], { dot: true })` uses default case-sensitive matching (`nocase: false`), while `docs/guide/getting-started.md:8-13` explicitly supports macOS and native Windows (case-insensitive filesystems by default). On a case-insensitive host or bind-mounted workspace, an author model that adds or renames a file with altered casing (e.g., `src/Billing/pay.ts` when the class glob is `src/billing/**`) can have that file resolved by case-insensitive imports/tooling while failing to match `src/billing/**` in `classifyReview`. (Confidence: medium — depends on whether the host is macOS/Windows and whether the target stack resolves case-insensitively; checkable by running `diff` + `classifyReview` on a case-insensitive mount.)
  2. Passing an array of patterns directly to `picomatch([...cls.paths], { dot: true })` ORs the patterns, so if a policy author writes a negation pattern like `["src/billing/**", "!src/billing/README.md"]` expecting exclusion, `picomatch` treats `!src/billing/README.md` as matching every path in the repo except `src/billing/README.md`. This fails closed (over-classifies rather than under-classifies), so it is not an author bypass, but it is a silent configuration trap. (Confidence: high for `picomatch` array semantics; uncertain whether `isTreeRelativeGlob` already rejects leading `!` since `isTreeRelativeGlob` is outside this diff.)
- **Resolution**: Document case-sensitivity explicitly (or match case-insensitively on case-insensitive hosts / normalize against the repo's case policy), and reject leading `!` in `validateRiskClasses` if negation is not supported.

---

### Early-release notices (`README.md:14-17`, `docs/guide/getting-started.md:7-8`)
No findings. Both notices are accurate, make no false or unenforceable claims, and appropriately caveat maturity ("passes its own checks and has not yet been proven by regular use on real projects").

---

### Mechanisms Assessed as Sound (#6)

1. **Diff binding & recomputation (`reviewDepthOf`, `latestPassed`, `classifyAtReview` in `packages/api/src/line.ts:1558-1627`)**: Recomputing depth from the Vault's `latestPassed` bundle (the same bundle `accepted(ctx)` hands to `review()`) rather than caching it in `RunState` ensures the classified diff and the reviewed diff are the same object, and prevents any model output or task claim from influencing depth.
2. **Decision recording & Vault attribution (`packages/vault/src/local/vault.ts:541`, `packages/api/src/line.ts:1600-1606`)**: `review-classified` is restricted to `decidedBy: 'line'`, carries `diffSha256`, is written before any seat runs, and handles a crash between `recordDecision` and `commit({ tasks })` cleanly without duplicating the decision.
3. **Tier floor enforcement (`packages/core/src/policy/tier.ts:50-59`, `packages/api/src/line.ts:804,1228,2407`)**: `tierFor` and `escalationAt` treat `floor` monotonically (a lower floor or lower escalation ceiling never lowers the tier), and `reviewFloor` is applied consistently at seat resolution, attempt start, and `runTask` (including the security seat).
4. **Prototype-safe policy resolution (`packages/core/src/policy/engine.ts:241`)**: `policy.riskClasses` is frozen on a `null` prototype, preventing prototype-chain lookup issues.
5. **Approval & standing consistency (`packages/api/src/run.ts:2244-2248,2520-2532`)**: `line.ts`, `approveStation`, and `standingOf` all derive `approvalClasses` and `seats` from the same `reviewDepthOf` over Vault records, and `nightly-review.ts:138` projects only typed/numeric fields with no untrusted strings.
6. **Backward compatibility (`I4.no-class-no-change`)**: Policies without `riskClasses` or `reviewPanel.seats` resolve to all panel seats and record no `review-classified` decision.

---

### Assessment of the Framing (#7)

The adversarial framing ("how would the author model get a lighter review or a mismatched classification?") is **partially right, but aims at the wrong primary failure mode for this code**:

- Because the author model does not control the Policy, Vault, or diff computation, and `classifyReview` is a pure function of `(policy, diff.paths)`, the author model has almost no direct leverage over the classification arithmetic itself—outside of (a) editing unguarded callers/configs outside a class's globs (which `docs/guide/configuration.md:271-275` explicitly acknowledges as a boundary of path-based classification) and (b) case-sensitivity mismatches on case-insensitive filesystems.
- The **better questions for this unit** are about **runtime/operator boundaries and conformance completeness**:
  1. *Where do multi-step lifecycles (resume, host reconfiguration, multi-class combination) diverge from the single-shot happy path?* — This caught the `panelRefusal` resume bug (#1).
  2. *Where do internal contracts rely on callers remembering to pass a new field?* — This caught `TransitionInput.riskClasses` failing open (#2).
  3. *Do the conformance assertions actually fail when each claimed property (strictest-wins, cross-resume deduplication, resume panel checks) is deleted?* — This caught the two conformance gaps (#3, #4).