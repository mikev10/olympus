# Decisions: nightly-placement-2026-12-25 (amendment)

## Amendment: the backlog after a week of CI on `v2`

### D-A-BL-40: #515 was a slow runner and needs no unit, and R132 is told what that runner did to a share

Drafted by the nightly agent on 2026-12-25 and not confirmed by the
maintainer before it was written: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at 7ac5f67
holds unit ids up to R133 and decision ids up to D-A-BL-39. Two `amend/*`
pull requests are open, read in each one's diff: #506 (`amend/r75-spec`)
takes A-R75-01 to A-R75-04, and #509 (`amend/r76-spec`) takes A-R76-01 to
A-R76-04, A-R134-01 and the unit id R134. Neither takes a D-A-BL id, and
neither do the four other open pull requests (#463, #503, #513, #516). So
this one is 40. It takes no unit id.

- **Problem:** one open issue is named nowhere under `docs/plan/`. #515 was
  filed on 2026-12-25 with the labels `bug` and `flaky-test`:
  `I2.resume-derives-state-from-the-vault` stopped at its 60-second limit
  once in CI and passed when the job was run again. The issue says the
  cause is unknown, that it may be a pause on the CI machine or a rare hang
  in starting or resuming a run, and that the entries before and after it
  took their usual times. An issue with no owner is not triaged
  (`docs/plan/WORKFLOW.md`, "Issues: what stays open", rule 1). #383, the
  pinned merge queue, is not placed by rule.
- **Verified before deciding, from the logs of the two attempts of one
  job:** run 51688333883, `registry entries (shard-3)`, attempt 1 (job
  159780391330, started 2026-12-24T23:44:06Z, failed) and attempt 2
  (started 2026-12-25T00:30Z, passed). Both ran the same commit on the
  runner image `ubuntu-26.04`, version 20261214.36.1. (1) Every step of
  attempt 1 was slower. `actions/checkout` took 6.8 s against 2.1 s,
  `pnpm/action-setup` 13.8 s against 2.1 s,
  `pnpm install --frozen-lockfile` 6.8 s against 1.1 s, and the step that
  pulls the three pinned images 105 s against 18 s. These ran before any
  code of this repository did. (2) Vitest's own summary gives transform
  12.87 s against 1.42 s, import 13.43 s against 1.62 s, and tests
  950.87 s against 149.76 s, for the same 73 entries. (3) Of the 73, 50
  took 200 ms or more in attempt 2. Over those the median entry of attempt
  1 took 7.1 times as long. Leaving out the entry that failed, 42 of the
  other 49 took five times as long or more, and five took less than three
  times. (4) The entry was the 32nd to end. The 17 entries of 200 ms or
  more before it took 106.0 s against 16.2 s, a median of 7.2 times, and
  the 32 after it 776.4 s against 121.6 s, a median of 7.1 times. So the
  machine was slow before the entry started and stayed slow after it.
  (5) The entry took 60018 ms in attempt 1, where its limit stopped it,
  and 10821 ms in attempt 2. At 7.1 times, 10.8 s is 77 s. (6) The
  issue's line that the neighbours took their usual times does not hold:
  `I2.enforcement-decisions-recorded-by-the-enforcer` took 174.2 s against
  25.6 s and `I2.readiness-outcome-is-runtime-derived` 5.5 s against
  0.8 s. Each stayed inside its own limit, and the other 72 entries
  passed. (7) Attempt 1's job ended after 18.8 minutes
  (2026-12-25T00:02:53Z).
- **Verified before deciding, on `v2` at 7ac5f67:** (8) The entry sets no
  limit of its own
  (`packages/conformance/src/registry/line-assertions.ts:416-419`), so the
  test that runs it passes none
  (`packages/conformance/test/registry/entries.ts:25-27`) and it has the
  configuration's 60 seconds
  (`packages/conformance/vitest.config.entries.ts:22`). (9) Shard-3 is
  given `I9.test.ts` and `I2.test.ts`, and a share's job has 25 minutes
  (`.github/workflows/ci.yml:717`, `:727-728`). (10) The entry runs on the
  stub sandbox (`packages/conformance/src/registry/line.ts:312-313`), so
  it needs no Docker daemon. (11) The assertion is as it was at the commit
  the failed job tested: `git diff 66261a00 7ac5f67 --
  packages/conformance/src/registry/line-assertions.ts` shows two
  forwarding lines added to `around` and nothing else. (12)
  `packages/conformance/` is a protected path
  (`.github/protected-paths.txt:32`). (13) A change under it moves the
  keys of the paid suites' reports:
  `node scripts/driver-report-key.ts packages/api` printed `8e783cac…`
  on a clean tree and `c4a4db8a…` with one comment line added to
  `line-assertions.ts`, and the same command for
  `packages/drivers/claude-code` printed `47048536…` and `aface4b2…`. The
  line was removed and is in no commit.
- **Run before deciding, in the container this was drafted in** (Linux,
  two CPUs, Node 22.24.0, no Docker daemon), on `v2` at 7ac5f67:
  `pnpm exec vitest run --config vitest.config.entries.ts
  test/registry/I2.test.ts -t "resume-derives-state-from-the-vault"` in
  `packages/conformance`. Once alone: passed, 15.5 s of test time. Then 42
  times, three at a time: all passed, 23.7 to 28.2 s each. With a
  temporary timer in the assertion, removed afterwards and in no commit:
  the uninterrupted run commits 26 states, so the entry starts the line 27
  times and resumes it 26 times, and each stop with its resume took 0.5 to
  0.6 s. No step stood out.
- **Counted, from GitHub's records:** the 200 most recent runs of the CI
  workflow, 2026-12-18 to 2026-12-25, with every attempt's jobs. The entry
  ran to an end in 179 jobs. It passed in 178, in 8.0 to 16.7 s with a
  median of 12.9 s, and stopped at its limit in one. In the rest of the
  runs its share was cancelled or did not run the entry to an end.
- **Not verified:** why that runner was slow. Nothing in the job's log
  says, and GitHub publishes no measure of a hosted runner's speed for a
  job. That nothing hung: a log cannot show that, and what it shows is
  that the entry was due to pass its limit on that machine with nothing
  hung. How often a runner is this slow, beyond one job in 179 for this
  entry: the other shares' entries were not read. Shard-2's time today:
  the 10.6 minutes used below is D-A-BL-36's reading at 1d149e2.
- **Chosen:** #515 needs no unit and gets no row. The backlog section
  says what the logs show, and closing the issue with that evidence is the
  maintainer's. R132's section gains one paragraph with what the runner
  did to a share's time, because R132 decides whether the shares' limit
  goes back from 25 minutes to 15, and attempt 1's job took 18.8. Nothing
  is added to what R132 delivers and no clause of its done-when changes.
- **Why not a unit for the message the issue asks for.** The issue's last
  paragraph asks that the entry name the commit it had stopped after and
  what it was waiting on, so that a second occurrence points at the call.
  That was the way to settle a question the two logs already settle. It
  would be a change under a protected path whose merge needs a paid run,
  by (12) and (13), to tell apart two cases a reader can tell apart today
  by comparing a job's test time with its rerun's. If a hang ever does
  happen, the job's other entries will have run at their usual times, and
  that is the day the message earns its cost.
- **Why not a longer limit for the entry.** At 7.1 times the entry needs
  between 57 and 119 s, so 60 would become 120 or 180, as the bug-fix
  entries state for themselves
  (`packages/conformance/src/registry/bug-fix.ts:201`, `:274`). It would
  have turned this one job green. It does not make the gate hold on such
  a runner: shard-2's tests took 10.6 minutes on 2026-12-22, and seven
  times that is past the job's 25 minutes, where a share is cancelled and
  reports nothing. One failed job in 179 that a rerun clears does not pay
  for a gate-path change and a paid run. If the maintainer wants it
  anyway, it is one line beside the entry's id, through an amendment in
  the `D-A-CI` series.
- **Why R132 is told, and does not own #515.** R132's entry puts the limit
  back to 15 minutes once the slowest share is under ten, so that a hung
  share fails ten minutes sooner. Attempt 1's job would have been
  cancelled at 15 with no report; at 25 it reported and failed one entry.
  Both need a rerun, so this does not decide the limit, and it is a fact
  the unit should have in front of it when it does. Owning #515 would
  keep an issue labelled `bug` open until a unit placed after the publish
  merges, and name it in each publish's release notes until then, with
  nothing of it left to fix.
- **Rejected:** (a) A new unit, R135, for the message and for runs of the
  entry until the fault shows, as R131 was for #484. It was the first
  draft of this amendment, written before attempt 2's log was read beside
  attempt 1's. #484's failure had no second reading of the same job that
  explained it; this one does. (b) #515 as `agent-ready`. There is no
  defect to fix, and every change that touches the entry is under a
  protected path. (c) #515 owned by R132: see above. (d) #515 with R121
  or R131. R121 is the lists every unit edits and R131 the benchmark's
  deterministic tier; neither reads an entry's time. (e) Leaving #515
  unplaced for the maintainer to decide. Nothing waits on a decision: the
  evidence is the answer, and the two things not done are each one line
  to ask for.
- **Reverse:** delete the backlog section, the paragraph in R132's section
  that begins "**What a slow runner did to a share**", this file, and its
  row in `docs/decisions/README.md`. `docs/plan/STATUS.md` does not
  change, since no row of a table does.
- **The ids:** D-A-BL-40, and no unit id. #509 takes R134, so the next
  free unit id after both is R135. Tonight's second amendment
  (`amend/r74-spec`) takes A-R74-01 and no id of these kinds. This one,
  #506 and #509 each change `docs/plan/DECOMPOSITION.md` and
  `docs/decisions/README.md`. #509 and this one both add a section at the
  end of `DECOMPOSITION.md`, so whichever merges later needs `v2` merged
  in and `node scripts/unit-status.ts write` run again. #506 and #509
  merged first, on 2026-12-25. This branch then had `v2` merged in, with
  R134's section kept ahead of the backlog section, and the status file
  written again; it did not change.
