# Triage of the external reviews of R60, 2026-11-28

Two reviews, both counted on their first run; no family was rerun.

| Family | Model | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|---|
| codex | gpt-6-astra | 4 | 3 | 1 | 0 |
| gemini | gemini-3.1-pro-preview | 5 | 5 | 0 | 0 |

Two findings were raised by both families (codex-1 with gemini-1, codex-2
with gemini-2), so the nine are seven distinct findings. All seven describe
the code. Two were fixed. One is a known limit with an owner. One belongs to
a rule this unit does not change and is filed as #286. One is a decision
this unit recorded, left for the maintainer. Two are rejected.

Every finding was checked by an agent with fresh context that was given the
claim and the files and nothing about who wrote them, and by running the
case where one could be run. gemini's reply numbers nothing; its findings
are numbered here in the order they appear.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1 | A test can read the report's path from the runner's arguments, write a report of its own, and end the process | both | holds | known limit, owned by the pending entry `I3.runner-process-loads-only-base-code` (M3), whose reason now names it |
| codex-2, gemini-2 | A declaration with `command` is a behavioral check, judged on its exit code, so a file that does not load is accepted as failing | both | holds; not this unit's rule | #286 |
| codex-3 | With no supported framework, or suites that cannot be enumerated, the drafter's stack facts are used | codex | holds in part: the behaviour is as described, and it is D-R60-01's third choice, not an oversight | maintainer's decision; recommended as built |
| codex-4 | An acceptance check declared `passes` is accepted on exit code 0 with no readable report | codex | holds | fixed, 6166ab4 |
| gemini-3 | For a property check, `failed !== (check.onBase === 'fails')` is always false | gemini | holds; the line is R25's, and harmless | rejected |
| gemini-4 | `(result as Partial<typeof result>).tests` is a cast | gemini | holds as a description | rejected |
| gemini-5 | `command as unknown as readonly [string, ...string[]]` is a double cast | gemini | holds | fixed, a032ed4 |

## codex-1, gemini-1: the report can be written by the test

**Checked.** `execCheck` (`packages/api/src/verification.ts`) puts the
report's path in the runner's arguments and reads the file back from the
same sandbox; nothing authenticates what the file holds. The construction
was run against pytest 8.4 in a container, with the runtime's own
invocation: a test module that reads `--junitxml=` from `sys.argv`, writes a
report naming itself with a `<failure>`, and calls `os._exit(1)` as it
loads. The process exited 1 and the file held the forged report, which
`junitOutcomes` reads as `assertion-failed`.

**The consequence.** A drafted test that does this is recorded as having
loaded and failed when no case ran. Before this unit the same test needed
only `os._exit(1)`: the base was judged on the exit code. So the gap is not
new and is not wider; the report tells a test that cannot load from one
that fails, and does not make a hostile test honest. D-R60-01's first
choice recorded this before the code was written.

**Outcome: known limit, with an owner that is counted.** Closing it needs
evidence the test's process cannot write: a writable mount only the runner
can reach, or a runner in a process of its own. Both are sandbox contract
changes this unit does not declare. The pending registry entry
`I3.runner-process-loads-only-base-code`, owned by M3, already holds the
runner's process; its reason now names the report (ca419a0). gemini's three
proposed resolutions were each checked: a mount the test cannot write is the
contract change above; an environment variable scrubbed before the test runs
is not something a runner offers, since the runner and the test share a
process; and reading standard output is the channel D-R60-01 rejected,
because a test writes to it.

## codex-2, gemini-2: `command` chooses the check's kind

**Checked.** `buildManifest` (`packages/api/src/declarations.ts`) makes a
declaration with `command` a behavioral check. `execCheck` reads no outcome
for that kind, and `baseMismatches` holds only acceptance checks to the
report. A behavioral check declared `fails` is accepted on a non-zero exit.
The registry's own drafting fixtures are behavioral checks judged that way.

**The consequence.** As described. It is also how a drafted behavioral
check was judged before this unit, and A-R60-01 kept `command` as the
drafter's on purpose: it says how the product is run, and a command the
runtime did not write has no runner whose report could be read. The critic
and the approver still read the draft.

**Outcome: not a review fix; filed as #286.** The base rule for a
behavioral check is not among this unit's deliverables, and each way to
tighten it changes what a check must show on the base. Refusing `command`
for a file the framework would run was considered and not applied: it
narrows the route without closing it, since a file the framework's pattern
does not match stays open, and it removes a choice A-R60-01 confirmed. #286
also carries the same reading in a property check's base rule, which the
unit's pull request had already noted.

## codex-3: the drafter writes the facts the base does not give

**Checked.** `stackFacts` returns no fact when the base declares no
supported framework, and no directory when suites cannot be enumerated;
`composeRunRequirements` then keeps the drafter's value, and
`withStackFacts` keeps the drafter's bytes when no fact was derived.

**The consequence.** The reviewer reads this as failing open. It is what
the spec drafter did for every field before this unit, so nothing is handed
to the model that it did not already hold; what changed is that a base
which gives a fact no longer leaves it to the model. A-R60-01 decided this
for the test directory and rejected refusing, because refusing would end
drafting on every repository with no test yet. D-R60-01's third choice
extended it to the framework and the test command for a base with no
supported framework, and says it is the maintainer's to overrule. Where
suites cannot be enumerated, an acceptance check over that base is refused
later as unbound, so the drafter's directory can only carry a behavioral
check.

**Outcome: left as built, for the maintainer at the merge gate.**
Recommended: keep. The other option is to refuse a drafted spec on a base
with no supported framework, in `draftingProblems`; it is fail-closed in the
strict sense and ends drafted behavioral checks on such a repository, the
rig's hello fixture among them.

## codex-4: a check declared to pass needed no report

**Checked.** `baseMismatches` applied the report only to a declaration of
`fails`. The unit's own test asserted that exit code 0 with `tests: null`
was accepted. D-R60-01's sixth choice had left it so.

**The consequence.** A guard whose runner exits 0 without running a case is
accepted as holding on the base. The finding is right, and the choice was
the weaker one: the report is already there, and "a report the runtime
cannot read never shows a test passed" is the same rule as for a failure.

**Outcome: fixed (6166ab4).** An acceptance check of either declaration is
held to the report: every named test loaded, and failed where declared to
fail or passed where declared to pass; no readable report is `suite-count`.
Shown failing first: the unit test expected `['suite-count']` and got `[]`
against the old rule, and the registry entry
`I5.test-that-did-not-load-is-not-a-failure-on-the-base` gained a case, a
guard that calls `process.exit(0)` as it loads, which ran to `integrate`
with the fix removed. The other option, leaving `passes` to the exit code,
is what was there; reverse by restoring the `onBase === 'fails'` condition
in `baseMismatches`. D-R60-04 records it.

## gemini-3: a comparison that is always false for a property check

**Checked.** True of `baseMismatches`: for a property check `failed` is
set from the declaration, so the comparison after it never fires, and
`propertyBaseCause` above it decides. `git blame` gives the line to R25
(809dac5), not to this unit.

**Outcome: rejected.** It is not a defect: the property branch is decided
before it. Restructuring R25's code is not a review fix of R60.

## gemini-4: a cast to read a field an older record may lack

**Checked.** The cast is there, and `loadCause` treats `undefined` as no
report.

**Outcome: rejected.** The reviewer's resolution is to make
`CheckResult.tests` optional. That field is required so that omission is not
representable, which a type fixture asserts; making it optional to avoid one
cast would weaken the contract for every writer. The cast is at the one
place a record written before the field can be read, and it fails closed.

## gemini-5: a double cast after a dynamic check

**Checked.** The cast was there.

**Outcome: fixed (a032ed4).** `isArgv` is a type predicate holding the same
check, and the cast is gone. No behaviour changed.

## Coverage

codex left item 5 without an answer of its own. gemini left items 3, 5, 6
and 7 empty, so it said nothing on what fails open, on which mechanisms are
sound, or on whether the question was the right one. codex answered item 7:
the framing is right and stronger than the code supports, since the code
does not authenticate execution evidence against the code that produces it,
and the retry's one fact is by construction one bit a test can make depend
on the repository. Both points are accepted as stated. The first is
codex-1. The second is A-R19-11's standing limit, which this unit holds to
and does not widen: the registry entry asserts the retry carries that part
and nothing else.
