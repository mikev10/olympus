# Decisions: nightly-placement-2026-12-30 (amendment)

## Amendment: the backlog after R74's reviews

### D-A-BL-44: #551 becomes R138, and #550 is tooling, needs no unit, and comes after the publish

Drafted by the nightly agent on 2026-12-30 and not confirmed by the
maintainer before it was written: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at edf144fd
holds unit ids up to R137 and decision ids up to D-A-BL-43. No `amend/*`
pull request was open. The eight open pull requests that change a file
(#527, #530, #535, #545, #547, #549, #552, #553) take no unit id and no
D-A-BL id, read in each one's diff, and none changes
`docs/plan/DECOMPOSITION.md`; #463 changes no file. So this one is 44, and
the unit is R138.

- **Problem:** two open issues are named nowhere under `docs/plan/`. Both
  were filed on 2026-12-29 by R74's review triage (#549, not merged). #551
  is what both families raised about R74's ninth check (codex-2,
  gemini-8). #550 is what they raised about `scripts/paid-run.ts`, which
  D-TOOLING-48 (#548, merged 2026-12-29 as edf144fd) had put in the range
  they were given; the triages of R135 (#552) and R131 (#553) added to it
  in two comments. An issue with no owner is not triaged
  (`docs/plan/WORKFLOW.md`, "Issues: what stays open", rule 1). #383, the
  pinned merge queue, is not placed by rule.

**#551.**

- **Verified before deciding,** on `v2` at edf144fd and on `unit/r74` at
  adf7f781, where R74's code is: (1) The ninth check writes the new base's
  facts over the carried part as drafting does and passes where the hash
  is unchanged (`packages/api/src/carried-spec.ts:209-212` on `unit/r74`).
  (2) Where no fact was derived, the file is returned as it was
  (`packages/api/src/drafting.ts:644`). (3) A base with no test framework
  the runtime supports derives no fact
  (`packages/api/src/stack-facts.ts:44-46`), and one whose runner
  enumerates no suite derives no directory (`:50-55`). (4) A fact that was
  not derived is not written over the part: `facts[fact] ?? own[fact]`
  (`packages/api/src/stack-facts.ts:72`). So the check also passes one
  field at a time, which the issue's title does not say. (5) The branch's
  own test expects both: no problem over a base with no facts
  (`packages/api/test/carried-spec.test.ts:166`, `:181` on `unit/r74`),
  and none over a base that derives a framework and no directory (`:168`).
  (6) R74's spec states the check so
  (`docs/plan/R74-approved-spec.md:150-152`), and its second decision
  chose to refuse a base whose derived facts differ (`:243-248`). (7) A
  suite check over a base with no supported runner is refused at admission
  (`packages/api/src/verification.ts:189-191`, from `:216`), after the
  ninth check (`packages/api/src/run.ts:1671` and `:1715` on `unit/r74`).
  (8) The test directory is the one field read later: the test drafter is
  told to write there and its files are taken from there
  (`packages/api/src/drafting.ts:169`, `:717`). (9) No record holds what a
  base derived. `DraftRecord` holds the files, the drafter's model and
  role, and the runtime's problems; `DraftLockRecord` holds the draft, its
  files, the approval and the base tree's digest
  (`packages/vault/src/types.ts:805-820`, `:867-875` on `unit/r74`). The
  admission record's `stack` is the adapter set's name, kept for rates per
  stack (R18). (10) The part's bytes cannot say which fields the runtime
  wrote: over a base with no framework the drafter is told to write all
  three itself (`packages/api/src/stack-facts.ts:83-85`). (11) The facts
  are in hand where the draft record is made: `readSpecDraft` derives them
  (`packages/api/src/drafting.ts:594`) and the record is built from what
  it read (`:541-552`). (12) `packages/vault/src/types.ts` is a protected
  path (`.github/protected-paths.txt:33`). (13) R74's registry entry for
  the check drives two runs over one repository and moves its suites
  between them
  (`packages/conformance/src/registry/carried-spec.ts:338-369` on
  `unit/r74`), so a base that loses its framework can be driven the same
  way.
- **Run before deciding:** `npx vitest run test/carried-spec.test.ts` in
  `packages/api` of a worktree of `unit/r74`: 5 tests passed, the
  expectations in (5) among them. `node scripts/driver-report-key.ts
  packages/api` printed `0b9aa3c1…` on a clean tree of `v2` and
  `dc22e23e…` with one comment line added to
  `packages/vault/src/types.ts`; the three drivers' keys did not move. The
  line was removed and is in no commit.
- **Not verified:** a run driven end to end over such a base. It needs
  Docker, and the container this was drafted in has none. R74 has not
  merged, so the lines cited on `unit/r74` can move before it does.
- **Chosen:** a new unit, R138, M3, depending on R74 and owning #551. It
  takes the first of the issue's two options: the runtime records the
  facts it derived when the spec was drafted, on the draft's record, and
  the ninth check refuses a field the earlier base derived and the new one
  does not. The unit opens with the contract amendment that states the
  field. A draft record written before the unit has no such field: it is
  carried as today where the new base derives all three facts, and refused
  where it derives fewer, since what the check would compare is missing
  (I5).
- **Why the first option.** It refuses only what moved. The second (refuse
  a carried spec over any base that derives no fact) needs no contract
  change, and it refuses every carry on a stack the runtime does not
  support, where nothing moved. Applied one field at a time, which (4)
  shows the fault needs, it also refuses every carry over a repository
  that has a framework and no test yet, which is the first run on a new
  repository. A third route was read and rejected: the earlier run's
  admission record holds its base commit (`Run.baseCommit`,
  `packages/core/src/run/types.ts:58`), so the facts could be derived
  again from that commit. That gives what today's adapter derives and not
  what was derived then, costs a second read of the repository at
  admission, and the tree admitted as a base can differ from its commit
  (`packages/vault/src/types.ts:128`).
- **Why a unit, and not R74 or `agent-ready`.** R74 is at its merge gate
  with its spec as written, and its triage records this as out of what it
  was to build. The change needs a contract change and a spec change, and
  its merge needs a paid run, by the key above. Each of those rules out a
  small fix.
- **Why M3.** R74 is an M3 unit, and nothing reaches the check before R74
  merges.

**#550.**

- **Verified before deciding, on `v2` at edf144fd,** in
  `scripts/paid-run.ts`: (1) `--approved` is reduced to a yes or no
  (`:182`) and `release` uses it to skip the token (`:205`); nothing
  writes the words. `reserve` writes them as the line's `note`
  (`:239-242`). (2) `release` returns "nothing was held" where no hold
  file exists (`:202`), before the lock (`:203`) and before the flags are
  looked at; under a hold a missing flag is refused (`:125-126`). (3) A
  rerun continues under a hold only when a token is given (`:232`), so
  one without takes a hold (`:234`); the header gives the token as
  required for a rerun (`:7`) and the usage line as optional (`:47`).
  (4) `EPERM` is taken with `EEXIST` as a lock that is held (`:142`), and
  the refusal after five seconds names the lock file without looking for
  it (`:143`). (5) A ledger that does not exist is read as empty (`:82`).
  (6) The ledger refuses a line of a kind it does not know (`:90`).
  (7) `merge-unit` has the session remove the label where the trees
  differ, and with no token release nothing
  (`.claude/skills/merge-unit/SKILL.md:110-113`); the stop for a hold on
  the same pull request comes later (`:161-162`), and so does `reserve`
  (`:214-218`). (8) `.claude/` is a protected path
  (`.github/protected-paths.txt:45`); the script and its test match no
  pattern there and are in no package. (9) The published manifest's
  `files` is `dist` and nothing else (`scripts/release-pack.ts:118`,
  `:203`). (10) No test reads the ledger after a release on a person's
  words (`scripts/test/paid-run.test.ts:151-162`), or runs a rerun with no
  token, or a release with neither flag, where nothing is held
  (`:111-128` runs both under a hold).
- **Run before deciding,** with the script from `v2` in a scratch
  repository made as its own test makes one (Linux, Node 22.24.0; the
  commands are in no commit): `release --pr 6` with nothing held, exit 0,
  "nothing was held"; `reserve --pr 6 --unit R6 --kind rerun` with nothing
  held, exit 0, a token, one `rerun` line and a hold; `release --pr 6`
  under that hold, exit 3; `release --pr 6 --approved "<words>"`, exit 0,
  and the ledger the same one line; `reserve --pr 7 --unit R7 --kind label
  --token not-a-token`, exit 0; `status` at two runs, then with the ledger
  removed, "0 paid runs in 7 days, $0.00 of $8.00; room for 20".
- **Not verified:** (4) by running it. The container runs as root, where
  permission bits refuse no write, and on Linux a directory that cannot be
  written answers `EACCES`, which the script already rethrows. (7) is read
  from the skill and was not run.
- **Chosen:** #550 gets no unit and is recorded in the backlog section as
  placed outside the tables. It is the session's own tooling, as #424 and
  #540 were (D-A-BL-25, D-A-BL-43), and goes through a tooling change with
  its own `D-TOOLING` decision. A paragraph in "The order to daily use"
  places it after the publish, as D-A-BL-43 placed #540: tonight's triage
  added `bug` to it, rule 2 of "Issues: what stays open" allows no open
  bug at a publish that the order does not place after it, and by (9)
  nothing of it is in the published package. The same paragraph says #540
  is closed, which the paragraph above it does not.
- **Why the nightly agent does not take it as a small fix.** By (7) and
  (8) one point is a file under `.claude/`, which the nightly agent may
  not change. Two more need a choice D-TOOLING-48 did not make: by (6) a
  release cannot be written to the ledger without a new kind that the
  week's sum passes over, and what tells a first use from a lost ledger
  is not settled by anything in the script.
- **Rejected:** (a) A unit for #550. Session tooling has none, and the
  issue names its owner as a tooling pull request. (b) #550 as
  `agent-ready`: see above. (c) Splitting #550 here. Three points are the
  script and its test alone and leave no choice open: the flags asked for
  before the hold is looked for, a rerun with no token and a label with
  one refused as the header and the skill already spell them, and the
  permission error reported as itself. D-TOOLING-48 rejected a split of
  #540 because the script's half refused the skills as written; this part
  does not. Whether the fix lands as one change or two is the
  maintainer's, so the triage comment on #550 offers it and nothing is
  filed. (d) #551 as an amendment to R74's spec before R74 merges. That
  holds a unit at its merge gate for a change that needs a contract
  amendment of its own. (e) #551 with R91 or R75, which each add a part to
  a spec. Neither reads what a base derives. (f) Leaving #551 unplaced for
  a decision. Who owns it is not in question, and the choice of route is
  stated in the section for the maintainer to change before the unit
  starts.
- **Reverse:** delete the backlog section, R138's section, its table row,
  and the two paragraphs in "The order to daily use" that begin "#550 (a
  hold released" and "R138 (a carried spec", delete this file and its row
  in `docs/decisions/README.md`, and run `node scripts/unit-status.ts
  write`. To take the issue's second option instead, replace "The route,
  proposed" and the first three deliverables in R138's section, and take
  "(opens with a contract amendment)" out of its row.
- **The ids:** D-A-BL-44 and the unit id R138. Tonight's second amendment,
  `amend/r100-spec`, takes A-R100-01 and no id of these kinds. Both
  change `docs/plan/DECOMPOSITION.md` and `docs/decisions/README.md`, at
  different places, and this one changes `docs/plan/STATUS.md`. Whichever
  merges later needs `v2` merged in and `node scripts/unit-status.ts
  write` run again.
- **Merged with `v2` on 2026-12-31.** `v2` at feeaa699 had gained R139
  and D-A-BL-45 (#557), which leave R138 and D-A-BL-44 to this amendment,
  and R49's merge (#545). The two touched the same lines of the unit
  table, `docs/plan/STATUS.md` and the decisions index, where each adds a
  row after R137's. Both rows are kept, R138 first, and
  `node scripts/unit-status.ts write` was run again. Nothing this
  amendment says changed: R74 has not merged, and neither #557 nor R49
  names a carried spec. R49's record names the hold once, to say its
  reviews' findings on it were #540's, which is closed.
