# Triage of R68's external reviews, 2026-11-28

Two reviews. codex (`gpt-6-astra`, 42,264 input tokens against a floor of
21,743) was `counted` on its first run. gemini's first run was `FAILED`: HTTP
402, prepayment credits depleted, no reply, kept as
`-review-gemini.attempt-1.run.json`. Its rerun, after the maintainer added
credit, was `counted` (`gemini-4-neon`, 29,661 input tokens). Each reply's
SHA-256 matched its manifest's `replySha256` before its header was added.

**Counts.** codex raised 1: it holds. gemini raised 6: 4 hold, 1 holds in
part, and 1 is its answer on the framing, which holds as a description and
changes no code. No finding failed to hold outright. Both families raised
one of the same findings. Five fixes were applied, all to test code, and
none changes the registered title or the driver.

Every finding was checked by a subagent with no context from this session,
given the claim and the files and not told who wrote the code, and then
against the code or a run here. Where a run was possible, the run decided.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-2 | The baseline and the planted case run under one session in one container, so state kept from the first could hide a load in the second | both | holds | fixed, f9e8954 |
| gemini-1 | A request tagged with another session is left out of the comparison, and the control is read by a substring match | gemini | holds | fixed, 2456d2e |
| gemini-3 | The framing suits a runtime control more than a regression test, and asks nothing about the runner changes in the bundle | gemini | holds as a description | no code change; recorded |
| gemini-4 | `awaitsToolCall` throws on a `null` body, and re-answers with the tool call if anything follows the result | gemini | holds in part | second half fixed, 85732ab; first half not reachable |
| gemini-5 | `followsTheRead` is three substrings, and the control is split by content, not order | gemini | holds | fixed, a9f6752 |
| gemini-6 | A missing `--setting-sources` reads as a wrong first argument | gemini | holds | fixed, f278999 |

## codex-1, gemini-2: one session, one container

**Checked.** Both runs of `sent()` used the same task id, so the same
session id, in the harness's one sandbox, and the control used a fresh
session id. The driver passes `--no-session-persistence`
(`packages/drivers/claude-code/src/driver.ts`). A probe here listed what one
task leaves in the container outside the workspace: the CLI rewrites
`/tmp/claude-home/.claude.json`, a backup of it, and a plugin store file,
with that flag set.

**What holds.** The CLI keeps state in its home between runs in one
container. The pinned CLI caches nothing about instruction files there that
the probe could see, so the bypass both reviewers construct needs a future
CLI. A future CLI is what this assertion exists to catch.

**Fix.** The planted workspace is in a second sandbox that holds its plants
before any session runs in it, which is the position a later seat is in. The
unplanted workspace keeps the first. The two installations differ in one
field, `device_id` inside `metadata.user_id`, which the CLI draws per home.
Options checked: (a) one container with the CLI's home deleted between runs
draws a new id as well and leaves the deletion list to rot; (b) planted
first, then the plants removed, mirrors the bypass, since a load cached in
the first run would repeat in the second and compare equal; (c) two
sandboxes with that one field set aside. (c) was taken. The id must be 64
hex characters and occur exactly once in a request, or the request is
refused, so nothing else can ride on the replacement. With the flag deleted
from the driver the assertion still fails at request 1.

## gemini-1: requests outside the task's session

**Checked.** `requestsFor` throws for a messages request naming no session
and returns those naming the task's, so one naming a different session was
in neither list. The control filtered `h.recorded` by
`body.includes(controlSession)`. A probe showed a task sends two requests
today, both under its own session.

**Fix.** The assertion now takes every request the endpoint received while
a run was in progress, whatever session it names, for both workspaces and
for the control, and requires that at least one of the control's names its
session. `requestsFor` is unchanged: the other assertion that uses it is out
of this unit's scope.

## gemini-3: the framing

**Checked.** The prompt's adversary controls workspace files, and the
workspace under test is the assertion's own fixture. The bundle carried the
review runner's changes from two tooling pull requests merged since the
base, and the prompt named them in one sentence with no question of their
own.

**What holds.** Both observations are accurate. The question the prompt
asked, how the assertion could pass while a file reaches the session, is
the one the reviewer's part (a) restates, and both families answered it.
Part (b), a benign CLI change that makes the test hang or fail, produced
gemini-4 and gemini-5. The reviewer found the runner's changes sound and
reported nothing against them.

**Outcome.** No code change. The next prompt for a unit that adds an
assertion and no runtime control should ask both halves, and should give
any tooling change riding in the range a question of its own.

## gemini-4: `awaitsToolCall`

**First half, not reachable.** `JSON.parse('null')` returns `null` and
`request.tools` would throw. The endpoint calls `awaitsToolCall` only when
`sessionOf(body)` returned a session, and `sessionOf` returns `undefined`
for a body that is not an object with `metadata`. No request can reach the
throw. Nothing was changed for it.

**Second half, holds.** The function looked for a result block in the last
message only. A CLI that sent a message after the result would be answered
with the same call again, until the task's wall clock ended it. That fails
closed, and it would fail for a reason unrelated to the property.

**Fix.** The endpoint answers with the call only while no message in the
request holds a result for the recorded call id.

## gemini-5: `followsTheRead` and the control's split

**Checked.** Three `includes` over the raw body, and `beforeRead` was every
control request for which that was false. codex's assessment names the same
predicate as weaker than a structural check and found no bypass through it.

**Fix.** `followsTheRead` parses the request and requires one block: a
`tool_result` for the recorded call id, not an error, whose content holds
the file's marker. The control's requests are split where that first
appears, in the order received, and there must be at least one before it.

## gemini-6: the flag's index

**Checked.** `indexOf` returning -1 made `cmd[flag + 1]` the first argument,
which is not `''`, so the assertion failed with a message about the wrong
thing. It never passed wrongly.

**Fix.** The index is asserted to be found first, with a message that names
the missing flag.

## After the fixes

`node scripts/local-check.ts preflight` passed on each fix before its
commit. The assertion passes on the final tree, and fails with
`'--setting-sources', ''` deleted from `runTask`. The registered title is
unchanged, so no gate path was touched by a review fix.
