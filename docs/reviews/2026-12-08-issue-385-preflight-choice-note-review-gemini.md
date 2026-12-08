# External review of issue-385, gemini, 2026-12-08

The cross-family review of PR #398 (closes #385), the change to the note preflight's entry-choosing step prints when it passes. The triage of both reviews is `2026-12-08-issue-385-preflight-choice-note-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition. The pre-run listing is the manifest's `cleanRoom`, and `invocation.toolSteps` is 0. `modelReported` is the name the CLI gave, which is the model asked for.
- **Cross-family agreement:** gemini-4 was raised by codex too (codex-3). gemini-3, part (b), shares its mechanism with codex-2. gemini-1, gemini-2 and gemini-5 were raised by gemini alone.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-issue-385-preflight-choice-note-review-bundle.txt`, SHA-256 `ae34d3dcb4dd01040ed21e70d4937cb74b5c111987ef149ce4cca3995418d97d` (the manifest's `bundleSha256`), base `628b793` (the merge base of PR #398 with `v2`; this work has no `reviewed/` tag of its own, since it is a tooling fix with no unit), head `b5ab532` (the tip of `agent/issue-385` as the nightly issue agent opened it). It held `scripts/local-check.ts` as a function-context diff and `scripts/test/local-check.test.ts` as a function-context diff; nothing under `docs/decisions/`, `docs/reviews/`, or `docs/plan/` changed in the range, so nothing was excluded. Prompt: `2026-12-08-issue-385-preflight-choice-note-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated none and none. This is a self-report and is not independently verifiable.
- **Coverage, and any gap:** all seven numbered items answered explicitly, item 7 included (it judges the framing partly right and reframes it as reporting completeness for mixed changes).
- **Citations:** Line numbers are positions on the new side of the bundle's diffs, not located repository lines; each was resolved against the named construct during triage.

---

628b793
b5ab532
scripts/test/local-check.test.ts
9a4f5f6a48edbf5128b52044f01af544

Prior context: none. Lookups performed: none.

### Direct answer to the main question

This change did **not** alter what `preflight` runs or when it refuses in any input combination. The refusal gate (`scripts/local-check.ts:633-635`), the computation of `all`, `direct`, `affected`, `left`, `unplaced`, and `wanted` (`scripts/local-check.ts:622-644`), and the `CMD_META` constant (`scripts/local-check.ts:473-474`) are behaviorally unchanged. `choiceNote` is pure and does not mutate its input.

---

### Findings (ordered by severity)

1. **`scripts/local-check.ts:390` (and `:640`) — factually wrong — medium**
   When `choice.chosen > 0`, `choiceNote` returns `${chosen} of ${listed} chosen${rest}${unreached}` and drops `choice.named` entirely. Because `Choice` only carries the aggregate `chosen` count, any mixed change where at least one entry is chosen for *another* reason silently hides an uncovered package in `named`. Concrete constructions:
   - Change `@olympus-ai/benchmark` (0 matching registry files) together with `@olympus-ai/readiness` (11 entries chosen), or together with a single placed file in `@olympus-ai/conformance` (1 entry chosen, `unplaced = []`, no `--ids` required). `preflight` prints `1 of 431 chosen` (or `12 of 431 chosen`) instead of warning that no registry file names `@olympus-ai/benchmark`.
   - Change `@olympus-ai/benchmark` alone when `listed` contains any unheld/computed id (which `affectedIds` always selects, per `scripts/test/local-check.test.ts:244-245`). `chosen >= 1`, so the `NONE CHOSEN` warning disappears and the note reads `1 of 431 chosen`.
   (This was pre-existing in the inline `if (affected.length === 0)` check, and is now baked into `Choice`.)
   **Resolution:** Pass `uncoveredNamed` (the subset of `named` for which direct `affectedIds` found zero entries) in `Choice`, and append a warning clause for it in both branches of `choiceNote`, matching how `unplaced` is appended in both branches.

2. **`scripts/test/local-check.test.ts:298-334` and `scripts/local-check.ts:633-640` — a tradeoff I would have made differently — medium**
   All five new tests exercise `choiceNote`, `unplacedChanges`, and `affectedIds` in isolation; nothing tests `preflight` itself. If `scripts/local-check.ts:640` passed `unplaced: []` instead of `unplaced`, swapped `chosen` and `left`, or removed the refusal at `scripts/local-check.ts:633`, every test in `local-check.test.ts` would still pass. The wiring between `preflight` and `choiceNote` (and the refusal gate) has no executable assertion.
   **Resolution:** Extract the pure decision-and-note logic of the choosing step (taking `listed`, `sources`, `named`, `reach`, `own`, `ids`, `reached` and returning `{ ok, affected, note }`) and assert both the refusal and the produced note against it.

3. **`scripts/local-check.ts:392-394` — unclear — low**
   When `choice.chosen === 0 && choice.named.length === 0`, `choiceNote` outputs `the change is to @olympus-ai/conformance alone, so only the ids named are run for it here`. Three minor inaccuracies:
   - If a non-package file (e.g., root `package.json`, `tsconfig.json`, or `scripts/local-check.ts`) changed alongside `@olympus-ai/conformance`, `named` is still `[]`, so saying the change is to `@olympus-ai/conformance` "alone" is slightly false (it is the only changed *workspace package*).
   - `preflight` also runs `ALWAYS_IDS` (`scripts/local-check.ts:644`), not strictly only the named `ids`.
   - Because `choiceNote` is exported, calling it with `{ chosen: 0, listed: 431, left: 0, named: [], unplaced: [] }` still prints `only the ids named are run for it here` even though no file was unplaced and no ids need to have been named. In `preflight`, this state is unreachable *if* `gate === true` always implies `own.length > 0` (confidence: medium — `changedPackages` and `CONFORMANCE_DIR` are not in the diff; verify that `changedPackages` matches `CONFORMANCE` using the exact same `${CONFORMANCE_DIR}/` prefix as `scripts/local-check.ts:625`).
   **Resolution:** Reword to `no other workspace package changed, so only the named (and always-run) ids run for ${CONFORMANCE} here`, and verify `changedPackages` matches `CONFORMANCE_DIR` identically.

4. **`scripts/test/local-check.test.ts:299-317` — factually wrong (pre-existing scope) — low**
   The stated invariant forbids Greek mythological names in code. The added test strings use `@olympus-ai/readiness`, `@olympus-ai/benchmark`, and `@olympus-ai/conformance` ("Olympus"). This is inherited from the pre-existing package scope already used throughout `scripts/test/local-check.test.ts:229-277` and `CONFORMANCE` in `scripts/local-check.ts`, not introduced by this change.
   **Resolution:** None in this PR unless renaming the project's npm scope is in scope elsewhere.

5. **`scripts/test/local-check.test.ts:319` — unclear — low**
   Test 4 passes `{ chosen: 4, listed: 431, left: 3, named: [], unplaced }`, which `preflight` cannot produce: when `named` is `[]`, `reach` is `[]`, so `direct` is a superset of `all` and `left` is always `0`. The test still validly exercises `choiceNote`'s formatting when `chosen > 0`, `left > 0`, and `unplaced.length > 1` coincide, so this is only a misleading fixture.
   **Resolution:** Pass a non-empty `named` (e.g., `['@olympus-ai/readiness']`) in that test case so the fixture represents a reachable `preflight` state.

---

### Checklist items 1–7

1. **Mechanism succeeds while property is violated:** Finding 1 (mixed change with an uncovered package + any covered package, placed conformance file, or unheld id drops the `NONE CHOSEN` warning for the uncovered package). No new bypass of `preflight`'s refusal gate was introduced.
2. **Tautological checks:** None of the five new tests are tautological — each uses exact `toBe` / `toEqual` assertions that fail if the corresponding branch or logic in `choiceNote`, `unplacedChanges`, or `affectedIds` is removed. The gap is *missing* integration/wiring coverage of `preflight` (Finding 2), not tautological assertions.
3. **Fail-open paths:** None introduced by this change. `choiceNote` only formats a note on the already-passing path; it cannot suppress the refusal at `scripts/local-check.ts:633-635`.
4. **TypeScript escape hatches:** None in the diff. `Choice` uses `readonly` primitives and `readonly string[]`; `choiceNote` has explicit parameter and return types with no `any`, `unknown`, casts, type predicates, or augmentation.
5. **Config/CLI gaming:** No new vector introduced beyond what is explicitly out of scope (passing an unrelated `--ids` value to clear the `unplaced` gate) and the mixed-change note masking in Finding 1.
6. **Mechanisms assessed as sound:**
   - **Refusal gate preservation (`scripts/local-check.ts:633-635`):** Untouched; still fails closed whenever `unplaced.length > 0 && ids.length === 0`.
   - **Unplaced reporting across both branches (`scripts/local-check.ts:389-395`):** Computing `unreached` once and appending it in both the `chosen > 0` and `chosen === 0` branches ensures unplaced conformance files are never masked by other chosen entries.
   - **Empty-package-list fix (`scripts/local-check.ts:392-393`):** Eliminates the malformed `no registry file names ,` output when only `CONFORMANCE` changed.
   - **Doc comment relocation (`scripts/local-check.ts:473-474`):** Correctly reattaches the `CMD_META` comment to `CMD_META`.
7. **Is the adversarial framing right?** Only partially. `choiceNote` is a pure formatting function on the *passing* path — it does not gate execution. A party taking the easiest path (especially an automated agent checking exit code `0`) does not need to fool `choiceNote` to push an unchecked change; passing any arbitrary registry id already clears `unplaced` (explicitly out of scope here). The right question for this change is **reporting completeness for human/agent readers**: whether `Choice` carries enough per-package/per-file granularity that no uncovered part of a *mixed* change is hidden behind an aggregate count — which is what surfaces Finding 1.
