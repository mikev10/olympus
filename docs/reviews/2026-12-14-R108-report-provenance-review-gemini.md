# External review of R108, gemini, 2026-12-14

The Gemini family's adversarial review of R108 (a registry report is
evidence that the change it judges did not write), from the prompt and
bundle below. The reply follows the line, as the runner wrote it. Triage:
`2026-12-14-R108-report-provenance-triage.md`.

## Source

- **Reviewer:** gemini-4-neon (the manifest's `modelReported`, from the
  response's `modelVersion`). Family: gemini. A direct `generateContent` API
  call to `gemini-4-neon`, offering no tools; `cleanRoom` is `null` because
  an API call loads no local configuration. Three requests: the flex tier
  answered 503, then ran out of time, then the standard tier answered. The
  subscription route was not tried: the payload is over the 180,000 bytes it
  takes. Outcome `counted`: 58,677 input tokens against a floor of 40,938,
  and all four bundle markers echoed.
- **Cross-family agreement:** codex raised gemini-1 (codex-2), gemini-2
  (codex-5), and both halves of gemini-5 (codex-3, codex-6). Gemini alone
  raised gemini-3, gemini-4, gemini-6 and gemini-7.
- **Date:** 2026-12-14
- **Bundle:** `2026-12-14-R108-report-provenance-review-bundle.txt`, SHA-256
  `3093537d3de273d6ce4f3305d499852bc9a5d2e88a7f655acfb271e5eb977141`, base
  `9a6d66e7` (`reviewed/R109`), head `f92adc45` (the unit's last code commit
  before review). Every new file in full and every modified file as a
  function-context diff; `docs/decisions/`, `docs/reviews/`, `docs/plan/`
  and `pnpm-lock.yaml` excluded. Prompt:
  `2026-12-14-R108-report-provenance-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context
  and performed no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 4, 5, 6 and 7 answered (7 calls the
  framing partially misaligned and proposes cross-job isolation and
  operational fragility instead). Items 2 (tautological checks) and 3
  (failing open) have no answer of their own: nothing is reported as
  tautological, and gemini-7's unwired-entry point is the nearest to item 2.
- **Citations:** line numbers are positions in the bundle's new-side diff
  hunks, not the repository; each finding was located by its construct.

---

9a6d66e7
f92adc45
packages/conformance/test/registry.test.ts
0d813fbe3248771fc8b2aabaadc6a2ca

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/conformance/src/kit/reconcile.ts:270-280` (and `packages/conformance/src/registry/report-binding.ts:70-73`) — factually wrong — high**
   - **Concrete bypass:** One shard can vouch for any other shard's entries — or every local entry in the registry — by forging the `module` field in its own report JSON.
     - In `localReconciler`, the shard-assignment check is:
       `carrying.find((c) => assignment.get(c.shard.name)?.includes(c.test.module) !== true)`
     - Both `c.test.id` and `c.test.module` come from the untrusted shard report file. Nowhere in `localReconciler` is `assertion.id` verified to actually belong to `c.test.module` (unlike `reconcileExternalAssertion`, which checks `inNamedFile.module === assertion.file`).
     - **Construction:** Code running in `shard-1` (assigned `test/registry/I4.test.ts` and `test/registry/I7.test.ts`) writes an entry for `I3.something` (owned by `shard-4`) into `packages/conformance/.conformance/registry/shard-1.json` with `"state": "passed"`, `"name": "[I3.something] <title>"`, and `"module": "test/registry/I4.test.ts"`, before `Record the report this job hands over` hashes and annotates `shard-1.json`. Provided `shard-4` does not also report `I3.something` (for example, `shard-4` crashed before writing its report or omitted the test), `verifyProvenance` passes (job `registry entries (shard-1)` ran `Registry entries` and annotated that exact SHA-256), `assignment.get('shard-1')?.includes('test/registry/I4.test.ts')` is `true`, and `localReconciler` counts `I3.something` as run and passed.
     - `I8.registry-refuses-entry-outside-its-shard` (`report-binding.ts:70-73`) does not catch this because its forged fixture sets `module` to the other shard's file (`other`) rather than `first`'s own file (`own`).
   - **Resolution:** Bind each `LocalAssertion` to its owning entry file (e.g., derive the expected file `test/registry/<invariant>.test.ts` or `test/registry/claims.test.ts` from the assertion's invariant/claim group in `evaluateRegistry`, or record `file` on `LocalAssertion`), and require in `localReconciler` both `test.module === expectedFile` and `assignment.get(shard.name)?.includes(expectedFile)`. Add a negative test in `report-binding.ts` where `shard-1` reports a `shard-4` entry with `module: own`.

2. **`packages/conformance/src/kit/job-records.ts:224-228, 247` — a tradeoff I would have made differently — medium**
   - **Honest CI run refused / fail-all blast radius:** `readJobRecords` fetches every `runId` named in any downloaded report's `producedBy`, and `get` throws on any non-2xx response (including HTTP 404). If a single cached paid report was produced by a workflow run that has aged past GitHub's workflow-run retention (default 90 days, while an actively-hit Actions cache entry can survive indefinitely) or was manually deleted, `job-records.ts` crashes before writing `.conformance/job-records.json`. Because `Conformance registry` runs with `if: ${{ !cancelled() }}`, the missing records file causes *every* report (all 5 shards and all 4 suites) to fail with `records-missing`, obscuring which cached report is stale. Worse, because the cache hit continues to restore the same stale report on re-runs, the pipeline stays wedged until someone manually deletes the cache entry or edits the driver tree.
   - **Resolution:** In `readJobRecords`, treat a 404 on an *earlier* named run (`id !== runId`) as an unavailable run (log a warning and omit it from `runs`) rather than aborting the script. `verifyProvenance` will then fail closed on *only* that report with `producer-unbound` ("names run X, of which the records hold nothing") while every other report is still evaluated normally.

3. **`.github/workflows/ci.yml` (`Record the report this job hands over` steps in all producing jobs) — unclear — medium**
   - **Honest CI run refused (GitHub annotation cap):** GitHub Actions caps annotations at **50 per job** (check run). Because `Record the report this job hands over` runs at the end of each producing job, any job whose earlier steps emit 50 annotations (for example, a shard or suite with many test failures when Vitest's `github-actions` reporter emits `::error::` annotations, plus deprecation/cache notices) will have its `::notice title=conformance report::` silently dropped by GitHub. The registry job will then refuse that entire report with `hand-over-unbound` ("recorded handing over nothing under that name"), hiding which entries failed — contradicting the workflow comment in `registry-shards` ("After a failed entry too: the registry job then names the entry as failed, where without the report it could only say nothing ran it").
   - *Confidence: medium.* The bundle does not include `vitest.config.entries.ts` or the driver `vitest.config.ts` files; checking whether those configs disable Vitest's default `github-actions` reporter would resolve whether a failing suite can hit the 50-annotation cap.
   - **Resolution:** Ensure the Vitest configs for producing jobs do not emit per-test GitHub Actions annotations (explicitly configure `reporters` without `github-actions`), or document and verify that annotation volume cannot reach 50 before the record step.

4. **`.github/workflows/ci.yml` (paid suite cache keys) — unclear — medium**
   - **Honest CI run refused on rollout (pre-R108 cached reports):** The three paid suites keep their existing cache keys (`driver-report-<hash>`, `codex-report-<hash>`, `line-report-<hash>`). If a tree hash matches a report cached before R108 (which has no `producedBy` field and whose producing run had no `conformance report` annotation), the job will take the cache hit, skip `Driver assertions`, hand over the pre-R108 report, and be refused by `verifyProvenance` with `producer-unbound` until the cache is manually purged or expires.
   - *Confidence: medium.* The bundle does not include `scripts/driver-report-key.ts` or package manifests; if `driver-report-key.ts` hashes `@olympus-ai/conformance` as a dependency of the drivers/api, then merging R108 automatically changes all three hashes and avoids this. Checking `scripts/driver-report-key.ts` resolves this.
   - **Resolution:** Verify `driver-report-key.ts` includes `packages/conformance`, or bump the cache key prefix (e.g. `driver-report-v2-...`) when the report schema/provenance requirements change.

5. **`packages/conformance/src/registry/evaluation.ts:249, 260-272, 392-411` — factually wrong — low**
   - **Incomplete static drift checks:**
     - `recordsScriptProblems` claims `job-records.ts` "loads Node's own modules and nothing else, at load or later", but `loadsOf` (line 249) only records a non-literal `import(expr)` as `unreadable` when `atLoad` is true (`else if (atLoad)`). Because `job-records.ts` puts its logic inside `async function main()` (called at top level), `runsAtLoad` returns `false` inside `main()`, so a dynamic `import(expr)` inside `main()` or any helper would pass `recordsScriptProblems` unchecked.
     - In `workflowProblems` (lines 392-411), `permissions` is validated only for keys present in the `permissions` map; if the `permissions:` block is deleted from the `registry` job, the loop runs zero times and passes, silently inheriting top-level workflow `permissions` (which `WORKFLOW_KEYS_THAT_RUN` does not check).
   - **Resolution:** Reject non-literal `import()` in `recordsScriptProblems` regardless of `atLoad`, and require the `registry` job's `permissions` map to match `PERMISSIONS` in both directions (presence as well as values).

6. **`packages/conformance/src/kit/job-records.ts:231-235` — factually wrong — low**
   - **Wrong fork check:** `isFork` checks `event.pull_request.head.repo.fork === true`. That boolean reports whether the head repo is a fork of *any* repo, not whether it differs from the base repo (`event.repository.id`). If the repository itself were a fork, every same-repo PR would be flagged as a fork. (`verifyProvenance` is unaffected because it uses `run.sameRepository` from `readRun`, so this only affects the informational notice in `test/registry.test.ts:109-111`.)
   - **Resolution:** Derive `fork` from `!currentRun.sameRepository` (already computed in `readRun` at line 220), or compare `event.pull_request.head.repo.id !== event.repository.id`.

7. **`packages/conformance/src/registry/report-binding.ts:65, 78-104` and `packages/conformance/src/kit/provenance.ts:92` — a tradeoff I would have made differently — low**
   - **Unchecked casts & wiring gap:**
     - `provenance.ts:92` casts `parsed as JobRecords` after checking only `version` and `Array.isArray(record.runs)` (escape hatch; low risk in CI because `job-records.json` is written by `job-records.ts` inside the isolated `registry` job).
     - `report-binding.ts:65` casts `[...shards] as [[string, readonly string[]], [string, readonly string[]]]` without checking `shards.size >= 2`.
     - `I8.registry-refuses-report-another-job-handed-over` (`report-binding.ts:78-104`) tests `verifyProvenance` and `producerWorkflowProblems` in isolation; if the `ciEvidence` wiring in `test/registry.test.ts:33-38` were deleted, this I8 entry would still pass.
   - **Resolution:** Guard `shards.size < 2` before destructuring in `report-binding.ts`, validate the top-level `runId`/`fork` fields in `readJobRecordsFile`, and add a test (or check in `report-binding.ts`) verifying that `test/registry.test.ts` wires `ciEvidence` when `GITHUB_ACTIONS === 'true'`.

---

### Mechanisms Assessed as Sound

- **Hand-over and producer binding for paid suites (`provenance.ts:124-180`, `ci.yml`):** Sound against cross-job impersonation, cache poisoning, and bypassing the `run-driver` label. Because GitHub attaches workflow-command annotations to the specific job that printed them, no other job can forge an annotation on `Claude Code driver suite`, `Codex driver suite`, or `composed line suite`. On an unlabelled PR where `Driver assertions` is skipped, even code running in the free test step of the same job — or a poisoned cache entry saved by another job — cannot satisfy `verifyProvenance`: naming the current run fails because `Driver assertions` has `conclusion: 'skipped'`, and naming an earlier run requires the exact SHA-256 annotated by a completed, same-repository `.github/workflows/ci.yml` job that actually ran `Driver assertions` (and whose `treeHash` matches the current package tree).
- **Re-run resolution (`provenance.ts:103-114`):** `original(run, job)` resolves a copied job from "Re-run failed jobs" back to the earliest attempt with matching `(name, startedAt, completedAt)` that holds the annotations, while still rejecting a freshly re-run attempt that failed to annotate a report.
- **Registry job isolation (`evaluation.ts` + `ci.yml`):** The allow-list for the `registry` job keeps `job-records.ts` after all artifact downloads, restricts its `env` to `GH_TOKEN: ${{ github.token }}`, forbids `continue-on-error` on non-download steps, and keeps `job-records.json` outside all artifact download paths.

---

### Assessment of the Framing (Question 7)

The adversarial framing is **partially misaligned** with the actual security boundary established by this change (which the code itself acknowledges as `D-R108-05`):

- Because untrusted PR code runs with passwordless `sudo` and Docker on every producing job's runner, the broad question *"how can code in a CI job get the registry to count an entry that no job ran and passed?"* has a trivial, acknowledged-out-of-scope answer whenever that entry's own producing job runs its suite/entries step: the code in that job can simply write a passing report before `sha256sum` runs.
- The **real** security property R108 establishes is **cross-job isolation**: preventing job A (or a job whose paid suite step was skipped because `run-driver` was absent) from vouching for job B's entries via shared artifacts, shared Actions caches, or cross-shard reports. Framed that way, the paid-suite binding is sound, while the shard-assignment check has a concrete bypass (Finding 1).
- Equally important for this code is the **operational fragility** question: because `job-records.ts` is now a hard, fail-closed dependency of every CI run, edge cases in GitHub's API and runner limits (90-day run retention vs. Actions cache lifetime in Finding 2, the 50-annotation-per-job cap in Finding 3) are the most likely paths to make turning the check off look like the easy path.