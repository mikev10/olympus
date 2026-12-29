# Decisions: nightly-placement-2026-12-28 (amendment)

## Amendment: the backlog after R118's reviews

### D-A-BL-43: #540 is tooling, needs no unit, and comes after the publish

Drafted by the nightly agent on 2026-12-28 and not confirmed by the
maintainer before it was written: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at fcf2f27b
holds unit ids up to R137 and decision ids up to D-A-BL-42. One `amend/*`
pull request is open, read in its diff: #539 (`amend/r91-checks-at-spec`)
takes A-R91-01 and no id of these kinds. Neither do the five other open
pull requests that change a file (#525, #527, #530, #535, #541); #463
changes none. So this one is 43. It takes no unit id.

- **Problem:** one open issue is named nowhere under `docs/plan/`. #540
  was filed on 2026-12-28 by R118's review triage (#525, not merged):
  both families read `scripts/paid-run.ts`, which D-TOOLING-47 (#537,
  merged 2026-12-27 as 6a1a666c) had put in the range they were given, and
  raised five cases in which two sessions on one pull request share its
  hold. The triage on `unit/r118` records them as codex-3, codex-4,
  gemini-2 and gemini-4. An issue with no owner is not triaged
  (`docs/plan/WORKFLOW.md`, "Issues: what stays open", rule 1). #383, the
  pinned merge queue, is not placed by rule.
- **Verified before deciding, on `v2` at fcf2f27b:** (1) A hold is a pull
  request's number, a unit, a time and a purpose (`scripts/paid-run.ts:46`),
  and nothing in it tells one session from another. (2) `reserve` reads
  the hold and, for `--kind rerun` where the hold names the same pull
  request, does not take it (`:159-161`). It does not read what the hold
  is for. (3) It then sums the week (`:163`), compares the sum with the
  cap (`:165`) and appends the line (`:169`). For a rerun that continues
  nothing is held between the sum and the append, and the hold is not read
  again after `:159`. (4) `release` reads the hold (`:135`), compares the
  number (`:137`) and deletes the file (`:138`), as three steps. (5) The
  header says nobody else can write a line between the sum and the write
  (`:13-15`). That holds for `label`, which always takes the hold (`:161`).
  (6) The one test of a rerun runs one, after a label, in sequence
  (`scripts/test/paid-run.test.ts:85-92`). (7) The two skills spell the
  commands with a pull request's number and no token:
  `.claude/skills/merge-unit/SKILL.md:138`, `:208` and `:295`, and
  `.claude/skills/open-prs/SKILL.md:147` and `:162`. (8) `.claude/` is a
  protected path (`.github/protected-paths.txt:45`). Neither
  `scripts/paid-run.ts` nor its test matches a pattern in that file, and
  neither is in a workspace package. (9) The published manifest's `files`
  is `dist` and nothing else (`scripts/release-pack.ts:118`, `:203`), and
  `scripts/` is in no package, so nothing of the hold is published.
  (10) D-TOOLING-47 records, under its limits, that a session which ends
  without releasing leaves the hold for the maintainer
  (`docs/decisions/tooling.md:559`). The issue leaves that out, and so
  does this.
- **Run before deciding, in the container this was drafted in** (Linux,
  two CPUs, Node 22.24.0), with `scripts/paid-run.ts` from `v2` run in
  scratch repositories made as the script's own test makes them. The
  scratch script is in no commit. (a) `hold --pr 6 --unit R6`, then
  `reserve --pr 6 --unit R6 --kind rerun`: exit 0, one ledger line, and
  the hold file still says `"for":"a merge"`. (b) `reserve --pr 6 --unit
  R6 --kind label`, then `release --pr 6` from a second process: exit 0,
  and `hold --pr 7 --unit R7` then exits 0. (c) A ledger seeded with 18
  counted lines, `reserve --kind label` for #6 as the 19th, then six
  `reserve --kind rerun` for #6 that wait for one instant, as the test at
  `scripts/test/paid-run.test.ts:45-59` does for labels. Over 20 rounds
  the ledger ended with 21 counted lines once and 22 once, and 20 in the
  other 18. The cap is 20 runs. The issue reports 19 rounds of 20; two
  CPUs let fewer of the six reach the sum before the first append.
- **Not verified:** the issue's third and fifth cases by running them. A
  rerun reserved after its hold was released and taken by another pull
  request, and a release that deletes a newer hold, each need a process
  stopped between two lines of the script. Both are read from (3) and (4).
- **Chosen:** #540 gets no unit and is recorded in the backlog section as
  placed outside the tables. It is the session's own tooling, as #424 was
  (D-A-BL-25), and the fix the issue proposes is a change to what
  D-TOOLING-47 chose and to the commands two skills spell, so it goes
  through a tooling change with its own `D-TOOLING` decision. A sentence
  in "The order to daily use" places it after the publish, as D-A-BL-33
  placed #424: the nightly triage added `bug` to it, rule 2 of "Issues:
  what stays open" allows no open bug at a publish that the order does
  not place after it, and by (9) nothing of it is in the published
  package.
- **Why the nightly agent does not take it as a small fix.** The token
  has to be given to `release` and to a rerun. By (7) both are typed from
  a skill's text without one, so a script that asks for a token refuses
  the skills as written, and they change in the same pull request. By (8)
  that is a protected path, which the nightly agent may not change. How a
  session keeps its token from `reserve` to `release`, and what a hold
  whose token is lost waits for, are also choices D-TOOLING-47 did not
  make.
- **Rejected:** (a) A unit. Session tooling has no unit, and the
  decomposition's units are the runtime's; the issue names its owner as a
  tooling pull request. (b) #540 as `agent-ready`: see above. (c) Placing
  it with R122 to R125, which measure the decisions made while a unit is
  merged. They read records and change no step of a merge. (d) Placing it
  with R86, which bounds the paid benchmark's spend from the base branch.
  D-A-BL-25 rejected the same for #424: R86 is a workflow GitHub enforces,
  and this is a file on the maintainer's own machine. (e) Splitting the
  issue here. The half that needs no skill to change is a lock of its own
  around the sum and the append for every kind, a rerun refused under a
  hold taken for a merge, the hold read again under that lock, and
  `release` reading and deleting under it. It is one script and its test
  and closes four of the five cases. Whether the fix lands as one change
  or two is the maintainer's, so the triage comment on #540 offers it and
  nothing is filed. (f) Leaving #540 unplaced for a decision. Who owns it
  is not in question. How the hold tells sessions apart is, and that
  belongs to the tooling change.
- **Reverse:** delete the backlog section and the paragraph in "The order
  to daily use" that begins "#540 (a paid run's hold", this file, and its
  row in `docs/decisions/README.md`. No table row changed, so
  `docs/plan/STATUS.md` is the same bytes either way.
- **The ids:** D-A-BL-43 and no unit id. Tonight's second amendment
  (`amend/r88-spec`) takes A-R88-01 and no id of these kinds. This one
  adds a section at the end of `docs/plan/DECOMPOSITION.md` and a
  paragraph in "The order to daily use"; #539 changes R91's section. An
  amendment that merges after this one and added a section at the end, or
  took the same decision id, needs `v2` merged in and
  `node scripts/unit-status.ts write` run again.
