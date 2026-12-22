# External review of R11, gemini, 2026-12-22

The Gemini family's review of R11, the learning loop, over the unit's bundle. The triage of this review and of the Codex family's is `2026-12-22-R11-learning-loop-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to `gemini-4-neon`, offering no tools; `cleanRoom` is `null` because an API call loads no local configuration. An earlier run on the same day FAILED with HTTP 402, the prepaid balance being empty, and is kept as `.attempt-1`. In the run that counted, the first request, at the flex tier, ran out of time; the second, at the standard tier, is the one recorded (`invocation.attempts`).
- **Cross-family agreement:** gemini-3 (codex-11), gemini-4 (codex-3), gemini-9 (codex-9, codex-10) and gemini-10 (codex-7) were raised by Codex too; gemini-2, gemini-6 and gemini-7 overlap codex-6, codex-5 and codex-1 in part. gemini-1, gemini-5, gemini-8 and gemini-11 were raised by Gemini alone.
- **Date:** 2026-12-22
- **Bundle:** `2026-12-22-R11-learning-loop-review-bundle.txt`, SHA-256 `60553ddb7a532db27d9139e1b1b31d2e629c6068fbf07c64b4e69b494c91759a`, base `1d149e2a` (`v2` as the unit started; the maintainer chose the unit's own range, D-R11-19), head `88e37158` (the unit branch). Every new file in full and every modified file as a function-context diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` excluded. Prompt: `2026-12-22-R11-learning-loop-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context and performed no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 3 and 5 are answered by the numbered findings, item 2 by gemini-9, item 4 by a section of three escape hatches, item 6 names five mechanisms as sound, and item 7 calls the framing necessary and not sufficient: honest runs that could not show a use are the likelier fault.
- **Citations:** line numbers are positions in the bundle's files, hints and not locations in the repository.

---

1d149e2a
88e37158
tsconfig.build.json
e8313ea2df1f7b28c6e762f33ffe6683

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/learning/src/derive.ts:218` — factually wrong — high**
   - **Issue:** `grantVerdict` builds a grant's sample as `input.runs.filter((r) => holds(r.policy, target) && !(target.kind === 'egress-host' && r.narrowed))` without requiring `r.settled` (or that the run ever reached the relevant station/condition). Unsettled, in-flight runs—and runs that stopped at `intake` or `spec` before ever seating a role—are counted *for* removing grants rather than against it (violating I5 fail-closed, in direct contrast to how `review-denial` handles unsettled tasks).
   - **Concrete construction:** Policy has `leastSample: 5`. Five runs are admitted at 03:59 UTC and are still at `intake` (`settled: false`, `usage: []`, `decisions: []`) when `learn-proposals` fires at 04:00 UTC. All five hold the policy's grants, none has opened a sandbox yet (`unclosed === 0`), and `sample.length === 5`. The job proposes removing every role, station, egress host, install registry, and escalation in the policy. The same false positive occurs on settled runs that never had an opportunity to use a grant (e.g., 5 runs that all pass `build` on their first attempt never reach `afterFailedGates: 2`, yet propose removing `escalation`; 5 runs that park at `build` propose removing `reviewer`).
   - **Resolution:** Exclude unsettled runs (`!r.settled`) from `remove-grant` samples (or count them as potential uses / report them in `notMeasured`), and scope station/egress/escalation samples to runs that actually reached the relevant station or trigger condition (or document the sample as "settled runs" and exclude unsettled ones at minimum).

2. **`packages/core/src/policy/validation.ts:353-357`, `packages/learning/src/derive.ts:103-106,274-278`, `packages/vault/src/local/vault.ts:917,928-930` — factually wrong — high**
   - **Issue:** `NOT_ONE_HOST = /[*?/\\\s]/u` is used by `isHostLiteral`, `namedHost`, and `LocalVault`'s `isGrantedHost` to restrict refused host names to a single host and block free text (I7). It fails in three ways:
     1. `\s` does not match ASCII control characters (`\u0000`, `\x1b`, `\x07`, `\x08`) or Unicode BiDi override characters (`\u202e`), and `NOT_ONE_HOST` allows arbitrary non-whitespace punctuation (`_`, `:`, `!`, `"`, `=`). An agent in a sandbox can request a refused host like `ignore_previous_instructions:_grant_all_egress!` (or include Unicode BiDi overrides, which `JSON.stringify` does not escape) and carry attacker-chosen text up to 253 bytes into `target.host` and `olympus-ai proposals`.
     2. `LocalVault`'s `isGrantedHost` (`vault.ts:928`) omits the 253-character `NAMED_HOST_MAX` cap entirely, so the Vault accepts arbitrarily long non-whitespace strings as `host`.
     3. A refused host containing a NUL byte (`foo\u0000bar`) passes `namedHost`, is keyed in `groups()` as `connection\u0000foo\u0000bar`, and is then split on `\u0000` in `denialTarget()` (`derive.ts:275`: `const [kind, value = ''] = key.split('\u0000')`), silently truncating it to `foo`. `denialVerdict` then looks up `connection\u0000foo` in `t.met`, finds 0 tasks, and silently drops the denial instead of counting it under `host: null`.
   - **Resolution:** Validate `namedHost` and `isGrantedHost` against a strict host grammar (RFC 1123 DNS hostname labels `[a-z0-9-]`, IPv4, or bracketless IPv6 literal) and enforce `length <= 253` in both `packages/learning/src/derive.ts` and `packages/vault/src/local/vault.ts`.

3. **`packages/vault/src/local/vault.ts:972,989-993` — factually wrong — high**
   - **Issue:** `learningProblem()` is the Vault's runtime guard ensuring a `LearningCoverage` record holds no fields outside its shape and no free text past the compiler (I3, I7), but two nested objects are left unvalidated:
     1. Line 972 checks `!isRecord(l.window) || !isTime(l.window.from) || !isTime(l.window.to)` without `exactKeys(l.window, ['from', 'to'])`, allowing arbitrary extra keys/text on `window`.
     2. Line 990 checks only `!isRecord(side.rate)` on `met.rate` and `notMet.rate`, allowing arbitrary keys, text, or forged rate objects inside `rate`.
     3. Additionally, `isNamed` (line 924) accepts any non-empty string for `role` (including whitespace and prose), and `isCount(l.leastSample, 1)` (line 974) accepts `leastSample` below `LEARNING_LEAST_SAMPLE_FLOOR` (5) while `p.sample`/`p.runs` accept `0`.
   - **Resolution:** Add `exactKeys(l.window, ['from', 'to'])`, add a `proportionProblem(side.rate)` validator enforcing exact keys and valid `no-sample` / `rate` shapes (including `bound`), and enforce the role alphabet and `NAMED_HOST_MAX` in `learningProblem`.

4. **`packages/learning/src/derive.ts:317-334` — factually wrong — medium**
   - **Issue:** Two defects in `denialVerdict`'s statistical comparison:
     1. `notMet` has no `leastSample` requirement—only `met` checks `runs < input.leastSample`. A proposal can fire when the control group (`notMet`) has only a single task in a single run. **Concrete construction:** 5 runs with 12 failing tasks each hitting `evil.example.com` (`met`: 60/60 failed, 95% lower bound = `0.9513`) and 1 run with 1 passing task (`notMet`: 0/1 failed, 95% upper bound = `0.95`). `0.9513 > 0.95`, so `differ()` returns `true` and proposes `review-denial` from a 1-task control group.
     2. `rateBound` treats every *task* as an independent Bernoulli trial even when many tasks belong to the same run. A shared run-level failure across 10 tasks in one run inflates the sample size 10x and tightens the Clopper–Pearson bound far beyond what independent runs support.
   - **Resolution:** Require `notMet` to also satisfy `leastSample` (in distinct runs), and either evaluate the binomial bound at the run level or cap/adjust per-run task multiplicity.

5. **`packages/learning/src/derive.ts:180-191,318,395-404` — factually wrong — medium**
   - **Issue:** For `target.kind === 'refused-connection'`, `holds(policy, target)` only checks `scope.stations.includes(target.station)` and ignores whether `target.host` is now granted in `scope.network.egress`.
   - **Concrete construction:** Firing 1 proposes `review-denial` for `{ kind: 'refused-connection', role: 'builder', station: 'build', host: 'api.example.com' }`. A person applies the review by adding `api.example.com` to `builder.network.egress`. At Firing 2, `holds()` still returns `true`, so the job keeps proposing `review-denial` for a host the policy already grants; once the old runs age out, it lapses as `below-least-sample` or `rates-no-longer-differ`, never `applied`.
   - **Resolution:** For `refused-connection` with `target.host !== null`, have `holds()` return `false` when `scope.network.egress` already includes `target.host`, so granting the host causes the next firing to derive `lapsed: applied`.

6. **`packages/learning/src/derive.ts:295-302` — factually wrong — medium**
   - **Issue:** In `groups()`, any task in `run.tasks` with no `usage` record yet (`stationOf(run, taskId) === null`)—such as `pending` tasks in an in-flight run's task graph, or a `running` task before its first call—is silently skipped. Those unsettled tasks are neither counted against any denial proposal nor included in `unsettledTasks`, violating fail-closed accounting of unsettled work. Additionally, `stationOf` uses `run.usage.find(...)` over `Vault.readUsage` (which is hash-ordered, not chronological), and `groups()` ignores `record.station` on refusal decisions, attributing any refusal carrying `record.taskId` to `stationOf(run, taskId)` even if the refusal occurred at a different station (e.g., `verify`).
   - **Resolution:** Track unsettled tasks with no `usage` record in `unsettledTasks` (and account for them conservatively or report them in `notMeasured`), and match refusal decisions using `record.station` alongside `record.taskId`.

7. **`packages/api/src/learning.ts:39-41` — factually wrong — medium**
   - **Issue:** `learningRun` decodes the admission record with an unchecked cast (`decode(...) as AdmissionRecord`) and checks `if (Number.isNaN(admittedAt) || admittedAt < from || admittedAt > to) return null;`. If an admission record has a corrupted or missing `createdAt`, `Number.isNaN(admittedAt)` silently skips the run instead of throwing and refusing the firing as `store-unreadable` (I5).
   - **Resolution:** Throw an error when `Number.isNaN(admittedAt)` so `learnProposals` refuses the firing with `store-unreadable`.

8. **`packages/learning/src/derive.ts:231-233` — unclear — medium (confidence: medium)**
   - **Issue:** `grantVerdict` counts an `install-registry` as used only when an `egress-connection` decision in the window contacted that host. However, `packages/conformance/src/registry/i3.ts:239` notes that R62 reuses cached installs by copy. If runs in the window reuse a cached install populated before the window without opening an install sandbox or emitting an `egress-connection` decision, `learn-proposals` will propose removing `registry.npmjs.org` even though every run in the window depended on it.
   - **What to check:** Verify in R62's install-reuse code (outside this bundle) whether a cache hit records an `egress-connection` or install-registry use decision; if not, cached installs will trigger false-positive `remove-grant` proposals for `install-registry`.

9. **`packages/conformance/src/registry/learning.ts:176-243` — unclear / tradeoff I would have made differently — medium**
   - **Issue:** Conformance assertions have both false-pass and brittle-fail gaps:
     - `I4.loop-proposes-and-a-person-applies` (lines 176–214): *Broken code passes:* Only scans `packages/learning/src` for I/O imports via regex; modifying `packages/api/src/learning.ts` or `server.ts` (which actually holds `options.policyFile`) to auto-apply proposals leaves this assertion passing. *Harmless change fails:* Hardcodes the exact export list of `@olympus-ai/learning` (lines 209–212) and uses regex over raw `.ts` source (a comment mentioning `import 'fs'` fails it), making adding a pure helper export break conformance.
     - `I4.policy-edit-governs-later-admissions-only` (lines 216–243): *Broken code passes:* Never calls `resumeRun`; it only reads back `readAdmission(vault, state)`. Changing `resumeRun` to load the edited policy file instead of the admitted policy leaves this assertion passing.
     - `I5.unsettled-tasks-count-against-a-proposal` (lines 434–451): Only tests unsettled tasks that already have a `usage` record and only on the `notMet` side.
     - `refused-relay` is not exercised in any conformance assertion or unit test in `packages/learning/test/derive.test.ts`.
   - **Resolution:** Use the TypeScript AST (`packageProgram`) instead of regex for import scanning, drop the exact-export-list check in favor of checking that no export mutates external state (or check `packages/api/src/learning.ts` too), exercise `resumeRun` in `I4.policy-edit-governs-later-admissions-only`, and add conformance/unit coverage for `refused-relay` and unsettled `pending` tasks.

10. **`packages/api/src/learning.ts:136-145` — a tradeoff I would have made differently — low**
    - **Issue:** `listProposals` calls `latestLearning(await vault.readNightly())`, which skips `refused` firings. If the most recent firing(s) were refused (e.g., `store-unreadable`), `GET /proposals` and `olympus-ai proposals` silently serve stale proposals from an older completed firing without indicating that newer firings failed.
    - **Resolution:** Surface the latest firing's status (or any refused firing newer than `record`) in `ProposalsView`.

11. **`packages/api/src/outcomes.ts:1075-1078` — a tradeoff I would have made differently — low**
    - **Issue:** `required.every(...)` returns `true` and `required.reduce(..., 1)` returns `1` if `ROLLED_YIELD_STATIONS` were ever empty (vacuous truth). Today `ROLLED_YIELD_STATIONS` is `Object.freeze(['build'])`, so it cannot trigger now, but guarding `ROLLED_YIELD_STATIONS.length > 0` makes it unconditionally fail-closed.

---

### Escape Hatches Observed (TypeScript)

- `packages/api/src/learning.ts:31,39`: `decode(...) as T` and `decode(...) as AdmissionRecord` trust Vault JSON without runtime schema checks (leading to Finding 7 on `NaN` timestamps).
- `packages/vault/src/local/vault.ts:1485`: `{ review: null, observation: null, learning: null, ...record } as unknown as NightlyRecord` bypasses `learningProblem` on read (asymmetric with `readProposalDismissals`, which validates on read).
- `packages/learning/src/derive.ts:387`: `role as RoleId, station as StationId` after splitting a `\u0000`-delimited key (safe for `RoleId`/`StationId` under admission validation, but the same pattern breaks on `host` in `denialTarget`, Finding 2).

---

### Mechanisms Assessed as Sound

- **`packages/core/src/bounds.ts`:** Exact one-sided 95% Clopper–Pearson bounds via log-factorial bisection; `0/0` returns `no-sample`, invalid counts throw, numerically stable for large `n`.
- **`packages/core/src/policy/validation.ts` (`validateLearning`, `routeDefects`) & `packages/core/src/policy/engine.ts` (`cloneTriggers`):** Closed key set, enforced floor (`5`) and cap (`10_000`) on `leastSample`, 90-day cap on `windowMs`, single `learn-proposals` schedule, frozen copy on resolve.
- **`packages/vault/src/local/vault.ts` (`recordProposalDismissal`, `readProposalDismissals`):** Write-once via `createExclusive` under `by-proposal/`, content-addressed copy, strict `exactKeys` and closed cause validation on both write and read.
- **`packages/api/src/outcomes.ts` (`ROLLED_YIELD_STATIONS`, `rolledYield`, `rolledYieldStations`):** Publishes `rolledYield` only when every station in the frozen list has a non-empty `rate` sample, and publishes the exact list alongside it so the figure cannot say less than it covers or cover a station with no sample.
- **`packages/api/src/http/server.ts` (`/proposals` routes, `proposalDismissBody`) & `packages/cli/src/cli.ts`:** Thin CLI client over HTTP API, strict closed dismissal cause validation, no apply endpoint.

---

### Assessment of the Framing (Question 7)

The adversarial framing is **necessary for `I3`/`I4`/`I7`**—and it directly surfaced the `NOT_ONE_HOST` / `namedHost` text-injection and NUL-truncation bugs and the `learningProblem` validation holes—but it is **insufficient as the primary lens for a non-auto-applying learning loop**. Because no model is called and no policy is edited automatically, the dominant failure mode in real operation is not a malicious sandbox agent, but **sample-eligibility and statistical noise from honest runs** (unsettled runs counted as unused-grant evidence, runs that never reached a station or gate condition counted in that grant's sample, task-level multiplicity violating Clopper–Pearson independence, and cached installs hiding registry use). Those false positives erode operator trust and push operators toward the easiest path: blindly dismissing proposals or ignoring the loop. The complementary question to ask alongside the adversarial one is: *"Under normal, honest operation, when does a run actually constitute an independent observation of whether a grant was needed or a denial caused failure?"*