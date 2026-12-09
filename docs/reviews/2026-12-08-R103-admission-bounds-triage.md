# Triage: R103 external reviews, 2026-12-08

Two reviews, both `counted`, no reruns:
`2026-12-08-R103-admission-bounds-review-codex.md` (gpt-6-astra, 43,691 input
tokens against a floor of 22,627) and
`2026-12-08-R103-admission-bounds-review-gemini.md` (gemini-4-neon-medium,
through the subscription, 34,052 against the same floor). Each reply's SHA-256
matched its manifest's `replySha256` before its header was prepended.

Every finding was checked against the cited code by a subagent with fresh
context, given the finding's text and the files and not told who wrote them,
and every one that predicted behaviour was then run.

**Counts.** Codex raised 7: 5 hold, 2 hold in part, none do not hold. Gemini
raised 7: 3 hold, 3 hold in part, 1 does not hold as stated. Both families
raised 4 of them (codex-3/gemini-1, codex-5/gemini-2, codex-7/gemini-3,
codex-1/gemini-7). 9 fixes were applied on the branch, 1 finding is recorded with
R104, which owns it, and 2 parts were rejected with reasons.

| Finding | Restatement | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-3, gemini-1 | A path named `draft` is skipped for slots that are never drafted | both | holds, introduced by R103 | fixed, 053cd54 |
| codex-1, gemini-7 | With a zero file id the identity falls back to the path, which misses a hard link or a case variant | both | holds, depends on the file system | fixed, 6c07b8a |
| codex-5, gemini-2 | Concurrency, early stop, retention, the overlay, each counted slot, the early return, and a single-file duplicate are unasserted | both | holds in part (one sub-claim does not hold) | fixed, 3b2bc5e and the conformance commit; retention stays unasserted |
| codex-7, gemini-3 | `message.includes('spec')` cannot fail | both | holds | fixed, conformance commit |
| codex-4 | A sparse list (`new Array(1)`) passes as a list of names and admits no file | codex | holds, older than R103, direct call only | fixed, 903c38f |
| codex-6 | The case probe reads any error as "keeps case" | codex | holds | fixed, conformance commit |
| codex-2 | The count allocates in proportion to the input, and unknown part keys each produce a problem | codex | holds in part | rejected in part: the allocation is linear in input the caller already holds; the per-key problems are cut off by the early return |
| gemini-5 | Spec parts inherited through the prototype are read but not counted or validated | gemini | holds in part: they are read and held to the workspace, and not counted | fixed, 72e157d |
| gemini-4 | A throw from `writeFiles` mid-overlay leaves the base | gemini | holds, older than R103 | known limit, owned by R104 |
| gemini-6 | The assertions require the count and the bound in the message, and the fixture list is hardcoded | gemini | holds in part | fixture list fixed in the conformance commit; message requirement rejected |

## codex-3, gemini-1: `draft` skipped where nothing is drafted

**Checked.** `admitArtifacts` passed every single-file slot through a helper
that skipped the path `'draft'`, but only the task graph and the observation
plan are ever drafted. Before R103 (a776f30) every other slot read its path as a
file. Run with `admitRun`: `verificationManifest: 'draft'` returned
`{ ok: false, problems: [] }`, and `acceptanceManifest: 'draft'` and
`specParts.questions: 'draft'` were admitted with the artifact silently dropped.
`artifactCount` excluded `'draft'` for every slot as well. Reachable over HTTP.

**Fixed (053cd54).** `'draft'` is skipped only for the task graph, when it is
drafted, and the observation plan, both in `admitArtifacts` and in
`artifactCount`. Test first: each of the five other slots named `'draft'`,
with no such file, is refused as `unreadable` at that slot. It failed before the
fix with an empty problem list.

## codex-1, gemini-7: an identity that falls back to the path

**Checked.** With `ino === 0n` the identity was `path:<realpath>`. A hard link
has its own real path, and on a case-insensitive mount `realpath` need not
normalize case, so either is admitted as a second file. No file system here
gives a zero id. The duplicate check is new in R103, so this regressed nothing.

**Options.** Keep the path fallback and record the limit; or refuse a file whose
file system gives no id. Refusing fails closed: a file admission cannot tell
apart from another name for itself is not admitted on its spelling alone. A file
system with no file ids then refuses every run on it, and the refusal says why.

**Fixed (6c07b8a).** The reader returns `identity: null` for a zero id, and
admission refuses that file as `unreadable` with the reason "its file system
gives it no file id, so another name for the same file could not be found". The
test (`packages/api/test/admission-file-id.test.ts`) makes the handle's id zero
for one file name. It failed before the fix: the reader returned a path
identity, and admission admitted the file.

## codex-5, gemini-2: what the assertions do not reach

**Checked, sub-claim by sub-claim, against the tests that existed.** None
failed with reads unbounded, the early stop removed, unparsed bytes kept, or the
overlay buffering everything. None failed with `acceptanceManifest` or
`observationPlan` dropped from the count; the spec parts were counted only as a
group. None failed with the early `return` after `too-many` deleted, since
every excess name was valid. One sub-claim does not hold: duplicate checking
limited to the two lists fails the unit test that names `specParts.security`
again. But no conformance case named a single-file slot twice.

**Fixed (3b2bc5e), unit tests in `packages/api/test/admission-read-bounds.test.ts`.**
`readWorkspaceFile` is wrapped to count reads started and the most in flight at
once:
- a request over the count reads no file;
- at most four files are read at once, and more than one;
- after the byte bound is passed, no read starts beyond the three still in
  flight;
- every slot a request can name is counted, each slot shown separately;
- a request over the count with 306 empty names gets exactly one answer.

Each was shown failing when its property was broken, one change at a time:
- concurrency set to 64: two tests fail;
- the early stop removed: one fails;
- the count removed: three fail;
- the early `return` removed: one fails;
- the observation plan dropped from the count: one fails.

**Fixed in the conformance commit:** a conformance case names the verification
manifest again as the acceptance manifest.

**Not asserted, and recorded.** Whether the spec's and tests' bytes are let go,
and whether the overlay holds one file at a time, are properties of memory that
no test here observes. They rest on the code as read (D-R103-08).

## codex-7, gemini-3: the `'spec'` substring

**Checked.** Every duplicate refusal's message begins with the second name's
location, `artifacts.spec[N]` or `artifacts.acceptanceTests[N]`, so the check
could not fail. In the linked-directory case the first name is `real/part.md`.

**Fixed (conformance commit).** Each case carries the first name it expects,
and the assertion requires the message to contain it quoted. The check was then
shown failing on a message that leaves out the first name.

## codex-4: a sparse list

**Checked and run.** `admitRun` with `spec: new Array(1)` was admitted with a
supplied spec of no files: `forEach` in `artifactProblems` and `flatMap` in
admission both skip the hole. This predates R103, since the old reading skipped
holes too. Only a direct call can produce it, because JSON has no holes. It sits
at the seam R103 built: the count counts the hole as a name, and the reads skip
it.

**Fixed (903c38f).** `artifactProblems` walks each list by index, so a hole is
refused as `empty` at its index. The test (a list of one hole, and a list with a
hole in the middle) failed before the fix.

## codex-6: the case probe

**Checked.** `.then(() => true, () => false)` reads any error, `EACCES`
included, as "this file system keeps case", and the case check is then skipped.

**Fixed (conformance commit).** Only `ENOENT` means the file system keeps case;
any other error is thrown.

## codex-2: what the count allocates

**Checked.** `Object.values(specParts).filter(...)` allocates in proportion to
the parts object. That object is input the caller has already allocated, and
over HTTP the whole body is at most 64 KiB (`packages/api/src/http/server.ts`),
so the count multiplies nothing. The second half does not hold: once the count
is over, `artifactProblems` returns before the per-key loop, so unknown keys do
not produce a problem each.

**Rejected,** for those reasons. Nothing changed.

## gemini-5: spec parts on the prototype

**Checked and run.** `specParts: Object.create({ security: 'x' })` is not seen
by validation or the count, which read own properties, but admission read
`parts.security` through the prototype. The inherited path is still read through
the workspace reader and refused like any other, so nothing leaves the
workspace. It is read without being counted. This predates R103 and needs a
direct call, since JSON has no prototype.

**Fixed (72e157d).** Admission reads a spec part only where the request holds it
as its own field, the same set validation checked and the count counted. The
test (an inherited part naming a missing file is not read) failed before the
fix.

## gemini-4: a throw while the overlay writes

**Checked.** `overlayArtifacts` writes per file now. A throw from `writeFiles`
(`ENOSPC`, `ENOTDIR`) propagates, and `admission` does not catch it, so the
base stays on disk. Before R103 one `writeFiles` call at the end did the same,
unguarded. What R103 changed is that writes begin before the later artifacts
are checked; the base is discarded on every problem the overlay returns.

**Known limit, owned by R104** ("An error while admission reads the base is a
refusal that leaves nothing behind", #400). Its entry names this read: "it
copies the run's artifacts over it ... None is wrapped, so when one throws, the
error leaves `startRun` and the base stays on disk". Fixing it here would build
R104.

## gemini-6: brittleness

**Fixture list: holds, fixed (conformance commit).** `FIXTURE_FILES` in the
conformance file, and the same list in the unit test, are now read from
`ARTIFACTS`. A file added to the line fixture then moves the at-bound controls
with it, instead of failing them.

**The message: rejected.** The done-when requires each refusal to name its
bound. The count refusal also names the count, so a reader knows how far over
the request was, and the assertion holds the message to both. Loosening an
assertion so that a rewording passes it is the opposite of what an assertion is
for.

## Framing (item 7)

Both families said the question was the right one. Each added the same
qualification: the stated bounds are bounds on what is admitted, not on peak
reads or memory, and the assertions observed outcomes rather than how the reads
were made. The new read-instrumented tests answer that for reads. Memory stays
unasserted, as recorded. Both also noted that the caller of the overlay was not
in the bundle; it is the subject of gemini-4.
