# Decisions: placement-2026-12-12 (amendment)

## Amendment: the backlog after R94 and R30's merge

### D-A-BL-27: #440 becomes R112 and #441 R113, and what #111 still asks becomes R114 and R115

Drafted on 2026-12-12 by a session, at the maintainer's request in that
session to place #440 and the rest of #111. #441 was found unplaced while
doing it and is placed with them. The units, their milestones and their
dependencies were not confirmed beforehand: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at 702f692
holds unit ids up to R111 and decision ids up to D-A-BL-26, and no
`amend/*` pull request is open. The two open unit branches (R94, R109)
take no unit id and no D-A-BL id. So this one is 27, and its units are
R112 to R115.

- **Problem:** two open issues are named nowhere under `docs/plan/`. #440
  and #441 were filed on 2026-12-12 while R94 was built, each for a limit
  R94 states and does not close, and R94's triage gives #440 as the owner
  of a known limit (gemini-1, reads). An issue with no owner is not triaged
  (`docs/plan/WORKFLOW.md`, "Issues: what stays open", rule 1). And #111
  was left open when R30 merged on 2026-12-12 (#434, 958afa7), with two of
  the things it asks unbuilt and no open unit named for either. An issue is
  not left under a merged unit (D-TOOLING-23).
- **Verified before deciding, for #440 and #441, on `unit/r94` at 8d387dc,
  since none of it is on `v2`:** (1) the README states the limit: a secret
  split across two of gitleaks' 10,000-byte reads, or across two of the
  pieces the runtime lays beside a file the scanner stops reading, is not
  reported under its own rule (`README.md:507-510`). (2) The scan lays a
  link's target text and a stopped file's pieces beside the tree under a
  directory of its own (`packages/api/src/scan.ts:436-444`), so there are
  boundaries of the runtime's own making as well as the scanner's. (3) An
  allowlist is refused where rules are admitted only when its keys differ
  in case or its `regexTarget` is `line`
  (`packages/adapters/src/security.ts:183-191`); a `match` target, and an
  allowlist that names no target, pass that function. (4) R94's decision
  record names both issues as outside its scope (`docs/decisions/R94.md:198-199`).
- **For #111, on `v2` at 702f692:** (5) R30's spec leaves the preview step
  unspecified, waiting on R76 and on where in the line a preview is read
  (`docs/plan/R30-deploy-signals.md:22-25`, and point 3 under "Where the
  unit stops for the maintainer"), and lists preview deploys out of scope.
  (6) The same section's point 2 leaves rollbacks and error-rate alerts
  unbuilt: they need a platform's own webhook, a second value for `source`,
  a verifier and a schema, and which platform is first is not something the
  code can answer. (7) #111's proposal names both: "deploy succeeded or
  failed, rolled back, an error-rate alert" in its first step, and preview
  deploys as its second. (8) A-R30-01 settled that a failed deploy does not
  count in the escaped rate (`docs/decisions/R30.md:69`, `:115`). (9) R76
  is open, M3, depending on P6, P11 and R3, and has no spec.
- **Not verified:** nothing was run. #440's and #441's reproductions are
  the issues' own, made at R94's build against the pinned gitleaks 8.21.2,
  and neither was repeated here. What gitleaks reads when an allowlist
  names no `regexTarget` was not checked; it is R113's first check. Whether
  a shipped rule carries a `match`-target allowlist was not checked; R113
  checks it at start and tells the maintainer before anything else if one
  does. That a path allowlist, a commit allowlist and a stopword list read
  nothing beside the secret is assumed in R113's out-of-scope list and is
  checked there first. That a probe and a browse take a port and never a
  URL, and that a check's sandbox has no route out, are taken from R30's
  spec (`:52`) and R32's (A-R32-01) and were not read in the code again.
- **Chosen:** R112 (#440), M2, depending on R94, after the publish. R113
  (#441), M2, depending on R94, after the publish. R114 (#111's preview
  step), M3, depending on R30 and R76, opening with a contract amendment,
  with no spec and not started without one. R115 (#111's rollbacks and
  alerts), M3, depending on R30, the same. #111 stays open and both rows
  link it.
- **Why two units for #440 and #441:** one is where in a file a secret
  falls and is in the scan (`packages/api/src/scan.ts`); the other is what
  an admitted rule set may hold and is in the adapter
  (`packages/adapters/src/security.ts`). They share no function, and each
  has a decision of its own to make at start.
- **Why M2 after the publish for both:** R94's own section gives the
  reason, and it holds for both: a secret placed where the scanner does not
  look on purpose, with the limit stated in the README. R113 says what
  would move it earlier.
- **Why R114 and R115 carry no done-when:** each waits on a decision that
  is the maintainer's and that the code cannot answer (where a preview is
  read; which platform is first). A done-when written now would be
  invented. Each section says what holds whatever is decided, and that the
  unit is not ready to start until an amendment gives it a spec.
  `node scripts/unit-status.ts` will list R115 as ready, since R30 is done;
  its section is what says otherwise.
- **Rejected:** (a) #440 or #441 inside R94: it is reviewed and triaged,
  and its decision record puts both outside its scope. (b) Either inside
  R95: that unit is a scan that throws where it should refuse, and touches
  neither matching nor rule sets. (c) One unit for #440 and #441: above.
  (d) Closing #111 as delivered: two of the things it asks are not built.
  (e) The preview step inside R76: R76 runs scenarios against a sandbox,
  and a preview needs a pull request, a granted host and a signed address,
  none of which R76's entry holds. (f) One unit for the rest of #111: the
  two parts depend on different units, wait on different decisions and
  share no code. (g) Splitting #111 into two issues: that changes what is
  on the Issues tab, which is the maintainer's; it is offered in the pull
  request.
- **Reverse:** delete the backlog section, the four unit sections, their
  four table rows, the paragraph added to R30's section, and the sentences
  added to "The order to daily use"; then run
  `node scripts/unit-status.ts write`.
- **The ids:** R112 to R115 and D-A-BL-27. An amendment that merges after
  this one and took any of them needs `v2` merged in and
  `node scripts/unit-status.ts write` run again.
