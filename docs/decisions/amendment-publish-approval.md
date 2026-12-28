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
- **Reverse.** Remove working rule 8.

### D-A-PB-02: nothing goes to `latest` until the maintainer has used it

Recorded on 2026-12-23, on the maintainer's word.

- **Problem.** `5.0.0` was rehearsed as two release candidates, and what the
  rehearsal proves is that the package installs from the registry and its
  commands run. Nobody had used the published product on a repository of their
  own before it became `latest`, and no step said anybody should.
- **Decided.** "Publishing" in `docs/plan/WORKFLOW.md`: the maintainer's use
  on a real repository is a step of its own, between the version pull request
  and the question of publishing. It holds for every version after `5.0.0`,
  so `5.0.1` (D-A-BL-37) waits for it.
- **`5.0.0` stays as it is.** It is not withdrawn, and `latest` is not moved
  back to v1's last version, which is deprecated. The README says Olympus 5 is
  an early release.
- **Cost.** R128's fix reaches npm later than D-A-BL-37 meant. Until then an
  operator on `5.0.0` who wants it lists those paths in their policy.
- **Rejected.**
  - *Going back to release candidates only.* A plain install would then give
    v1, which is no longer maintained. A candidate can still be published when
    one is useful.
  - *Letting a session's run count.* It is the maintainer's experience of the
    product that was missing, and CI already runs the line.
- **Reverse.** Remove the "Publishing" section, the last sentence of working
  rule 8 and the clause in "The order to daily use".

### D-A-PB-03: the rule covers every way to publish, not only the ones it names

Recorded on 2026-12-26, on the maintainer's word
([#526](https://github.com/mikev10/olympus/issues/526)).

- **Problem.** Working rule 8 opens by saying publishing is the maintainer's
  own act, then lists what a session never does. The list left out commands
  that reach the same end here: `pnpm publish`, `changeset publish`, and
  `gh release create` with a new `v*` tag, which creates the tag without a
  `git push` and so starts `.github/workflows/release.yml`. Both external
  reviews of R73 raised it (codex-6 and gemini-6).
- **Decided.** One clause after the named commands: "or publishes by any
  other command or workflow".
- **What this does not do.** It is still an instruction and not a control, as
  D-A-PB-01 says of the whole rule.
- **Rejected.** *Naming the three commands as well.* A longer list has the
  same fault: the next command nobody thought of is missing from it.
- **Reverse.** Remove the clause.

### D-A-PB-04: the rule covers a change to what is published, and to who may publish

Drafted on 2026-12-27 at the maintainer's request
([#534](https://github.com/mikev10/olympus/issues/534)). Merging the
amendment is the confirmation.

- **Problem.** Since D-A-PB-03 the rule bars publishing by any command or
  workflow. Some acts change what a user installs, or who may publish, and
  publish nothing: `pnpm dist-tag`, `npm access`, `npm owner`, and creating or
  editing a GitHub release. Both external reviews of R121 raised it (codex-6
  and gemini-4).
- **Decided.** The rule's first sentence and its closing clause now cover
  every change to what is published or to who may publish it, by any command,
  tool, setting or workflow. `npm access`, `npm owner` and a GitHub release
  are named. `docs/plan/WORKFLOW.md`, "Publishing", says the same and also
  names the settings that decide who may publish.
- **Not covered, on purpose.** Codex asked for changes to the packaging too.
  Those are code: they reach `v2` through a review and the maintainer's merge,
  and reach nobody until the maintainer publishes.
- **What this does not do.** It is still an instruction and not a control, as
  D-A-PB-01 says of the whole rule.
- **Rejected.** *Only adding the commands to the list.* D-A-PB-03 rejected
  that for a reason that still holds: the next command nobody thought of is
  missing. The commands are examples, and the clause is the rule.
- **Reverse.** Restore the two sentences of working rule 8 and remove the last
  paragraph of "Publishing".
