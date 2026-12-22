# Decisions: nightly-placement-2026-12-22 (amendment)

## Amendment: the backlog after two days of CI on `v2`

### D-A-BL-36: #484 becomes R131 and #491 R132, both after the publish

Drafted by the nightly agent on 2026-12-22 and not confirmed by the
maintainer before it was written: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at 1d149e2
holds unit ids up to R130 and decision ids up to D-A-BL-35. No `amend/*`
pull request is open. The four open pull requests (#463 for R5b, #487 for
R51, #488 for R92, and #492, a documents change) take no unit id and no
D-A-BL id, read in each one's diff. So this one is 36, and its units are
R131 and R132.

- **Problem:** two open issues are named nowhere under `docs/plan/`. #484
  was filed on 2026-12-21 and its last line asks for a unit. #491 was filed
  on 2026-12-22; D-A-CI-12 (#493) took its short-term fix and left the
  lasting one "on #491", and the maintainer's comment there says it needs
  an amendment of its own. Both carry `bug`. An issue with no owner is not
  triaged (`docs/plan/WORKFLOW.md`, "Issues: what stays open", rule 1), and
  a bug open at a publish needs a unit that "The order to daily use" places
  after it (rule 2). #383, the pinned merge queue, is not placed by rule.
- **Verified before deciding, for #484, on `v2` at 1d149e2:** (1) The log
  of the failed job (run 50755485789, job 156621949146) shows one hunk
  between the committed result and the computed one, at line 1117 of
  `docs/benchmark/v3-deterministic.json`, which is the item
  `hard-coded-output` of the arm `line-with-properties` (`:1115`). The
  committed causes end `gate-failed:property:expectation`,
  `gate-failed:unit:exit-code`, `station-refused:gate-failed`,
  `station-refused:parked:iterations-exhausted`, `stop:parked`; the
  computed ones end `station-refused:base-mismatch`, `stop:base-mismatch`.
  The verdict is `caught` in both and `detectorFired` goes from `true` to
  `false`. The issue lists three missing causes and not the two that took
  their place. (2) The refusal is made at the `test-design` exit
  (`packages/api/src/line.ts:550-551`) by `baseRefusal`
  (`packages/api/src/base.ts:112-123`). An item's change is made by the
  scripted seat (`packages/benchmark/src/line.ts:240`), which acts at
  `build`, and each arm installs one base that every item's run copies
  (`:230`, `:235`). (3) The refusal carries each check and its cause
  (`packages/core/src/station/types.ts:258`). The bench keeps `reason` and
  `cause` (`packages/benchmark/src/line.ts:290-294`) and lists checks only
  for `gate-failed` (`:317-325`). (4) `classify` throws for a run refused
  before the line starts (`:303`) and returns `caught` for every other
  refusal that is not the `integrate` exit (`:312-313`).
  `packages/benchmark/src/deterministic.ts:3-4` says a harness failure is
  thrown and never counted. (5) The test removes the bench's directory,
  and every run's store with it, when the file ends
  (`packages/benchmark/test/tiers/deterministic.tier.ts:38`), and writes
  the result in place of comparing it under `BENCHMARK_WRITE=1` (`:43-46`).
  (6) Each run has a workspace store of its own
  (`packages/benchmark/src/line.ts:233`, `:246`), the install store is
  under a workspace store's root (`packages/api/src/workspace.ts:161-163`),
  and the base run installs before its checks
  (`packages/api/src/line.ts:615`). The committed result holds fifteen
  items in each of two arms, so a tier makes thirty installs. When an
  install fails, each declared check that is not a security check is
  recorded as unstarted (`line.ts:620-623`), which is `no-result`
  (`base.ts:50-54`). A security check with no readable findings is
  `no-result` too (`base.ts:84-90`). (7) No item of the committed result
  holds a `base-mismatch` cause (`grep -c base-mismatch
  docs/benchmark/v3-deterministic.json` prints 0). (8) The gate job's
  `needs` does not name the benchmark job
  (`.github/workflows/ci.yml:1001`, the job at `:1025`), the `v2` ruleset
  requires `typecheck, lint, test, conformance` and `guard` (read through
  the rulesets API), and the release workflow reads the first of those
  alone (`.github/workflows/release.yml:82-84`). (9) Nothing under
  `packages/conformance/src` or `packages/benchmark/test` calls
  `classify`, so no test holds what it returns today.
- **Counted, for #484, from GitHub's records:** the 200 most recent runs
  of the CI workflow, 2026-12-14 to 2026-12-22. The benchmark job
  succeeded in 160, was cancelled in 43, and failed in 2. One failure is
  #484's. The other (run 50434895437) failed in the step that pulls the
  pinned images and never reached the test.
- **Verified before deciding, for #491, on `v2` at 1d149e2:** (10) The
  log of shard-2 in run 50967664013, by file: `I5.test.ts` 215 entries in
  10.1 minutes, `I1.test.ts` 10 in 0.2, `I10.test.ts` 1 in 0.2,
  `I6.test.ts` 17 in 0.1, `claims.test.ts` 5 in under 0.1; 248 tests in
  638 s. (11) On the seven pushes to `v2` before this was drafted,
  shard-2 took 11.4 to 12.2 minutes where it finished, which includes the
  second attempt on 02bafb66, and was cancelled at 15.2 on that commit's
  first; the run on 09609dd was cancelled whole after 5.9. Shard-1 took
  2.9 to 3.5. (12) `entryFileOf` gives an
  entry's file from its id's invariant alone
  (`packages/conformance/src/kit/reconcile.ts:217-220`); the evaluation
  refuses an entry reported from another file (`:283-291`), one a share
  was not given (`:294-303`), and one two reports carry (`:313-319`).
  (13) `test/registry/I5.test.ts` is one call that runs every local entry
  of I5 (`packages/conformance/test/registry/entries.ts:39-42`), and I5's
  entries are gathered from lists in other files
  (`packages/conformance/src/registry/i5.ts:106-112`). (14) The workflow
  gives shard-2 five files (`.github/workflows/ci.yml:725-726`), the limit
  is 25 minutes (`:717`), and the comment above says the shares were
  packed at about two minutes each (`:703-704`). (15) The reading of the
  workflow refuses a file given to two shares
  (`packages/conformance/src/kit/provenance.ts:273-279`), and
  `I8.registry-refuses-entry-outside-its-shard` fails when a file under
  `test/registry/` is given to none
  (`packages/conformance/src/registry/report-binding.ts:89-92`). (16) The
  entries' configuration takes every `test/registry/*.test.ts`
  (`packages/conformance/vitest.config.entries.ts:18`), and the
  evaluation's own configuration says it loads no application code
  (`packages/conformance/vitest.config.registry.ts:3-14`).
- **Not verified:** why the base run of #484's item was refused. Nothing
  of that run is kept, and the tier needs a Docker daemon, which this
  container does not have, so nothing was run. The three causes R131's
  section lists are the ways (6) allows and are not ranked by evidence.
  That a workspace store shared by the bench's runs is safe for the tier,
  which is the candidate fix the section names. That no item stops before
  `build` by design: the result does not record the station, and R131
  checks it first by running the tier under the rule. For #491, neither
  candidate for how the registry names an entry's file was tried against
  the code.
- **Chosen:** R131, M2, depending on R7, R15 and R25, and R132, M2,
  depending on R78 and R108. Both join the M2 units after the publish in
  "The order to daily use", which also says that the release notes name
  #484 and #491 until their units merge.
- **Why #484 is a unit and not a small fix.** The change that can be made
  today is the rule and the message, in `packages/benchmark/src/line.ts`.
  It does not make the tier deterministic: it makes the next failure say
  its cause. The fault is still to be found, on a host with Docker, and
  its fix may be the bench's, the corpus's or the line's. A pull request
  that closed #484 on the rule alone would close it unfixed.
- **Why the rule is in R131 and is not left to the unit to choose.** (4)
  and (2) together are a defect whatever caused the refusal: a run that
  never built its item's change is counted in that item's verdict. The
  comparison caught it this time because the causes differed. It is also
  what makes the cause findable, since the message is read from the
  record before the store is removed.
- **Why R132 is not joined to R121.** R121's entry says whatever gathers
  the entries keeps the mapping from entry to share. R132 changes that
  mapping. One unit doing both would be reviewed as one change to the
  binding R108 built, with two reasons for it. Each section names the
  other, and whichever starts second reads the first.
- **Why both come after the publish.** Neither is in the published
  package or on an operator's path. By (8) the benchmark job holds
  neither a merge nor a tag. A cancelled share does hold both, and since
  D-A-CI-12 a share has more than twice the time it takes. Against: #491
  says the next tag can be held up, and that is still true of a share
  that hangs; a rerun clears it. If the maintainer would rather have R132
  before `5.0.0`, its clause moves to the first group of the order.
- **Rejected:** (a) #484 with R70 or R71. Their specs are the critic arm
  and the binding of a result to its run, and neither reads the
  deterministic tier's classification. (b) #484 as `agent-ready`: see
  above. (c) #491 with R121: see above. (d) Reopening R78 or R108, which
  are merged. (e) A unit for #491 that only moves files between shares:
  by (10) that wins half a minute. (f) Naming the cause of #484 in R131's
  section as the install. It fits (6) and the other failed job in the
  count, and nothing shows it.
- **Reverse:** delete the backlog section, the two unit sections, their
  two table rows, and the two paragraphs in "The order to daily use", and
  run `node scripts/unit-status.ts write`. To drop one unit, delete its
  row, its section and its name from those paragraphs.
- **The ids:** R131, R132 and D-A-BL-36. No other open pull request takes
  a unit id or a D-A-BL id. Tonight's second amendment
  (`amend/r73-spec`) takes A-R73-01 and no id of these kinds. Both change
  `docs/plan/DECOMPOSITION.md` and `docs/decisions/README.md`, at
  different places, so whichever merges later needs `v2` merged in and
  `node scripts/unit-status.ts write` run again.
