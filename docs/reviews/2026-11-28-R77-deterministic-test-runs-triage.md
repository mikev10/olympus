# Triage of the R77 reviews, 2026-11-28

Two reviews, both counted on their first run; no rerun was made.

- **codex** (gpt-6-astra): 5 findings. 4 hold and 1 holds in part. 0 do not
  hold. 2 fixed, 1 fixed in the part that holds and rejected in the rest, 2
  recorded as a known limit owned by issue #284.
- **gemini** (gemini-3.1-pro-preview): 2 findings. 1 holds, 1 holds in part.
  1 fixed with codex-5, 1 rejected with its reason.
- **Raised by both families:** one mechanism, the age of a stopped
  container (codex-5 and gemini-1), from opposite sides.
- **Where they disagree:** Gemini judged the decision order sound. codex-1
  found it was not, and codex-1 held.

Each finding was checked against the code by a reader given the finding and
the files and nothing about who wrote either, and then by a test where one
could be written.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A place is claimed before its record is stored, so an earlier entry can appear behind a later one, and a retry after a crash keeps the abandoned place | codex | holds | fixed, 4ebc0ab |
| codex-2 | The age inspected is not the age at removal: a container restarted and stopped in between is removed while fresh | codex | holds; the window needs a restart nothing in the runtime makes | known limit, #284 |
| codex-3 | Thirty minutes of being dead does not prove the owner is gone | codex | holds; it is the entry's own rule | known limit, #284 |
| codex-4 | A failed sweep resolves, and a deleted `globalSetup` fails no test | codex | holds in part: the second half | second half fixed, cb22e19; first half rejected |
| codex-5 | An unreadable finish time falls back to the creation time and permits removal | codex, gemini | holds | fixed, d77c5ce |
| gemini-1 | A `created` container's age rests on a year-1 date parsing as no time | gemini, codex | holds | fixed with codex-5, d77c5ce |
| gemini-2 | A warning on `docker ps`'s stdout would keep a network as in use | gemini | holds in part: the test is loose, the cause does not occur | rejected |

## codex-1: a decision was recorded in two steps

**Checked.** `#storeInOrder` in `packages/vault/src/local/vault.ts` made the
numbered directory, named the hash inside it, and only then stored the
record. `readDecisions` dropped a place whose record was not stored yet. The
independent reader traced both constructions and confirmed them: writer A
claims place 1 and pauses, writer B finishes at place 2, a reader gets `[B]`,
A finishes, and every later reader gets `[A, B]`. And after a crash, a retry
of the same bytes took a third place while `new Set` kept its abandoned
first. It also confirmed that the concurrent test sorted its result before
comparing, so it checked that nothing was lost and not the order.

**Consequence.** Narrower than "high" suggests, and real. In the first
construction a reader taking the latest of equal times gets B both before and
after, so no status flips; what breaks is that a list a reader was given
later gains an entry in front. The second is #259 itself by another road: a
retried write is the later write and was listed earlier, so with equal times
the earlier decision reads as the latest. A retry needs the same bytes,
which needs the same `occurrence`; the runtime draws a fresh one per write,
so nothing does this today.

**Fix.** A decision is recorded by one rename. The record is stored first
under a pending mark, its place is prepared as a directory under a name no
reader lists, and that directory is renamed onto the next number. A rename
of a directory that is not empty onto a taken number is refused, measured as
`EPERM` on Windows and `ENOTEMPTY` on Linux. `readDecisions` lists a
decision once its place exists and not before, reads no place past a missing
number, and refuses a place that holds anything but one hash. Details and
what was rejected are in D-R77-08.

The first version of the fix also refused a place whose record was gone
from the store, and the full run failed on `I5.nightly-rate-drift-is-found`:
the nightly integrity job removes a record and reads this list to report
the change. Such a place is now passed over, as it was before the review,
and the missing record stays the re-hash's finding (5f4b6bd).

**Chosen over** a lock around writes and reads, and over a frontier that
stops at the first unfinished place: with either, one writer that stops
blocks every later one.

**Tests.** Three new cases failed on the old code: a stopped writer's
decision is not listed and its retry is listed last; an old record stays
listed while it is recorded again; a place that is empty, names no hash,
or holds two names is refused. A fourth reads the list
continuously while 24 writers run and requires every read to be the start of
every later one. It passed on the old code too: the pause it needs did not
happen in one process. It is kept as a guard and is not the evidence for the
fix.

## codex-2 and codex-3: age stands in for the owner being gone

**Checked.** Both describe `sweepLabelled` as it is. It inspects a
container's state and finish time once and then runs `docker rm` without
`--force`; the daemon refuses only a container running at that moment, so
one restarted and stopped in between is removed. And a network is judged by
having no member and by its creation time alone. The label's value names the
provider, not a run. The independent reader confirmed both.

**Consequence.** Neither removes a running container or anything
unlabelled. codex-2 needs another session to start and stop, within the few
milliseconds between two commands, a container that has been dead for thirty
minutes; the provider never restarts a container it stopped. codex-3 needs a
live process to stall for thirty minutes between creating a network and
joining it, or between stopping a proxy and reading its log.

**Outcome: known limit, owned by issue #284.** The entry defines a leftover
by state and age ("exited, dead, or created and stale"), and that is what
was built. Docker has no removal conditional on a finish time, so a second
inspect narrows codex-2 and cannot close it, as the reviewer says. Closing
either means the label carries an owner a sweep can test for life, which
changes what the label says and is more than a review fix. Recorded in
D-R77-08.

## codex-4: the sweep's failure, and its wiring

**Checked.** `packages/sandbox/test/sweep-setup.ts` catches every error and
writes to stderr. No test named `globalSetup` or the setup file, so removing
the line from a config failed nothing. The independent reader confirmed
both, and called the first a judgment about intent.

**Second half: holds, fixed.** A claim with no assertion that fails when it
is deleted is the gap the project's rule on capability claims exists for.
`packages/sandbox/test/sweep-wiring.test.ts` reads every vitest config in
the workspace and fails for a package that can reach the sandbox and does
not name the setup. Shown failing by deleting the line from one driver's
config.

**First half: rejected.** D-R77-07 stands. The sweep is housekeeping before
tests, not a check: nothing passes because of it, and a suite that needs
Docker fails on its own without one. Failing the setup would fail every
Docker-free test in twelve configs on a host with no daemon. The same new
file pins the behaviour: with no daemon to ask, the setup resolves and
writes one line saying nothing was swept.

## codex-5 and gemini-1: the age of a container that ran

**Checked.** `Math.max(madeAt, timeOf(finished) ?? madeAt)` applied to every
eligible state. For `created` that is right, and it worked because Docker's
year-1 date parses to a negative number that `timeOf` rejects, which is
gemini-1's coupling. For `exited` and `dead` it meant a finish time that did
not read was replaced by the creation time, so an old container with an
unknown end could be removed, which is codex-5 and contradicts the file's
own rule that what cannot be read is kept.

**Fix.** `deadSince(status, created, finished)`: a `created` container is as
old as its creation and its finish time is not consulted; any other is as
old as its end, and with no end that reads it has no age and is kept as
`unreadable`. Shown failing by restoring the fallback.

## gemini-2: a warning on stdout

**Checked.** The membership test is `members.stdout.trim() !== ''`. The
Docker CLI writes warnings to stderr, and the command's exit code is checked
first. If stdout ever did carry one, the network would be kept, never
removed.

**Outcome: rejected.** The described cause does not occur, and the failure
it would produce is the safe one.

## What neither review covered

Gemini answered items 6 and 7 and left items 1 to 5 without an answer of
their own. Codex answered every item but 5 under its own heading. Both
called the framing right; Codex added that two properties need definitions,
the moment a decision is recorded and what proves an owner is dead. The
first is now defined by the fix to codex-1. The second is issue #284.

## The bundle

`2026-11-28-R77-deterministic-test-runs-review-bundle.txt` is committed, and
its SHA-256, `07a450a2172fcd7c3dae73b0d66bc857fb065c56c55596281e6d3528cf52a02c`,
is the one named in the prompt's first paragraph.
