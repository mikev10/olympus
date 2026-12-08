# External review of R90, gemini, 2026-12-07

A review of R90 (the example run grants planning) and of the three tooling
changes that rode in its commit range. Its findings are triaged with the
other family's in `2026-12-07-R90-example-grants-planning-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini.
  A direct `generateContent` API call to `gemini-4-neon`, offering no
  tools. `cleanRoom` is `null` because an API call loads no local
  configuration. The subscription route was not tried: the payload was over
  the 180,000 bytes it takes. The first request, at the flex tier, ended
  with HTTP 503; the reply is from a later request, billed at the flex
  rate. Every request is in the manifest's `invocation.attempts`.
- **Cross-family agreement:** Codex raised gemini-1 (as codex-1), gemini-2
  (codex-2) and gemini-5 (codex-5) too. gemini-4 and codex-3 are about the
  same assertion and different fields of the policy. gemini-3, gemini-6,
  gemini-7, gemini-8, gemini-9 and gemini-10 were raised by Gemini alone.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R90-example-grants-planning-review-bundle.txt`,
  SHA-256 `c5084036ee47af125b0e298ae698ac160a683b8996aca1a8e42dbec591480b65`,
  base `fee34ce` (`reviewed/R62`), head `59437e6` (the unit branch after
  `v2` was merged in, before any review fix). It held every changed file
  outside `docs/decisions/`, `docs/reviews/`, `docs/plan/` and the lockfile:
  new files whole, modified files as function-context diffs. Prompt:
  `2026-12-07-R90-example-grants-planning-review-prompt.txt`.
- **Prior context and lookups:** it reported none of either. A self-report,
  not independently verifiable.
- **Coverage, and any gap:** ten numbered findings, and an answer to each
  of the prompt's seven items, item 7 included.
- **Citations:** line numbers refer to positions in the bundle's diffs.
  They were treated as hints; each finding was located by the construct it
  describes.

---

reviewed/R62
59437e6
scripts/run-external-review.ts
7766a5e1bf104605b8b74124e9f7533f

**Prior context & lookups:** None. I held no prior context about this project and performed no external lookups.

---

### Findings

1. **`scripts/run-external-review.ts:1333-1375`, `scripts/review-runner/evidence.ts:178-190`, `.claude/skills/triage-review/SKILL.md:142-143`** — **factually wrong** — **high**
   - **Issue / bypass:** `trySubscription` never checks that the model `agy` actually ran (`parsed.model`) matches `AGY_MODEL` (`gemini-4-neon-medium`), or even that `parsed.model` is non-null. `outcomeOf` does not inspect `modelReported` either. If the Antigravity CLI silently falls back to a different model, a different thinking level, or another model family (or omits `init.model`), `trySubscription` records `outcome: 'counted'` and keeps the review instead of falling back to the API. Worse, `.claude/skills/triage-review/SKILL.md:142-143` instructs triage to assert: *"Say that `modelReported` is the name the CLI gave, which is the model asked for."* — a claim the runner does not enforce.
   - **Resolution:** In `trySubscription`, reject (drop and fall back to the API) any subscription run where `parsed.model !== AGY_MODEL`, and enforce `modelReported === modelRequested` (or record the mismatch in `subscriptionFailure`) before treating an `agent` run as `counted`.

2. **`scripts/review-runner/agy.ts:199-247`** — **factually wrong** — **high**
   - **Issue / bypass:** `parseAgyOutput` fails open on tool usage detection. It only inspects events where `event.event` is `'init'`, `'step_update'`, or `'result'`, silently skipping every other event type, and initializes `toolSteps` to an empty `Map` (`size === 0`). If `agy` emits a tool call, MCP call, web search, or subagent invocation under any other `event` name (e.g., after a CLI update or for a built-in server/harness tool), or emits no `step_update` events at all (explicitly accepted in `scripts/review-runner/test/agy.test.ts:125`), `parseAgyOutput` reports `toolSteps: 0` and `outcomeOf` marks the run `counted`.
   - **Resolution:** Fail closed in `parseAgyOutput`: treat any unrecognized `event.event` type as a non-plain step (or fail the parse), and require at least one observed `user_input` and `agent_response` step rather than treating the absence of `step_update` events as proof that zero tools ran.

3. **`.claude/skills/merge-unit/SKILL.md:21-29, 31-118`** — **factually wrong** — **high**
   - **Issue / bypass:** For `/merge-unit <id1> <id2>`, the instructions claim *"each from a fresh `git fetch`: a merge moves `v2`, so the next pull request's conditions are checked against the `v2` the last merge made."* However, Sections 1–3 do not actually verify that `<id2>`'s PR branch or its green checks were evaluated against the newly moved `origin/v2`:
     - If `<id2>` already had green checks (paid suites included) from *before* `<id1>` merged into `v2`, `gh pr view <n> --json statusCheckRollup,labels` in Section 2 still reports every newest check green, and Condition 3 (*"the branch has had no commit since the run that did"*) also remains true. `<id2>` is then squash-merged without ever running CI or acceptance against `<id1>`'s merge on `v2`.
     - Additionally, Section 1 does not run `git fetch origin` before checking `git ls-tree` on the PR head (the first `git fetch origin` is in Section 3), so local tracking refs can be stale during Condition 1–2 checks.
   - **Resolution:** Require Section 1 to start with `git fetch origin`, and for any PR whose `statusCheckRollup` ran against an older `v2` base (or where `origin/v2` is not an ancestor of the PR head / merge commit tested by the newest check run), require updating the branch from `origin/v2` and re-running checks before merging.

4. **`packages/conformance/src/registry/init.ts:207-219, 233-236` & `packages/api/test/examples.test.ts:81-103`** — **a tradeoff I would have made differently** — **medium**
   - **Issue / bypass:** `I4.init-setup-grants-planning-within-its-bound` checks `planning.maxBuildTasks === 1`, `planning.roles` equals `['builder']`, and that `planner` and `plan-critic` have `stations: ['plan']` and `network.egress === 'none'`. It does **not** check `tools`, `writableGlobs`, `budget`, `autonomyCeiling`, `escalation`, `sensitiveGrants`, or `repoInstructions` on `planner` or `plan-critic`. A contributor could add `Bash` to `planner` or `plan-critic`, set `repoInstructions: true`, raise `planner`'s `maxCostUsd` from `1` to `100` (since `drafted.worstCase.usd > supplied.worstCase.usd` still passes), or raise `autonomyCeiling` on `packages/api/setup/policy.yaml` (if `examples/policy.yaml` is only checked for L1 cap in unit tests, not in conformance), and `I4.init-setup-grants-planning-within-its-bound` would still pass.
   - **Resolution:** Assert the full intended bounds for `planner` and `plan-critic` in `I4.init-setup-grants-planning-within-its-bound` (specifically: no `Bash`/unexpected tools, `autonomyCeiling === 1`, `escalation === 'none'`, `sensitiveGrants.length === 0`, `repoInstructions === false`, and an exact or upper-bounded cost delta rather than merely `>`).

5. **`packages/conformance/src/registry/init.ts:238-246`** — **a tradeoff I would have made differently** — **medium**
   - **Issue / brittle check:** The control test removes the `planning` key by string-filtering lines starting with `'planning:'`:
     ```ts
     const without = policyText.split('\n').filter((line) => !line.startsWith('planning:')).join('\n');
     ```
     This relies on `planning:` staying on a single flow-style YAML line (`planning: { maxBuildTasks: 1, roles: [builder] }`). A completely harmless formatting edit converting `planning:` to standard multi-line block YAML (as `README.md` itself used prior to this commit) deletes only the `planning:` header line and leaves orphaned indented `maxBuildTasks:` / `roles:` lines behind, causing `loadPolicyFile(bare)` to fail and the conformance assertion to break.
   - **Resolution:** Parse the YAML (or strip the `planning:` key and any subsequent indented lines) when constructing `policy-without-planning.yaml`, so harmless YAML formatting changes do not break the control.

6. **`packages/api/src/init.ts:53-64, 295`** — **factually wrong** — **medium**
   - **Issue:** `init.ts` narrows the description from *"the critics"* to *"the spec and test critics, the reviewer, and the test drafter"* because `planCritic` is not in `SECOND_FAMILY_SEATS`, yet lines 62 and 295 still claim that uncommenting `FACTORY_CODEX_SEATS` *"makes drafting and review independent of the builder's family"* and *"so the model family that builds a change does not also judge its drafts"*. With `--draft-plan` now granted by default, a user who uncomments those lines still runs `plan-critic` on the builder/planner's own model family while being told drafting is independent. *(Confidence: medium-high — `SECOND_FAMILY_SEATS`'s downstream handling in the host is not in the bundle; check whether `FACTORY_CODEX_SEATS` supports `planCritic`.)*
   - **Resolution:** Either add `planCritic` to `SECOND_FAMILY_SEATS` (if supported by the host) or explicitly qualify lines 62 and 295 to note that `plan-critic` stays on the primary family so independence is not overstated.

7. **`scripts/run-external-review.ts:1223-1238` vs `scripts/review-runner/agy.ts:118-129`** — **factually wrong** — **medium**
   - **Issue:** `resolveAgy` documents and tests that an explicit `AGY_BIN` override pointing to a nonexistent file is refused (*"an override that names no file is refused, as `CODEX_JS` is"*). However, `subscriptionSkip` catches all errors from `deps.resolveAgy()` and silently turns them into `{ skip: ... }`, falling through to the paid Gemini API instead of refusing before egress.
   - **Resolution:** Let a misconfigured `AGY_BIN` error propagate out of `subscriptionSkip` (or handle it in `runGemini` via `refuse(...)`) so an explicit override typo stops before calling and billing the API.

8. **`.claude/skills/run-review/SKILL.md:41-44`** — **factually wrong** — **low**
   - **Issue:** Under "Before your first run", `SKILL.md` still states: *"Gemini runs no local tool and is unaffected."* With D-TOOLING-35, Gemini *does* run a local agent CLI (`agy`) whenever it is installed and the payload is `<= 180,000` bytes — on Windows, Linux, and macOS (`resolveAgy` checks `~/.local/bin/agy` on non-Windows), with no OS-level sandbox (only agent `tools: []` and CLI `--settings` deny rules).
   - **Resolution:** Update `SKILL.md:41-44` to accurately state that the optional `agy` subscription route runs a local CLI without an OS sandbox (relying on `tools: []`, deny rules, and `toolSteps === 0`) and that `GEMINI_TRANSPORT=api` forces the tool-free API path.

9. **`scripts/review-runner/agy.ts:24-27, 80-89` & `scripts/run-external-review.ts:1325, 1357`** — **unclear** — **low**
   - **Issue:** Unlike the direct API route (`gemini.ts`), which explicitly sets `maxOutputTokens: 65_536` and checks `finishReason === 'STOP'` (rejecting `MAX_TOKENS`), `agy` accepts neither an output-token limit flag nor reports a `finishReason` (only `status: 'SUCCESS'`). Because the prompt instructs the reviewer to echo the four bundle markers *before* any findings, a reply truncated by `agy`'s output limit while reporting `status: 'SUCCESS'` would pass `verifyEcho` and `verifyIngestion` and be kept as `counted`. Likewise, if Google lowers `agy`'s undocumented ~191,580-byte input truncation threshold below `180,000` bytes and truncates the *middle* of the payload, both `verifyEcho` (which checks head/tail markers) and `verifyIngestion` (which uses a `bytes / 5` floor, padded by `agy`'s own system prompt tokens) could still pass. *(Confidence: medium — `agy`'s exact `status` on `MAX_TOKENS` and its truncation placement cannot be verified from the bundle alone.)*
   - **Resolution:** Measure and document `agy`'s `status` on `MAX_TOKENS` and where `<truncated N bytes>` is inserted; if `agy` emits the echoed `user_input` text or a `finish_reason` field, assert against truncation in `parseAgyOutput`.

10. **`examples/policy.yaml:154-168` & `packages/api/setup/policy.yaml:154-168`** — **a tradeoff I would have made differently** — **low**
    - **Issue:** `plan-critic` is granted `tools: [Read, Write]` and `writableGlobs: ["**"]`, even though `examples/roles/plan-critic.md:3-4` states *"you change nothing: your working directory is read-only."* (This mirrors `spec-critic` and `test-critic` in the same file.) Granting `Write` to a read-only critic widens its policy surface unnecessarily if a driver or sandbox mount does not independently enforce read-only.
    - **Resolution:** Restrict `plan-critic` to `tools: [Read]` and `writableGlobs: []` if the driver/runtime does not require `Write` for critic output.

---

### Direct Answers to the 7 Review Questions

1. **Mechanism succeeds while property is violated:**
   - `trySubscription` keeps a subscription review as `counted` even if `agy` ran a different model or thinking level than `AGY_MODEL` (Finding 1).
   - `parseAgyOutput` reports `toolSteps: 0` if `agy` logs tool/MCP/subagent activity under any event name other than `step_update` (Finding 2).
   - `/merge-unit` with multiple IDs can merge a second PR on stale green checks from before the first PR moved `v2` (Finding 3).
   - `I4.init-setup-grants-planning-within-its-bound` still passes if `planner`/`plan-critic` are given `Bash`, higher `maxCostUsd`, or `repoInstructions: true` (Finding 4).
   - Regarding the first half of THE QUESTION (runtime enforcement of `planning: { maxBuildTasks: 1, roles: [builder] }` against a malicious planner): the runtime admission/enforcement code for drafted graphs is out of scope and not in this bundle, so within the shipped YAML itself, the only policy-level widening is `plan-critic` having `Write` (Finding 10) and `plan-critic` not being in `SECOND_FAMILY_SEATS` (Finding 6).

2. **Tautological checks:**
   - None of the new assertions or tests are strictly tautological; each exercises real code paths with controls (e.g., `I4` removes `planning:` and verifies `capability-missing`; `gemini.test.ts` scripts real request bodies and retry sequences; `entry.test.ts` verifies egress ordering and `outcomeOf`). The weakest assertion is `drafted.worstCase.usd > supplied.worstCase.usd`, which only proves a positive delta rather than the expected bound (Finding 4).

3. **Fail-open paths:**
   - `parseAgyOutput` defaulting `toolSteps` to `0` on unrecognized event types or missing `step_update` events (Finding 2).
   - `subscriptionSkip` catching `resolveAgy` errors on an invalid `AGY_BIN` and falling through to the paid API (Finding 7).
   - `trySubscription` not failing when `parsed.model` is `null` or differs from `AGY_MODEL` (Finding 1).

4. **TypeScript escape hatches:**
   - No dangerous escape hatches found. The few casts present (`runId as RunRequest['runId']` in `init.ts:222`, `role as RoleId` and `answer.body.refusal as ...` in `examples.test.ts`, `url as KeylessUrl` in `evidence.ts:43`, and `asRecord` in `agy.ts:183`) are either behind runtime guards or in test harnesses where a mismatch throws and fails the test. `OutcomeFacts` in `evidence.ts:161` makes `toolSteps` optional, and `outcomeOf` handles `undefined !== 0` by failing closed.

5. **Configuration satisfied without doing what it appears to do:**
   - `planning:` in `policy.yaml` is only protected against removal by a single-line `startsWith('planning:')` filter in `I4`, making block-style YAML break the test (Finding 5).
   - `FACTORY_CODEX_SEATS` in `init.ts` appears (from its own comment/report text) to make all drafting independent of the builder's family, but omits `planCritic` (Finding 6).
   - `examples/roles/planner.md` and `plan-critic.md` are checked in `I4` only via `existsSync` (empty or corrupted role files would pass that check unless `startRun` compiles them at admission — not verifiable from the bundle).

6. **Mechanisms assessed as sound:**
   - **Service-tier fallback & cost calculation (`scripts/review-runner/gemini.ts`, `scripts/review-runner/cost.ts`):** Sound. `geminiRequest` sends identical model, contents, and generation settings at both tiers (no `tools`/`toolConfig`); `callGemini` retries only on `429`/`503` (and falls straight to `standard` on timeout), does not retry non-tier errors (`400`/`402`/`404`) or cut-off replies (`MAX_TOKENS`), and records every attempt in `invocation.attempts`. `geminiRunCost` prices at `flex` *only* when Google explicitly reports `'flex'`, defaulting everything else to the higher `standard` rate so it never undercounts. *(One minor note: if a flex call times out client-side while Google still finishes it, Google may bill the timed-out attempt in addition to the fallback `standard` call, which `cost.ts` cannot see.)*
   - **Discarded `agy` attempt cleanup (`scripts/run-external-review.ts:1264-1399`):** Sound. A dropped `agy` run never calls `deps.writeFile` or `finish`, always removes its scratch directory in `finally` (and on `SIGINT`/`SIGTERM` via `guardScratch`), and records the dropped attempt only in the subsequent API manifest's `invocation.attempts`, so nothing is left in `docs/reviews/` that a later step could read as a review.
   - **Byte-for-byte sync between `examples/` and `packages/api/setup/` (`packages/api/test/init.test.ts:42-46`):** Sound. Prevents drift between the shipped example policy/roles and what `init` writes.
   - **`/merge-unit` ordering, stop-on-failure, and weekly paid-run cap (`.claude/skills/merge-unit/SKILL.md`):** Sound for ordering (sequential sections 1–5 per ID, never reordering or adding untyped IDs), stopping on the first failure, and enforcing the $5/7-day ledger cap before each `run-driver` label.

7. **Whether the framing is right:**
   - For the **tooling changes (a), (b), (c)**, the adversarial framing is spot-on and directly surfaced the highest-severity issues (`agy` model verification, fail-open `parseAgyOutput`, and stale checks in multi-ID `/merge-unit`).
   - For **R90 itself**, the first half of the framing (*"how would a planner obtain more than one build task, a role other than `builder`, network access, or a cost above the figure a person approved?"*) targets runtime enforcement in R5a/R5b that is explicitly out of scope and absent from the bundle. The right question for R90 is the second half of THE QUESTION — **policy-default drift, assertion coverage vs. brittleness, and consistency with the rest of `init` (specifically second-family independence for `plan-critic`)** — which is where R90's actual defects live.