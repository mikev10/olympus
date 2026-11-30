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

### D-A-BL-06: R49 takes the attempt identity of an evidence bundle

Confirmed by the maintainer on 2026-11-30, in R41's session: the merge-gate
report recommended R49 for the one limit R41 left with no owner, and the
maintainer asked for it to be placed. D-A-BL-05 is the id of an amendment
open at the same time (pull request #325), so this one is 06.

- **Problem:** R41's external review found that a resume could adopt a
  stored bundle for a later attempt than the one that wrote it (codex-3).
  R41 closed the case it could without a contract change: a bundle written
  before one run state references for its task is never adopted
  (`I2.bundle-older-than-a-committed-one-is-not-adopted`). What is left is
  a bundle with nothing committed after it, adopted by a later attempt
  over the same diff, base tree, and base record. D-R41-04 records it as a
  known limit with no owning unit.
- **Verified before deciding:** `storedBundle` in
  `packages/api/src/line.ts` matches on task, `diffSha256`,
  `baseTreeSha256`, and the base record's hash, and `EvidenceBundle` in
  `packages/vault/src/types.ts` has no field for an attempt or an
  iteration. `git grep` finds no open unit section in
  `docs/plan/DECOMPOSITION.md` that owns evidence's contract.
- **Chosen:** one bullet in R49's section. R49 is the open unit that
  changes what the store's records carry so their history can be checked,
  and it already depends on R41. No new unit, no issue, and no row changes
  in any table, so `docs/plan/STATUS.md` is as it was.
- **Rejected:** a unit of its own. The exposure needs a stop, a resume
  that does not reach the stored bundle, and a later attempt producing the
  same diff, and the evidence adopted is still of the same bytes; that does
  not earn a place before the publish. Rejected: an issue with no unit,
  which the issue policy does not leave open.
- **Reverse:** remove the bullet from R49's section.
