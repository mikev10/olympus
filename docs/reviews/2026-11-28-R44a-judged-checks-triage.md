# Triage of the external reviews of R44a, 2026-11-28

Two reviews. Codex counted on its first run. Gemini counted on its fourth:
two runs were cut off at the output limit with no reply, at the model's
default thinking level, and a third was refused for want of credit before
anything was read. The runner was changed between the second and the fourth
(D-TOOLING-26, D-TOOLING-27), and every attempt is kept beside the reply.

| Family | Model | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|---|
| codex | gpt-6-astra | 4 | 4 | 0 | 0 |
| gemini | gemini-4-neon | 3, and a note on the framing | 4 | 0 | 0 |

Two findings were raised by both families (codex-3 with gemini-3, and
codex-2 with gemini's note on the framing), so the eight are six distinct
findings. All six describe the code. Five were fixed. One is a limit of the
mechanism, recorded with an owner, and the drafter's role was changed for
it.

Every finding was checked by an agent with fresh context that was given the
claim and the files and nothing about who wrote them, and by running the
case where one could be run.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A drafted command may name a program that reads an operand as code, such as `awk`, over a file that merely exists | codex | Holds | Fixed, 9044186 (registry case in 6a89e23) |
| codex-2, gemini on the framing | Exit 40 shows the script chose its exit, not that it loaded or saw the behavior absent | both | Holds | Known limit, owned by R44b; the role's wording fixed, e538da0 |
| codex-3, gemini-3 | `undefined` can be shadowed by a binding that holds an object | both | Holds | Fixed, a8f78f8 |
| codex-4 | The base-record stop case never resumes over a record that does not hold | codex | Holds | Fixed, 6a89e23 |
| gemini-1 | The check for a file of the base follows a linked directory | gemini | Holds | Fixed, dcc983d |
| gemini-2 | The grant and rejection stop cases do not show the stop fired or the decision was written | gemini | Holds | Fixed, 6a89e23 |

## codex-1: a program that reads an operand as code

**Checked.** `isDraftedCommand` took any bare program name and held each
operand to its spelling, and the operand loop in `readTestDraft` took any
operand that was a drafted test or a regular file of the base. Nothing said
what the program does with an operand. Run in a scratch directory: with a
file named `BEGIN{exit((getline<"later")>0?0:40)}` present,
`awk 'BEGIN{exit((getline<"later")>0?0:40)}' checks/probe.txt` exits 40 while
`later` is absent and 0 once it exists. The path that decides the exit is
never an operand.

**Consequence.** The construction needs a file of that name in the base,
which a test drafter cannot write and cannot see. So it is not a route a
drafter can take alone. It is still a command the rule accepted whose
outcome a later builder decides, which is what the rule exists to refuse.

**Changed.** The program is one of `node`, `python`, `python3` (with a
version), `sh` and `bash`: each runs its first operand as a script file and
hands the rest to it as arguments. The first operand must be the declared
test's own path. `awk`, `sed`, `perl`, `env`, `xargs`, and another file put
before the test are each refused, in the unit test and, for `awk` and
another file first, in the registry entry.

**Chosen over** a grammar for each program, which the reviewer proposed: a
closed list of programs that share one grammar is the same guarantee with
nothing to keep in step. Reverse by adding a program to the list, with the
proof that it runs its first operand as a file.

## codex-2, and gemini on the framing: what exit 40 shows

**Checked.** For a behavioral check declared to fail and carrying
`failsWith`, `baseMismatches` reads the exit code and nothing else. A script
that wraps a failing `require` in a catch and exits 40 is accepted, and so
is one that exits 40 at once. Both reviewers are right, and both say closing
it is outside this unit: it needs a runner the runtime owns, or a critic
that reads the script.

**Consequence.** The rule separates a check that chose its exit from one
that crashed. It does not show the check loaded what it tests or saw the
behavior absent. D-R19-24 already recorded that no argument vector the
runtime does not own can prove execution; this unit narrowed the accident
and left the limit.

**Changed.** The drafter's role told it to "catch what fails and call the
exit yourself", which invites exactly the catch both reviewers describe. It
now says to exit 40 only once the product was run and the behavior seen
absent, to catch the failed check and only that, and not to catch a file or
module that fails to load or a setup step that fails.

**Recorded, not built.** A rubric point for the test critic, that a
commanded test exits 40 only for the behavior it checks, is R44b's: the
critic is on this unit's out-of-scope list. D-R44a-04 names R44b as the
owner. A runtime-owned runner stays where the out-of-scope list puts it.

## codex-3, gemini-3: a shadowed `undefined`

**Checked.** `isUniformPrimitive` returned true for the text `undefined`.
Run: with `const undefined = { value: 1 }` in scope, `Object.is` of an equal
object and that binding is false, so `toBe(undefined)` fails where
`toStrictEqual(undefined)` passes. The change is a weakening the new rule
hid. The fresh-context check called this partly right only because the
branch has other conditions too; the defect is as both reviewers say.

**Changed.** `undefined` is no longer one of the primitives the rule takes.
`true`, `false` and `null` are reserved words and stay. A test in both
framework suites shows the change reported, and it failed before the fix.

## codex-4: a resume over a base record that does not hold

**Checked.** The stop case used a draft whose base result satisfies its
declaration, so a resume that found the record and skipped judging it would
have passed. The runtime does judge it: `baseRunDraft` sets the stored
reference and the loop reaches `judgeBase` on its next pass. The finding is
about the assertion, as the reviewer said.

**Changed.** The matrix gains the same stop over a probe that does not load.
The resume must send the first attempt back by its base run with the cause
`did-not-load`, seat no critic on it, and bring the second attempt to its
gate.

## gemini-1: a file reached through a linked directory

**Checked.** `isFileIn` called `lstat` on the whole path, which declines to
follow the last component alone. The base is copied with its links kept
(`copyTree`, `verbatimSymlinks`), so it can hold a linked directory. A path
through one named a file under another spelling than the one a change to it
is reported by, so the builder could change what the command runs with no
protected-path touch.

**Changed.** `regularFileIn` in `workspace.ts` refuses a path with a linked
parent, using the walk `linkedParent` already does for writes. A unit test
over a real linked directory failed before the fix and passes after.

## gemini-2: whether the commit stop fired

**Checked.** The grant and rejection cases asserted only that the call
reported no effect, then the state after a resume. Nothing showed the commit
wrapper threw, or that the decision was written first. A refusal earlier in
either function would have looked the same.

**Changed.** The wrapper counts its stops. Each case now asserts one stop
and that the decision, `approval-granted` or `approval-rejected`, is in the
run's record before the resume.

## What the reviews did not see

`docs/benchmark/v2-deterministic.json` was regenerated after the bundle was
sent (D-R44a-03): the `assertion-tightened` control passes and the tier's
false refusals fall from 1 of 6 to 0 of 6. It is a recorded result and no
code. Neither reviewer was shown it.

Neither reviewer answered the prompt's items on language escape hatches and
configuration beyond a line. That is recorded in each review's header and is
not read as clearance.
