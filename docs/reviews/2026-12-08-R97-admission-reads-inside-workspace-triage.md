# Triage of the external reviews of R97, 2026-12-08

Two reviews, both counted, each on its first run: codex (gpt-6-astra) and
gemini (gemini-4-neon-medium, through the subscription, nothing billed).
Each reply's SHA-256 matched its manifest's `replySha256` before its header
was prepended. No family was rerun.

**Counts.** codex: 5 findings, 4 hold, 1 holds as a tradeoff and is
rejected, 0 do not hold. gemini: 7 findings, 4 hold, 2 hold in part, 1 does
not hold. Three findings were raised by both families. Neither review found
a way to read a file outside the workspace through the reader as shipped;
all but one of the findings that hold are about what the assertions would
miss.

Every finding was checked against the code by a reader with fresh context
that was given the claims and the files and not told who wrote the code,
and by running the case where one could be run. Its answers agreed with the
verdicts below in every case.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-2 | No assertion puts a named pipe through the pre-check, so its old blocking open could return unnoticed | both | holds | fixed |
| codex-3, gemini-1 | One file is bounded; how many a request names, and their total, is not | both | holds, outside the unit | #395 |
| codex-5, gemini-5 (first part) | The assertions match on the refusal's wording | both | holds as a tradeoff | rejected |
| codex-2 | The size assertions follow the exported constant, so 8 MiB would pass | codex | holds | fixed |
| codex-4 | "No base left" treats any failure to look as no base | codex | holds | fixed |
| gemini-3 | No outside directory's path begins with the workspace's, so a text-prefix check would pass | gemini | holds | fixed |
| gemini-4 | The overlay's second read and four optional files have no assertion | gemini (codex notes the overlay) | holds in part | optional files fixed; overlay is the known limit D-R97-08 |
| gemini-5 (pipe, Windows links) | The pipe case has no deadline; file links need a privilege on Windows | gemini | holds in part | deadline fixed; Windows links rejected |
| gemini-6 | `.` is refused as a link out of the workspace | gemini | holds | fixed |
| gemini-7 | Admission may not trim a blank manifest path as the pre-check does | gemini | does not hold | none |

## codex-1, gemini-2: the pre-check's pipe case

**Checked.** The parity assertion's refusals held a directory, a missing
file, and an oversized file, and no pipe; the only pipe case went through
`startRun`. A pre-check with its own blocking open would have passed all
three. Holds.

**Changed.** Where the platform has `mkfifo`, the parity assertion now puts
a pipe through both admission and `securityPrecheck` and expects
`unreadable` from each. gemini-5 is right that a blocked open would hang the
run instead of failing it: on Linux a blocked `open` held the process past
`process.exit` (run in `node:24-slim`). So both pipe cases run under a
ten-second deadline that, when it passes, opens the pipe for writing. That
releases the blocked reader (run in the same container: the reader returned
at once), and the assertion then fails. codex asked for a subprocess; the
writer does the same job without starting a second runtime. Not run on
Windows, which has no such file; CI runs it.

## codex-3, gemini-1: no bound across a request

**Checked.** `artifactProblems` caps neither list and compares paths as
text; `admitArtifacts` reads a list with `Promise.all` and keeps the bytes;
the overlay holds every file before it writes. The HTTP body cap is 64 KiB,
several thousand short paths. Holds. The consequence is the host's memory
and disk, not a file leaving the workspace; gemini's "high" is for that.

**Not changed here.** The entry bounds one file ("over a stated size"). A
count and a total are new refusals with new acceptance criteria, which is a
change of scope and not a review fix. No open unit owns it, so it is filed
as #395 with the fix both reviewers describe. Recommendation: place it
before the publish, beside R97, since a hosted service takes the list from
a caller.

## codex-5, gemini-5 (first part): assertions on wording

**Checked.** The directory, pipe, and size refusals are told apart by
`not a regular file` and the byte counts in the message. Holds as stated.

**Rejected.** The wording is what makes the regular-file assertion fail
when its check is removed: without the check, reading a directory still
fails, with `unreadable` and no reason. The alternative is new refusal
codes, which D-R97-05 weighed and declined so that admission and the
pre-check keep one answer for one manifest and R64's tested codes stand.
The cost is that rewording the reason means editing the assertion in the
same change. To reverse, add the codes to `RequestProblemCode`.

## codex-2: the size is whatever is exported

**Checked.** Every size in the assertion came from
`WORKSPACE_FILE_MAX_BYTES`. Holds.

**Changed.** The assertion now fails unless the constant is `1024 * 1024`,
the figure the README states.

## codex-4: any failure to look reads as no base

**Checked.** `stat(...).catch(() => null)`. Holds, in the assertion and not
in admission.

**Changed.** Only `ENOENT` is taken as no base; any other error is thrown.

## gemini-3: a sibling whose path begins with the workspace's

**Checked.** The outside directories were `…/outside` and `r97-outside-*`.
Holds. The reader itself compares by path component and was not wrong.

**Changed.** The conformance outside directory is now
`<workspace>-outside`, and the reader's tests gain a sibling
`<workspace>-other`. Shown failing: with the containment check rewritten as
`file.startsWith(root)`, two assertions and the new unit test fail.

## gemini-4: the overlay and the optional files

**Checked.** Both parts hold. The four optional files are read by the same
closure as the rest and had no case. The overlay's second read is the limit
D-R97-08 already records: reaching it needs a file swapped between the two
reads, which the entry puts out of scope, and codex says the same in its
closing notes.

**Changed.** Four cases added: an acceptance manifest, an observation plan,
a run-requirements part, and a questions part under a linked directory.
The overlay is left as recorded.

## gemini-5 (Windows file links)

**Checked.** A file link on Windows needs Developer Mode or elevation.
Holds as a fact about Windows. R64's tests already rely on it, CI is Linux,
and the directory cases use junctions, which need nothing. **Rejected**:
nothing skips, and a machine without the privilege fails loudly.

## gemini-6: `.` reported as a link out

**Checked.** `inside === ''` returned `escapes` with the link wording; a
unit test asserted it. Holds: the workspace is not outside itself.

**Changed.** The workspace itself is now `unreadable`, "it is not a regular
file". It was refused before and is refused now.

## gemini-7: a blank manifest path

**Checked.** `isNonEmptyString` trims (`validate.ts`), as the pre-check
does, and both answer `empty`. Does not hold. The reviewer marked it low
confidence and named the check that settles it.

## What the reviewers called sound

Both assessed the reader's sequence (resolve both paths, compare by
component, open without blocking, stat and read the one handle) and the
spelled rule as sound under the stated threat. gemini's framing note asks
how the overlay's write behaves for a committed link inside the tree; that
is `materialize` and `writeFiles`, which the entry leaves out of scope, and
`writeFiles` removes what is at the path before it writes.

## How the fixes were committed

Two commits, not one per finding: the reader's change (gemini-6, with
gemini-3's unit test), and the assertions (codex-1 and gemini-2, codex-2,
codex-4, gemini-3, gemini-4, gemini-5's deadline), which share one file and
one helper. Preflight and the full run were made once, on the tree with
both.
