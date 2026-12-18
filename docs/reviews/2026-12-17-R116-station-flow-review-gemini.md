# External review of R116, gemini, 2026-12-17

The external review of R116 (the time a run spends in each station, with how
much of it was waiting), from the Gemini family. The triage of this review and
the Codex family's is `2026-12-17-R116-station-flow-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity
  CLI, signed in to the maintainer's subscription, running
  `gemini-4-neon-medium` as an agent with no tools and every action denied, in
  a scratch home that was empty and a scratch work folder holding only the
  agent definition; the pre-run listing is the manifest's `cleanRoom`.
  `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. The
  model name is the one the CLI's own stream gave, checked by the runner
  against the model asked for, not a name Google's API service reported.
- **Cross-family agreement:** gemini-1 pairs with codex-1 and codex-3;
  gemini-2 with codex-4; gemini-3 in part with codex-2; gemini-7 with
  codex-7; gemini-8 with codex-5; gemini-9 with codex-6. Raised by gemini
  alone: gemini-4, gemini-5, gemini-6, gemini-10.
- **Date:** 2026-12-17
- **Bundle:** `2026-12-17-R116-station-flow-review-bundle.txt`, SHA-256
  `1b72e4698489144b21ba87c31dd7f14ddd17ce458935c029713939a6f3755671` (the
  manifest's `bundleSha256`), base `3d0f78f3` (`reviewed/R113`), head
  `00dd6ac5` (the unit branch after v2 was merged into it). It held every
  changed file outside `docs/decisions/`, `docs/reviews/` and `docs/plan/`:
  new files whole, modified files as function-context diffs. Prompt:
  `2026-12-17-R116-station-flow-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context
  and made no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** findings answer items 1, 2, 3 and 4 (gemini-10
  on casts); item 5 (configuration) got no finding of its own; item 6 named
  four sound mechanisms; item 7 judged the framing partly misplaced and
  proposed a question about cross-field invariants instead.
- **Citations:** line numbers are positions in the bundle's diffs, hints and
  not repository locations; each was located in the code at triage.

---

3d0f78f3
00dd6ac5
packages/conformance/src/registry/observe.ts
0b087233d1127fc909a9f66786389df6

**Prior context & lookups:** None. I had no prior context about this project and performed no lookups.

---

### Findings

1. **`packages/api/src/outcomes.ts:840-853, 885-892` — factually wrong — high**
   - **Issue:** `waitsByStation` mishandles open approval requests and post-end grants, allowing `waitingInStation` to exceed `timeInStation` or silently turn an unmeasured open wait into `0`:
     - **Attribution across stations:** On line 852 (`if (end !== null) for (const open of asked.values()) add(open.station, open.at, end)`), any ungranted request left in `asked` is closed against the *run's* `endedAt`, even if the run left `open.station` long before. If the process stops between committing a grant in `RunState` and writing the `approval-granted` `EnforcementDecision`, or if `state.narrowed` changes the approval key (e.g., `plan:2` requested, `plan:1` granted) so `plan:2` never clears, the entire remainder of the run through `observe` is attributed to `waitingInStation['plan']`, making `waitingInStation` vastly larger than `timeInStation`.
     - **Fail-open to zero when `endedAt === null`:** When `run.endedAt === null` (e.g., a `merged` run still observing), line 852 skips all open requests in `asked`. Line 888 (`waited.has(station) ? waited.get(station) : 0`) then publishes `0` for that station's wait instead of spoiling it — publishing an absence as a zero.
     - **Post-end grant:** `waitsByStation` does not check whether `d.decidedAt <= end`. If a person grants a pending approval after a run was already parked (or cancelled/halted), `waitingInStation` records time past `endedAt` and can exceed `timeInStation`.
   - **Resolution:** Only close an open request against `end` when `open.station === lastStation` and no station transition occurred after `open.at`. If an open request exists for an earlier station, or if `end === null` and a station still has an open request, mark that station's wait as `null` (spoiled) rather than closing against a later station's `end` or defaulting to `0`. Also guard `w <= ms` (spoil if `w > ms`) so `waitingInStation` can never exceed `timeInStation`.

2. **`packages/api/src/outcomes.ts:878-884` — factually wrong — high**
   - **Issue:** When a finished run enters the same station more than once and `run.endedAt === null`, `stationFlow` publishes a partial sum as a complete sample. For example, with `stations: [build@0, verify@10, build@15]` and `endedAt: null` (e.g., parked on the second visit to `build` after a crash before writing the park decision), `i = 0` sets `spent.set('build', 10)` and `i = 2` hits `if (to === null) continue;` (line 880). `spent.get('build')` remains `10`, so `flow.timeInStation.build` publishes `10` as the run's full time in `build`, silently dropping the unended second visit.
   - **Resolution:** When `to === null`, set `spent.set(entry.station, null)` instead of `continue`ing, so any station with an unended visit is excluded for that run rather than publishing only its earlier visits.

3. **`packages/api/src/outcomes.ts:549-563` — factually wrong — high**
   - **Issue:** `endOf` for `case 'parked'` has two concrete misattributions:
     - **Unfiltered station:** `parks` (lines 554-559) collects `station-refused` / `parked` decisions across *all* stations without checking `d.station === last.station`. If a run had an earlier park decision at `t=10`, later entered `build` at `t=20`, and crashed after committing `tasks.t2 = 'parked'` in `RunState` but before writing `build`'s park decision, `parks.size` is non-empty and `endOf` returns `t=10` (instead of `null`). That produces a negative duration (`10 - 20`) and silently drops `build` rather than counting the run as `unended`.
     - **Dedup key collision on drafts and re-entries:** Line 557 keys `parks` by `JSON.stringify([d.taskId, d.station])`. For parked **drafts** (detected on line 496 via `state.drafts`), `d.taskId` is `null` (confidence: medium — verify `EnforcementDecision.taskId` for draft parks in `@olympus-ai/core`), so multiple drafts parking in the same station collide and only the first draft's timestamp is kept. Similarly, if a task is unparked/resumed across a station re-entry and parks again in the same station, `!parks.has(key)` keeps the first visit's park time, which is earlier than the second visit's `enteredAt`, spoiling the station.
   - **Resolution:** Filter park decisions to `d.station === last.station` and to decisions recorded after the last entry to `last.station` (in recorded order), and include the specific parked target (task or draft identifier from `d.decision.refusal`) in the deduplication key.

4. **`packages/api/src/outcomes.ts:519, 544-548` (vs `750-754`) — factually wrong — medium**
   - **Issue:** `endOf` for `case 'merged'` disagrees with `observedFigures` on out-of-order observations and assumes `observe` is always the final station:
     - **Missing `besideRecords`:** `observedFigures` (line 753) joins `baseline.observations` matching `r.mergeCommit` to handle signals (including `window-closed`) recorded before the run's merge record was written. `readRunRecords` (line 519) passes only run-scoped `observations` to `endOf`, so a run whose `window-closed` lives in `besideRecords` is counted as closed in `safety.observed` but as `unended` in `flow`.
     - **`learn` station:** Line 547 (`if (state.stations.at(-1)?.station !== 'observe') return null;`) returns `null` if a merged run advances from `observe` to `learn`, marking it `unended` and dropping `learn`. (Confidence: medium — check whether the runtime currently transitions merged runs into `learn`.)
   - **Resolution:** Compute merged `endedAt` where `baseline` observations are joined (or join `besideRecords` when resolving `window-closed`), and handle runs that have entered `learn` if that transition exists.

5. **`packages/api/src/outcomes.ts:541-543` — factually wrong — medium**
   - **Issue:** `endOf` for `case 'passed'` uses `state.approvals.find((g) => g.key === lastExit && g.usedAt !== null)?.usedAt`, returning the *first* spent grant for `lastExit`. If a run re-enters `integrate` and spends a second `lastExit` grant, `find` returns the earlier grant's `usedAt` (before the second `integrate` entry), making the second visit negative and spoiling `integrate`.
   - **Resolution:** Use `findLast` (or `latestOf` over all matching spent grants).

6. **`packages/api/src/outcomes.ts:880-892` — a tradeoff I would have made differently — medium**
   - **Issue:** When a clock steps back (`ms < 0` or `w < 0`) or a timestamp is unparseable (`NaN`), line 889 (`if (ms === null || w === null || w === undefined) continue;`) silently drops the station sample from both distributions without incrementing any counter. Unlike missing station entries (`unrecorded`) or missing ends (`unended`), clock-spoiled samples vanish invisibly — a host with backward clock steps can report `{ timeInStation: {}, waitingInStation: {}, inFlight: {}, unrecorded: 0, unended: 0 }`.
   - **Resolution:** Add an explicit counter (e.g., `spoiled` or `clockStepped`) to `StationFlow` for dropped run-station samples so absences are never silent.

7. **`packages/conformance/src/registry/integration.ts:575-580` — factually wrong — medium**
   - **Issue:** `I2.station-flow-derived-from-run-records` can flake and fail on a harmless speedup or coarse OS timer. In the `r116-merged-` block, `await toApproval(it)` is immediately followed by `await approveAndResume(it)` with no delay or clock advance, and line 580 throws if `(expected.waiting.integrate ?? 0) <= 0`. If both decisions are stamped in the same millisecond (fast CPU, reduced I/O, or Windows timer granularity), the wait is `0` ms and the conformance check fails on a valid run. (By contrast, `r116-halted-` at line 562 explicitly adds `+ 60_000`.)
   - **Resolution:** Advance a controllable clock or wait briefly (e.g., >= 20ms) between `toApproval` and `approveAndResume` so a positive wait is guaranteed deterministically.

8. **`packages/api/test/outcomes.test.ts:384-445` & `packages/conformance/src/registry/integration.ts:508-590` — unclear — medium**
   - **Issue:** Several realistic regressions in the derivation pass every unit test and conformance assertion:
     - **Untested `merged` + `window-closed`:** No unit test or conformance test exercises a `merged` run at `observe` with a `window-closed` observation. Replacing `case 'merged'` in `endOf` (`outcomes.ts:544-548`) with `return null;` leaves every test passing.
     - **Untested `parked` usage & drafts:** No test exercises `usage` calls on a parked run (`outcomes.ts:561`) or a draft-parked run (`outcomes.ts:496`). Deleting `calls` from `case 'parked'` leaves every test passing.
     - **Near-tautological R2-unchanged check:** Both `outcomes.test.ts:384-392` and `integration.ts:584-588` compare `deriveOutcomes([records])` against `deriveOutcomes([{ ...records, stations: [], endedAt: null }])`. This only proves non-`flow` fields ignore `stations`/`endedAt`; any regression in `readRunRecords` or in `deriveOutcomes` outside `stations`/`endedAt` affects both sides equally and passes.
     - **Mirror oracle & single-sample check in conformance:** `expectedFlow` (`integration.ts:508-531`) re-implements `stationFlow` + `waitsByStation` almost line-for-line (including the open-request bug in Finding 1), and `flowMatches` (`integration.ts:535`) checks only `sample === 1` and `median`, never `p90` or multi-run aggregation.
   - **Resolution:** Add unit tests for `merged` + `observe` + `window-closed`, `parked` with later `usage` calls and parked `drafts`, and `passed` with multiple spent grants; assert physical invariants (`0 <= waiting <= time`) in conformance.

9. **`packages/api/src/nightly.ts:97-105` — a tradeoff I would have made differently — medium**
   - **Issue:** Leaving `flow` out of `settledFigures` permanently loses nightly regression/drift detection for the `flow` derivation. The comment's two justifications do not hold:
     - First-night drift on hosts with pre-R116 snapshots is a one-time schema-addition migration problem, not an inherent post-settlement mutability like `findings`.
     - Hashing raw run state and decision objects one by one only detects *storage mutation*, not a code regression in `readRunRecords`, `endOf`, `waitsByStation`, or `stationFlow` that changes published figures over unchanged records.
   - **Resolution:** Include `flow` in `settledFigures` and handle newly added top-level keys in the snapshot comparator (e.g., schema version or additive-key migration) rather than permanently exempting `flow`.

10. **`packages/api/test/outcomes.test.ts:327-329, 398-410` — unclear — low**
    - **Issue:** Multiple `as unknown as` casts hide fixture/type mismatches. In `standing` (`outcomes.test.ts:398-405`), `drafts` is omitted from the `RunState` object cast via `as unknown as RunState`, even though `readRunRecords` (`outcomes.ts:496`) calls `Object.values(state.drafts)` — meaning the test silently depends on `StubVault` normalizing missing `drafts` rather than testing a real `RunState` (confidence: medium — check `StubVault.commitRunState`/`readRunState`). `asked` and `granted` (`outcomes.test.ts:327-329`) similarly use `as unknown as` and omit `escalations`.
    - **Resolution:** Construct complete typed fixtures without `as unknown as` (as `enforcement-record.ts:684` already does).

---

### Mechanisms Assessed as Sound

- **Model and clock isolation (`outcomes.ts:535-568, 833-903`):** Every input to `flow` comes strictly from runtime-written records (`RunState.stations`, `RunState.cancelled/halted/approvals`, `EnforcementDecision`, `UsageRecord.timing`, `ObservationRecord.recordedAt`) on the runtime's clock. No model claim, workspace file, or GitHub `mergedAt` timestamp enters `flow`.
- **Unfinished and refused run separation (`outcomes.ts:865-874`):** Refused runs are excluded from all flow figures; unfinished runs enter only `inFlight` (keyed `unrecorded` if no station was recorded) and never enter `timeInStation` or `waitingInStation`; pre-R12 finished runs with empty `stations` increment `unrecorded` rather than reporting zero.
- **Recorded-order approval pairing (`outcomes.ts:841-851`):** Pairing `approval-required` and `approval-granted` in Vault-recorded order rather than timestamp order prevents a backward clock step from misclassifying a granted approval as open.
- **Production type safety (`outcomes.ts`, `nightly.ts`):** The new production code introduces no `any`, `unknown`, or `as` casts.

---

### Assessment of the Framing

The adversarial framing is **partially right and partially misplaced**:

- **Where it fits:** Modeling process stops between two writes, backward host clock steps, and human resume/re-entry directly surfaced the high-severity bugs in `waitsByStation`, `stationFlow`, and `endOf`.
- **Where it is the wrong emphasis:** Framing this around a model or workspace adversary trying to manipulate `flow` is largely a red herring for this diff, because `flow` never reads model output or workspace files. The real risk to `flow`'s accuracy is **lifecycle/state-machine evolution and unasserted invariants** (station re-entries, draft parks vs. task parks, `observe -> learn`, out-of-order `besideRecords`, and wall-clock host downtime conflated with station time).
- **What I would ask instead:** *"Which cross-field invariants (such as `0 <= waitingInStation <= timeInStation`, consistency between `safety.observed` closed status and `flow.unended`, and completeness of multi-visit sums) can be violated by ordinary runtime lifecycle transitions or partial crashes without any counter or test noticing?"*
