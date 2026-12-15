# Decisions: placement-2026-12-14 (amendment)

## Amendment: two units from a reading of two weeks' outside work

### D-A-BL-28: per-station flow becomes R116, a rules seat at review becomes R117, and a model's retirement stays with R72

Drafted on 2026-12-14 by a session, at the maintainer's request in that
session. The maintainer gave it two weekly summaries of outside work
(dated 2026-12-07 and 2026-12-14), asked what in them the plan should
take, and approved an amendment placing three units. Reading the code cut
the three to two: the third is already R72's. The units, their milestones
and their dependencies were not confirmed beforehand: merging this
amendment is the confirmation, and nothing is built from it before then.
`v2` at 9a6d66e holds unit ids up to R115 and decision ids up to
D-A-BL-27. One `amend/*` pull request is open (#449, A-R11-01) and takes
no unit id and no D-A-BL id; the three open unit branches (R108, R112,
R113) take none either. So this one is 28, and its units are R116 and
R117.

- **Problem:** two things the plan does not hold, and one it holds and did
  not know had moved. (1) R2 publishes cycle time from `intake` to
  `integrate` and approval wait per station, and its own entry says cycle
  time alone cannot show whether a faster line is waiting. Nothing says
  how long a run spends in each station, how much of that was waiting, or
  how many runs are in flight at each. (2) `review` seats a reviewer and a
  security reviewer. No seat is asked one question only: does this change
  break a rule the spec states. (3) The Codex driver's tiers name models
  the vendor has started to withdraw from its own product.
- **What outside prompted each, read at the source on 2026-12-14:**
  (1) Anthropic, "Can coding agents accelerate social science?"
  (2026-12-07): a six-month randomized trial in which 400 researchers were
  given a coding agent, started 14% more projects, and submitted or posted
  no more papers; data and writing were the limits. (2) Anthropic,
  "Finding logic bugs without general-purpose bug oracles" (2026-12-02):
  on 21 known logic bugs, a review by an agent found 11 with no hint,
  where fuzzing and symbolic execution found none. The model was Claude
  Mythos 5, and with a hint the counts were 13 and 1. (3) OpenAI's Codex
  changelog, as a session's fetch reported it: GPT-5.6 Sol and Terra left
  the Codex model picker on 2026-12-02, and existing conversations move to
  GPT-6.2 Sol and GPT-6.1 Terra from 2026-12-23.
- **Verified before deciding, on `v2` at 9a6d66e:** (1) run state holds
  every station a run entered and when, by the runtime's clock
  (`packages/core/src/run/types.ts:277-281`, `:332`; A-R12-02). (2) The
  outcomes derivation does not read it: `packages/api/src/outcomes.ts`
  holds no `enteredAt`, and its cycle time is one difference per merged
  run, merge time less start time (`:840`). (3) It publishes approval wait
  keyed per station and level, and a count of approvals still open
  (`:207`, `:876-877`). (4) A review seat's kind is `'review'` or
  `'security'` and no other (`packages/core/src/station/types.ts:102`).
  (5) The security seat is the review contract with its grants cut to the
  locked spec, the diff and the evidence bundle, and it reads the spec's
  security part (`packages/core/src/station/contracts.ts:149-161`;
  `types.ts:212`). (6) No finding gates the line today, and R31 left that
  to a decision (`docs/plan/R31-review-panel.md:48`, `:141-143`; D-P4-07).
  (7) The Codex driver's tiers and prices name `gpt-5.6-luna`,
  `gpt-5.6-terra` and `gpt-5.6-sol`
  (`packages/drivers/codex/src/driver.ts:90-92`, `:126`;
  `packages/drivers/codex/image/catalog.js:29`), and the README's tier
  table says the same. (8) R72 is open and owns exactly this: the driver's
  tier map still names the 5.6 models, and it changes by R7's benchmark.
- **Not verified:** nothing was run. That a station entry is recorded for
  every station on every path through the line, a refusal and a park
  included, was not read in `packages/api/src/line.ts`; R116 checks it
  first. Whether adding figures to the outcomes report is a contract
  change was not checked; R116 checks at start and stops if it is.
  OpenAI's changelog entry of 2026-12-02 was not read word for word: a
  second fetch did not find it in the part of the page it could read. Its
  deprecations page was read, lists no shutdown date for the three API
  ids, and says a retirement notice that covers only ChatGPT or Codex sets
  no API shutdown date. Whether the driver's sessions are subject to the
  product's notice or the API's was not checked; R72 checks it. Neither
  study was repeated, and neither is about a software team's delivery.
- **Chosen:** R116, M2, depending on R2 and R12, after the publish. R117,
  M3, depending on R9, R17 and R31, opening with a contract amendment,
  with no spec and not started without one. A paragraph in R72's section
  for the retirement, and no unit.
- **Why R116 is M2 and after the publish:** it is derivation over records
  the runtime already keeps, as R2 is, and it changes no gate. Nothing
  about a first publish waits on it.
- **Why R117 carries no done-when:** it waits on decisions that are the
  maintainer's. Where the rules come from (a part of the locked spec, as
  the security part is, or the spec as a whole); whether a finding must
  carry a reproduction the runtime runs, and in what sandbox; and whether
  the seat is worth its cost, which is a measurement R7's corpus could
  make before anything is built. A done-when written now would be
  invented. `node scripts/unit-status.ts` will list R117 as ready, since
  its dependencies are done; its section is what says otherwise.
- **Why no unit for the retirement:** R72 already owns the question, and a
  second unit would split one tier map between two owners. The notice read
  sets no date for the API ids. If R72's first check finds the driver's
  sessions do fall under the product's notice, R72 says so to the
  maintainer before anything else, since 2026-12-23 is then a date the
  driver stops working as pinned.
- **Rejected:** (a) per-station flow inside R2: it is merged, reviewed and
  tagged. (b) Per-station flow as a telemetry attribute only (R12): R12
  exports what a run did, and a distribution over runs is R2's kind of
  figure, published with its sample size. (c) Work in progress counted by
  a model or read from a tracker: the runtime derives status and no model
  reports it, and a tracker is a provider's, never the core's. (d) A rules
  seat as a prompt change to the review seat: the seat's instructions are
  its pinned role's, and one seat asked two questions is what the study
  argues against. (e) A rules seat whose findings gate the line: no
  finding gates today, and that waits on its own decision (D-P4-07).
  (f) A rules seat of the author's family: a reviewer never shares the
  author's model family, because a model judging its own family shares its
  blind spots. (g) From the same two summaries, and not placed: tool calls
  orchestrated by code a model writes (R52 turns it off in every driver
  session); a model that sorts incoming events (R22 refuses it, since an
  event's payload is data and never an instruction); video at intake (R3
  puts it out of scope); several people steering one run (one principal,
  out of scope where the approver is recorded); a second family as an
  independent reviewer (already required of every seat).
- **Reverse:** delete the backlog section, the two unit sections, their
  two table rows, the paragraph added to R72's section, and the sentences
  added to "The order to daily use"; then run
  `node scripts/unit-status.ts write`.
- **The ids:** R116, R117 and D-A-BL-28. An amendment that merges after
  this one and took any of them needs `v2` merged in and
  `node scripts/unit-status.ts write` run again.
