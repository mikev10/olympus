# Triage of R74's external reviews, 2026-12-29

Reviews: `2026-12-29-R74-carried-spec-review-codex.md` (gpt-6-sol, counted) and
`2026-12-29-R74-carried-spec-review-gemini.md` (gemini-4-neon, counted), both
of bundle `2026-12-29-R74-carried-spec-review-bundle.txt`, SHA-256
`261f64cb0165498949594dad67646813c470d781e744b657684e48887950a4c6`. Each
reply's SHA-256 matched its manifest's `replySha256` before its header was
added. No family was rerun.

Each finding was checked against the code by a verifier with fresh context,
given the finding's text and the files it cites, and where it could be run, by
a test or a mutation.

## Counts

- codex: 8 findings. Holds: 2 (codex-4, codex-7). Holds in part: 1 (codex-2).
  Holds, documented limit of the tooling change: 2 (codex-1, codex-5). Does not
  hold: 2 (codex-3, codex-8). No defect claimed: 1 (codex-6, the framing).
- gemini: 10 findings. Holds: 3 (gemini-2, gemini-3, gemini-5). Holds in part:
  6 (gemini-1, gemini-4, gemini-7, gemini-8, gemini-9, gemini-10). Does not
  hold: 1 (gemini-6).
- Raised by both: 4 pairs (codex-1/gemini-5, codex-2/gemini-8,
  codex-7/gemini-1, codex-8/gemini-6).

## Table

| Finding | Restatement | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-7, gemini-1 | The held-to-the-lock entry's rewritten draft record fails the outer hash, so the per-file and draft-digest checks are not exercised | both | holds in part | fixed: unit test for the digest check (6bf07e5b) |
| codex-2, gemini-8 | The moved-stack check passes over a base that derives no fact | both | holds in part | issue #551 (amendment) |
| codex-8, gemini-6 | The admission record is read without a local hash check | both | does not hold | rejected |
| codex-1, gemini-5 | `paid-run.ts release --approved` is unauthenticated, keeps no record, and `release` with neither flag exits 0 | both | holds; the unauthenticated override is a documented limit | issue #550 |
| codex-3 | The byte test refuses a part whose values equal the new base's | codex | does not hold as a defect | rejected |
| codex-4 | The registry's `exists` reads any `stat` error as absent | codex | holds | fixed (1cebee30) |
| codex-5 | A killed process leaves `paid-run-lock` | codex | holds, documented limit | recorded in #550 |
| codex-6 | The framing is too broad; the real question is binding to the approved lock | codex | no defect | noted |
| gemini-2 | Check eight has no executable assertion | gemini | holds | fixed (1cebee30) |
| gemini-3 | The nothing-carried entry seats no drafter in run B | gemini | holds | fixed (1cebee30) |
| gemini-4 | `reserve --kind rerun` without a token takes a new hold | gemini | holds in part | issue #550 |
| gemini-7 | A lock listing a path twice passes the file-set check | gemini | holds in part | fixed (6bf07e5b) |
| gemini-9 | Registry assertions name prose; no new bug-fix run carrying a spec is asserted | gemini | holds in part | partly fixed (1cebee30) |
| gemini-10 | Resume parsing is loose on the draft hash and run id; lock reading on the attempt | gemini | holds in part | fixed (6bf07e5b) |

## Findings

### codex-7, gemini-1: the inner hash checks

Checked: the held-to-the-lock entry rewrites `objects/draft/<hash>.json` in
place, so `hashed()` refuses it on the record's own hash before the per-file
and digest checks run. Found: the per-file check is reached by the unit test
(`storeOf({ forged })`) with an intact outer hash; the line
`draftDigest(files) !== draftRef.sha256` was reached by no test. The local
Vault refuses to store a draft record whose files do not hash to their entries
or to its digest, so a store where those inner checks matter is one rewritten
at both the record and the ref that names it, which the review prompt placed
out of scope. Changed: a unit case whose record, attempt and lock all name a
hash that is not the files' digest, refused with its message. The registry
case stays as it is: it asserts what it names, that a rewritten record is
refused.

### codex-2, gemini-8: a base that derives no fact

Checked: `stackMovedProblems` writes the derived facts over the part and
compares bytes; with no fact derived, `withStackFacts` returns the part
untouched and the check passes. Found: this is the test the spec gives for
check nine, applied as written. A suite check over a base with no supported
runner is refused at admission anyway, so the stale command is not run; a run
with only behavioral or command checks is admitted carrying a framework and
command that no longer describe the repository. A partial result (a directory
the runner cannot name) is accepted as drafting accepts it. Not changed:
refusing here changes an acceptance criterion, which is an amendment. Issue
#551 holds the two options and recommends refusing only a field the earlier
base derived, which needs that base's facts on record.

### codex-8, gemini-6: the admission record's hash

Checked: `LocalVault.read` throws when an `admission` or `base-run` ref's bytes
do not hash to the ref, so `vault.read(state.admission)` is held to its hash
as the comment says. `hashed()` exists for the lock and draft kinds, which the
local Vault names by hash but does not re-hash on read. The stub Vault hashes
nothing, and it is a test component. Rejected.

### codex-1, gemini-5, gemini-4, codex-5: `scripts/paid-run.ts`

The tooling change D-TOOLING-48 rode in the range. Checked by reading: any
session can release a hold with `--pr <n> --approved <words>`, as the script's
header and D-TOOLING-47/48 state; the words are not recorded, while
`reserve --approved` records its note; `release --pr <n>` with neither flag
exits 0 when nothing is held, checked outside the lock, which changes nothing;
`reserve --kind rerun` without a token takes a new hold, which the code means
and the usage line allows, while the header and the merge-unit skill show the
token as required; a killed process leaves `paid-run-lock` until a person
removes it, as documented. Not changed here: the script is session tooling,
outside the unit, changed through a tooling pull request. Issue #550 holds the
three that hold.

### codex-3: equal values refused

Checked: a part the drafter laid out itself, over a base that derived nothing,
holding the values a new base now derives, is refused naming every field,
because the runtime would write other bytes. This is the spec's byte test,
recorded as a choice in `docs/decisions/R74.md` and asserted by the unit test.
It fails closed: the person drafts again. Rejected as a defect.

### codex-4: absence read from any error

Checked: `exists` in the registry file turned every `stat` rejection into
absent, so `leftNothing` could pass over a base it could not read. Changed:
only `ENOENT` reads as absent; any other error fails the assertion.

### codex-6: the framing

The reviewer judged the shown mechanisms sound under the stated boundary and
proposed the narrower question (is `{ from }` bound to a person-approved lock
and its bytes, and is nothing else carried). Gemini's item 7 says the same:
`--spec` already admits any bytes, so the value of this unit is provenance.
Both agree with the unit's scope. No change.

### gemini-2: check eight

Checked: no case pre-created `.drafts/<new run id>` for a carried run.
Changed: the person-approved-lock entry plants the directory in the working
copy (refused at `workspace`) and in a base commit only (refused at
`baseCommit`), each leaving nothing. Seen failing: removing the carried clause
from the working-copy check, and disabling the base check, each fails the
entry.

### gemini-3: no drafter in run B

Checked: run B took supplied tests and graph, so only the builder and reviewer
were observed. Changed: B drafts its tests; the entry approves them and drives
B to `integrate:1`, requires the test drafter, test critic, builder and
reviewer each to have been sent a request, and searches every request for the
three marks. A drafted plan is not added: the rig's plan drafting is not part
of this unit's line.

### gemini-7: duplicate lock entries

Checked by a unit case first: a lock naming `run-requirements.json` twice in
place of `questions.json` was read, not refused. The effect is a malformed
lock accepted, not unapproved bytes: the bytes are still the approved draft's.
Changed: the lock's files are taken by path, and their count must equal the
lock's list and the draft's; the case is refused.

### gemini-9: assertions tied to prose

Checked: the fifth-file case named only `mockup.html`; the carried case names
the run to name instead, which is what a person needs; no case had a new
bug-fix run carrying a spec. Changed: the fifth-file case requires the earlier
run's path to the file, and a new bug-fix run naming an earlier run is refused
at `artifacts.spec`. The `spec-draft` task-id test in the source entry is left:
it is how the line names a drafter's task.

### gemini-10: strictness on resume

Checked: resume parsing required a 64-hex lock hash but any string for the
draft hash and any non-empty run id; lock reading required an integer attempt
without a lower bound. Changed: the draft hash is 64 hex, the run id matches
the request's run id pattern, and the lock's attempt is a safe integer from 1.

## Not applied

- #551, the moved-stack check over a base that derives nothing: an amendment.
- #550, the paid-run script: tooling outside the unit.
