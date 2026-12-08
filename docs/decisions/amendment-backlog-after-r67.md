# Decisions: backlog-after-r67 (amendment)

## Amendment: the backlog after R67

### D-A-BL-23: #400 becomes R104, and #401 becomes R105

Confirmed by the maintainer on 2026-12-08, in R67's session: the triage
report named two open decisions, recommended one backlog amendment giving
each a unit, and the maintainer answered "do what you recommend for open
decisions".

- **Problem:** R67's triage rejected one review finding as real and not the
  unit's (gemini-7, D-R67-06): a throw while admission reads the base
  leaves the base on disk. R67 also left out of scope, with no owner, that
  `readiness` scans a commit `create` will refuse and does not say so.
  Neither had an issue or a unit.
- **Verified before deciding:** on R67's branch at 5827bc9,
  `packages/api/src/run.ts` calls `overlayArtifacts`, `dependencyTrees`,
  `treeDigest`, `existsIn` and `planInstall` on the base, lines 1380 to
  1403, each followed by `discardRun` on a returned refusal and none inside
  a `try`. `packages/readiness/src/scan.ts:141` calls
  `removeDependencyTrees` and the package has no call to `dependencyTrees`
  or `isDependencyTree`. No open unit's section owns either: R97 and R103
  change how admission reads artifacts, not what a throw does; R42 owns how
  the readiness report reads and excludes new probes.
- **Not verified:** no throw was reproduced. A base the runtime wrote
  itself from git objects may leave some of the five unable to throw; that
  is R104's first check.
- **Chosen:** R104 (#400) and R105 (#401), each M2, depending on R67, after
  the publish.
- **Why after the publish:** D-A-BL-11's reasoning. #400 fails closed, as
  #376 does (D-A-BL-18). #401 ends in a refusal that names every path, and
  the README states the difference.
- **Rejected:** (a) one unit for both: one is admission's error handling in
  `api`, the other a report in `readiness`, and they share only the walk.
  (b) #400 as a review fix in R67: four of the five reads predate the unit,
  and wrapping one of five would not make the claim true (D-R67-06).
  (c) #400 inside R97 or R103: both are shipped or specified around what
  admission reads, and neither's acceptance covers a throw. (d) #401 inside
  R42: it changes what the scan reports, and R42 excludes new probes.
- **Reverse:** delete the backlog section, the two table rows, and the
  addition in "The order to daily use", then run
  `node scripts/unit-status.ts write`.
- **The ids:** #396 holds R103 and D-A-BL-22, open on this date, so this
  amendment takes R104, R105 and D-A-BL-23. R67 is not merged at the time
  of writing (#393); its row is on `v2`, and both units wait for it as the
  table says.
