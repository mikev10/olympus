# Decisions: shared-lists (amendment)

## Amendment: a unit for the three files every unit edits

### D-A-BL-30: two units in flight stop meeting on the status file, the decisions index and the registry's lists, as R121

Drafted on 2026-12-16 by a session, at the maintainer's request in that
session, after three units took most of two days to merge. The unit, its
milestone and its dependency were not confirmed beforehand: merging this
amendment is the confirmation, and nothing is built from it before then.
`v2` at 1471786 holds unit ids up to R117 and decision ids up to D-A-BL-28.
One open `amend/*` pull request takes ids: #455 takes R118 to R120 and
D-A-BL-29. #456 and #458 give R50 and R79 their specs and take neither. No
remote branch names a unit above R120. So this one is 30, and its unit is
R121.

- **Problem:** every unit's pull request edits three files that every other
  unit's also edits, and two units open at once conflict in them when
  either merges. Seen on 2026-12-14 to 2026-12-16 with R108, R112 and R113:
  - `docs/plan/STATUS.md`: R112 and R113 each changed their own row from
    open to done. The rows are next to each other, so git reported a
    conflict.
  - `docs/decisions/README.md`: each added a row to the index in id order,
    at the same place.
  - `packages/conformance/src/registry/i5.ts`: each added an import and a
    spread of its entries after R94's.
  No conflict in those three merges was in logic, a test, or a check. Each
  one still made the waiting branch unmergeable, so a session merged `v2`
  in, resolved it, checked the result and pushed, once per waiting unit per
  merge.
- **Why it happens more than the files' design expects:**
  `docs/decisions/README.md` says there is one file per unit "so two open
  branches do not append to the same tail", and `scripts/unit-status.ts`
  says a unit's pull request "changes that row alone". Both hold. Git
  still conflicts when two branches change lines that touch, and the
  nightly lanes take ids in order, so the units open together are the ones
  whose rows touch.
- **Chosen:** one unit, R121, whose done-when is the property and not a
  mechanism: two branches cut from the same commit, each adding a unit with
  the next id, its decisions file and a registry entry, merge in either
  order with no conflict, and an assertion fails when that stops being
  true. The unit picks the mechanism after verifying each candidate against
  the code, and records what it rejected.
- **Candidates the unit starts from, none verified here:**
  (a) the done mark and the index row live in a file per unit, and the two
  tables are produced from them by a command and checked in CI, not
  committed;
  (b) the tables stay committed, laid out so that two units' lines never
  touch;
  (c) `merge=union` in `.gitattributes` for the index. It cannot serve the
  status file, where both sides change a line and union would keep both
  versions; and whether GitHub's own merge honours it is not known;
  (d) for the registry, a list per unit file that the invariant's file
  gathers without naming each unit.
- **The limit on (d):** the registry is the gate. It is typed so that a
  missing invariant fails to compile, and it is evaluated by a process
  that loads no application code. A way of gathering entries that weakens
  either, or lets an entry be left out without a failure, is not allowed,
  and if no mechanism keeps both the unit says so and stops at the two
  documents.
- **Why M2, and after the publish:** it changes nothing a run does and no
  reader of the published package sees it. It makes the units after it
  cheaper to merge.
- **Depends on:** R78, which shards the registry's entries across runners
  and maps each entry to a shard. Whatever gathers the entries has to keep
  that mapping.
- **Rejected:** (1) doing it as tooling. The registry's lists and
  `scripts/unit-status.ts`'s check are gate paths, and a change to how the
  gate lists its entries is reviewed as a unit. (2) Leaving it to the
  sessions. D-TOOLING-39 makes the resolution cheaper, 13 minutes of CI in
  place of a 55-minute local run, and does not remove it: each conflict is
  still a merge, a push and a wait. (3) Giving the lanes ids that are not
  next to each other: the index and the status file are in id order by
  design, and the plan reads better with ids in the order units were
  added.
- **Not verified:** how often two open units conflict in these files over
  the whole history. Three units over three days were read, and every pair
  among them did.
- **This amendment's own pull request** edits the same plan files as #455,
  which adds R118 to R120 at the same place in the table. Whichever merges
  second is brought up to date by hand. That is the problem this unit is
  for.
- **Reverse:** delete R121's row and section from
  `docs/plan/DECOMPOSITION.md`, the sentence naming it in the order to
  daily use, its row in `docs/plan/STATUS.md` by running
  `node scripts/unit-status.ts write`, this file, and its row in
  `docs/decisions/README.md`.
