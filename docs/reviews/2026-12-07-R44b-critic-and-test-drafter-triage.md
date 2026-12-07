# Triage of the external reviews of R44b, 2026-12-07

Two reviews, both counted: `2026-12-07-R44b-critic-and-test-drafter-review-codex.md`
(gpt-6-astra) and `…-review-gemini.md` (gemini-4-neon). No family was rerun.
Gemini's first start sent nothing: the runner was started from another
checkout and refused before sending. Its one real run counted.

**Counts.** Codex: 5 findings; 3 hold, 2 hold in part, 0 do not hold.
Gemini: 6 findings; 4 hold, 2 hold in part, 0 do not hold. Three mechanisms
were raised by both families. Each finding was checked against the code by a
session with no part in writing it, and each fix below by a test that failed
before it.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| gemini-1, codex-2 | The reader takes the one fenced block and discards the text around it, so a clean block quoted from the draft hides findings written after it | both | holds; codex-2's prose-only case holds in part | fixed, 87fcc1e, for every construction with a second answer; the prose-only case is a known limit, documented, owner R19's reading rule (D-R44b-09) |
| codex-3 | A key written twice loses a finding: the last value wins | codex | holds | fixed, 87fcc1e |
| codex-1 | Check names are repository text handed to the test drafter, a channel around its black box | codex | holds in part | known limit, owner A-R44-02 (D-R44b-03); raised to the maintainer |
| codex-4, gemini-4 | The above-L2 test never checks the grant the drafter is called with, and its negative case accepts any error | both | holds | fixed, 1cdcfa7 |
| gemini-2 | A part's result name joins every item with no length check, and is written after the money is spent | gemini | holds | fixed, 2dff19e |
| gemini-5 | Both arms over items no critic reads gives an empty critic arm that reads as run | gemini | holds | fixed, 057056f |
| gemini-3a | A check skipped or neutral on the base counts as reported | gemini | holds as described; a tradeoff | rejected, with the reason |
| gemini-3b | The handed list is cut at 500 in sorted order, so earlier names crowd out later ones | gemini | holds in part | known limit, owner A-R44-02 with codex-1 (D-R44b-11) |
| codex-5, gemini-6 | The paid job's workflow is not in the bundle | both | holds | no change here; D-A-CI-10's part of it has had no review, raised to the maintainer |

## gemini-1 and codex-2: text around the block

**Checked.** `answerOf` split the message on three backticks and, with three
parts, returned the middle one. For gemini-1's message, a fenced
`{"findings": []}` followed by an unfenced object holding a finding,
`readCriticResult` returned readable and clean. A test with that message
failed before the fix. A drafter controls the draft, so it can plant the
block the critic quotes. gemini-1 also said a fence need not start a line;
that held too.

**Fixed.** A fence is now a line of its own (three backticks, then `json` or
nothing), the message holds exactly two, and text outside the block that
writes the `findings` key in quotes makes the answer unreadable. The
registry entry `I5.critic-answer-is-its-one-fenced-block` now drives
gemini-1's message through the real line as its first attempt: it is
recorded unreadable and the draft goes back. The 16 answers of the committed
result are still all read, 15 clean.

**Chosen over:** requiring the block to end the message, which refuses two
of the 16 real answers and still reads a refusal written before the block;
and refusing any brace outside the block, which refuses a critic that quotes
code. Structured output at the driver is the stronger design and a contract
change; it is not a review fix.

**What remains, and is not fixed.** codex-2's message objects in prose and
answers with an empty list in its block. No rule of form separates that from
an explanation followed by a clean answer. The reader's comment and
D-R44b-09 now say what clean means: the answer holds no finding, not that
the text around it raised none. A critic that answered with the empty list
alone was always read so.

## codex-3: a key written twice

**Checked.** `{"findings":[one finding],"findings":[]}` parsed to an empty
list and passed the one-key check. A test failed before the fix.

**Fixed.** `repeatsAKey` walks the answer's text and refuses any object that
writes a key twice, at any depth, an escaped spelling of the key included.
The answer is then unreadable, so the draft goes back. This fault was in the
reader before this unit; it is fixed here because this unit changed what the
reader accepts.

## codex-1: check names as a channel

**Checked.** It holds that the names are text the repository's CI chose, up
to 255 bytes each and 500 of them, and that below the third autonomy level
they reach the test drafter in a run that is not narrowed. It does not hold
that this is the implementation the tests will judge: at `test-design` no
build has run, and the names are read on the base commit, which the builder
of this run cannot write. What can cross is text about the repository as it
stood, written by whoever controls its CI.

**Outcome.** A known limit, already recorded (D-R44b-03) under a decision
the maintainer confirmed (A-R44-02) with this rule stated. The reviewer's
remedy, opaque identifiers or a separate step that selects checks, is a
contract change. It is raised to the maintainer in the report, not built.

## codex-4 and gemini-4: the above-L2 test

**Checked.** The test read the recorded decision and the run's narrowed
state, never the request's grant; its negative case accepted any `Error`.

**Fixed.** The request above L2 must carry the narrowed tools (`Read`), the
one at L2 the role's own (`Read`, `Write`), and the refusal must be the
narrowing refusal naming `test-critic`. Network and autonomy are not on a
task request, so they are not asserted there.

## gemini-2: the result's name

**Checked.** The 20 item ids of corpus v3 join to 300 characters, over the
255 a file name may hold, and the file is written after every call.

**Fixed.** The arms and items part of the name is sorted and refused over
150 bytes when the plan is read, before any call.

## gemini-5: an empty critic arm

**Checked.** `held` threw only when the other arm was absent.

**Fixed.** Asked for by name over items no critic reads, the critic arm is
refused. With no arm named, the run is the other arm's alone and its record
says so.

## gemini-3a: skipped and neutral runs count as reported

**Rejected.** The unit's entry holds a plan to checks "reported on the base
commit", and the test says so on purpose. A job skipped by a path filter on
the base is a check the repository has, and may run on the change. Refusing
it would send back plans that are right. Whether a check then reports
decisively is read after the merge, where a silent one is `missing`.

## gemini-3b: the cut at 500

**Known limit.** The cut shortens what the drafter is told, never what the
gate accepts: `unreportedChecks` reads every run. A repository with more
than 500 reported checks gets a list that says how many of how many. The
size of the text is the limit codex-1 names. Owner: whoever takes codex-1's
question.

## codex-5 and gemini-6: the workflow

**Checked.** `.github/workflows/benchmark-model.yml` is not in this bundle:
D-A-CI-09 and D-A-CI-10 merged to `v2` before the base tag. The R82, R83 and
R84 bundles of 2026-12-06 hold the file with D-A-CI-09's job. None holds
D-A-CI-10's change (the corpus read from the request, and the no-model check
before the paid step). **So that change has had no external review.**

**What the questions asked come to, read against the file by its author,
which is not a review.** The cap, the repetitions and the tier are the
workflow's and are not read from the request. The request is parsed by a
script that holds each value to a pattern before it is written to the job's
environment, so a value cannot add a line there. The job runs the pull
request's own code with the model credential, so a labelled pull request
could change the code that holds the cap: the label authorizes that pull
request's code, as `run-benchmark` always has, and only a maintainer adds
it.

**Outcome.** No change here; a workflow is a gate path this review did not
see. Raised to the maintainer: D-A-CI-10's change should be put in front of
a reviewer.
