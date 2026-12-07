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
