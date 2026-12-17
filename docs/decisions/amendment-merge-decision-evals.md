# Decisions: merge-decision-evals (amendment)

## Amendment: units that measure the decisions made while a unit is built and merged

### D-A-BL-31: the decisions a session makes while building and merging a unit are measured, as R122 to R124, and the merge gate opens for one class on the result, as R125

Drafted on 2026-12-17 by a session, at the maintainer's request in that
session. The maintainer asked what would show that a session makes the
right decisions, whether any of it is done today, and said the aim is for a
session to do the merge as well. The units, their milestone and their
dependencies were not confirmed beforehand: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at 0b51d5d
holds unit ids up to R121 and decision ids up to D-A-BL-30. One open
`amend/*` pull request, #464, gives R48 its spec and takes neither. No
remote branch names a unit above R121. So this one is 31, and its units are
R122 to R125.

- **Problem:** every automated step in building this repository stops
  short of the merge, and the maintainer makes the last decision by
  reading the triage report. Nothing records how often a session would
  have made the same decision, what it would have let through, or how
  often the decisions it already makes alone are right.
- **What was read to find out whether the plan already covers it**, on
  `v2` at 0b51d5d:
  - `docs/plan/DECOMPOSITION.md` searched for the merge gate, a recorded
    merge decision, seeded changes, escaped defects, reverts and
    calibration. R2, R7, R8a, R8b and R28 measure runs the product makes,
    not the sessions that build it. R99 measures what a second review
    family adds and names no other decision.
  - The same file names "the amendment that automates the merge gate" once,
    as where #94 would be fixed. No such amendment has been written, and
    #94 is closed.
  - `.github/workflows/`: `ci.yml` tests the product and its drivers,
    `benchmark-model.yml` runs the benchmark's model tier, and neither
    scores a decision a session made.
  - `docs/reviews/` holds 111 triage records. Each lists the findings
    accepted and rejected. No file counts how many rejections were right.
  - The open issues: #424 (the cap on paid runs can be passed) is the only
    one about the merge step, and it is tooling with no unit.
- **Chosen:** four units.
  - **R122** records a merge decision by a session that did not build the
    unit, before the maintainer decides, and compares the two, starting
    with a replay over merged units.
  - **R123** seeds known defects into changes and counts how many the
    decision holds, because the history is nearly all merges and agreement
    with it cannot show that a decision catches anything.
  - **R124** counts what the committed history can already give: what
    merged units let through, the rejected findings that hold, and how the
    maintainer answered the questions a stopped session asked.
  - **R125** opens the merge gate for the lowest-risk class of unit, by an
    amendment of its own to `CLAUDE.md` and `docs/plan/WORKFLOW.md`, on
    thresholds the maintainer sets against the first three units' figures.
- **Why the decision is made by another session and never the author's:**
  the reviews already follow that rule, and a unit is not judged by a
  record its author can write. R122 checks first where such a record can
  be kept, and stops if nowhere can hold it.
- **Why R125 is in the plan now and not left to a later amendment:** the
  maintainer named it as the aim, and R122 to R124 exist to answer it.
  Placing it states what the measurements are for and what they must show
  before anything changes. R125 changes nothing by being listed: it opens
  with an amendment that waits for confirmation, and it stops if the
  figures do not meet the thresholds.
- **Why M2, and after the publish:** none of the four changes what a run
  of the product does, and no reader of the published package sees them.
- **Depends on:** R122 and R124 on nothing, since both read committed
  records. R123 on R122. R125 on all three, and on #424's tooling change.
- **Questions the maintainer answers by merging, each with the
  recommendation this amendment takes:**
  1. *Units, or tooling?* The skills under `.claude/` are tooling and go
     by their own pull requests, as #424 does. **Taken: units**, as R99
     is, because each delivers figures and a method under `docs/`, and
     R125 changes `CLAUDE.md`, `docs/plan/WORKFLOW.md` and a workflow,
     which are plan documents and a gate path. The edit a skill needs is
     left to a tooling pull request in each unit's out-of-scope list.
  2. *Before or after the publish?* **Taken: after.** If the merge should
     open sooner, move R122 and R124 before it; both depend on nothing.
  3. *Four units, or fewer?* **Taken: four.** R124's three counts share a
     source and a method, so they are one unit. R122 and R123 are apart
     because R123 cannot start until a decision exists to score.
- **Rejected:** (1) opening the gate first and watching what happens. The
  first wrong merge would be on a protected branch of a public
  repository, and nothing would say how likely the next one is. (2)
  Measuring by agreement with past merges alone. A decision that always
  merges would score nearly full marks. (3) Putting the decision in CI. A
  workflow that starts the session which judges a change, with the
  credentials to merge it, puts the judge inside what a pull request can
  edit. `.github/protected-paths.txt` covers `.github/workflows/` and
  `CLAUDE.md`, and does not cover `.claude/`, where the merge skill
  lives, so the decision's prompt and inputs would have to be covered as
  tightly first. R125
  may still choose it, and must show that. (4) Letting the product merge
  its own repository through its `integrate` station. That is where this
  leads. Whether the line can be run on this repository today, and at
  which autonomy level, was not checked here, and nothing in these units
  blocks it.
- **Not verified:** that the head each merged pull request had at the gate
  can still be read for 15 to 20 units, which R122's replay needs; that
  GitHub can refuse a label to one identity and allow it to another when
  every session acts as the maintainer's account, which R125's limits
  need; how much a replay or a re-reading costs.
- **Reverse:** delete this file and its row in `docs/decisions/README.md`,
  remove the four rows, the four sections, the backlog section above them
  and the sentence in "The order to daily use" from
  `docs/plan/DECOMPOSITION.md`, and run `node scripts/unit-status.ts
  write`.
