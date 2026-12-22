# External review of R116, codex, 2026-12-17

The external review of R116 (the time a run spends in each station, with how
much of it was waiting), from the Codex family. The triage of this review and
the Gemini family's is `2026-12-17-R116-station-flow-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run
  (CLI 0.155.1) under a read-only sandbox, with recorded approval policy
  `never`, in an empty scratch working directory and a scratch config home
  holding only `auth.json`, with an environment of `CODEX_HOME` alone. The
  pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 and codex-3 pair with gemini-1; codex-4
  with gemini-2; codex-2 in part with gemini-3 (the parked half); codex-5 with
  gemini-8; codex-6 with gemini-9; codex-7 with gemini-7. None was raised by
  codex alone.
- **Date:** 2026-12-17
- **Bundle:** `2026-12-17-R116-station-flow-review-bundle.txt`, SHA-256
  `1b72e4698489144b21ba87c31dd7f14ddd17ce458935c029713939a6f3755671` (the
  manifest's `bundleSha256`), base `3d0f78f3` (`reviewed/R113`), head
  `00dd6ac5` (the unit branch after v2 was merged into it). It held every
  changed file outside `docs/decisions/`, `docs/reviews/` and `docs/plan/`:
  new files whole, modified files as function-context diffs. Prompt:
  `2026-12-17-R116-station-flow-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior project
  context and made no external lookups, and that it did not run tests. A
  self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 to 7 were all answered: findings under
  1, 2 and 3; item 4 (language escape hatches) and item 5 (configuration)
  were answered as finding nothing beyond test casts; item 6 named the sound
  parts; item 7 judged the framing appropriate, qualified toward consistency
  and measurement integrity.
- **Citations:** line numbers are positions in the bundle's diffs, hints and
  not repository locations; each was located in the code at triage.

---

BASE: 3d0f78f3  
HEAD: 00dd6ac5  
packages/conformance/src/registry/observe.ts  
0b087233d1127fc909a9f66786389df6

I had no prior project context and performed no external lookups. This is a static review of the supplied bundle. Workspace access was blocked, so I did not execute tests. “Tests pass” below means the shown assertions do not distinguish the proposed mutation or construction.

1. **packages/api/src/outcomes.ts:385 — factually wrong — medium — A report can combine an old decision list with newer state and publish missing waiting as zero.**

   `readRunRecords` reads decisions before integration and state. Consider this interleaving:

   - The reader obtains decisions containing an integrate approval request.
   - A person approves; the runtime records the grant, merges, and commits entry to observe.
   - The reader then obtains that integration record and state.

   The result is a merged run with a completed integrate visit, no grant in its decision list, and `endedAt: null` because observation remains open. `waitsByStation` does not account for the open request when the end is null (line 852). `stationFlow` consequently publishes **zero integrate waiting** at line 888, despite observing the request itself.

   Both conformance runs finish their mutations before calling `outcomes`, so they miss this interleaving.

   **Resolve:** read a consistent revision of the records, or detect an inconsistent/incomplete join and mark waiting missing. Add a controlled reader/writer interleaving test. This construction does not require an untrusted store or a particular ordering of the runtime’s writes.

2. **packages/api/src/outcomes.ts:548 — factually wrong — medium — Timestamp sorting chooses the wrong terminal event after a clock step.**

   For a merged run entering observe at timestamp 0, suppose the first window closure is recorded at 20. A repeated closure is later recorded at 12 after a backward clock step. Sorting by `recordedAt` selects 12, changing an already-ended visit from 20 to 12. Whether duplicate closures are reachable needs confirmation from the omitted observation writer; the derivation demonstrably handles that record sequence incorrectly.

   The parked branch has the inverse problem at lines 526 and 562. With station entry at 0, task A’s first park at 20, and task B’s later first park at 12 after a clock step, it chooses 20. It substitutes the largest timestamp for the event that actually ended the run. Neither duration is negative, so the negative-duration guard does not catch this.

   **Resolve:** identify terminal events by committed event identity/order, then validate their clock relationship. Do not select an event by timestamp magnitude. Add backward-clock cases with multiple terminal candidates; mark durations missing when the available records cannot establish them.

3. **packages/api/src/outcomes.ts:849 — factually wrong — medium — Positive waits can exceed the entire station duration.**

   A concrete sequence of runtime timestamps is:

   - Enter integrate at 0.
   - Request approval at 1.
   - Grant approval at 9.
   - The clock steps backward; halt at 6.

   The code publishes station time **6** and waiting time **8**. Each subtraction is individually nonnegative, so both samples survive. This contradicts the published definition of waiting as *part of* time in station.

   The shown backward-clock test only exercises negative individual differences. It misses inconsistent positive intervals. More generally, `waitsByStation` has no station-visit boundaries against which to validate its intervals.

   **Resolve:** associate waits with visits and validate temporal containment and ordering across the combined records. Drop both samples as unmeasurable when they contradict one another; do not clamp waiting to hide the inconsistency. Wall-clock differences alone cannot detect every backward step, so a stronger elapsed-time claim would require additional clock evidence.

4. **packages/api/src/outcomes.ts:880 — factually wrong — medium — An unended repeated visit leaves a partial total published as a complete sample.**

   Supply a finished run with entries `build@0, verify@10, build@20` and `endedAt: null`. The code skips the last build visit but retains the first, publishing build time 10 as a normal per-run sample.

   This is not the promised sum of that run’s build visits: one visit has unknown duration. The run-level `unended` count does not identify that the build distribution contains a partial total. An open approval in the final build visit can likewise disappear, leaving waiting zero.

   The tests cover repeated visits and missing ends separately, never together. Reachability of this exact sequence depends on the omitted runtime transition rules, but it is accepted by the derivation’s input contract.

   **Resolve:** mark a station’s sample missing if any of its visits lacks an end. Continue counting complete visits to other stations. Add the combined repeated-visit/missing-end fixture.

5. **packages/conformance/src/registry/integration.ts:534 — factually wrong — medium — The assertion does not establish every advertised figure or terminal branch.**

   Two concrete surviving mutations are:

   - Replace the merged branch of `endOf` with `return null`. The conformance case explicitly leaves observation open, and the added reader unit test only covers a merge that has not entered observe. None of these assertions tests a closed observation window. Completed observe durations disappear without failure.
   - Break the shared `distribution` helper’s 90th-percentile calculation while preserving its median and sample size. `flowMatches` checks only median and sample. The added flow unit tests construct their expected distributions using that same helper, so their percentile comparison agrees with the broken implementation.

   The second comparison is circular **for the percentile calculation**, not for station attribution. Similarly, the “R2 unchanged” comparisons at integration.ts:586 compare two executions of current code: a change affecting legacy figures identically on both sides passes. That is a useful input-independence check, but not proof of compatibility with the previous implementation.

   **Resolve:** test closed observation through `readRunRecords` and the report; use independently specified median, percentile, and sample expectations over several runs. Use fixed legacy expectations if preserving R2’s behavior is part of this assertion’s claim.

6. **packages/api/src/nightly.ts:104 — a tradeoff I would have made differently — medium — Excluding flow permanently removes detection of derivation-only regressions.**

   Hashing input objects cannot detect different calculations over unchanged objects. For example, changing the merged endpoint selection or misattributing an existing wait changes only `flow`; this snapshot explicitly removes it. A future nightly comparison therefore cannot detect that output change through either the retained figures or unchanged record hashes.

   Avoiding a one-time upgrade difference is reasonable, but does not require permanently excluding the measurement.

   **Resolve:** version the snapshot schema and establish a flow baseline on upgrade, then compare deterministic flow figures for consistently settled inputs. Treat changing in-flight populations separately. This is a lost detection mechanism, not evidence that the existing nightly job otherwise fails.

7. **packages/conformance/src/registry/integration.ts:566 — factually wrong — low — The control requires positive wall-clock time for an operation that can validly take zero milliseconds.**

   The merged control at line 580 requires `expected.waiting.integrate > 0`. A faster implementation, coarser clock, or deterministic clock can stamp the request and grant identically. A correct zero-duration wait then fails conformance.

   The halted case also invents its halt timestamp as station entry plus 60 seconds (line 562). If reaching the request takes longer, its control fails even though the derivation is correct. Its oracle also retains negative durations that production deliberately drops.

   **Resolve:** use a controlled runtime clock and explicit advances around request, grant, and halt. Exercise backward-clock behavior separately with explicit missing-sample expectations. I cannot establish a hang from this bundle because the helper implementations are absent.

The sound parts are substantive: flow reads runtime records rather than model claims; terminal-time selection does not read GitHub’s merge timestamp; unfinished runs are excluded from time distributions; negative individual durations remove both corresponding samples; and the conformance assertion checks exact station key sets and throws on mismatches. Its registration in I2 is present.

I found no shown exception-to-pass handler or skipped-test escape. The `as unknown as` fixtures bypass TypeScript’s structural checks and can admit unrealistic test records, but they are not an attacker capability under the stated trust model. Likewise, declaration merging or type erasure does not itself let workspace-controlled code modify this runtime. The supplied bundle does not establish a configuration bypass.

The framing is appropriate, with one qualification: these are primarily consistency and measurement-integrity properties, not merely resistance to deceptive model output. The decisive questions are whether a report reads one coherent history, whether each sample is complete, and whether clock anomalies are represented as missing measurements. Those questions expose failures even when every component and person acts honestly.