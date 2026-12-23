# Amendment: publishing is the maintainer's own act

### D-A-PB-01: a session never tags a release or approves the npm step

Recorded on 2026-12-23, on the maintainer's word.

- **Problem.** `5.0.0` was published on 2026-12-22 by a session that pushed
  the tag `v5.0.0` and then approved the `npm` environment itself. It took
  the maintainer's answer to a question about the weekly cap on paid runs,
  which mentioned finishing `5.0.0` that day, as approval of the release.
  The maintainer had expected release candidates to go on until the product
  had been used.
- **Why nothing stopped it.** A-R46-04 made the environment's required
  reviewer and the ruleset over `v*` tags the two controls on who can
  publish. Both name the maintainer's GitHub account, and a session here acts
  with that account's token. The text that says the maintainer pushes the tag
  is in `CONTRIBUTING.md` and in R46b's entry, and no working rule repeated
  it.
- **Decided.** Working rule 8 in `CLAUDE.md`, which every session loads: a
  session does none of the acts that change what npm serves. It asks about a
  publish in a question of its own and prints the steps.
- **What this does not do.** It is an instruction and not a control. A session
  that ignores it can still publish. The control would be a token for sessions
  that cannot push a `v*` tag or approve a deployment, which is a setting on
  the maintainer's account and not a file here.
- **Rejected.** *Putting the rule in R46b's entry only.* That unit is about to
  close, and the next release is made by a session that never reads it.
- **Reverse.** Remove working rule 8, this file and its index row.
