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

### D-A-BL-05: the browser tests that count another run's containers join R79

- **Problem:** on 2026-11-29, `node scripts/local-check.ts full` on R68's branch failed in `@olympus-ai/sandbox`, a package R68 does not change: "a form in a deny-all sandbox is filled, submitted, and read, and the sandbox is still --network none" expected no browser container and found one, `browse-fa5c36b0-…`. Run again alone, the file failed on a different test, "a call still running when the sandbox ends has its container removed with it", the same way. CI's sandbox job passed on the same commit, twice.
- **Verified:** `browseContainers` (`packages/sandbox/test/browse.test.ts:88`) runs `docker ps --all --filter name=browse-`, which lists every such container on the daemon, whichever run made it. Three other sessions had units in flight on the same machine and daemon at the time. A CI runner has a daemon to itself.
- **Not verified:** that the container found belonged to another session's run. It was not inspected before it was gone. The listing being daemon-wide is read from the code; that it is the cause of these two failures is the likeliest reading and no more.
- **Chosen:** it joins R79, as a bullet. R79 gives the ownership label an owner a sweep can test, on a daemon several runs share, and the same owner is what lets a test count only its own containers. No issue is opened: a finding joins a unit (D-A-ZI-01, rule 4).
- **Rejected:** fixing the test under R68, which changes nothing in `packages/sandbox`; a tooling change, since the file is a package's test and not session tooling; R76, which uses the browser in the line and has nothing to do with whose container a test counts.
- **If the cause is otherwise:** should R79 find the provider itself leaves a browser container behind, that is a defect in what R3 shipped, and R79 stops and says so instead of narrowing the listing over it.
- **Reverse:** delete the bullet from R79's section.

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

### D-A-BL-07: R42 takes the Workflows permission question (#331)

Confirmed by the maintainer on 2026-12-05: #331 was filed while reviewing
pull request #329 and had no unit, R42 was recommended as its home, and the
maintainer took the recommendation.

- **Problem:** the documented permissions for `FACTORY_GIT_TOKEN` are
  Contents and Pull requests, read and write (D-I1b-06). GitHub refuses a
  `git push` that changes a file under `.github/workflows/` unless the
  token also holds Workflows. Whether it applies the same rule to a ref
  created through the Git Data API is not known. If it does, a run whose
  accepted change touches a workflow file passes every gate, spends its
  model budget, and is refused at `integrate`, with a token set up as
  documented.
- **Verified before deciding:** `packages/api/src/integrate.ts` documents
  the token as contents and pull requests, read and write (line 81), and
  writes through `POST /git/blobs`, `/git/trees`, `/git/commits`, and
  `/git/refs` (lines 233 to 274), never `git push`. R42's section already
  owns documenting the token's permissions (#135).
- **Not verified:** what GitHub answers. Nothing here has made the call
  with such a token; that test is the unit's first step.
- **Chosen:** one bullet in R42's section and #331 in its issue lists. R42
  is the open unit that documents this token, and the answer is a sentence
  in the same place whichever way the test goes. No new unit, and no
  status changes, so `docs/plan/STATUS.md` is as it was.
- **Rejected:** (a) a unit of its own: the likeliest outcome is one
  documented permission. (b) Deciding now to refuse such runs at admission:
  that is a code change whose need rests on an untested answer, so R42's
  start decides it with the test result in hand. (c) Folding it into pull
  request #329: an outside contribution should not wait on a test only the
  maintainer's token can run.
- **Reverse:** remove the bullet and the two #331 links from R42's section
  and row.

### D-A-BL-08: the browser tests' uncounted error paths join R79 (#338)

Confirmed by the maintainer on 2026-12-06: asked to triage the two issues
that named no unit, #337 and #338. This places #338. #337 is not placed
here, for the reason under "Not placed".

- **Problem:** #338, found by R45's external reviews (codex-6, gemini-7) in
  a change that rode in R45's review range from pull request #326. The
  browser tests of a failed call never count containers, so a browser
  container left behind on an error path and removed only by `destroy`
  passes every test. The test of a call still running when the sandbox ends
  waits for its container with a fixed number of looks, and a slow start on
  a loaded host fails it with nothing wrong.
- **Verified before deciding:** in `packages/sandbox/test/browse.test.ts` on
  `v2`, `browseContainers` (line 98) filters by `name=browse-` and by the
  suite's label, and is called by three tests only (lines 261, 340 and 347,
  and 354). The wait is a loop of 100 looks with a 100 ms pause (lines 339
  to 341). No test of a failed call calls it.
- **Not verified:** that any error path leaves a container behind. Nothing
  was run; the finding is that the tests could not tell.
- **Chosen:** one bullet in R79's section and #338 in its row. R79 already
  owns what these tests count (D-A-BL-05) and changes the label they count
  by, so the same unit decides how an error path is counted. No new unit,
  and no status changes, so `docs/plan/STATUS.md` is as it was.
- **Rejected:** (a) a pull request of its own, as #326 was: #326 unblocked
  local runs that were failing, and nothing fails here, so nothing
  justifies work outside a unit (D-A-ZI-01, rule 4). (b) R76, which uses
  the browser in the line and has no part in what a test counts. (c) R45,
  whose review found it: the file is not in R45's scope, and the unit is at
  its merge gate.
- **Not placed:** #337 (`pnpm-workspace.yaml` reaches the install as
  written). Its own text gives it to the unit that moves the pinned pnpm,
  which R45's decision record says is added by the backlog amendment that
  follows R45's merge. R45 has not merged (pull request #336), so that unit
  does not exist yet and no file on `v2` can name it. That amendment
  places #337; until then it is open with no unit, and the issue says why.
- **Reverse:** remove the bullet and the #338 link from R79's section and
  row.

### D-A-BL-10: R42 and R79 drop what pull requests delivered before they started

Confirmed by the maintainer on 2026-12-06, after pull requests #322, #326,
#329, and #330 merged. D-A-BL-08 and 09 were taken by amendments that
merged while this one was open (pull requests #340 and #342), so this is 10.

- **Problem:** four pull requests outside any unit delivered work two open
  units still listed. R42's section claimed #122, #140, and #135, all
  closed, and all of #144, part of which is done. R79's section carried the
  browser-test bullet D-A-BL-05 gave it, which #326 delivered as a fix of
  its own.
- **Verified before deciding:** #122 closed with #330 (`d0590b2`), #140
  with #143 (`44725bf`), #135 with #329 (`2fcc4a0`). #322 (`ac6b537`)
  prints the per-task breakdown before approval and nothing else #144 asks
  for: `packages/cli/src/cli.ts` prints no model, the no-history line is
  unchanged, and the README has no tier-to-model table. #322's description
  closed #144 on merge; it was reopened the next day with what remains.
  #326 (`48d1f19`) holds `browseContainers` in
  `packages/sandbox/test/browse.test.ts` to a label its own provider sets.
- **Chosen:** R42's row and section list the issues still open (#147,
  #144, #142, #133, #331), name the three delivered ones and the pull
  request for each, and narrow #144's bullet to what is left. R79's
  browser-test bullet is removed. No unit's status changes.
- **Not the same fix as D-A-BL-05 described:** #326 filters by a label
  unique to the test file's run, not by the owner R79 will put on the
  ownership label. The effect D-A-BL-05 wanted, a test that counts only
  its own containers, is delivered. D-A-BL-05's other clause stands: should
  R79 find the provider itself leaves a browser container behind, that is a
  defect in what R3 shipped.
- **Rejected:** leaving the sections as they were for R42's and R79's
  start records to correct. A plan that claims delivered work reads as work
  still owed, and the next session to open either unit would verify it
  again.
- **Reverse:** restore the three issue links and the two bullets from this
  commit's parent.
