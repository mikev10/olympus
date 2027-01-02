# External review of R101, gemini, 2027-01-02

The review of R101, the policy names the family that reviews: the
`reviewFamilies` policy field, its admission, resume, line and nightly checks,
and their conformance assertions. The triage is
`2027-01-02-R101-review-families-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API
  call to `gemini-4-neon`, offering no tools. `cleanRoom` is `null` because an
  API call loads no local configuration. Three requests at the flex tier
  ended with HTTP 503, and the standard request answered. Outcome `counted`:
  55,559 input tokens against a floor of 39,779, and all four bundle markers
  echoed.
- **Cross-family agreement:** gemini-1 and the first half of gemini-2 were
  raised by Codex too (codex-2). The second half of gemini-2, and gemini-3,
  gemini-4 and gemini-5, were raised by Gemini alone.
- **Date:** 2027-01-02
- **Bundle:** `2027-01-02-R101-review-families-review-bundle.txt`, SHA-256
  `2a232886be8754cb61cb77040ad3302c91ff4d52acdc8bd712a9059cee2ae30c`, base
  `aea4a619` (`reviewed/R135`), head `a1d9e7cc` (the unit's built tip). It
  held every changed file of the three unit commits, new files whole and
  modified files as function-context diffs. `docs/decisions/R101.md`,
  `docs/decisions/README.md` and `docs/plan/STATUS.md` were left out and named.
  Prompt: `2027-01-02-R101-review-families-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context
  and performed no lookups. This is its own report and cannot be checked
  independently.
- **Coverage, and any gap:** every numbered item was answered. Items 1 and 2
  came back as findings, 3 to 5 in a section of their own, 6 with four
  mechanisms called sound, and 7 with a section on the framing.
- **Citations:** line numbers are positions in the bundle's new side, not in
  the repository, and were treated as hints. Each finding was located by the
  construct it names.

---

reviewed/R135
a1d9e7cc
packages/core/test/review-families.test.ts
0ad70358f193cffd0003fb988c8e4c9a

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/conformance/src/registry/review-families.ts:242-246`** — **factually wrong** (tautological conformance check) — **medium**
   - **Issue:** `CHANGES_NO_GRADE` (`I6.the-list-changes-no-grade`) claims that under a `reviewFamilies` list allowing the builder's family, L3 still refuses a same-family reviewer as `same-family-reviewer`. However, the L3 check calls `seatReviewer(...)` from `@olympus-ai/core` directly, passing no `Policy` and no `reviewFamilies` (indeed `seatReviewer` does not accept either). The `listRun` loop above it (lines 234-240) runs at the default level below L3.
   - **Concrete bypass:** A realistic change in `packages/api/src/line.ts:2435` or `2471` that skips `seatReviewer` (or caps the level passed to it at `2`) whenever `ctx.policy.reviewFamilies !== null` would let `reviewFamilies` bypass L3's `same-family-reviewer` refusal, violating I6, while `CHANGES_NO_GRADE` continues to pass.
   - **Resolution:** Drive `line.ts` at L3 with safe/real components (as `decisions.ts` does for `admission:controls-unavailable` / `resume:unsafe-above-l1`) under a policy with `reviewFamilies` containing the builder's family, or narrow the assertion title to state that it only verifies `seatReviewer` in isolation while L3 line execution remains `blocked-until-m3`.

2. **`packages/conformance/src/registry/review-families.ts:86-88, 106, 121, 129, 137, 158, 311, 319`** — **a tradeoff I would have made differently** (brittle prose-matching assertions) — **low**
   - **Issue:** `REFUSED_AT_ADMISSION`, `REFUSED_AT_RESUME`, and `NIGHTLY_HELD` assert on exact quoted prose substrings in human-readable `detail` strings (`"'reviewer'"`, `"'reviewer2'"`, `"risk class 'hot'"`, `'seat 2'`, `'gpt'`, `'other'`, `'fourth-family'`). Additionally, the panel seat-2 `listRun` sub-case (lines 128-131) checks `policyRefused(outcome, ['seat 2'])`, which matches `panelRefusal`'s message rather than `reviewFamiliesRefusal`'s (because `panelRefusal` runs first in `packages/api/src/run.ts:1576-1580`), so that sub-case passes even if `reviewFamiliesRefusal` were never called for panel runs (the direct call on line 119 covers the function in isolation, not its wiring).
   - **Harmless change that breaks them:** Rewording the human-facing refusal text in `packages/api/src/panel.ts:154-164` or `packages/api/src/nightly-review.ts:310` (for example, changing single quotes to double quotes or rephrasing `risk class 'hot'`) breaks these conformance assertions despite unchanged enforcement semantics, creating pressure to weaken them.
   - **Resolution:** If conformance must verify the seat, class, and family on `PolicyRefusal` / `NightlyRefusal`, carry them as structured fields rather than parsing prose (consistent with `packages/core/src/station/types.ts:242-244`), or relax the substring checks so minor copy edits do not break conformance.

3. **`packages/conformance/src/registry/review-families.ts:104-110, 128-139`** — **unclear** (unverified claim in conformance assertion) — **low**
   - **Issue:** `REFUSED_AT_ADMISSION` claims each refusal occurs "before a base is taken... with nothing provisioned, no model called and no run state or tree left." First, `leftBehind(rig, vault)` is only called in the first sub-case (single reviewer), not in the later-panel-seat or risk-class-raised sub-cases. Second, because `admitting` wraps post-base refusals in `withoutBase` (`packages/api/src/run.ts:1629`), moving `reviewFamiliesRefusal` *after* `snapshotBase` (taking and then discarding a base) would still pass `leftBehind` and the entire assertion.
   - **Resolution:** Call `leftBehind` in all three sub-cases, and either assert that no base snapshot is attempted (e.g., via an unwritable workspace store or spy) or reword the title to "leaves no run state or tree behind."

4. **`packages/conformance/src/registry/review-families.ts:176-184`** — **unclear** (incomplete field checks in `HELD_WHERE_IT_RUNS`) — **low**
   - **Issue:** In the first sub-case (`reviewerOutsideTheList`), the assertion checks `refused?.family` and `refused.allowed`, but does not verify `refused.task === HELLO_REVIEW` or `refused.seat === 'review'` (unlike the security-seat sub-case, which checks `refused.seat === 'security'`). Neither sub-case checks `state.results[task] === undefined` to confirm no result ref was committed in run state.
   - **Resolution:** Assert `refused.task === HELLO_REVIEW`, `refused.seat === 'review'`, and `state.results[refused.task] === undefined` (and `state.results[SECURITY] === undefined`).

5. **`packages/api/src/panel.ts:150` & `packages/api/src/line.ts:2412`** — **unclear** (confidence: low-to-medium; depends on code outside the bundle) — **low**
   - **Issue:** When `policy.reviewPanel === null`, `reviewFamiliesRefusal` only checks `seat = 1` (`components.reviewer`), even if the host has `components.panel` populated (permitted per `panel.ts:59`). Because the party controls the task graph including its task IDs, if `parseGraph` allows a review task with a panel-like ID (e.g. `rev.panel-2`) and `reviewDriverOf` dispatches on the task ID suffix without checking `policy.reviewPanel !== null`, admission would not check `components.panel[0]`.
   - **Impact:** Not a bypass of the core invariant — `packages/api/src/line.ts:2433` still runs `reviewFamilyRefusal` before calling the driver, so the seat would be refused at `review` and never counted; at worst it would fail at `review` rather than at admission.
   - **What to check to resolve:** Verify in `parseGraph` (not in bundle) that `.panel-N` task IDs are rejected in supplied graphs, and/or in `reviewDriverOf` that `components.panel` is ignored when `policy.reviewPanel === null`.

---

### Additional Checks (Items 3–5 from Prompt)

- **Fail-open paths (3):** None found in the new code. Missing drivers and tier-resolution errors in `reviewFamiliesRefusal` (`panel.ts:157-159`) return refusals. An empty `reviewFamilies` reaching `line.ts:2517` (e.g., via an unchecked cast) throws rather than allowing; in `panel.ts:161` and `nightly-review.ts:308` it refuses. One caveat I cannot verify from the bundle: `reviewFamiliesRefusal`, `reviewFamilyRefusal`, and `familyExcluded` all check `allowed === null` (not `== null`). Assuming `readAdmission` re-resolves stored pre-R101 policies through `StrictPolicyEngine.resolvePolicy` (matching how `panel.ts:65` checks `policy.reviewPanel === null`), `reviewFamilies` is always `null` or `ModelFamily[]`. If a pre-R101 `Policy` were ever passed without re-resolution, `allowed` would be `undefined` and throw a `TypeError` (failing closed, though breaking resume of pre-R101 runs).
- **TypeScript escape hatches (4):** None introduced in production code. `line.ts:2515-2517` explicitly destructures `[first, ...rest]` and throws on `undefined` to satisfy the non-empty tuple type without a cast. `decisions.ts:59` preserves an exhaustive `switch`. Type assertions (`as ModelFamily`, `as Driver`, etc.) appear only in tests and conformance harnesses.
- **Configuration satisfied without doing what it appears to do (5):** `examples/policy.yaml` and `packages/api/setup/policy.yaml` ship `reviewFamilies` commented out (intended by spec: absent means no change). As `docs/guide/configuration.md` itself notes, for custom endpoints the family is whatever the operator declared in the endpoint file, so a misdeclared endpoint satisfies `reviewFamilies` regardless of what model sits behind it.

---

### 6. Mechanisms Assessed as Sound

- **Policy validation and resolution (`packages/core/src/policy/validation.ts:1022-1067`, `engine.ts:245-246`):** Sound. `DOCUMENT_KEYS` prevents typos/unknown keys; `validateReviewFamilies` rejects non-arrays, empty arrays, invalid family names, duplicates, and any `reviewPanel` seat excluded by `reviewFamilies`; `resolvePolicy` re-validates and deep-freezes the array; absent and `null` both resolve to `null` and round-trip cleanly.
- **Line review checks (`packages/api/src/line.ts:2433-2434, 2469-2470, 2512-2523`):** Sound. Every seat at `review` (reviewer, panel seats, and security reviewer) passes through `review()`, is checked before `startAttempt`/`runTask` at the actual resolved tier (including risk-class floor and any escalation), and is checked again after `runTask` on `ran.result.model.family` before `recordTaskResult`, `recordReviewFindings`, or `commit`. Refusal returns `review-family-not-allowed`, decided by `'line'`, and leaves the seat uncounted.
- **Nightly review checks (`packages/api/src/nightly-review.ts:306-311, 355-356, 425-426`):** Sound. Both schedules go through `seatOnce`, which checks `model.family` before sandbox provisioning/invocation and `result.model.family` after invocation, refusing with `seat-refused` and reading no findings.
- **Admission and resume checks (`packages/api/src/panel.ts:145-169`, `run.ts:1579-1580, 2227-2236`):** Sound for the intended contract. `reviewFamiliesRefusal` checks every review role at its starting tier and all risk-class-raised tiers across seat 1 and all panel seats, before base snapshot/spend at `create` and under the same guard as `panelRefusal` at `resume` (`loaded.changed.length === 0 && !isBackward(state.station, 'review')`), recording a `resume-refused` decision.

---

### 7. Is the Adversarial Framing Right?

Mostly, with one structural mismatch worth noting:

- **Where the framing fits:** The adversary controlling workspace files and stop/resume timing genuinely exercises the two non-obvious paths where a trusted driver's resolved family can change: (1) workspace edits triggering a `riskClasses` tier raise to a tier where the driver resolves an excluded family, and (2) stopping before or during `review` and resuming after host configuration changes.
- **Where the framing is slightly off:** Because the runtime's drivers are trusted, an adversary who controls *what family a result reports* would not use that control to report an *excluded* family — doing so only causes self-denial. The post-call check (`ran.result.model.family` / `result.model.family`) is actually defending against **honest driver/routing drift** (a trusted driver that resolved an allowed family before the call, fell back or routed to another model at call time, and truthfully reported the model that ran), not against a deceptive model output. Conversely, if a driver ever did invoke an excluded model and the model controlled the reported family, the model would simply report an allowed family and pass the post-call check.
- **What to ask alongside it:** For this unit, the sharper operational risk is **configuration and lifecycle drift** rather than an active adversary inside the sandbox: (a) resuming runs admitted before R101 (ensuring `readAdmission` always normalizes missing `reviewFamilies` to `null`), and (b) operators assuming `reviewFamilies` also constrains the drafting critics and test drafter (which `init.ts` groups alongside `reviewer` in `FACTORY_CODEX_SEATS`, though the docs and comments are clear about the boundary).