# Triage of the external reviews of R64, 2026-12-07

Two reviews counted, one per family, each on its first run: codex
(`gpt-6-astra`) and gemini (`gemini-4-neon`). No family was rerun.

**Counts.** codex raised 5 findings: 3 hold, 2 hold in part, 0 do not hold.
gemini raised 7: 3 hold, 3 hold in part, 1 is a tradeoff and is rejected, 0 do
not hold. Five were raised by both families. Seven fixes were applied, in
three commits; two findings are recorded for an owner outside this unit.

Each finding was checked against the function it describes by a subagent with
fresh context, given the claim and the file and not who wrote either, and then
by a test wherever the claim predicted behaviour. Where the two disagreed the
test was taken.

| Finding | Claim | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1 | The manifest path is checked as spelled, so a link in the working copy has the host read a file outside it; no size limit; `C:name` passes | both | holds | fixed, f8c6d78; the same reading at admission is recorded for an owner |
| gemini-2 | A commit holding entries the copy skips is scanned and its checks called finished | gemini (codex named it as unsettled) | holds in part: only a submodule is skipped | fixed, f8c6d78 |
| codex-3, gemini-4 | The CLI takes an empty or malformed `security` event as a pass, and throws on `null` | both | holds | fixed, c8abaf1 |
| gemini-7 | Every `no-result` is said to have run out of time | gemini | holds | fixed, c8abaf1 |
| codex-4, gemini-5 | The pre-check's assertion needs no finding from a committed file, no runtime mark or duration, no unreadable report, no escaping path, and names the checks' ids in order | both | holds; one part of gemini-5 not taken | fixed, 8277883 |
| codex-5, gemini-6 | The second family's assertion stops at accepted settings; its wording checks are brittle | both, in part | holds in part | seat mapping added, 8277883; wording checks kept |
| codex-2, gemini-3 | Preflight's choice of registry entries misses an entry that reaches a package through another, and reports zero chosen as success | both | holds in part | not this unit's; recorded for the tooling that owns it |

## codex-1, gemini-1: the manifest is read from outside the workspace

**Checked.** `pathProblems` refused an empty path, an absolute one, and a `..`
segment, and `securityPrecheck` then read `resolve(checkout, manifest)`. A
test that links `linked.json`, and a directory `linked`, to a file outside
the workspace had the pre-check read that file and go on to scan: it failed
with the old code. `C:verify.json` is not absolute to `win32.isAbsolute` and
resolves against the drive's own directory. Nothing bounded the read.

**The consequence is smaller than stated.** The file is parsed as JSON and
only a manifest's problems are reported back, so its bytes are not disclosed;
what a caller learns is whether a path exists and whether it is JSON.
gemini's `/dev/zero` and FIFO cases are the unbounded read.

**Changed.** `readManifest` resolves the workspace and the file through the
file system, refuses a file that is not inside the workspace (`escapes`),
anything but a regular file, and a file over 1 MiB (`unreadable`), and reads
from the handle whose size it checked. A drive-relative path is `absolute`. A
link that stays inside the workspace is still read.

**Options.** (a) Refuse every link, with `lstat` on each segment: stricter,
and it would refuse a link inside the workspace that admission accepts, so the
pre-check and a run would disagree about the same manifest. (b) Resolve and
contain, chosen: it refuses only what leaves the workspace. A replacement
between resolving and opening is still possible for a party that can write
the working copy while the request runs; that party is the operator, and the
limit is recorded in D-R64-10.

**Not this unit's.** Admission reads a run's files the same way
(`packages/api/src/run.ts`, `readArtifact` and `overlayArtifacts`; the same
lexical rule in `validate.ts`). That predates R64 and is a gate this unit
does not change. It is recorded in D-R64-10 for the maintainer to place.

## gemini-2: a commit the copy cannot hold whole

**Checked.** `materialize` skips one kind of entry, a submodule
(`packages/readiness/src/tree.ts`); a link is reproduced, and one that could
leave the copy throws. So the claim holds for submodules and not for links. A
run's base refuses any skipped entry (`workspace.ts`, "holds what a base
cannot"). The pre-check scanned the rest and reported each check finished: a
test with a gitlink committed showed it.

**Changed.** A tree with a skipped entry is refused before any sandbox, with
the code `not-a-base` and the entries named, since no run from that commit
reaches a scan. The `skipped` field, now always empty, is removed from the
result.

## codex-3, gemini-4: the CLI trusts the event's shape

**Checked.** Seven shapes were run through the CLI: `{}`, no checks, checks
that are not a list, `ok: false`, `null`, a null check, and an outcome that
is not one. Each exited 0 or threw. The host refuses a manifest with no
security check, so a pre-check with none is never a real one.

**Changed.** `precheckLines` accepts only a pre-check that ran, with at least
one check, each with an outcome the host reports; anything else is said on
stderr and exits 1. A report that is not an object is printed under `report`
and no longer spread.

## gemini-7: a sandbox that was not provisioned did not run out of time

**Checked.** `scanTree` returns `at: 'provision'` for three reasons, none a
timeout, and `at: 'exec'` for a stopped sandbox and for a scan that could
find nothing. The CLI said "inside its timeout" for all of them.

**Changed.** A check that was not provisioned "could not be run". One that
ran "produced no result (its timeout is N)", which names the limit without
saying it was the cause; the host's own reason follows either.

## codex-4, gemini-5: what the pre-check's assertion did not need

**Checked.** With `findings` set to 0 in the code the entry passed; the
runtime's mark and the duration were not read; no scanner wrote an unreadable
report; no path left the workspace; and the ids were compared to a fixed
string.

**Changed.** The fixture commits one secret outside every dependency tree,
and the secret scan must count exactly one. Each result must be marked as the
runtime's and carry a finite duration. A scanner that exits 3 must be
`unreadable` and not passed. A path that leaves the workspace, as spelled and
through a link, must be refused with no sandbox. The ids are compared to the
manifest's own. Shown failing with each behaviour removed: findings set to 0,
the containment check removed, and an unreadable report called finished.

**Not taken.** gemini-5 asks the entry to go through the HTTP route and the
CLI. Those are covered where they live, in `readiness-route.test.ts` and
`help.test.ts`; the entry asserts the property, which is the pre-check's.

## codex-5, gemini-6: the second family's assertion

**Checked.** The entry ended at `checkStartup` returning the seats. The
host composes seats with `seatedDrivers` (`host/compose.ts`), which the entry
did not call.

**Changed.** The entry now maps the accepted settings with `seatedDrivers`
and requires the second family in the four seats and the first in the
builder's and the spec drafter's.

**Not taken.** A host composed with two real drivers is the Codex driver's
unit's to assert, and `seatedDrivers` is tested there
(`packages/api/test/host.test.ts`). The checks on "What it buys:" and
"What it costs:" stay: that the file says both is the deliverable, and a
check that tolerated any wording would not hold it. This is the tradeoff
gemini-6 names, decided the other way.

## codex-2, gemini-3: preflight's choice of entries

**Checked.** `affectedIds` returns no entry when no registry file quotes a
changed package, and preflight reports that as success. An entry is chosen
when a file quoting the package also quotes its id, or when no file quotes
the id at all; codex's statement that both must be in one file misses the
second case. `first-run-ready.ts` reaches `@olympus-ai/readiness` through
the API and does not quote it, so a change to that package alone does not
choose this unit's entry.

**Outcome.** It holds, and it is not R64's: the change is tooling that
merged to `v2` on its own pull request (#360) and rides in this range.
Preflight is a fast check before the full run, and the full run and CI still
run every entry, so nothing merges on it. Recorded in D-R64-10 for the
maintainer, with a tooling change recommended: add the packages that depend
on a changed one, and treat zero chosen for a changed package as a reason to
say so plainly.

## The framing

gemini said the adversarial question fits the request's boundary and not the
parity between the pre-check and a run, where the better question is which
ordinary repository shapes make the pre-check mislead. gemini-2 and gemini-7
came from that question, and both were fixed.
