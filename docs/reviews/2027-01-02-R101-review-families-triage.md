# Triage of R101's external reviews, 2027-01-02

The two replies are `2027-01-02-R101-review-families-review-codex.md` and
`2027-01-02-R101-review-families-review-gemini.md`. Both manifests' outcome
is `counted`, and each reply's SHA-256 equals its manifest's `replySha256`.
The bundle is `2027-01-02-R101-review-families-review-bundle.txt`, SHA-256
`2a232886be8754cb61cb77040ad3302c91ff4d52acdc8bd712a9059cee2ae30c`, the
value named in the prompt file's first paragraph, committed in c84ac0c1.

## Counts

- **Codex (gpt-6-sol):** 2 findings. codex-1 holds in part. codex-2 has two
  halves: the first holds, the second holds as a description and is rejected.
  None did not hold.
- **Gemini (gemini-4-neon):** 5 findings and one caveat. gemini-1, gemini-3
  and gemini-4 hold. gemini-2 has two halves: the first holds as a description
  and is rejected, the second holds. gemini-5 and the caveat do not hold.
- **Raised by both:** one mechanism, twice: the L3 half of `CHANGES_NO_GRADE`
  (codex-2, gemini-1), and assertions matching detail text (codex-2,
  gemini-2).
- **Reruns:** none. Gemini's run sent three flex requests that ended with HTTP
  503 before the standard request answered; that is one run, not a rerun.

| Finding | Restatement | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | The family a driver reports after the call is trusted; a tier is passed, not the checked model | Codex | holds in part | rejected, no change |
| codex-2a, gemini-1 | The L3 half of `I6.the-list-changes-no-grade` calls `seatReviewer` directly, not the line at L3 | both | holds | known limit, owned by M3 |
| codex-2b, gemini-2a | Assertions match substrings of a refusal's `detail` text | both | holds as a description | rejected |
| gemini-2b | The panel seat-2 sub-case at admission is refused by `panelRefusal` first | Gemini | holds | fixed (comment) |
| gemini-3 | `leftBehind` checked in one admission sub-case only; a check moved after the base is taken would still pass | Gemini | holds | fixed |
| gemini-4 | `HELD_WHERE_IT_RUNS` checks neither the refusal's task and seat nor that no result was committed | Gemini | holds | fixed, 4a299fbc |
| gemini-5 | A review task with a panel-like id could escape the admission check when no panel is set | Gemini | does not hold | rejected |
| gemini caveat | A policy object built before R101 could carry `reviewFamilies` undefined, and `=== null` would read it as a list | Gemini | does not hold | rejected |

## codex-1: the reported family after the call

**Checked.** `packages/api/src/line.ts`, `review()`: the family the driver
resolves for the tier is checked before the call, and
`ran.result.model.family` after it, before anything is recorded.
`packages/api/src/nightly-review.ts`, `seatOnce`: the same two checks. The
prompt's trust boundary names the drivers as trusted runtime components.
`result.model` is set by the driver, not by the model's text: the relay binds
the model name the driver asked for, and the model has no field in the result
it can write.

**Found.** The structure is as described: the call takes a tier, and the check
after it reads what the driver reports. The consequence does not follow. A
driver whose routing changed and who reports the model it really called is
refused by the second check, which is what it is for. Only a driver that
reports a family it did not call gets past, and that is a trusted component
lying, the one party the prompt puts outside the boundary. Binding the checked
model into the call would change the `Driver` contract, which R101 does not
declare in scope. The same shape is already used by R31's panel check and by
`seatReviewer`'s check on the reported family.

**Outcome.** Rejected; no change. Gemini's item 7 reached the same reading
independently: the check after the call defends against honest routing drift.

## codex-2a and gemini-1: the L3 half of `CHANGES_NO_GRADE`

**Checked.** `packages/conformance/src/registry/review-families.ts`,
`CHANGES_NO_GRADE`: the runs on the line go through `listRun` below L3, and
the L3 half calls `seatReviewer` from core directly. Admission refuses every
run at L3 while no adapter set provides mutation testing (D-I1a-02), and
refuses stub components above L1, so no run on the stub rig reaches L3 on
the line. The decision table marks `station:same-family-reviewer`
`blocked-until-m3` for the same reason, with a check that fails when an L3
run is admitted.

**Found.** Both reviewers are right that the assertion would keep passing if
the line began exempting an allowed family from L3's same-family refusal. It
is not reachable from here: no run this unit can build reaches L3 on the line.

**Outcome.** Known limit, owned by M3, the milestone that lifts the L3
refusal. The tripwire is already in place: when an L3 run is first admitted,
the `station:same-family-reviewer` row fails and must become a scenario, and
the L3 half of this assertion moves onto the line in the same change. Recorded
in `docs/decisions/R101.md`.

## codex-2b and gemini-2a: matching detail text

**Checked.** `PolicyRefused` (`policy-refused`, `capability-missing`) and
`NightlyRefusal` carry a `detail` string and no structured seat, class or
family. R31's panel assertions match the same way.

**Found.** The description is accurate. The assertions need to know which
seat, which family and which class a refusal named, and today the only place
those are is the detail. Carrying them as fields is a change to
`PolicyRefusal` and `NightlyRefusal`, a contract change R101 does not declare.
Loosening the matches would weaken the assertions.

**Outcome.** Rejected for this unit. A contract amendment that adds structured
fields to both refusals would let the assertions read them.

## gemini-2b: the later panel seat at admission

**Checked.** `packages/api/src/run.ts`: at create, `panelRefusal` runs before
`reviewFamiliesRefusal`. `validateReviewFamilies` refuses a policy whose
`reviewPanel.families` names a family outside the list, so on a valid policy
a later seat outside the list is always a seat whose driver disagrees with the
panel's named family, and `panelRefusal` refuses it first.

**Found.** The sub-case cannot reach `reviewFamiliesRefusal` with any valid
configuration. The list's own check of a later seat is exercised by the direct
call in the api unit tests, and its call at create by the one-reviewer cases.

**Outcome.** Fixed: the comment on the sub-case now says this, in
3f4049f4. No check changed.

## gemini-3: nothing left behind, and before the base

**Checked.** `REFUSED_AT_ADMISSION`: `leftBehind` was called in the first
sub-case only. `snapshotBase` runs after the list's check in `admitting`, and
a refusal after it goes through `withoutBase`, which discards the base, so
`leftBehind` alone cannot tell the two orders apart.

**Found.** Both halves hold.

**Fix.** `leftBehind` and the provisioned count are now checked in every
sub-case, and a new sub-case plants a base under the run's name before
admission. A base already there makes `snapshotBase` refuse as
`invalid-request` `exists`, so only a check made before the base is taken can
return the list's refusal. Shown failing first: with the list's check moved
after `snapshotBase` (and its refusal through `withoutBase`), the entry fails
with "with a base already under the run's name, a reviewer outside the list
was refused as {"ok":false,"reason":"invalid-request",...,"code":"exists"...}".
On the real code it passes. Committed in e0ffe02b.

## gemini-4: the refusal's task, seat and result

**Checked.** `HELD_WHERE_IT_RUNS`: the first sub-case checked the family and
the list but not the task or seat; neither sub-case checked that no result was
committed to run state.

**Fix.** The first sub-case now requires task `HELLO_REVIEW` and seat
`review`; both require no entry in `state.results` for the refused task.
Shown failing first: with the line labelling the review seat `security`, the
entry fails. Committed in 4a299fbc.

## gemini-5: panel-like task ids

**Checked.** `packages/core` `parseGraph` rejects a supplied task id using the
reserved panel and security suffixes (`validate.ts:802`).

**Outcome.** Does not hold; rejected. The reviewer named this check itself as
what would resolve it, and the line still refuses such a seat at review.

## The caveat on policy objects built before R101

**Checked.** The run and resume paths re-resolve the policy through
`checkedPolicy`, and the nightly path loads through `loadPolicyFile`, so every
`Policy` the checks read was resolved by the engine, which sets
`reviewFamilies` to `null` or a frozen list, never `undefined`.

**Outcome.** Does not hold; rejected.

## Also noted

Gemini's item 5 observes that an endpoint's family is whatever the operator
declared. That is the documented behaviour (`docs/guide/configuration.md`),
and the list reads declared families only by design
(`I6.the-list-reads-declared-families-only`). No finding.
