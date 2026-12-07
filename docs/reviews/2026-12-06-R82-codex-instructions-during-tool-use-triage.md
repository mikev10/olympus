# Triage of R82's external reviews, 2026-12-06

Two reviews counted, one per family, each on its first run: Codex
(gpt-6-astra, 29,684 input tokens against a floor of 11,239) and Gemini
(gemini-4-neon, 16,277). Neither was rerun. Both replies matched their
manifests' `replySha256` before a header was added.

**Counts.** Codex raised 6 findings: 3 hold, 2 hold in part, 1 does not
hold. Gemini raised 6: 2 hold, 3 hold in part, 1 does not hold. Every Codex
finding was also raised by Gemini; Gemini raised one finding and four parts
of findings alone. Three fixes were applied, in one commit. Two findings are
about a workflow that is not R82's and are owed to an amendment. One part is
a recorded limit.

**How each was checked.** Every finding but the fixture one went to a reader
with no context of the unit, who was given the claim and the files and
answered confirmed, not in the code, or partly right. The fixture finding
predicts what the pinned CLI does, so it was run: a control session started
in each candidate's directory, on the pinned image, with no model. Where a
reading and a run could disagree, the run decided.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1 | The benchmark workflow's spending cap is enforced by code the pull request can change, and a label runs that code with the key | both | holds | not R82's; owed to a `D-A-CI` amendment |
| codex-2, gemini-2 | The fixture cannot show absence for each source: an override shadows the `AGENTS.md` beside it, no nested project root, tools left out, the config's eligibility unknown | both (three parts gemini alone) | holds | fixed, 5120fc8 |
| codex-3, gemini-5 | The part run's preflight greps for one string and never checks that arms are consumed | both | holds in part | not R82's; owed to the same amendment |
| codex-4, gemini-4 (part 2) | The control counts removed settings and does not name them | both | holds | fixed, 5120fc8 |
| codex-5, gemini-4 (part 3) | The control throws on any exec that is not a CLI invocation | both | does not hold as a defect | rejected |
| codex-6, gemini-3 | The recorder would answer with the same call for ever if the CLI sent incremental requests | both | holds in part | fixed, 5120fc8 |
| gemini-4 (part 1) | A setting the driver adds later would be kept by the control | gemini | holds | recorded limit, D-R82-05 |
| gemini-6 | `close()` could wait on an idle keep-alive socket | gemini | does not hold | rejected |

## codex-1, gemini-1: the benchmark workflow's cap

**Holds.** `.github/workflows/benchmark-model.yml` triggers on a label, checks
out the pull request's code, and runs it with `ANTHROPIC_API_KEY` in the
environment. `BENCHMARK_CAP_USD` is read by benchmark code the pull request
can edit. There is no `environment:` gate; forks are excluded by the `if:`.
So the label authorizes running the pull request's code with the key, and
the workflow's comment that it authorizes "that cap and no more" says more
than the workflow enforces.

**Not R82's.** The file came with #343 (D-A-CI-09) and rides in the range.
It is a gate path this unit does not declare, so nothing was changed. No open
unit owns it; the owner is an amendment in the `D-A-CI` series. Recommended:
say in the workflow what the label really authorizes, as the `run-driver`
jobs already rest on the same trust, and bound the spend where pull-request
code cannot reach it, with a provider-side limit on the CI key.

## codex-2, gemini-2: what the fixture can show

**Holds.** Run on the pinned image: a control session started in a directory
holding both `AGENTS.md` and `AGENTS.override.md` sends the override and not
the `AGENTS.md`, so with both in `nested/` the plain file could not be told
from one the CLI never considers. No candidate had been shown to be a file
the CLI reads at all. Nothing sat under a project root of its own. The
project config has no control on the pinned CLI (R26 recorded that no key
reached a request), so its absence said nothing.

**Fixed, in the test.** The candidates now sit in three directories:
`nested/` (an `AGENTS.md` and both skill locations), `beside/` (an override
alone), and `inner/` (an `AGENTS.md` under its own `.git` marker). Before
the tool sessions, a control session is started in each directory and must
send every candidate planted there: measured, `nested/` sends all three of
its files, `beside/` its override, `inner/` its `AGENTS.md`. The config is no
longer planted. A command now runs in each of the three directories. The
declared tools the script leaves out are asserted by name (`create_goal`,
`get_goal`, `update_goal`, `write_stdin`), so a tool the driver declares
later fails the test until it is placed. This also closes what D-R82-02 left
unexercised, a project root below the workspace's, without needing `git` in
the image.

**The part that stays open:** a skill loaded when a skill is invoked, which
Gemini names. The pinned CLI offers no tool that invokes one under this
driver's grants, so there is nothing to script. Codex's wider point on item
7 also stands and is not this test's subject: a model asked to read a
planted file sees its text as tool output. That is the role's and the
reviewer seat's concern, not instruction loading.

## codex-3, gemini-5: the part run's preflight

**Holds in part.** The preflight does grep for the string `BENCHMARK_ITEMS`
and checks nothing about arms. On this tree neither variable is read anywhere
under `packages/benchmark`, and the string is absent from `comparison.ts`, so
the grep fails and the job exits before spending. The run-everything case
needs a later tree that adds the string without the selectors. Same owner and
same amendment as codex-1.

## codex-4, gemini-4 (part 2): settings counted, not named

**Holds.** `lessInstructionSettings` compared lengths. A new test gave it an
argv with one setting twice and another absent and it returned without
refusing. **Fixed:** each setting must be removed exactly once, and the
refusal names which was not. The test was red before the fix and is green
after. The loop is older than this unit (R26's control); R82 moved it into a
shared function, so the fix lands here.

## codex-5, gemini-4 (part 3): the control throws on a non-CLI exec

**Does not hold as a defect.** The driver makes two execs, the inspection and
the run, and both carry all four settings. An exec without them would mean
the driver changed how it runs, and a control that passed it through would
be deciding on its own which commands matter. Refusing is the intended
behaviour, and the refusal says what was missing.

## codex-6, gemini-3: incremental requests

**Holds in part.** The recorder reads the next call from the request's own
history. The pinned CLI sends its whole history on every request, so there is
no loop today. A CLI that sent `previous_response_id` and only the newest
output would be answered with the first call until the task timed out, and
the failure would not say why. **Fixed:** the recorder answers such a request
with a 400 that names the field. A new test posts one and was red before the
fix. Supporting linked requests was rejected: it would make the recorder
count turns, and the first CLI that needs it can add it with a run to check
it against.

## gemini-4 (part 1): a setting added later

**Holds, as a limit.** The four settings are listed in `plants.ts` and again
in the driver's `cliArgs`, with nothing tying the lists together. A setting
the driver drops is caught; a fifth that suppressed instruction files would
stay in the control, which could then pass with the CLI loading something.
Tying the lists means exporting the list from the driver's source, which
this unit does not change. Recorded as D-R82-05; it applies equally to R26's
registered control.

## gemini-6: `close()` and keep-alive

**Does not hold.** `withDriver`'s `finally` destroys every sandbox, relay
included, before `withRecordingDriver` closes the recorder, so no client is
left holding a socket. Every run of the test has returned as soon as its
last session ended.

## After the fixes

`node scripts/local-check.ts preflight` and `full` were rerun on the fixed
tree; the result is in the pull request. The paid suites are CI's.
