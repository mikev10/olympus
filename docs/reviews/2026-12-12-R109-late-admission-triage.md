# Triage of R109's external reviews, 2026-12-12

Two reviews, both `counted`, of the bundle
`2026-12-12-R109-late-admission-review-bundle.txt` (SHA-256
`0abf2cba44e9dda30b190da032009a51f3cbe00b80851e103f061f50a220f373`, base
`80207e1` `reviewed/R104`, head `eb08702`): Codex (`gpt-6-astra`, 7 findings)
and Gemini (`gemini-4-neon-medium`, 6 findings, of which gemini-4 and gemini-5
carry three separate claims each, triaged one by one). No rerun was made.

Each finding was checked by a subagent with fresh context, given the finding's
text and the files it cites and not who wrote them, and then against the code
and, where it could be run, by running it. The verdicts are the triage's.

**Counts.** Codex: 7 findings; 2 hold, 4 hold in part, 1 does not hold
(codex-3). Gemini: 12 claims in 6 findings; 9 hold, 3 hold in part, none fail
to hold. Raised by both families: 5 pairs (codex-1/gemini-1,
codex-2/gemini-1, codex-5/gemini-3, codex-7/gemini-4a, codex-4/gemini-5a).
Fixed now: 11 fixes covering every finding that holds; codex-4's remainder
gets no change; codex-3 does not hold. Nothing is left to another unit except
the residual noted under fix A.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | a discard, and its marker, act on the run's path, not the directory admission made: a same-id replacement can be moved or recorded | both (gemini-1) | holds; needs a hand removal while admission is alive | fix A |
| codex-2 | start-up checks a marked directory's identity once, then retries the move for a second without checking again | both (gemini-1) | holds; same precondition | fix A |
| gemini-1 | the two above, as one finding | both | holds | fix A |
| gemini-2 | a file system with no birth time (birth time 0) reduces identity to device and inode | gemini | holds in part: the same-tick argument does not (the recorded directory outlived the whole admission); the zero birth time does | fix B |
| codex-5 / gemini-3 | the marker's own removal is outside the catch: one held marker aborts start-up | both | holds | fix C |
| gemini-6 | `leftLine` writes the directory and reason raw, and sits between `attemptLine` and its comment | gemini | holds; low (the store is the runtime's, mode 0700) | fix D |
| gemini-5a | nothing asserts the start-up line: deleting the log call leaves everything green | both (codex-4) | holds | fix E |
| codex-4 | with no `log` option the start-up leftovers go unreported | both (gemini-5a) | holds in part: the host always passes `log` (`host/main.ts`), and every other line of the service follows the same optional sink | the asserted line is fix E; no change to the sink |
| codex-6 | the drafted run's record is never faulted, so custody cleared after the rubric goes unnoticed | codex | holds in part: a drafted run here writes one rubric, not several; the missing case is real | fix F |
| codex-7 / gemini-4a | the expiry case has two seconds of wall clock before admission checks the candidate | both | holds in part: a lapse does not fail the assertion, it passes it vacuously (the early expiry write throws before the base exists) | fix G |
| gemini-4b | the in-flight admission is awaited at its record with no race against its settling: a refusal hangs the entry to its timeout | gemini | holds | fix H |
| gemini-4c | the Windows hold's probe takes any rename error as a hold, and renames outside the store | gemini | holds; consequence is a misleading failure, never a false pass | fix I |
| gemini-5b | the late-write entry never checks `.discarded/`: a discard that moved the copy aside and kept it passes | gemini | holds | fix J |
| gemini-5c | no throw but a Vault write is tried while the base is held | gemini | holds in part: "rename succeeded, removal failed" is covered by the package test; the non-Vault throw is not | fix K |
| codex-3 | a directory without write permission can still be renamed on Unix, so the POSIX hold fails the entry falsely | codex | does not hold | none |

## codex-1, codex-2, gemini-1: a directory made again under the same run id

**Checked.** `discardRun` and `markLeft` (`packages/api/src/workspace.ts`)
compare nothing against what admission made: custody in `run.ts` is a
boolean, and the first identity read is inside `markLeft`, after every
rename has failed. `renamedAside` retries for about a second without looking
again at what is at the path. `takeMarked` checks identity once, then calls
the same retrying move. Every scenario needs the run's directory removed by
hand while admission or the start-up is acting on it, and an admission of the
same id writing a base inside the window; `snapshotBase` refuses with
`BaseExists` otherwise. Narrow, but the consequence is the one the unit
promises never happens: a directory that is not the discard's, moved and
removed.

**Fix A, chosen.** Admission reads the identity of the directory and base it
made the moment it takes them, and custody carries it. Every move a discard or
the start-up makes checks that identity before each attempt, and after a move
reads what it moved and puts it back if it is not the one recorded; a marker
records the identity admission made, never one read after the failure, and
only while the directory is still that one. Rejected: a per-run lock across
processes (both reviewers' full answer). The store has no lock anywhere, and
none can be added in this unit without a design no unit owns; the check, move,
verify and put-back leave no case where a directory not the discard's is
removed. What remains is a few microseconds between the check and the move in
which a replacement, made after a hand removal, is moved and then put back; an
admission writing into it in exactly that instant gets an error of its own,
loudly. Recorded as a known limit in D-R109-08.

## gemini-2: birth time zero

**Checked.** `identityOf` stores `birthtimeNs` as it comes. On this host
(NTFS) it is real. Where a file system reports none, it is 0 and identity is
device and inode alone, which ext4 and XFS reuse. The finding's second
argument, that a replacement made in the same clock tick shares the birth
time, does not hold: the recorded directory existed for the whole admission
before the replacement could be made.

**Fix B.** A birth time of 0 proves nothing, so a directory whose identity
carries one is not recorded (named for a person, `by-hand`), and a marker
carrying one is not one a discard writes.

## codex-5, gemini-3: the marker's own removal

**Checked.** `await rm(markPath, { force: true })` is after the `try` in
`takeMarked`; `force` hides only a missing file (run: `EBUSY`, `EPERM` and
`EACCES` still throw). The rejection leaves `removeDiscarded`, which has no
catch, skips every later marker and the sweep of copies, and fails `listen`.

**Fix C.** The marker is removed through the same retrying removal as a
copy; one it cannot remove is returned beside the others and the start-up
goes on.

## gemini-6: the start-up line

**Checked.** `leftLine` (`packages/api/src/http/server.ts`) interpolates the
directory and the reason as they are; `attemptLine` below it flattens control
characters, and its comment now sits above `leftLine`. A run id cannot carry
a control character, but a name under `.discarded/` and an error message
quoting it can. Reaching it needs write access to the runtime's own store.

**Fix D.** `leftLine` flattens both as `attemptLine` does, and moves above
`attemptLine`'s comment.

## gemini-5a and codex-4: the start-up line is not asserted

**Checked.** Both cases in `I5.a-failed-discard-is-named-and-removed-at-host-start`
let the hold go before the service starts, so the start-up removes everything
and prints nothing; replacing the log call with a bare `await` leaves the
registry green. codex-4's wider claim, that the report is silent with no
`log`, is true of an embedding that passes none, and not of the host, which
always passes one; the request-attempt line has the same optional sink, by
the service's rule that it writes to no stream itself.

**Fix E.** The refusal case starts the service once while the directory is
still held and asserts the one line naming it, why, and that it is tried
again; then lets it go, starts again, and asserts it is gone. No change to the
sink.

## codex-6: the drafted run's record

**Checked.** The drafting fixture drafts only the spec, so admission writes one
rubric; codex-6's "each rubric invocation" has nothing to fault. But no case
faults `recordAdmission` after a drafted run's intent and rubric, so custody
cleared after the rubric would pass.

**Fix F.** A case faulting a drafted run's record, asserting that the intent
and the rubric were written first.

## codex-7, gemini-4a: the expiry case's two seconds

**Checked.** The candidate is planted two seconds from its window's end. If
those two seconds pass before admission first checks the candidate, it is
marked expired there, before any base exists: the faulted write is reached,
the Vault's error is thrown and nothing is on disk, so the entry passes while
the late write was never tried. Not a flaky failure, a silent loss of the
case.

**Fix G.** Every case asserts the base was on disk when its faulted write was
made, which turns a lapse into a failure, and the expiry case's margin is
widened so a slow host does not lapse.

## gemini-4b: the in-flight admission

**Fix H.** `thrownAndLeft` awaits the record or the admission's settling,
whichever is first, and fails with the outcome if it settles first.

## gemini-4c: the Windows probe

**Fix I.** The probe takes only `EBUSY`, `EPERM` or `EACCES` as a hold, and
moves within the store's root, under a name no run can have.

## gemini-5b: copies under `.discarded/`

**Fix J.** The late-write entry, and the package test's successful discard,
assert `.discarded/` holds nothing.

## gemini-5c: a throw that is not the Vault's

**Fix K.** The late-write entry gains a case in which the readiness scan
throws while the base is held.

## codex-3: the POSIX hold

**Does not hold.** Run in `node:24-slim` as uid 1000: a directory of mode
0o500 renamed into another parent fails with `EACCES`, because its `..` entry
must be rewritten (rename(2)). A discard's move is always into `.discarded/`,
another parent, so the hold holds; the release's `chmod` never meets a moved
directory. No change.

## Fixes applied

One commit each, on `unit/r109`, each after `node scripts/local-check.ts
preflight` passed on it with the entries it touches named. Each new or
changed check was shown failing against the old behaviour, by putting that
behaviour back, before it was trusted. Two preflights failed first on
`packages/api/test/cost-bound.test.ts` timing out at 5 s with other lanes
running, a package no fix touches here; each passed rerun.

| Fix | Commit | Files | Shown failing against |
|---|---|---|---|
| A | `5870651` | `api/src/workspace.ts`, `api/src/run.ts`, `api/test/discard.test.ts`, D-R109-08 | a move that does not look at what is at the path: the 7 new cases and the 2 existing start-up replacement cases fail; the sweep ignoring `.kept`: the put-back case fails |
| B | `a887852` | `workspace.ts`, `discard.test.ts` | birth time 0 taken as proof: both new cases fail |
| C | `9e590af` | `workspace.ts`, `discard.test.ts` | the marker removed by a bare `rm` outside the catch: the new case fails |
| D | `84fea3b` | `api/src/http/server.ts`, `api/test/left-line.test.ts` | the line written raw: the line-break case fails |
| E | `8fd7f29` | `conformance/src/registry/late-admission.ts` | the start-up's call with its log line dropped: the entry fails, printing `[]` |
| F | `1e35979` | `late-admission.ts` | custody let go right after the rubric is written: the drafted record case fails, base on disk |
| G | `41bdd62` | `late-admission.ts` | the candidate's window already closed before admission: the entry fails, "the run's base was not on disk when markCandidateExpired failed", where before it passed |
| H | `c0efe1e` | `late-admission.ts` | an in-flight admission that refuses before its record: the entry fails in 5 s with the refusal, where before it would wait the 120 s timeout |
| I | `c95da33` | `late-admission.ts` | none: a stricter probe; the real hold on this host still counts as held, three runs of three |
| J | `2d1d63b` | `late-admission.ts`, `discard.test.ts` | a discard that keeps its copy and returns null: the entry and two package cases fail |
| K | `6ed517b` | `late-admission.ts` | custody let go when the readiness scan throws: the new case fails, base on disk |

**Fix A grew past its line.** Putting back a directory moved by mistake can
itself fail; left as it was, the start-up's sweep would then remove a
directory that was not the discard's. The fix keeps such a directory under
`.discarded/` with a `.kept` file beside it, which the sweep skips and names
for a person. Re-verified against the limits: inside the unit's scope, no
contract or gate-path change; `discardRun` takes what admission took, and
`leftLine` is exported beside `attemptLine`, both in `@olympus-ai/api` only.

The entry `I5.admission-leaves-no-base-when-a-vault-write-throws` now names
the readiness scan in its title beside the Vault writes (fix K).
