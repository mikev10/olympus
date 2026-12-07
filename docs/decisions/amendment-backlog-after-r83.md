# Decisions: backlog-after-r83 (amendment)

## Amendment: the backlog after R83

### D-A-BL-11: R83's review findings become R85 and R86, and #354 joins R42

Confirmed by the maintainer on 2026-12-06, in R83's session: at the merge
gate the triage report recommended one backlog amendment placing #345 and
#350 to #354, with #350 to #352 as one follow-up unit on scan coverage, and
the maintainer answered "do what you recommend". It was written before
R83's merge, on a branch of `v2`; R83 is at its merge gate as pull request
#348.

- **Problem:** six open issues had no unit. #345 was filed at R83's start
  and left to a unit of its own (A-R83-01). #350 to #354 were filed at
  R83's triage: each finding holds, and none could be a review fix. #350,
  #351 and #352 change what A-R83-01 decided. #353 and #354 are about
  changes that rode in R83's review range, from D-A-CI-09 (#343) and from
  pull request #329.
- **Verified before deciding:** the constructions in #350 and #351 were run
  against the pinned Semgrep and gitleaks images at triage, and #345's at
  R83's start; the results are in
  `docs/reviews/2026-12-06-R83-partial-scan-refused-triage.md` on R83's
  branch. #352 and #353 were read against `stackSource` and
  `.github/workflows/benchmark-model.yml` by a reader given only the claim
  and the files. `git grep` finds no open unit section in
  `docs/plan/DECOMPOSITION.md` that owns security scanning after R83, or
  the benchmark workflow's trigger: R70 and R71 own the benchmark's arms
  and results, R81 the registry's reports. R42's section owns the text
  about `FACTORY_GIT_TOKEN`.
- **Not verified:** which GitHub rule governs creating the run branch
  (#354's second half), and how GitHub resolves the workflow file for a
  `labeled` event (#353). Each is the owning unit's first check.
- **Chosen:** R85, M2, depending on R83, in the second group before the
  publish, owning #345, #350, #351 and #352. R86, M2, depending on R78,
  after the publish, owning #353. One bullet in R42's section for #354.
- **Why one unit for the four scan issues:** they change the same two
  functions, `unableToFind` and `stackSource`, and the same seeding, and
  each choice bears on the others: where seeds sit depends on what counts
  as source. Four units would each reopen the same decision.
- **Why R85 is before the publish and R86 after:** D-A-BL-04's reason for
  R83 holds for R85. R86 is this repository's own CI, reachable only by a
  person with write access, as R81 is.
- **Rejected:** (a) fixing #350 to #352 in R83: each replaces a decision
  the maintainer confirmed at its start. (b) #345 as a unit of its own
  beside R85: it is one more path the secret scan does not cover, decided
  with the seeding. (c) #353 as a CI amendment with no unit: an issue gets
  a unit, and the amendment is declared at that unit's start. (d) Setting
  `BENCHMARK_TIER` in `model-part` now: a workflow change is an amendment
  of its own, and it closes the smallest of the four points.
- **Limit:** R85's choices may refuse rule sets and repositories admitted
  today, a Node.js repository with a helper `.py` script among them. The
  unit measures that against the shipped examples and the corpora first.
- **Reverse:** delete the backlog section, R85's and R86's sections and
  table rows, the two additions in "The order to daily use", and the
  bullet and the #354 links in R42's section and row, then run
  `node scripts/unit-status.ts write`.

### D-A-BL-13: the probe tests that count another run's containers join R79

Confirmed by the maintainer on 2026-12-06, in R83's session: the merge
report recommended R79 for it, and the maintainer answered "do what you
recommend".

- **Problem:** on 2026-12-06, `node scripts/local-check.ts full` on R83's
  branch at `5dff3a8` failed in `@olympus-ai/sandbox`, a package R83 does
  not change: "a probe still running when the sandbox is destroyed goes
  with it" expected no probe container after `destroy` and found one,
  `probe-9be039cd-…`. Run again alone, the file passed, 13 of 13. CI's
  sandbox job passed on the same commit.
- **Verified:** `probeContainers` (`packages/sandbox/test/probe.test.ts`,
  line 85) runs `docker ps --all --filter name=probe-`, which lists every
  such container on the daemon. Other sessions had units in flight on the
  same machine and daemon; 27 containers were running a minute later. A CI
  runner has a daemon to itself.
- **Not verified:** that the container found belonged to another run. It
  was not inspected before it was gone, so it may have been the test's own,
  not yet removed when the test looked.
- **Chosen:** one bullet in R79's section. R79 gives the ownership label an
  owner and already owns what the browser tests count (D-A-BL-08). No issue
  is opened: a finding joins a unit (D-A-ZI-01, rule 4). No status changes.
- **Rejected:** a fix of its own as #326 was for the browser tests: #326
  unblocked runs that failed every time, and this failed once. R83, whose
  run found it: the file is not in its scope and the unit has merged.
- **Reverse:** delete the bullet from R79's section.
