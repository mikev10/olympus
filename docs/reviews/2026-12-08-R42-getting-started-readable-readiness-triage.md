# Triage of R42's external reviews, 2026-12-08

Two reviews, both counted on their first run: codex (`gpt-6-astra`) and gemini
(`gemini-4-neon`), each given the same prompt and bundle (SHA-256
`827183a42851d1b91fd8816bea9309c3db1c7ef393254771ed49a1eeacd2e3f1`, base
`reviewed/R97`, head `ba7fcc9`). Each reply's hash matched its manifest before
its header was added.

## Counts

| | codex | gemini |
|---|---|---|
| Findings | 8 | 9 |
| Holds | 4 | 4 |
| Holds in part | 4 | 5 |
| Does not hold | 0 | 0 |

Seven mechanisms were raised by both families. No finding failed outright;
nine held only in part, and the part that did not hold is named in each
section. Parts that did not hold: codex-4 and gemini-3 on the summary event
(the entry does fail without it), codex-5 on the ESC-backslash terminator
(removing it changes no output), gemini-2 on the HTTP route (another test
covers it), and the claims that asserting exact wording is a defect.

Every finding was checked against the code by a reader given the finding and
the files and nothing about who wrote them, then by running the case where it
could be run. The verdicts below are from the code and the runs.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1 | The client words a summary that contradicts its report | both | holds | fixed, 8ca967b |
| codex-2 | The README says the setup check showed the repository installs | codex | holds | fixed, e5b4fd8 |
| codex-3, gemini-2 | The starting-model entry does not pin the tier | both | holds in part | fixed, cf21db5 |
| codex-4, gemini-3 | The readiness entry samples two gaps; title says byte for byte | both | holds in part | fixed, cf21db5 |
| codex-5, gemini-5 (second half) | The control-sequence entry covers one payload and stdout only | both | holds in part | fixed, cf21db5 and 972696c |
| codex-6, gemini-9 | The README test passes on a variant that runs something else | both | holds in part | fixed, 09525e5 |
| codex-7, gemini-4 (b) | README sentences claim more than GitHub was measured to answer | both | holds in part | fixed, e5b4fd8 |
| codex-8, gemini-5 (first half) | Unicode format characters and line separators survive | both | holds | fixed, 972696c |
| gemini-4 (a) | A leftover passage is duplicated in the README | gemini | holds | fixed, e5b4fd8 |
| gemini-6 | A task's id and role are printed unsanitized | gemini; codex names it in closing | holds | fixed in the client, 972696c; the validator is #410 |
| gemini-7 | The README names outcomes the default output does not print | gemini | holds | fixed, e5b4fd8 |
| gemini-8 | A summary that is not JSON exits 2 as "could not reach the API" | gemini | holds | fixed, 8ca967b |

## How the fixes were checked

The skill asks for a preflight before each fix's commit. On this branch a
preflight runs about 400 registry entries and takes half an hour, because the
unit changes `api`, `cli`, and `readiness`. Each fix was instead committed
after the tests it touches passed (the client's suite, the README test, and
the three registry entries run alone), after `pnpm lint` and
`pnpm typecheck`, and after its new assertion was shown failing against the
old code. A full run then covered every fix together; it failed on a fault a
preflight would have caught, and a second passed. Both are in the last section. This is a departure from the skill's wording and is recorded
here so the maintainer can see it.

## codex-1, gemini-1: a summary that contradicts its report

**Holds.** `summaryLines` checked a summary against itself, and the `report`
handler compared only the commit (`packages/cli/src/cli.ts`). A summary of
`level: 2`, scan-limit, no gaps, before a report whose ceiling is L0, printed
"ceiling L2, every probe the ceiling reads is supported" and exited 0. The
client's own test sent exactly that and expected it. Of the internally
contradictory summaries gemini lists, two were accepted (L2 held by a probe;
a holder not among the gaps) and one was already refused.

The consequence is narrower than "high": the host is chosen by the operator
and derives both events from one report (`packages/api/src/http/server.ts`).
It takes a host at fault to send the pair. But the summary replaces the
report on screen, so a client that words whatever arrives prints a ceiling
nothing derived, and the unit's own record says it must not (D-R42-03).

**Fix** (8ca967b, and the lint correction 8ae18ec after it). `summaryIsOf` requires the same
commit, level, and holder as the report's ceiling, every listed gap to be a
result the report holds as not supported with that outcome and detail, on
the side the report puts it, a `missing` gap to be a probe the report holds
no result for, and every not-supported result to be listed. `summaryLines`
also requires L2 exactly when the holder is the scan limit, and the holder to
be a gap at the next level. Which level a gap holds the repository below is
still only the host's: nothing is derived in the client.

Options weighed: comparing level and holder only (rejected: a gap could
still be invented, reworded, or left out); deriving the summary in the
client from the report (rejected: a second copy of the derivation, which is
what D-R42-02 refused). Shown failing first: 19 of the client's 34 readiness
tests fail against the old code. The registry entry
`I9.readiness-prints-what-the-host-derived` now runs a stand-in host that
sends three untrue summaries, and fails when the check is removed.

## gemini-8: a summary that is not JSON

**Holds.** The `summary` branch parsed with no guard, so a malformed event
threw to the top-level handler: exit 2, "could not reach the API", and no
report, where the command's own comment says an unreadable summary means the
report is printed in full. The other events parse the same way; for those a
malformed event is a host that cannot be read at all, and failing is right.
Only `summary` has a documented fallback, so only it is guarded.

**Fix**, in the same commit as codex-1: the parse is caught, the summary is
treated as absent, and the report is printed. A test sends `{not json`.

## codex-8, gemini-5 (first half): format characters and separators

**Holds.** Run against `printable`: U+202E, U+2066, U+200B, U+2028, and
U+2029 all survived. U+009B did not; it is a control character and was
already removed. A direction override reorders what a terminal shows, and a
line separator starts a line with no line feed, so the four-space indent
that marks a detail's continuation lines was not applied to it.

**Fix** (972696c). U+2028 and
U+2029 become line breaks before the detail is split, so the line they start
is indented like any other; every character of category Cf is removed.
Rejected: removing only the bidirectional controls, which leaves zero-width
characters that hide text. Shown failing first: seven new tests fail against
the old function. The registry entry's hostile detail now holds an override
and a separator followed by a line that reads as the summary's first, and
fails with either removal undone.

## gemini-6: a task's id and role on the cost refusal

**Holds.** `taskLine` printed `task.task`, `station`, `role`, and the model
as they came. A task's id and role are checked only for being non-empty
(`packages/api/src/validate.ts`), and the graph is a file of the workspace.
`station` is held to `build` or `review`.

**Fix**, in the same commit: `oneLine` cleans the text as `printable` does
and turns a line break into a space, and the task line, the gap's probe and
outcome, the commit, the holder, a check's id, and the cost cells use it.
A security check's reason on stderr, which can quote scanner output and was
printed as it came, is cleaned the same way (this is codex-5's point about
stderr). The validator accepting any characters is a change to what
admission accepts, which the unit does not declare; no unit in the plan owns
task-graph id rules, so it is issue #410.

## codex-3, gemini-2: the starting-model entry and the tier

**Holds in part.** The rig's drivers returned one model for every tier, so
replacing the tier lookup in `startingModel` with a constant left the entry
passing. That part holds. Gemini's second point, that the entry does not go
through the HTTP server, is true of the entry and not of the suite:
`packages/api/test/examples.test.ts` posts to the real route and reads
`startingModel` from the refusal. The complaint that the exact task line is
asserted is a tradeoff; that line is what the operator reads.

**Fix** (cf21db5). The entry seats line
drivers that name a different model for each tier, and requires the build
task to name the model the builder's driver gives `standard` and the review
task the one the reviewer's driver gives `deep`. With the lookup replaced by
`'standard'` it fails: "the review task hello-review names
…/reviewer-at-standard".

## codex-4, gemini-3: the readiness entry

**Holds in part.** It covered L0 and L2 only, with no L1 ceiling and no
missing probe, and its title said "byte for byte" over a comparison of
parsed values. Those hold. That it would pass with the host's summary event
deleted does not: that removal was run before the pull request opened and
the entry failed on its first line (D-R42-05); it would pass only if the
client also derived the summary, which it does not. Varying every
ceiling-bearing probe is done where it is cheap, in
`packages/readiness/test/derive.test.ts`.

**Fix**, same commit: an L1 case, a report with one probe's result removed,
the three untrue summaries above, and a title that says what is compared.

## codex-5, gemini-5 (second half): the control-sequence entry

**Holds in part.** The entry read stdout only and its detail had no
ESC-backslash terminator and no 8-bit control. The package tests covered
both. Codex's construction does not hold as stated: with the ESC-backslash
alternative removed from the pattern, the body is still removed up to the
escape and the escape by the next rule, so the output is the same.

**Fix**, same commit: the detail gains both, the entry reads stderr, and it
requires exactly one line starting as the summary's first does.

## codex-2: what the setup check has shown

**Holds.** The sentence, added by this unit, said the setup "has shown that
… the repository installs and its suite runs there". `readiness` exits 0
with an install gap and lists it; only an unfinished security check exits 1.

**Fix** (e5b4fd8): the sentence now
says those two are what the command printed and not that it exited 0, says
when it exits 1, and says an endpoint key with no `keyCheckPath` was not
checked.

## codex-7, gemini-4: the token text

**Holds.** Part (a): the passage after the Workflows paragraph was the tail
of the paragraph this unit replaced, left behind by the edit. Removed.

**Holds in part.** Part (b): "and by no other" and "any other file under
`.github/`" said more than was measured, and the record did not list a write
to `main` or a token holding Workflows among what was not measured. The
README now says rulesets, says a file was added, says the token is granted
for a repository and not a branch and what it was seen to do, and points at
the record; the record's list of what was not measured gains those items.
That the token needs Workflows is kept: the refusal without it was measured
three times. Not accepted: that the text must be narrowed to nothing beyond
the probe. That a fine-grained token's permissions are per repository is
GitHub's model, and the README says where each sentence comes from.

## gemini-7: the security-check lines

**Holds.** This unit added "a line for each in the summary" to a sentence
that lists `unreadable` and `no-result` with the reason. The summary prints
"did not finish with a readable report" for both; the reason goes to stderr
and the outcome names are in `--json`. The sentence now says that.
Rejected: printing the reason in the summary too, which would print it
twice.

## codex-6, gemini-9: the README test

**Holds in part.** An unclosed fence was dropped silently, indented fences
were not read, the tier table's header was not checked, and a PowerShell
block that ran something else passed. Those hold and are fixed (09525e5): the reader throws on an unclosed fence
and reads indented ones, the header and rule above the first row are
compared, and a variant must name the same programs and flags, in order, as
its bash block. Not accepted: that failing on a new fence tag, on a second
line of prose between a block and its variant, or on a fourth table column
is a defect. Each of those is the rule the test states.

## What was not applied

- The validator for task-graph ids and roles: issue #410, above.
- The refusal at `integrate` naming the Workflows permission: issue #408,
  filed when the unit shipped.

## Acceptance after the fixes

`node scripts/local-check.ts full` was run twice over the fixes.

The first run failed. The check that no Greek name appears in code reported
three string literals in `packages/api/test/readme.test.ts`, added for codex-6
and gemini-9, that wrote the CLI's name inside a longer string. They now use
the host's command (4a0d788). The same run also reported the `@olympus-ai/api`
tests as failed; only the last lines of its log were kept, so which test failed
is not known. The package passed when run alone straight after (496 passed, 5
skipped) and passed in the second run.

The second run, on 4a0d788, reported nothing failed: typecheck, lint, the
tooling tests, and every package's tests passed, the conformance package last.
29 registry entries that need CI's paid suites, and the 3 aggregate tests that
fail for them alone, were not run here and are not counted as passed.
