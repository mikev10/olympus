# Triage of R31's external reviews, 2026-12-13

The two counted reviews of the multi-seat review panel (PR #447) are
`2026-12-13-R31-review-panel-review-codex.md` (gpt-6-astra, openai) and
`2026-12-13-R31-review-panel-review-gemini.md` (gemini-4-neon, google). Both
were run against bundle SHA-256
`6bfa53c8c6a565bd94115090f6b1f36aa5906a24e9d6163937e331f715dcce8f` (base
`b1d0ae53`, `reviewed/R106`; head `36cbbf2f`). Both counted on the first run,
and neither was rerun. Each reply's SHA-256 matched its manifest's
`replySha256` before its header was added.

A fresh-context subagent checked every finding against the code. It was
given only the finding's text and the files it cites. The assertions each fix
adds were then run against the code before the fix, and each runtime fix's
assertion failed there (see "Run against the old code").

## Counts

| | codex | gemini |
|---|---|---|
| Findings | 8 | 6 |
| Holds | 4 (3, 5, 6, 7) | 5 (1, 2, 3, 5, 6) |
| Holds in part | 2 (2, 4) | 0 |
| Describes the code, but the behaviour is the spec's | 1 (1) | 0 |
| A tradeoff, rejected | 1 (8) | 1 (4) |
| Does not hold | 0 | 0 |

Raised by both families: codex-6/gemini-1 (resume), codex-5/gemini-5
(standing), codex-3/gemini-3 (coverage), codex-8/gemini-4 (prose matching).

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-6, gemini-1 | Resume skips the panel checks and the later seats' capability check | both | holds | fixed |
| codex-5, gemini-5 | `panelsMissing` absent means none missing; the standing reader omits it | both | holds | fixed |
| gemini-2 | The Vault does not hold later seats to `<review>.panel-<n>` | gemini | holds | fixed |
| gemini-6 | `readReviewPanel` returns whatever the file holds, unchecked | gemini | holds | fixed |
| codex-2 | The altered records are refused by write-once whatever the content check holds | codex | holds in part (5 of 6 cases) | fixed |
| codex-3, gemini-3 | The assertions miss: several authors, the check before a seat runs, two driver objects of one identity, seat pricing, forged readability, a seat's capability, and resume | both | holds; L3 on the line in part | fixed; L3 recorded (R99) |
| codex-4 | The seat-isolation probe never shows the marker was planted | codex | holds in part | fixed |
| codex-7 | Any read error counts as "nothing left behind" | codex | holds | fixed |
| codex-1 | An unreadable seat completes the panel | codex | describes the code; the spec requires it | recorded for the maintainer |
| codex-8, gemini-4 | Assertions match refusal prose and workspace names | both | a tradeoff | prose kept, name match replaced |

## codex-6, gemini-1: resume and the panel

**Checked:**
- `resumeRun` called `capabilityRefusalFor(req.components, drafted)`, with the default of one seat, and never called `panelRefusal`.
- Policy validation does not require the families to differ.
- `review()` checks each seat's family and its independence from the authors, but not whether two seats are the same reviewer.

**Run:** a run was admitted with two distinct reviewers of one family, stopped for the approval before review, approved, and resumed with one driver in both seats. On the old code it passed review and stopped at `integrate`.

**Changed** (`api/src/run.ts`, `api/src/panel.ts`, `vault/src/types.ts`):
- The resume now passes the policy's seat count to the capability check.
- It runs `panelRefusal` against the host it was given and against every `ReviewSeat` recorded before the stop (codex's resolution).
- It records `resume-refused` with a new `policy-refused` arm.
- Only a run not yet past `review` is checked.

**New coverage:** the decisions table gains `resume:policy-refused`. `I5.panel-not-fully-seated-is-refused` covers both resume cases: one driver in two seats, and seat one's reviewer named for seat two after the stop.

D-R31-02, choice 1, records why the check is made at resume rather than at each seat.

## codex-5, gemini-5: the exit with the records unchecked

**Checked:**
- `transition` read `input.panelsMissing ?? []`.
- `standingOf` called it without the field, so it could report a run as open or awaiting approval where the line refused.

**Changed** (`core/src/station/machine.ts`, `api/src/run.ts`, `api/src/panel.ts`):
- Where the policy names a panel and the field is absent, the exit from review is refused with `panel-missing`.
- `standingOf` asks `panelsUncombined`, which reads and writes nothing, which review tasks have no record and cannot get one. That is the same question the line asks.

**Run:** on the old code, a transition from review under a panel policy, given no `panelsMissing`, returned `ok`.

**New coverage:** `I5.panel-required-and-not-named-is-refused` now covers that transition, and checks that `runStanding` reads a run stopped for a missing record as stopped with `panel-missing`.

## gemini-2: later seats' ids

**Checked:** `reviewPanelProblem` checked seat one's task and that the seat tasks were distinct, nothing more.

**Run:** a three-seat record with seats two and three swapped. On the old code it was refused only by the write-once check, for "already holds another panel record".

**Changed** (`vault/src/local/vault.ts`): seat n must be `<review>.panel-<n>`. Both Vaults use this check.

## gemini-6: reading a panel record

**Checked:** `readReviewPanel` cast the file's JSON. Sibling readers validate what they read.

**Changed:** the local Vault now checks the record's run and task against the file it was read from, and holds it to its seats' records as at write. The check before writing and the one after reading share one method.

**New coverage:** `I2.panel-record-adds-and-drops-nothing` rewrites the record on disk with its entries removed, and expects the read to be refused.

## codex-2: write-once masking the content check

**Checked:** five of the six altered records reuse the task whose record the line had already written. The sixth names another task.

**Changed:**
- Each altered record must now be refused with the content check's own message, `refusing a review panel record:`, not the write-once one.
- The assertion now runs a panel of three, with the third seat unreadable.
- It adds two cases: seats out of order, and an unreadable seat called readable.

The swapped-seats case is the one that failed on the old code, as described under gemini-2.

## codex-3, gemini-3: what the assertions did not cover

Each item below was checked against `packages/conformance/src/registry/panel.ts` as it stood:
- **Several authors:** a task built at fast in one family, failed, and escalated to standard in another. A seat of each author's family is graded `different-model` against both, and seat one, of a third family, is graded `different-family`. The scenario is reused from `I6.every-model-that-built-is-an-author`.
- **The check before a seat runs:** a seat whose driver resolves another family by the time review seats it is refused with `panel-seat-family` without being called.
- **Two driver objects of one provenance and model:** refused as one reviewer.
- **Seat pricing:** each seat in the worst case is priced on its own driver's model, by family.
- **Forged readability:** an unreadable seat called readable is refused by the Vault.
- **A later seat's capability:** a seat whose driver lacks what the review contract requires is refused at admission.
- **Resume under a panel policy:** covered as described under codex-6.
- **A drafted graph:** an api unit test checks `graphBinding` binds the policy's seat count (`api/test/panel.test.ts`).

**Not fixed: the line at L3.** The rig's readiness scan holds every run at L2, so the line's L3 refusal for a seat of an author's family stays asserted through `seatReviewer` at L3. What L3 does for such a seat waits on R99. This is recorded in D-R31-02, choice 5, and owned by R99.

These additions pass on the old code, as coverage of behaviour that already held should.

## codex-4: the planted marker

**Checked:**
- The plant ran inside seat one's read-only tree and swallowed its error.
- The second half of the finding does not hold: a wrong workspace match makes the two trees equal and fails the assertion. It cannot pass one shared tree.

**Changed:**
- The marker is now written into seat one's provisioned tree from the host, and checked to be there before seat two looks.
- Each seat's tree is now taken from the spec provisioned for its call, not matched by name.

## codex-7: errors read as absence

**Checked:** `leftBehind` treated every `readRunState` rejection and every `readdir` error as absence.

**Changed:** only the store's `no-run-state` and `ENOENT` count as absence, and any other error propagates.

## codex-1: an unreadable seat completes the panel

**Describes the code:** `combinePanel` copies `readable: false`, and the exit does not refuse it.

**Not changed, because this is the specified behaviour:**
- The spec's deliverable says "a seat whose result was unreadable is named as that, never as a seat that found nothing (I5)".
- Its out-of-scope list excludes a finding "refusing an exit".
- `I5.panel-unreadable-seat-is-not-a-clean-seat` asserts exactly that.

Making an unreadable seat refuse the exit is a spec change. That is the maintainer's decision, recorded in D-R31-02, choice 4.

## codex-8, gemini-4: prose and names in the assertions

**Prose: rejected.** Refusal prose is the only place the seat number is carried. A structured field would change the admission outcome type, which the unit does not declare. The assertions match the seat number and the family, not whole sentences.

**Workspace names: replaced,** under codex-4.

## Run against the old code

The fixed runtime files were swapped for `HEAD`'s, and `I2`, `I5` and `I6` were run with the panel filter:
- `I2.panel-record-adds-and-drops-nothing` failed: swapped seats were refused only by write-once.
- `I5.panel-not-fully-seated-is-refused` failed: the resume with one driver in two seats ran review and stopped at `integrate`.
- `I5.panel-required-and-not-named-is-refused` failed: an unchecked transition returned `ok`.

The other seven passed. With the fixes restored, all ten passed, and so did `I2.enforcement-decisions-recorded-by-the-enforcer`.

## Bundle

The bundle is committed beside this file. Its SHA-256 matches the one in the prompt's first paragraph.
