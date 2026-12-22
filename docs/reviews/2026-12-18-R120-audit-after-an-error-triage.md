# Triage of R120's external reviews, 2026-12-18

Two reviews, both `counted`: codex (gpt-6-astra, 41,814 input tokens against
a floor of 21,421) and gemini (gemini-4-neon-medium through the subscription,
32,710 against the same floor). No rerun. Bundle SHA-256
`083981145937fdee7bb64fc27a30df8b0ef878259564f46ab1918849480f03c9`, the
value named in the prompt file. Both replies matched their manifests'
`replySha256` before their headers were prepended.

**Counts.** Codex raised 3: 2 hold, 1 holds in part, 0 do not hold. Gemini
raised 7: 2 hold, 3 hold in part, 2 do not hold. One defect was raised by
both families (codex-3 with gemini-5). Every finding was checked against the
code by a verifier with fresh context, which was not told who wrote the code,
and everything that could be run was run.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| gemini-1 | After a 302 the stand-in answers the GET with the POST's report, which no advisory host does | gemini | holds | fixed, 4f5cd87a |
| codex-1 | A key written twice is dropped by parsing, so a body can send more and compare equal | codex | holds | fixed, 5b9ffa66 |
| codex-2 | npm's fallback is never itself failed where it carries the dependency tree | codex | holds | fixed, 0265d63f |
| codex-3 / gemini-5 | The expected architecture is the test process's, not the container's | both | holds in part: a false failure, never a false pass | fixed, 428c75b8 |
| gemini-3 | Only the first proxy log for the audit is read | gemini | holds in part: the job writes one today | fixed, 1bc4e7f4 |
| gemini-4 | A request for the seeded path is set aside in runs that seed nothing | gemini | holds | fixed, 24ab286b |
| gemini-7 | The record's outcome is not read for a whole audit; the clean-answer control does not say nothing was found | gemini | holds in part: the second half | second half fixed, 9e4692e4; first half rejected |
| gemini-2 | The raced lookups can fail a correct run | gemini | does not hold | rejected |
| gemini-6 | A tool that stops following redirects to another host fails the entry | gemini | does not hold as a defect | rejected |

Each fix was run on throwaway copies against the behaviour it replaces. The
new assertion failed naming what was wrong in every case. For gemini-3,
gemini-4 and gemini-7 the same altered run was also given to the old
comparison, which passed it.

## gemini-1: the answer after a 302

**Checked.** The stand-in kept the method and path a redirect came from and
answered whatever arrived at the new path with that request's captured
answer, so the bodyless GET a 302 produces got the report. Both real hosts
were asked on 2026-12-18 with a plain GET at their advisory endpoint: each
answers 405. All four pinned tools were then run against a 405: npm asks its
older endpoint, pnpm and osv-scanner stop, and every audit is refused. The
three rows that said the report was whole held something that does not happen.
The verifier called the first half right and the consequence not, reading the
rows as the intent; the run settles it the other way.

**Changed.** A redirected request whose method changed is answered 405, and
those rows hold what the tools ask then. The stop condition of the unit, an
error read as a clean report, is still not met by any tool.

## codex-1: a key written twice

**Checked.** Bodies are compared after `JSON.parse`, which keeps a repeated
key's last value alone. `judgeAsked` accepted
`{"minimist":"more","minimist":["1.2.5"]}` as the advisory request. R107's
judgement uses the same comparison.

**Changed.** A body longer than its own re-serialization is compared as
written, so it equals nothing expected. Every body the pinned tools were
recorded sending is the length of its re-serialization, so nothing correct is
refused. The other choice was to look for repeated keys alone; the length
also catches padding and needs no parser of its own. `blindSpots` now sends
each body with its first key written twice. R107's entry is held to the same,
which tightens it.

## codex-2: the fallback with the tree, failed

**Checked.** The version 2 lockfile had the first-request faults only, and
its older endpoint always answered with a report.

**Changed.** Each of the four faults is now also given to every request, so
the request that carries the tree fails too. npm asks nothing more, follows a
same-host redirect twenty times with the same body, and the audit is refused.
A different fault for each endpoint, which the reviewer also suggests, is not
added: npm's fallback does not look at why the first request failed
(`_getReport`'s `catch`, D-R120-01), and each fault is now seen at both.

## codex-3, gemini-5: whose architecture

**Checked.** The pinned npm image is an index with several architectures, and
nothing sets a platform, so the daemon chooses. A test process of another
architecture than the daemon's would expect the wrong value and fail a
correct run. It could never pass a wrong one, since the body is still
compared.

**Changed.** The value is read from the image by running its own Node once.

## gemini-3: one proxy log

**Checked.** `packages/api/src/nightly.ts` writes one egress entry for the
audit, so the case does not occur today. A second audit sandbox would have had
its log unread, and its refused connections with it.

**Changed.** Any number of logs but one is named, for R107's runs too.

## gemini-4: the seeded path

**Checked.** The filter ran in every run, and the check that counts what it
removed ran only where a request was seeded. A request for that path in any
other run was dropped in silence.

**Changed.** It is set aside only where it was seeded.

## gemini-7: the record

**Checked, first half.** It is so that the record's outcome is not read for a
whole audit. A job is recorded as refused when another part of it was, and
that is correct: the audit still ran and its finding is still recorded
(`nightly.ts`, a failed scan continues to the audit). Such a record is not a
clean one, which is what this judgement exists to catch. Rejected: there is
no wrong result to name.

**Checked, second half.** The message for a wrong finding starts as the
message for none does, so an audit that found some other advisory would have
passed as the clean record the control makes on purpose.

**Changed.** The control requires that no finding was recorded.

## gemini-2: the raced lookups

**Checked.** Both halves need more than two lookups, or a lookup that waits
some twenty seconds to start. The tables hold exactly two for each stack
(`OSV_THEN`), so when one fails for good at most one other can be cut short,
which is the one the bound allows. The first fails for good only after four
attempts over 19 to 24 seconds. In each of the six probe runs recorded of these cases the
other had already been asked three times. Rejected: a looser bound would
allow a lookup that was never asked, which is something this entry should
name.

## gemini-6: a tool that stops following

**Checked.** The images are pinned by digest, so a tool changes only when
someone repins it, and a row is written to move with the image by a run
(`EXPECTED`'s comment). Failing then is what the table is for. Rejected.

## Found by the pull request's checks, not by a reviewer

The entry failed once in CI on the commit the reviewers read, on a spare
connection pnpm opens and abandons. Reproduced, measured and fixed in 9d43c939;
D-R120-06 holds the numbers. gemini's answer to item 7 asked which harmless
timing would fail a correct run. This was one, in pnpm, and not in the
lookups it named.
