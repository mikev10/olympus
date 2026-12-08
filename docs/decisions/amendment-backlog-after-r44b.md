# Decisions: backlog-after-r44b (amendment)

## Amendment: the backlog after R44b

### D-A-BL-14: R44b is marked done, and what remains of #73 joins R70

Confirmed by the maintainer on 2026-12-07, in R44b's session: the merge
report named this amendment as owed and recommended it, and the maintainer
answered "open the amendment".

- **Problem, first part:** R44b merged as e03455d (#344) and carries the tag
  `reviewed/R44b`, and `docs/plan/STATUS.md` still listed it as open, so
  `node scripts/unit-status.ts check --tags` failed on `v2`. The unit's
  branch never marked its row, and the merge did not check it: the session
  followed a copy of the merge steps older than the check. The row is
  written here, after the merge, which the merge steps say never to do; it
  is the only way left to make the document true.
- **Problem, second part:** #73 stayed open under a merged unit. R44b found
  the cause at the `fast` tier (the critic answered in a fenced block the
  reader refused) and fixed it. The `deep` results of 2026-11-24 show
  findings on sound drafts and kept no answer text, so their cause is not
  known.
- **Decision:** R44b's row is done. #73 moves from R44b's row to R70's. R70
  already opens by reading and classifying the `deep` critic's findings on
  the controls, and it makes the `deep` run that will hold the kept text.
- **Rejected:** closing #73 on the `fast` evidence alone, which claims a
  fix for results nobody could read; and a new unit for one question R70's
  first deliverable already answers.
- **Reverse:** move #73 back to R44b's row and delete R70's bullet.

### D-A-BL-17: R44b's review question about check names becomes R91

Confirmed by the maintainer on 2026-12-07, in R44b's session: after the
merge the session recommended that #378 join the backlog as a small M3
unit, and the maintainer answered "do what you recommend".

- **Problem:** #378 had no unit. It records codex-1 of R44b's review: the
  names of the checks reported on the base commit reach the test drafter as
  repository text, un-narrowed at L2 and below. R44b recorded it as a known
  limit under A-R44-02 (D-R44b-03, D-R44b-11); the remedy a reviewer
  proposed changes what a drafter is given, which a review fix may not do.
- **Decision:** a new unit, R91, M3, after R44b. It opens with the decision
  itself, each option verified against the code, and owns the cut of the
  handed list at 500 (gemini-3b), which the same decision settles.
- **The number:** R88 and R89 are on `v2` (D-A-BL-16), and pull request
  #372 (D-A-BL-15), open on the same day, names R88 to R90. R91 is the
  first number no branch claims. D-A-BL-15 is that pull request's id, so
  this entry is D-A-BL-17. Pull request #372 merged first and renumbered
  its units R90, R92 and R97, leaving R91 to this one.
- **Rejected:** adding it to R70, which is about the benchmark and not the
  drafter's input; an M2 unit before the publish, since nothing passes
  today that should not and the behaviour is a confirmed decision; and
  leaving it as prose in R44b's record, which no unit would ever pick up.
- **Reverse:** delete R91's row and entry, and close #378 as an accepted
  limit with the reason.
