# External review of R44b, gemini, 2026-12-07

The review of R44b, "What the critic and the test drafter are told", by the Gemini family. Its findings are triaged in `2026-12-07-R44b-critic-and-test-drafter-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to the pinned model, offering no tools. `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** gemini-1 (text outside the fenced block is discarded) is codex-2's mechanism, with a different construction; gemini-4 (the negative case accepts any error) is part of codex-4; gemini-6 (the workflow is not in the bundle) is codex-5. gemini-2 (result file name), gemini-3 (which base runs count, and the cut at 500) and gemini-5 (an empty critic arm) were raised by this family alone.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R44b-critic-and-test-drafter-review-bundle.txt`, SHA-256 `476462f74c4e083512db1c8fd4faffb87f379ba196f84997a4380c8774bb7f8b`, base `55a9464` (`reviewed/R83`), head `2abe01c` (the unit branch after its last merge of `v2`, before the prompt and bundle were committed). It held every new file in full and every modified file as a function-context diff, 81 sections. Excluded: `docs/reviews/`, `docs/plan/`, `pnpm-lock.yaml`. Not in it, because they merged to `v2` before the base tag: `.github/workflows/benchmark-model.yml` as changed by D-A-CI-09 and D-A-CI-10. Prompt: `2026-12-07-R44b-critic-and-test-drafter-review-prompt.txt`.
- **Prior context and lookups:** it stated none of either. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 3, 5, 6 and 7 are answered. Item 2 (tautological checks) is answered only through gemini-4. Item 4 (language escape hatches) came back empty: nothing is said of it.
- **Citations:** line numbers are positions in the bundle's diffs, not located in the repository; each finding was found by its construct.

---

reviewed/R83
2abe01c
scripts/test/local-check.test.ts
aad02403bb90b986e59c89b54b447e9c

**Prior context / lookups:** None. No prior context was used and no external lookups were performed.

---

### Findings

1. **`packages/api/src/drafting.ts:945-952` — factually wrong — high**
   - **Concrete bypass:** `answerOf` extracts the critic's JSON answer by splitting the entire final message on `'```'` and, whenever `parts.length === 3`, returning the body of `parts[1]` while silently discarding all text in `parts[0]` and `parts[2]`. This allows a faulty draft to be recorded as **read and clean** (`{ readable: true, findings: [] }`) even when the critic reports real findings:
     - **Draft-quoted block + unfenced JSON findings:** A drafter places a fenced block ```` ```json\n{"findings": []}\n``` ```` inside a faulty draft (e.g., `spec.md` or a test file). An honest critic quotes that block in its prose explanation and then outputs its real findings as unfenced JSON (which is what the critic role instructs):
       ````
       The spec contains an untestable example block:

       ```json
       {"findings": []}
       ```

       {"findings": [{"path": ".drafts/run-1/spec.md", "note": "statement 2 is not testable"}]}
       ````
       `narrative.split('```')` has length 3; `answerOf` extracts `{"findings": []}` from `parts[1]` and discards the real findings in `parts[2]`. `readCriticResult` returns `{ readable: true, findings: [] }`, passing the faulty draft.
     - **Prose refusal quoting a clean example:** A critic that writes `"I cannot return\n```json\n{\"findings\": []}\n```\nbecause statement 2 is untestable"` is likewise parsed as clean rather than `unreadable`.
     - **Non-line-anchored fences:** `split('```')` also treats inline triple-backticks mid-line as fence delimiters (e.g. ````See ```json\n{"findings": []}\n``` for format.````).
   - **Resolution:** Prefer structured output / JSON-schema enforcement at the driver layer so the verdict is never scraped from prose. If fence extraction is retained: (a) match only line-anchored fences (`^```(?:json)?[ \t]*\r?$` and `^```[ \t]*\r?$`), (b) refuse any message where text outside the fence contains a JSON object or `"findings"` (or require the fenced block to be the final non-whitespace content of the message), and (c) add a negative test to `I5.critic-answer-is-its-one-fenced-block` and `packages/api/test/drafting.test.ts` where a fenced `{"findings": []}` precedes unfenced findings.

2. **`packages/benchmark/src/comparison.ts:89-91` (with `packages/benchmark/test/tiers/model.tier.ts:95`) — factually wrong — medium**
   - **Concrete issue:** For a partial benchmark run (`only !== null`), `resultName(resolved)` concatenates every item ID in `BENCHMARK_ITEMS` directly into the output filename:
     ```ts
     `${corpus}-part-${tier}-${resolved}-${[...(arms ?? MODEL_ARMS), ...(items ?? [])].join('-')}.json`
     ```
     There is no filename length check, and `model.tier.ts:95` writes the file only *after* `modelTier(...)` finishes all paid model calls. If `docs/benchmark/part-run.json` lists ~12 or more valid items from `corpus/v3` (e.g., all 20 items, ~360 characters), `modelRunPlan` and `held` both accept it, the paid job spends up to `BENCHMARK_CAP_USD`, and `writeFile` then fails with `ENAMETOOLONG` (exceeding the 255-byte `NAME_MAX` limit on Linux/macOS/Windows), losing the paid result. Additionally, `resultName` preserves the caller's unsorted `items` order while `model.ts:219` sorts `result.run.only.items`, so equivalent item sets can write different filenames.
   - **Resolution:** Sort `items` in `resultName`, and either hash the canonical `(arms, items)` list when the filename would exceed a safe limit (e.g. 120 bytes) or validate `Buffer.byteLength(name) <= 200` in `modelRunPlan` / before `modelTier` makes any paid call.

3. **`packages/api/src/observation-plan.ts:119-126,136-159` — a tradeoff I would have made differently — medium**
   - **Concrete issue (two parts):**
     1. **Non-decisive base runs satisfy `unreportedChecks`:** `unreportedChecks` accepts any check run on `baseCommit` matching `(app, name)` regardless of `status` or `conclusion` (`packages/api/test/observation-plan.test.ts:53` explicitly accepts `skipped`). A path-filtered CI job that was `skipped`, `neutral`, `cancelled`, or `stale` on `baseCommit` passes `test-design` and is locked into the observation plan, even though `decisive()` (`observation-plan.ts:161`) treats those conclusions as saying nothing and the check may never run decisively after merge.
     2. **Lexicographical truncation at `MAX_REPORTED_CHECKS = 500`:** `reportedChecks` sorts by `JSON.stringify([app, name])` and `renderReportedChecks` slices the first 500. A party controlling the repository's CI check names/apps can register 500 checks sorting before `github-actions` (e.g., app `a` or names starting with `!`), crowding legitimate CI checks out of `[reported-checks]` so the test drafter never sees them (and injecting up to 500 × 255 bytes ≈ 127 KB of third-party text into `variableSuffix`, un-narrowed at L0–L2).
   - **Resolution:** Consider excluding non-decisive conclusions (`skipped`, `neutral`, `stale`) from `reportedChecks` / `unreportedChecks` (or prioritizing completed decisive runs before truncating at 500), and consider a per-app cap if crowding-out is in scope.

4. **`packages/api/test/paid/reported-checks.test.ts:165-169` — unclear — low**
   - **Concrete issue:** The negative case for an un-narrowed role above L2 asserts only `expect(stuck.outcome).toBeInstanceOf(Error)` alongside `narrowings === 0`, `narrowed === null`, and no drafter request carrying `REPORTED`. Any unrelated error thrown before `narrowRun` (e.g., a fixture setup error or missing role) would satisfy all four assertions without proving that the un-narrowed role caused the refusal.
   - **Resolution:** Assert that `(stuck.outcome as Error).message` names the narrowing refusal / un-narrowed role (`test-critic`).

5. **`packages/benchmark/src/model.ts:151-155` — unclear — low**
   - **Concrete issue:** In `held()`, when `only` specifies both arms (`arms: ['alone', 'critic']`) and only deterministic items (e.g., `items: ['clean']`), `if (undrafted.length > 0 && !arms.includes('alone'))` does not throw. `modelTier` then runs 0 items through `critic` and writes an empty `result.arms.critic` while recording `run.only.arms: ['alone', 'critic']`.
   - **Resolution:** Reject `only` when `arms.includes('critic')` and `items.every((i) => i.tier !== 'model')`.

6. **`.github/workflows/benchmark-model.yml` (not in bundle) — unclear — low (unverifiable here)**
   - **Concrete issue:** The prompt asks how an attacker controlling a pull request (including `docs/benchmark/part-run.json`) could make the paid CI job spend more or run something other than its label authorizes, and names `.github/workflows/benchmark-model.yml` as a key mechanism. That workflow file is not present in this review bundle, so its cap enforcement, checkout ref (base vs PR head), and JSON parsing cannot be verified. (Confidence: high that it is absent from the bundle; cannot assess the workflow's soundness.)
   - **What to check to resolve:** Inspect `.github/workflows/benchmark-model.yml` to verify that (a) `BENCHMARK_CAP_USD`, `BENCHMARK_TIER`, `BENCHMARK_CALL_USD`, `BENCHMARK_REPETITIONS`, and `BENCHMARK_MODEL` are fixed by the workflow and cannot be overridden by `part-run.json`, (b) `part-run.json` is parsed without shell injection, and (c) if the workflow runs code from the PR head, a PR cannot simply edit `packages/benchmark/src/model.ts` or `model.tier.ts` to bypass `Spend` once labeled.

---

### Mechanisms Assessed as Sound

- **Admission refusal and fail-closed base check reading (`packages/api/src/run.ts:1245-1248`, `packages/api/src/drafting.ts:440-449`, `packages/api/src/graph.ts:73,82,243`):** A run that drafts its observation plan on a host with `checks === null` is refused at admission (`no-check-reader`) before any drafter is called. At `test-design`, `reportedOnBase` reads check runs before calling the drafter and rethrows on any provider error rather than degrading to `[]`. `I5.drafted-plan-names-only-reported-checks` exercises all of these paths through the real line.
- **Suffix placement and L3 narrowing for `[reported-checks]` (`packages/api/src/drafting.ts:495-518`, `packages/core/src/run/types.ts:289`):** Check names are filtered for valid app slugs, byte length, and control characters, serialized as JSON strings, and placed in `variableSuffix` (never `stablePrefix` or `role`). Above L2, `narrowRun(ctx, 'reported-checks', names, seat.id)` runs and commits before the drafter is invoked.
- **Benchmark selector validation and pre-admission spend cap (`packages/benchmark/src/comparison.ts:69-78`, `packages/benchmark/src/model.ts:171-190`, `packages/benchmark/src/critic.ts:238-245`):** `BENCHMARK_ITEMS` and `BENCHMARK_ARMS` reject empty values, invalid characters, and duplicates; `held()` rejects unknown item IDs before any call; `Spend.admit` reserves `DRAFT_ATTEMPTS * maxCostUsd` up front; and `throughTheCritic` stops if any call's cost is unsettled or lost.
- **Test-design rubric point 8 (`packages/api/rubrics/test-design.md:25-29`, `packages/conformance/src/registry/drafting.ts:1335-1357`):** Clearly states the `failsWith` rule for commanded tests, and the conformance assertion verifies both the shipped text and its delivery in `testCritic.stablePrefix`.
- **Preflight affected-entry selection (`scripts/local-check.ts:253-292`):** `listedIds` fails closed on malformed or empty `vitest list` output, `affectedIds` includes unplaceable IDs rather than silently dropping them, and `unproven` fails if any chosen entry is skipped or unrun.

---

### Assessment of the Framing

Two parts of the adversarial framing are slightly misaimed for the code in this bundle:

1. **Critic output control:** The prompt models the adversary as controlling "the critic's final message." If the adversary controls the critic's final message directly, getting a faulty draft past the critic is trivial under *any* parser — the critic just returns `{"findings": []}`. The real adversarial question for `readCriticResult` / `answerOf` is: *"Given an honest critic that may explain its reasoning in prose and quote the draft, how can an adversary who controls the **draft** (or an honest critic's formatting habits) cause a finding-bearing or refused response to be misparsed as clean?"* That is the exact framing that exposes Finding 1.
2. **Paid CI job authorization:** Asking how a PR can make the paid CI job spend more or run something unauthorized cannot be answered completely from a bundle that omits `.github/workflows/benchmark-model.yml`, because the trust boundary between PR-controlled files and the `ANTHROPIC_API_KEY` secret lives in the workflow definition, not in `packages/benchmark/` (which a PR can itself edit).