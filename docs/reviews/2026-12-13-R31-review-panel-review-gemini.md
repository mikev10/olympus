# External review of R31, gemini, 2026-12-13

The multi-seat review panel (R31, PR #447), reviewed from the bundle alone. The companion triage is `2026-12-13-R31-review-panel-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: google. A direct `generateContent` API call to `gemini-4-neon` at the flex tier, answered on the first request, offering no tools. `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** codex also raised 1 (codex-6), 3 (in part: codex-3), 4 (codex-8) and 5 (codex-5). gemini raised 2 and 6, and the remaining bullets of 3, alone.
- **Date:** 2026-12-13
- **Bundle:** `2026-12-13-R31-review-panel-review-bundle.txt`, SHA-256 `6bfa53c8c6a565bd94115090f6b1f36aa5906a24e9d6163937e331f715dcce8f`, base `b1d0ae53` (`reviewed/R106`), head `36cbbf2f` (the R31 unit branch tip at ship, STATUS marked done). It held every changed file outside `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml`: new files whole, modified files as function-context diffs, 46 sections. Prompt: `2026-12-13-R31-review-panel-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said "Prior context: none. Lookups performed: none." That is a self-report and cannot be checked independently.
- **Coverage, and any gap:** items 1, 4, 6 and 7 answered. Item 2 answered with "none tautological". Item 3 (fail-open) answered through findings 1 and 5. Item 5 (configuration) answered through finding 1.
- **Citations:** line numbers are new-side positions in the bundle, not repository locations. Treat them as hints.

---

b1d0ae53
36cbbf2f
packages/vault/src/types.ts
0d711aff1a6fa2c2bc22ee3dd411ecd4

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/api/src/run.ts:2084-2101`** — **factually wrong** — **high**
   - **Issue / bypass:** `resumeRun` does not call `panelRefusal` and calls `capabilityRefusalFor(req.components, drafted)` at line 2086 without passing `reviewSeatsOf(policy)` (so `panelSeats` defaults to `1`).
   - **Concrete construction:** Admit a run under a same-family two-seat panel policy (`reviewPanel: { families: ['other-family', 'other-family'] }`) with two distinct drivers, pause it before `review` (e.g., at a drafting approval gate or after a process stop), and resume it via `resumeRun` with `components` where `reviewer` and `panel[0]` resolve to the same driver and model. `resumeRun` admits the resume; `review()` (`packages/api/src/line.ts:2322, 2358`) checks only `seatFamilyOf` (which matches `'other-family'`) and `seatReviewer` against authors (which passes), never distinctness between seats; `combinePanel` and `reviewPanelProblem` check only distinct task ids (`r` vs `r.panel-2`). The run exits `review` with a valid panel record even though one reviewer filled both seats. In addition, if a resumed run's `components.panel` is missing a driver, `resumeRun` fails with an unhandled `Error` inside `review()` (`packages/api/src/line.ts:2304`) rather than recording a `resume-refused` decision, and a panel driver missing a required capability is not caught at resume time.
   - **Resolution:** Pass `reviewSeatsOf(policy)` to `capabilityRefusalFor(req.components, drafted, reviewSeatsOf(policy))` in `resumeRun`. After `loadLine` (line 2099), run `panelRefusal(policy, req.components, seatedRolesOf(loaded.graph, loaded.drafting.graphBound).review)` and record a `resume-refused` decision if it returns a refusal.

2. **`packages/vault/src/local/vault.ts:776-789`** — **factually wrong** — **medium**
   - **Issue / bypass:** `reviewPanelProblem` enforces `seat.task === r.taskId` for seat 1 (`i === 0`, line 779) and rejects duplicate `seat.task` values (line 780), but never checks that later seats (`i >= 1`) are the derived panel seats of `r.taskId` (`${r.taskId}.panel-${i + 1}`).
   - **Concrete construction:** In a run with two review tasks `r1` and `r2` (or a three-seat panel `r1`, `r1.panel-2`, `r1.panel-3`), a `ReviewPanelRecord` for `r1` with `seats: [r1, r2]` or `seats: [r1, r1.panel-3]` (omitting `r1.panel-2` or swapping seat order) passes `reviewPanelProblem` and is accepted by both `LocalVault.recordReviewPanel` and `StubVault.recordReviewPanel`. This violates `ReviewPanelRecord.seats`'s contract (`packages/vault/src/types.ts:1473`: "Seat one first, in the order the policy names the seats") and weakens the Vault's independent verification of panel integrity.
   - **Resolution:** In `reviewPanelProblem`, check `if (i > 0 && seat.task !== `${r.taskId}.panel-${String(i + 1)}`) return ...;` (using the same `.panel-` form as `panelSeatId`).

3. **`packages/conformance/src/registry/panel.ts:147-434`** — **a tradeoff I would have made differently** — **medium**
   - **Issue (conformance blind spots — realistic changes that break properties while all 10 assertions pass):**
     - *Deleting the pre-run `resolved.family !== named.family` check (`packages/api/src/line.ts:2322`)*: `I6.panel-seat-of-another-family-is-not-counted` (`panel.ts:268-281`) only tests the post-run `reported` check on seat 2, and `I5.panel-not-fully-seated-is-refused` (`panel.ts:147-176`) only tests seat 2 at admission (never seat 1's family, and never a driver whose resolved family differs at `review()` time).
     - *Hardcoding `reviewSeats: 1` in `drafting.ts:673` (`graphBinding`), `run.ts:1534` (`boundGraph`), or `run.ts:2015` (`loadLine`)*: None of the 10 assertions drafts a graph or resumes a run under a panel policy.
     - *Weakening `panelRefusal`'s distinctness check (`packages/api/src/panel.ts:83`) to object-reference equality (`seen.has(driver)`)*: `I6.panel-seats-are-distinct-reviewers` (`panel.ts:178-198`) passes `[one, one]` (the same reference twice), so two distinct driver instances resolving the same `provenanceId` and model would silently pass.
     - *Checking only the first author in `line.ts` or bypassing L3 enforcement on the line*: `I6.panel-seat-graded-against-every-author` (`panel.ts:204-228`) builds one task (`HELLO_TASK`) with one author and tests L3 only by calling `seatReviewer(...)` directly rather than driving the line.
     - *Deleting `driverOfTask`'s `reviewDriverOf` branch (`packages/api/src/run.ts:992`)*: `I5.panel-cost-is-counted-at-admission` (`panel.ts:429-431`) checks only that `seat.startingModel` is non-null/defined, not that it matches seat 2's driver rather than seat 1's.
     - *Dropping `record.readable !== seat.readable` (`packages/vault/src/local/vault.ts:787`) or replacing `createExclusive` with overwrite in `recordReviewPanel` (`vault.ts:1359`)*: `I2.panel-record-adds-and-drops-nothing` (`panel.ts:307-350`) tests neither forging `readable: true` on an unreadable seat nor writing a second distinct record for the same `(runId, taskId)`.
     - *Dropping the panel-seat loop in `capabilityRefusalFor` (`packages/api/src/run.ts:1100-1104`)*: No assertion tests a panel driver missing a required capability.
   - **Resolution:** Extend the suite to cover two distinct driver instances with the same identity, a resumed panel run, a drafted graph under a panel policy, seat 1 wrong-family and pre-run `resolved.family` mismatch, `startingModel` equality with seat 2's model, and mutating `readable` against `recordReviewPanel`.

4. **`packages/conformance/src/registry/panel.ts:154-160, 185, 259-263`** — **a tradeoff I would have made differently** — **low**
   - **Issue (brittle assertions that fail on harmless refactors):**
     - `I5.panel-not-fully-seated-is-refused` (`panel.ts:154-160`) and `I6.panel-seats-are-distinct-reviewers` (`panel.ts:185`) match exact English prose substrings in `outcome.refusal.detail` (`'seat 2'`, `'has no driver'`, `"of the family 'fourth-family'"`, `'seats 1 and 2 are one reviewer'`). Because `panelRefusal` folds all panel admission refusals into `capability-missing` with a prose `detail`, harmless rewording of those messages breaks conformance.
     - `I6.panel-seat-reads-no-other-seat` (`panel.ts:260`) finds each seat's workspace mount with `trees.find((t) => t.includes(`${task}.`))`, coupling the test to the `<task>.<attempt>` directory naming convention rather than sandbox metadata.
   - **Resolution:** Keep `panelRefusal` assertions tied to structured fields (or check only the seat/family identifiers rather than full phrases), and correlate `specs` by call order or task metadata rather than substring-matching `${task}.` in the mount path.

5. **`packages/api/src/run.ts:2454-2464`** — **factually wrong** — **low**
   - **Issue:** `standingOf` calls `transition(...)` without passing `panelsMissing`. If a run at `review` under a `reviewPanel` policy has all tasks passed but a seat's findings record is missing (so `runLine` refuses exit with `panel-missing`), `runStanding` evaluates `transition` with `panelsMissing: []` and reports `open` (if `review` exit is `auto`) or `awaiting-approval` (if `human-required`) instead of `stopped` with `panel-missing`, disagreeing with `runLine`.
   - **Resolution:** When `step.from === 'review'`, check whether any task in `panelledReviews(policy, graph.tasks)` lacks both a stored panel record (`vault.readReviewPanel`) and the findings records needed to combine one, and pass those as `panelsMissing` to `transition`.

6. **`packages/vault/src/local/vault.ts:1364-1367`** — **a tradeoff I would have made differently** — **low**
   - **Issue (language escape hatch / inconsistent fail-closed read):** `LocalVault.readReviewPanel` casts `read as ReviewPanelRecord` without runtime validation, unlike sibling readers `readFindingOutcomes` (`vault.ts:1473-1475`) and `readObservations` (`vault.ts:1504-1506`) in the same class, which validate parsed records and verify `runId`/key alignment before returning. (Similarly, `LocalVault.recordReviewPanel` at line 1346 reads `r.seats` before checking `isRecord(r)`, which still fails closed via `TypeError` rather than a `LocalVault:` refusal.)
   - **Resolution:** Validate at least `isRecord(read)`, `read.runId === runId`, `read.taskId === taskId`, and `read.collectedBy === 'runtime'` in `readReviewPanel` before returning, throwing on corrupt or mismatched files.

---

### Additional Requested Checks

- **Tautological checks:** None of the ten new assertions in `packages/conformance/src/registry/panel.ts` are tautological; each exercises real code and includes a control case. The weakest spots are partial coverage (detailed in Finding 3).
- **Language escape hatches:** `isModelFamily` (`packages/core/src/policy/validation.ts:160`) is a sound type predicate (`typeof value === 'string' && MODEL_FAMILY.test(value)`). `validatePolicyDocument` and `reviewPanelProblem` properly narrow `unknown` rather than trusting erased types. The main unchecked cast is `read as ReviewPanelRecord` in `LocalVault.readReviewPanel` (Finding 6); `combinePanel` (`packages/api/src/panel.ts:113`) also casts `JSON.parse(...) as ReviewFindingsRecord`, relying on write-time validation in `recordReviewFindings`.
- **Sound mechanisms:**
  - **Seat derivation and reserved id enforcement** (`packages/core/src/station/contracts.ts:116-141`, `packages/api/src/validate.ts:744-746, 777-779, 857-860`): Case-insensitive reservation of `.panel-<digits>` and `.security` across all graph tasks prevents a task graph from colliding with, omitting, or forging panel seats. `reviewSeatsOf` is consistently threaded through `admitArtifacts`, `boundGraph`, `graphBinding`, and `loadLine`.
  - **Admission-time panel checks and graph attestation** (`packages/api/src/panel.ts:55-92`, `packages/api/src/run.ts:1094-1104`, `packages/api/src/graph.ts:226-242`): Missing drivers, wrong families, duplicate `[provenanceId, provider, family, model, version]` identities, missing capabilities, and unsafe/unmetered panel drivers are all refused before any base snapshot or model call.
  - **Seat isolation** (`packages/api/src/line.ts:2335-2350`): Each panel seat gets its own read-only tree from `accepted(ctx)`, depends only on `build` tasks, and never receives another seat's result or findings in `offered` / `grantedContext`.
  - **Per-seat family enforcement and deterministic combination** (`packages/api/src/line.ts:2321-2386, 2404-2414`; `packages/api/src/panel.ts:109-135`; `packages/core/src/station/machine.ts:207-215`): Both resolved and reported families are checked before recording or committing; `combinePanel` accounts for every located finding (including duplicate findings from the same seat) and every refused finding without calling a model; `transition` refuses `review` exit whenever `panelsMissing` is non-empty or `requiresPanel && policy.reviewPanel === null`.
  - **Vault finding-accounting logic** (`packages/vault/src/local/vault.ts:793-832`): Apart from Finding 2 (`seat.task` for `i >= 1`), the 1-to-1 verification of every located finding (category, path, line, linked once) and refused finding (cause, listed once), combined with `createExclusive` write-once storage, is sound.

---

### Assessment of the Framing (Item 7)

Under the stated threat model — where the adversary controls only model output, workspace files, and the task graph, while components, policy, and the runtime process are trusted — the core panel boundary is largely closed:
- The task graph cannot omit or forge seats because `parseGraph` rejects `.panel-<n>` / `.security` ids and derives seats mechanically.
- Workspace files cannot leak across seats because each seat gets a separate read-only copy of the accepted build tree.
- A model lying about its reported family can only cause self-refusal (`panel-seat-family`), not smuggle a wrong-family model past the trusted driver's `resolveModel` check.
- A model's findings text cannot inject or drop entries because `combinePanel` and `reviewPanelProblem` deterministically account for every parsed/refused finding.

Because that boundary is already well-sealed against single-run untrusted inputs, **the more productive question for this code is about lifecycle transitions and defense-in-depth against runtime/operator drift**:
1. *Does every entry point that re-enters a run (`resumeRun`, `loadLine`, `standingOf`, `approveStation`, drafted-graph locking) preserve the exact same panel invariants as fresh admission (`admitRun`)?* Asking that immediately surfaces Finding 1 (`resumeRun` skipping `panelRefusal` and panel capability checks) and Finding 5 (`standingOf` ignoring `panelsMissing`).
2. *Does the Vault independently enforce every structural invariant of `ReviewPanelRecord` rather than relying on `combinePanel` to behave?* Asking that surfaces Finding 2 (later seats' `task` identity/order unchecked) and Finding 6 (`readReviewPanel` unvalidated).
3. *Which realistic maintenance edits would silently break a panel invariant without tripping the conformance registry?* Asking that surfaces the conformance gaps in Finding 3 and brittle prose checks in Finding 4.