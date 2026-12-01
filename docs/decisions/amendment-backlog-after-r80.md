# Decisions: backlog-after-r80 (amendment)

## Amendment: the backlog after R80

### D-A-BL-04: #321 becomes R83, before the publish

Confirmed by the maintainer on 2026-11-29, in R80's session: at the merge
gate the triage report recommended a unit for #321 in the next backlog
amendment, before the publish, and the maintainer took the recommendation
with `/merge-unit R80`. D-A-BL-03 is the id of an amendment open at the same
time (pull request #313, which adds R82), so this one is 04 and its unit R83.

- **Problem:** R80 merged with one known limit that no open unit owned
  (D-R80-12). One scanned source file satisfies the static-analysis check
  for the whole tree, and a path allowlist that spares the root still
  reports the seeded secret. Issue #321 was filed for it at triage.
- **Verified before deciding:** both constructions were run against the
  pinned images with the runtime's arguments at R80's triage
  (`docs/reviews/2026-11-29-R80-scan-could-find-nothing-triage.md`). `git grep`
  finds no unit section or table row in `docs/plan/DECOMPOSITION.md` that
  owns security scanning after R80: R47 and R80 are merged, and R48 is an
  intake source.
- **Chosen:** R83, M2, depending on R80, in the second group before the
  publish, which makes nineteen. The two open design choices, per-file or
  per-language-family coverage and where the second secret is seeded, are
  decided at the unit's start, as R80's was.
- **Why before the publish:** the reason D-A-BL-01 gave for R80 holds one
  step further in. A scan that read part of the tree reports more than it
  checked.
- **Rejected:** (a) fixing it in R80 as a review fix: it refuses rule sets
  R80's confirmed decision admits. (b) After the publish, on the ground that
  no agent can reach it: true, and the people who write these rule sets
  first are the people the publish reaches. (c) Labelling #321 `bug`: no
  change can exploit it, and it is an extension of what R80 was asked to
  refuse; it stays `enhancement` with the `First publish` milestone.
- **Limit:** per-file coverage may refuse rule sets admitted today. The unit
  measures that against the shipped examples and the corpora before it
  chooses.
- **Reverse:** delete the backlog section, R83's section and table row, and
  the addition in "The order to daily use", then run
  `node scripts/unit-status.ts write`.
