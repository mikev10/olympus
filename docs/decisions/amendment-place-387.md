# Decisions: place-387 (amendment)

## Amendment: the family comparison gets a unit

### D-A-BL-20: measuring what a second model family adds to review becomes R99 (#387)

Confirmed by the maintainer on 2026-12-07, in the session that opened #387:
the recommendation was a small unit of its own beside R2, and the
maintainer asked for it as recommended. `v2` holds unit ids up to R98 and
decision ids up to D-A-BL-19, and no amendment is open, so this one is 20
and its unit is R99.

- **Problem:** the maintainer asked how sure the project is that a reviewer
  from another model family finds more than a reviewer from the author's
  family on a different model with fresh context. Nothing in the repository
  answers it, and #387 was opened for the comparison. An issue with no unit
  is not owned (`docs/plan/WORKFLOW.md`, "Issues: what stays open").
- **Verified before deciding:** (1) `seatReviewer` in
  `packages/core/src/station/machine.ts` refuses a reviewer of the author's
  family at L3 and, below it, fills the seat and records the weakest of
  `different-family`, `different-model` and `same-model`; it does not ask
  whether a second family was configured. (2) The spine's wording of the
  rule adds that where only one family is available the system reports
  reduced independence (`docs/plan/F1-spine.md`). (3) The 86 triage records
  on `v2` hold 486 findings from the two external reviewers; of the 305
  marked as holding, 166 were raised by Codex alone, 67 by Gemini alone and
  72 by both. The count is a parse of the triage tables, not checked by
  hand. It shows two reviewers find different things. It cannot show that
  the family is why: no same-family review of the same bundles exists.
  (4) The review runner sends to two families, `codex` and `gemini`, and
  has no third (`scripts/run-external-review.ts`).
- **Not verified:** how a same-family review would be paid for. The unit
  settles it at start and asks before any run that bills.
- **Chosen:** one new unit, R99, M2, depending on nothing, after the
  publish, owning #387. It measures and recommends. It changes no rule.
- **Rejected:** *inside R2,* outcome measurement: R2 measures what runs
  produce, from the runtime's records, and this measures reviewers, from
  review records the runtime does not write; joined, each would wait on the
  other. *A tooling change with no unit:* its result decides a question
  about an invariant, so it gets a spec and an external review like any
  unit. *Before the publish:* nothing a user runs is wrong without it.
- **Reverse:** remove R99's row, its section and its mention in "The order
  to daily use", run `node scripts/unit-status.ts write`, and return #387
  to `needs-triage`.
