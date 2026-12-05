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
