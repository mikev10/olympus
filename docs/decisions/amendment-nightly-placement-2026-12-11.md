# Decisions: nightly-placement-2026-12-11 (amendment)

## Amendment: the backlog after R104 and R30

### D-A-BL-26: #431 becomes R109, #435 R110 and #436 R111, #432 joins R61, and #408's first point joins R92

Drafted by the nightly agent on 2026-12-11 and not confirmed by the
maintainer before it was written: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at f085608
holds unit ids up to R108 and decision ids up to D-A-BL-25, and no
`amend/*` pull request is open. The four open unit branches (R30, R89,
R104, R106) take no unit id and no D-A-BL id. So this one is 26, and its
units are R109, R110 and R111.

- **Problem:** four open issues are named nowhere under `docs/plan/`.
  #431 was filed by R104's review triage (gemini-4, with codex on the
  removal), and #435 and #436 by R30's (codex-2 and codex-3; gemini-2),
  each for the next backlog amendment. #432 asks that the composed line's
  paid suite print what it cost, and says it needs an owner. An issue with
  no owner is not triaged (`docs/plan/WORKFLOW.md`, "Issues: what stays
  open", rule 1). A fifth issue, #408, has an owner the documents no
  longer describe truly: D-A-BL-24 sent its first point through a pull
  request of its own, #419, and that pull request was closed unmerged on
  2026-12-09.
- **Verified before deciding, on `v2` at f085608, for #431:** (1) after
  the base is taken (`packages/api/src/run.ts:1505`), the expired-candidate
  branch calls `vault.markCandidateExpired` and then `discardRun`
  (`:1642-1643`), where the cost branch above it discards first (`:1633`).
  (2) `vault.markCandidateAdmitted` (`:1646`), `recordDecision` (`:1652`),
  `draftingRecords()` (`:1657`, which writes the intent at `:1597` and each
  rubric at `:1602`) and `vault.recordAdmission` (`:1658`) are in no `try`;
  `vault.commitRunState` (`:1659`) follows the record. (3) `discardRun` is
  `rm(runDir, { recursive: true, force: true })`
  (`packages/api/src/workspace.ts:332-334`); where it runs inside a `catch`
  (`run.ts:1509`, `:1571`) its rejection would replace the error being
  handled. (4) A base that is already there is refused and never replaced
  (`workspace.ts:286`; `run.ts:1508`). (5) Reproduced with a scratch test,
  not committed, on the suite's own harness: with the stub Vault's
  `recordAdmission` throwing, `admitRun` rejects with that error and the
  run's base directory is still in the store; the control is admitted.
  (6) On `unit/r104` at the head of #429 the late writes are unchanged
  (`run.ts:1693-1709` there), and R104's out-of-scope list excludes a
  throw that is not a read of the base and "removing directories an
  earlier crash left behind".
- **For #435:** (7) `observePlan` reads the run's observations once
  (`packages/api/src/observe.ts:184`), reads the provider (`:193`), judges
  (`:197`) and writes each `plan-signal` alone (`:206-214`), skipping one
  already written (`:207`); `walkHistory` closes the window after it
  returns (`:364`, `:371-375`), having read the store at its start
  (`:260-261`). (8) A delivery records its signal inside the intake's
  serial queue (`packages/api/src/intake.ts:94`, `:129`); a job runs
  outside it (`:181-182`, `:194`), and the walk is a job
  (`packages/api/src/nightly.ts:170`). (9) `outcomes` counts each signal
  recorded at or before the close (`packages/api/src/outcomes.ts:603`).
  (10) A `plan-signal` holds no cutoff
  (`packages/vault/src/types.ts:1211-1222`). (11) Reproduced with a scratch
  test, not committed, adapted from
  `I5.observe-partial-plan-reading-is-finished-before-close`
  (`packages/conformance/src/registry/observe-plan.ts:262`): the provider
  reports the plan's three checks passed, the store fails on the second
  `plan-signal`, the provider then reports all three failed, and after the
  second walk the run holds `works:test` as `working` and both `regressed`
  entries as `regressed`, with its window closed. The existing assertion
  does not see this because its provider answers the same on both walks.
  (12) On `unit/r30` a plan's deploy entries are read from the signals the
  store holds (`observe.ts:211-213` there).
- **For #436, on `unit/r30` at 30bf885, since none of it is on `v2`:**
  (13) the `deploy-status` schema is five fields
  (`packages/core/src/trigger/schemas.ts:205-211`), and its comment says
  the creator is no field (`:204`). (14) The extractor holds the
  environment to the subscription's list (`packages/triggers/src/github.ts:191-195`)
  and builds the five fields (`:202`); it reads neither `creator` nor
  `performed_via_github_app`. (15) A subscription lists environments
  (`packages/core/src/policy/types.ts:171-174`), and a `deploy-status`
  subscription with none is refused (`packages/core/src/policy/validation.ts:702-703`).
  `types.ts` matches a pattern in `.github/protected-paths.txt`. (16) Each
  of the six `deployment_status` deliveries in
  `docs/proof/r30/deliveries.json` carries `creator.login` and
  `performed_via_github_app` in both its status and its deployment object;
  the second is `null` in all six. (17) R30's spec says the creator's
  login is in no record (`docs/plan/R30-deploy-signals.md:216`, and `:98`).
- **For #432 and #408:** (18) both paid files that run the line read its
  usage (`packages/api/test/paid/line.paid.test.ts:104`,
  `init.paid.test.ts:102`); `init.paid.test.ts:120-123` already sums the
  cost and hands it to the test's `annotate`. The two driver suites print
  `[model-cost]` lines (`packages/drivers/claude-code/test/harness.ts:60`,
  `:69`; `packages/drivers/codex/test/harness.ts:78`, `:84`). (19) The
  `init` case seats the driver as the spec drafter, the test drafter and
  the builder (`init.paid.test.ts:1-14`), the three seats R61 names. (20)
  The line suite's paid report is keyed on the `packages/api` tree
  (`.github/workflows/ci.yml:530`). (21) The commit identity R92 changes is
  in `packages/api/src/integrate.ts:239`, the file #408's fix edits;
  `agent/issue-408` is at 593ad00 and holds the fix, its tests, a
  changeset, and both families' reviews and their triage.
- **Not verified:** `discardRun` rejecting, which needs a file held open
  on Windows (this container is Linux, as root). The second of #435's two
  cases by running it: on `v2` no plan entry is read from a delivered
  signal. What a deployment status posted by a GitHub App, or by a
  workflow with its own token, carries in `creator` and
  `performed_via_github_app`: R30's proof holds only statuses a person's
  token posted, so that is R111's first check. That a labelled run's log
  shows no cost line for the line's suite, which is #432's own
  observation; the annotation at `init.paid.test.ts:123` may or may not
  reach the log. Discussion #302 was not read.
- **Chosen:** R109 (#431), M2, depending on R104, after the publish. R110
  (#435), M3, depending on R8b and R30. R111 (#436), M3, depending on R30,
  opening with a contract amendment, and named as the unit started next
  once R30 merges. #432 joins R61. #408's first point joins R92.
- **Why R111's list of producers is required:** the issue leaves it to a
  decision and recommends it. A `deploy-status` subscription already must
  name an environment and none is implied, and "any producer" would be the
  one grant in a subscription that is not written down (I4). Merging this
  amendment takes the recommendation; the other answer is one bullet in
  R111's section.
- **Why R110 is M3 and not M2:** the first case is on `v2` today, for an
  M2 unit's reading. Its assertions deliver signals, though, and the only
  entries a delivery can reach are R30's. Neither case reads a failure as
  `working` without a failed write or a race.
- **Why #432 joins R61 and not the next unit that edits `packages/api`:**
  the rule is the unit whose scope it fits. R61 is the open unit about
  what the line's seats cost, and the `init` case seats the three it
  names. R92 would carry it sooner and has nothing to do with cost.
- **Rejected:** (a) #431 inside R104: it is reviewed and at its merge
  gate, and its out-of-scope list excludes both halves. (b) #431 inside
  R98 or R79: one prunes the install store and the other sweeps Docker
  objects, and neither touches a run's base. (c) #435 or #436 inside R30:
  it is at its merge gate, and its triage records each as past a review
  fix. (d) One unit for #435 and #436: one is the walk and the store's
  records, the other the extractor and the policy, and they share no file.
  (e) Leaving #436 unplaced for the decision about the list: the decision
  has a recommendation and does not change who owns the work. (f) A unit
  for #432: it is two log lines in two test files. (g) Leaving #408 as
  D-A-BL-24 placed it: the pull request that sentence names is closed, and
  D-A-BL-24's own pull request named R92 as where the change goes if #419
  was not worth a paid run.
- **Reverse:** delete the backlog section, the three unit sections, their
  three table rows, #432 from R61's row and #408 from R92's, the "Also in
  this unit" paragraph in each of those two sections, the sentence added
  to the 2026-12-09 backlog section, and the two sentences in "The order
  to daily use"; then run `node scripts/unit-status.ts write`.
- **The ids:** R109, R110, R111 and D-A-BL-26. An amendment that merges
  after this one and took any of them needs `v2` merged in and
  `node scripts/unit-status.ts write` run again.
