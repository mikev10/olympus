# Triage of R116's external reviews, 2026-12-17

Two reviews, both `counted`: codex (gpt-6-astra, 37,629 input tokens against
a floor of 17,357) and gemini (gemini-4-neon-medium through the subscription,
27,805 against the same floor). No rerun. Bundle SHA-256
`1b72e4698489144b21ba87c31dd7f14ddd17ce458935c029713939a6f3755671`, the
value named in the prompt file. Both replies matched their manifests'
`replySha256` before their headers were prepended.

**Counts.** Codex raised 7: 4 hold, 3 hold in part, 0 do not hold. Gemini
raised 10: 4 hold, 5 hold in part, 1 does not hold. Six defects were raised
by both families (codex-1 and codex-3 with gemini-1, codex-4 with gemini-2,
codex-2 in part with gemini-3, codex-5 with gemini-8, codex-6 with gemini-9,
codex-7 with gemini-7). Every finding was checked against the code by a
verifier with fresh context, which was not told who wrote the code, and the
ones that predict numbers were then run as unit tests.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A stale decisions read beside a newer state makes an open integrate request read as zero waiting | codex, gemini-1 | holds | fixed |
| codex-3 / gemini-1 (d) | Waiting can exceed time in station | both | holds | fixed |
| gemini-1 (a, b, c) | An open request runs to the run's end, from any station; none counted where there is no end; a late grant overruns the end | gemini, codex-1 | (a) holds, (b) holds, (c) holds in part: a narrow race | fixed |
| codex-4 / gemini-2 | A station with an unended repeat visit publishes a partial sum | both | holds | fixed |
| codex-2 | Terminal records chosen by timestamp size | codex, gemini-3 | holds in part: the parked half; the merged half needs a close recorded twice | fixed |
| gemini-3 | Parks not held to the last visit; dedup across re-entries | gemini, codex-2 | holds in part: needs a resume or re-park | fixed |
| gemini-4 | A window closed beside the runs is closed in R2, unended in flow; a merged run may enter `learn` | gemini | holds in part: the `learn` half does not hold | fixed (beside); rejected (`learn`) |
| gemini-5 | A passed run's end uses the first spent integrate grant | gemini | does not hold | rejected |
| gemini-6 | A dropped sample is counted nowhere | gemini | holds | fixed |
| codex-5 / gemini-8 | Closed window, parked calls, draft parks untested; p90 unchecked; R2 comparison near tautological | both | holds in part: the R2 half is covered by R2's own fixed-expectation assertions | fixed (tests) |
| codex-6 / gemini-9 | Leaving flow out of the nightly snapshot loses detection of derivation changes | both | holds | fixed |
| codex-7 / gemini-7 | Conformance controls fail on a same-millisecond wait or a slow request | both | holds in part: unlikely timing | fixed |
| gemini-10 | Test fixtures cast and omit `drafts` | gemini | holds in part: hygiene, the stub supplies it | rejected |

## codex-1, codex-3, gemini-1: where a wait begins and ends

**Checked.** `readRunRecords` reads decisions, then integration, then state
(`packages/api/src/outcomes.ts`, the three reads in that order), so an
approval and a merge landing between the reads leave the request with no
grant beside a merged state. `waitsByStation` closed an open request at the
run's end and skipped it when the end was null; `stationFlow` then read the
missing wait as zero. An open request at a station the run had left ran to
the run's end. Nothing compared waiting with time. Run as unit tests: the
overlapping-waits, left-station, raced-merge and late-grant cases each failed
on the code as shipped.

**Changed.** Each wait is held to the visit its request was made in: from
the request to its grant, or to the end of that visit where the run left,
stopped, or was never granted. A request no visit holds, or one in a visit
with no end, spoils its station. Waiting above the time in station is not
clamped: the pair is left out and counted in a new `unmeasured`. A stale read
of the raced merge now reads the integrate wait as the time until the run
moved on, never zero. The late grant of gemini-1 (c) is the cancel or halt
that lands between an approval's record and its commit (`run.ts`, approval
recorded before it is committed): the run stood there until it stopped, so
that is where the wait ends.

## codex-4, gemini-2: a repeat visit with no end

**Checked.** Stations can be entered again: `transition` returns the target
for any backward move (`packages/core/src/station/machine.ts`, `isBackward`).
The loop skipped a visit with no end and kept the earlier ones. **Changed.**
A visit with no end marks its station unended for the run, all its visits
together; the run is already counted in `unended`. Unit test added, failed
before.

## codex-2, gemini-3, gemini-4: terminal records

**Checked.** The merged branch sorted the run's window-closed observations by
time and took the earliest. `readObservations` reads them sorted by time, and
the walk writes one close per change (`observe.ts`), so a later-recorded
earlier-stamped close needs the close to be written twice. The walk records
an `observation-closed` decision with every close, and decisions keep the
order recorded. The parked branch took the latest time over the first park
of every task at every station, so a park from an earlier visit, or another
station, could set the end. R2's `observedFigures` counts a run closed on a
close kept beside the runs on its merge commit; flow did not. No code path
enters `learn` (`machine.ts` and `line.ts` both throw).

**Changed.** A merged run's `observe` ends at the first `observation-closed`
decision in recorded order, else at its own window-closed observation, else
at a close beside the runs on its merge commit. A parked run's visit ends at
its parks in that visit, at its station and on or after its entry, the last
first park in recorded order, or a later call made there. Comparing a park
with a call, or with the visit's entry, is still by time, since those are in
different records with no shared order; that is stated in D-R116-07. Unit
tests added for each, failing before. The `learn` half of gemini-4 is
rejected.

## gemini-5: the passed run's grant

**Does not hold.** A passed run's `integrate` grant is spent in the commit
that ends it, and a backward move spends nothing (`machine.ts`, the backward
branch returns `spends: null`), so no earlier spent grant for that key exists
for `find` to pick. Nothing changed.

## gemini-6: a dropped sample counted nowhere

**Holds.** A spoiled station was skipped with no counter. **Changed.**
`flow.unmeasured` counts every run and station the records cannot measure.

## codex-5, gemini-8: what the tests did not reach

**Holds in part.** No test closed a merged run's window; the parked branch's
calls and a draft park were untested; `flowMatches` checked only sample and
median; the unit tests built expected distributions with the helper under
test. The R2-unchanged comparison runs current code twice, as both say, but
R2's own assertions hold its figures to fixed expectations and still pass
unchanged, which is the legacy check they ask for. **Changed.** Unit tests
for the window closed by its decision, by its observation, and beside the
runs; for a parked run's later call, a re-park, and a draft park; the median
and 90th percentile over ten runs, written out by rank; and the nightly
comparison. The conformance entry checks the 90th percentile and
`unmeasured`.

## codex-6, gemini-9: the nightly snapshot

**Holds.** Hashing stored objects finds a changed record, not a changed
derivation over the same records. D-R116-05 is reversed. **Changed.**
`settledFigures` keeps `flow`; `rateDrifts` skips a group listed in
`ADDED_FIGURE_GROUPS` only when the prior snapshot holds no key under it,
which only a snapshot taken before the group existed can be. A key missing
from a group the snapshot holds is drift, tested.

## codex-7, gemini-7: conformance controls

**Holds in part.** The merged control required a positive wait, which a fast
host can stamp as zero; the halt was stamped a minute after the station's
entry, which a slow request could pass. **Changed.** The controls check that
one request and one grant were recorded, and the halt is stamped a minute
after the clock. The assertion itself is unchanged in what it requires; its
oracle follows the visit rule.

## gemini-10: casts in test fixtures

**Rejected.** The fixtures cast as the file's existing fixtures do, and the
stub supplies the `drafts` they omit (`packages/vault/src/stub/vault.ts`).
Hygiene, not a defect of the code under test.

## Framing

Both families said the adversary in the prompt is less useful here than
consistency: whether a report reads one coherent history, whether each sample
is complete, and whether a clock anomaly is shown as missing. The fixes
follow that reading. Gemini's proposed question, which cross-field rules
(waiting at most the time, R2's closed matching flow's ended, complete
multi-visit sums) can break without a counter noticing, is what the added
tests and `unmeasured` answer.

## Verification of the fixes

Eleven of the new unit tests fail against the code before the fixes and pass
after. The preflight and the full local check after the fixes are recorded in
the pull request.
