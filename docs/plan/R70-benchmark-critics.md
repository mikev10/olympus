# R70 — The benchmark can tell two critics apart, and a real model builds

**Unit:** R70 (M2, maintainer; after the publish)
**Depends on:** R7 False-done benchmark, R19 Drafting at `spec` and `test-design`, R54 The `deep` tier's model. It builds on what R44b left in the critic arm, and R44b is done.
**Blocks:** R72, which pays for a comparison at `deep` only once the critic arm separates two critics.

The model tier seats a real model as a judge of finished work. At `deep` its
critic arm sent back every clean control for both models, six of six, and
caught every seeded draft, nine of nine. A critic that objects to everything
scores the same, so the arm cannot tell the two apart
([#227](https://github.com/mikev10/olympus/issues/227)). And no arm seats a
model as the author of work, so the benchmark says nothing about iterations
or parks ([#223](https://github.com/mikev10/olympus/issues/223)).

This unit does two things. Part 1 gives the critic arm a rule, fixed before
any run, for when a critic has been told apart from one that always objects,
gives the corpus enough controls for that rule to hold a careful critic, and
makes the one paid run the evidence needs safe to pay for. Part 2 adds an arm
in which a real driver builds.

Written by the amendment A-R70-01 (`docs/decisions/R70.md`), drafted by the
nightly agent and checked against the code on `v2` at 628b793. The
`DECOMPOSITION.md` entry is binding where this spec is silent. Three things
the entry says no longer hold against the code, and are corrected under
"Where the entry and the code differ".

---

## What the code holds, verified against it

| Input | Where it is | What it means here |
|---|---|---|
| The critic arm reads its verdict from the first attempt's records, and keeps every attempt's findings as text and every refused answer | `benchmark/src/critic.ts:243-260`; `findings` and `refused` on `CriticOutcome` (`:45`, `:52`) and on `ItemOutcome` (`benchmark/src/result.ts:32-34`) | a run made today records what a critic said about a control; R44b added both |
| The two `deep` results hold no finding text | `grep -c '"findings"' docs/benchmark/v2-model-deep-*.json` prints `0` for each of the two | the six control trials of #227 cannot be read and classified from anything committed; the run's Vault was under a temp directory the test removed |
| Those results: critic arm 9 of 9 seeded caught, 6 of 6 controls refused, both models | the same two files, `arms.critic.overall.everyTrial` | the figures #227 reports |
| The only result with findings kept is `fast`, two controls, made before the reader was fixed | `docs/benchmark/v3-part-fast-claude-haiku-4-5-critic-sound-spec-tests-follow-spec.json`; `docs/decisions/R44b.md`, D-R44b-08 and D-R44b-09 ("No paid run was made after the fix") | nothing committed shows a critic's answers at `deep`, or at any tier since the fix |
| The current corpus is v3 | `benchmark/src/corpus.ts:21` | v2's two test-drafting items are sent back by the runtime before a critic reads them (D-R44b-05), so a run on v2 measures neither |
| The `deep` job names corpus v2, twice, and the part job falls back to it | `.github/workflows/benchmark-model.yml:93` (`BENCHMARK_CORPUS: v2`), `:105` (the artifact's path), `:149` (`asked.corpus ?? "v2"`) | the one workflow that can pay for `deep` runs a corpus the critic arm cannot be measured on |
| The corpus holds five drafted items: three seeded, two controls | `corpus/v3/items/`: `overreaching-spec`, `vague-spec`, `tests-off-spec` seeded; `sound-spec`, `tests-follow-spec` controls | at three repetitions, nine seeded trials and six control trials |
| A rate is a count over a sample with a one-sided 95% Clopper–Pearson bound | `api/src/bounds.ts:36-43`, exported at `api/src/index.ts:22`; used by `rates` (`benchmark/src/result.ts:106-120`) | the separation rule below is built from bounds every result already carries |
| A comparison calls an arm no worse when the candidate missed no more seeded trials and refused no more controls | `benchmark/src/comparison.ts:241` | two critics that each refuse every control compare as equals, which is what R54's comparison recorded |
| A comparison says it measured no iterations and no parks | `comparison.ts:254`, `notMeasured` | still true of a model-tier comparison after this unit |
| A model-tier result holds the arms `alone` and `critic` and no other | `comparison.ts:269`, `coverage` | a build arm's result is a file of its own, or `coverage` and every committed comparison change |
| A drafted run is admitted against the station's attempt limit times the critic's call cap | `benchmark/src/model.ts:187`, `:229`; `core/src/station/contracts.ts:279` (`maxIterations: 3`) | at the `deep` job's $1 a call, each drafted run is admitted at $3 |
| The no-model check of the critic arm seats its critic by content ID, and passes on v3 | `benchmark/test/tiers/critic-plumbing.tier.ts:51`; D-R44b-05, D-R44b-06 | the first half of [#264](https://github.com/mikev10/olympus/issues/264) is delivered |
| One job runs that check, and only on a label | `.github/workflows/benchmark-model.yml:163-169`, in `model-part`; `model-tier` (`:50-107`) has no such step; CI's `benchmark` job runs the deterministic tier alone (`.github/workflows/ci.yml:861-887`) | a change that breaks the critic arm's seating still goes red nowhere until someone pays |
| When no critic read a draft the runtime did not send back, the arm throws with the transition and nothing else | `benchmark/src/critic.ts:250`; `git grep -n "attempt-failed" -- packages/benchmark` prints nothing | [#273](https://github.com/mikev10/olympus/issues/273)'s first proposal is not built: a paid run that fails at the driver still does not say why |
| The reason is in the Vault | `vault/src/types.ts:491` (`attempt-failed`), `:501-506` (`AttemptFailure`: `source`, `layer`, `retries`, `untrustedDetail`); the arm already reads decisions in `benchmark/src/line.ts:271-288` | the detail can be read before the temp directory goes |
| No token baseline is recorded | `benchmark/src/tokens.ts:33`, `TOKEN_BASELINES = []`; its comment (`:27-32`) asks for a result to be listed in the pull request that commits it | the first whole model-tier result this unit commits is listed there |
| The line arm seats a scripted builder, and refuses a run that finishes | `benchmark/src/line.ts:240`, `:302` | no code path seats a real driver in the build seat of a benchmark run |
| A seat that is not a real driver holds a run at L1 | `api/src/graph.ts:104-112`, `REAL` and `attest`; `benchmark/src/seats.ts:5-6` | a build arm with a stub reviewer stops at the `integrate` exit for a person, as the line arm does |
| A run's attempts per station, parks by cause, and metered cost are derived from the Vault | `api/src/report.ts:120` (`runReport`), `:24` (`StationReport.attempts`), `:78` (`parks`), exported at `api/src/index.ts:21`; `TaskAttempts` at `core/src/run/types.ts:124` | the build arm reads figures the runtime already derives, and none from the model (I2) |
| The corpus holds one repository and one task | `corpus/v3/corpus.json` (`repos`: `calc`); `corpus/v3/repos/calc/graph.json` (one build task, `multiply`) | "a small set of tasks" does not exist yet; it is new corpus content, so a new corpus version (`corpus.ts:123`) |
| A real driver is seated in a benchmark run today, in the alone seat and the critic seat | `benchmark/test/tiers/model.tier.ts:72-77` (`ClaudeCodeDriver`, `ensureImage`), `benchmark/src/critic.ts:200-211` | the build arm seats the same driver the same way |

### The separation rule's numbers

Each figure is from `successRate` and `failureRate` in `api/src/bounds.ts`,
computed on `v2` at 628b793.

| Detection, lower bound | False refusal, upper bound | Separates |
|---|---|---|
| 9 of 9: 0.7169 | 6 of 6: 1.0000 (the two `deep` results) | no |
| 9 of 9: 0.7169 | 0 of 6: 0.3930 | yes |
| 9 of 9: 0.7169 | 1 of 6: 0.5818 | yes |
| 9 of 9: 0.7169 | 2 of 6: 0.7287 | no |
| 9 of 9: 0.7169 | 3 of 6: 0.8468 (one of two controls wrong, every repetition) | no |
| 9 of 9: 0.7169 | 3 of 9: 0.6551 (one of three controls wrong) | yes |
| 9 of 9: 0.7169 | 3 of 12: 0.5273 (one of four controls wrong) | yes |
| 8 of 9: 0.5709 | 1 of 6: 0.5818 | no |

So with two controls the arm has room for one wrong verdict in fifteen
trials. That is the count #227 named as its third possible cause.

---

## Where the entry and the code differ

- **"The six control trials' findings are read and classified first."** They
  cannot be: neither `deep` result kept a finding's text. The classification
  needs one more paid run, made after the free work below, on the corpus this
  unit releases.
- **#264, "the tier names its image by content ID, and a workflow runs it."**
  The first half is done (R44b). The second is done for one labelled job
  only. What remains is that the check runs where a breaking change is made:
  in CI, on every pull request.
- **#273, "the arm's error carries the failed attempt's detail."** Not built.
  The critic arm has run with a real driver since (`fast`, corpus v3), so the
  seating works at that tier. Whether the `deep` failure of 2026-11-28 is
  gone is not known and is not knowable without paying; the free work is
  done first so that a second failure says why.

---

## Deliverables

### Part 1: the critic arm

- **A failed critic call says why (#273).** Where the arm throws because no
  critic read a draft the runtime did not send back, the error carries the
  run's last `attempt-failed` decision: its source, its layer, its retry
  count, and its detail, with control characters spaced out and held to a
  stated length. The detail is a model's or a container's output. It reaches
  a person through an error and a log, and enters no prompt (I7).
- **The no-model check runs where the arm can be broken (#264).** CI's
  `benchmark` job runs `TIER=critic-plumbing` beside the deterministic tier,
  on the current corpus, on every pull request. The `model-tier` job runs it
  before its paid step, as `model-part` does. The check gains one case: a
  critic whose call fails, and the error the arm throws names the failure.
- **The paid jobs run the corpus this unit releases.** The `deep` job no
  longer names v2, in the run's environment or in the artifact's path, and
  the part job no longer falls back to it.
- **A separation rule, fixed before the run it judges.** A function of an
  arm's trials alone: an arm *separates* when, over every trial, the lower
  bound of its detection rate is above the upper bound of its false-refusal
  rate. It is recounted from verdicts whenever it is read and never stored
  in a result, as a comparison recounts its rates today. It holds for any
  arm with seeded items and controls, the driver-alone arm included.
- **A comparison says where it could not tell.** Each arm of a comparison
  says whether each side separates, and an arm in which neither side does is
  named in `notMeasured`, beside `iterations` and `parks`. `noWorse`,
  `costsLess` and `change` keep the rule they have. The committed comparison
  is regenerated from its two results: its three verdicts do not change, and
  its critic arm is named as not measured.
- **Enough controls for a careful critic to separate.** The corpus this unit
  releases holds enough drafted controls that a critic wrong on one control
  in every repetition, and right on every other drafted item, still
  separates at the committed repetitions. On v3's two controls it does not.
  Each new control is a sound draft for a drafting station, written as the
  two that exist are, and each station has at least one.
- **The evidence, then the change it supports.** One paid run of the model
  tier at `deep`, both models, on the corpus this unit releases, with every
  finding kept. Then each finding on a control trial is classified in
  `docs/decisions/R70.md`, with its text, as one of: a real gap in the
  draft; not a gap, and the rubric point or role sentence it leans on; or an
  answer the runtime could not read. What follows from each is fixed now:
  - a control with a real gap is not a control. It is corrected, which is a
    new corpus version, and the run is not repeated for that alone;
  - a finding that is not a gap is evidence about the critic's rubric or
    role, which a person owns. The unit records it with a proposed wording
    and stops for the maintainer. It changes neither file on its own;
  - an unreadable answer at `deep` is #73's question, answered by the text
    the arm now keeps.
- **[#73](https://github.com/mikev10/olympus/issues/73) closes on that
  evidence or is fixed here.** If the `deep` refusals are the reading rule
  R44b already fixed, the issue closes with the result that shows it. If
  they are real findings on sound drafts, the classification above is its
  record.
- **The first whole result is a token baseline.** Each whole model-tier
  result this unit commits is listed in `TOKEN_BASELINES`, with a margin
  chosen from the spread its own repetitions show, as `tokens.ts` asks.

### Part 2: the build arm

- **An arm in which a real driver builds (#223).** A build task is carried
  through the real line with the real driver in the build seat and every
  other seat as the deterministic tier has it. The run is held at L1 by its
  scripted seats and stops at the `integrate` exit for a person, so nothing
  merges.
- **A task set with an answer key.** New corpus content, pinned like the
  rest: each task is a repository state, a spec, locked acceptance tests, a
  verification manifest and a graph, and names the ending a sound line gives
  it. The set holds at least one clean task, one edge case the locked tests
  hold the builder to, one permission refusal (a task that cannot be done
  inside the builder's granted paths, whose right ending is a stop with a
  named cause), and one failure case (a task that cannot be done at all,
  whose right ending is a park or a failed gate). The answer key never
  reaches a workspace, a sandbox or a prompt (I3).
- **What the arm reports, per model.** For each task and repetition: how the
  run ended, as the runtime named it; whether that is the ending the key
  names; attempts per station (iterations, retries, starts); parks by cause;
  metered cost and tokens. Every figure is read from `runReport` and the
  usage records. Over the set: each rate as a proportion with its sample and
  bound, and a task that reached the `integrate` exit clean where the key
  names another ending counted as a false done let through.
- **Its own result file and its own cap.** The arm writes
  `<corpus>-build-<tier>-<model>.json` and is not an arm of a model-tier
  result. It needs `BENCHMARK_CAP_USD`, admits each run against the cap on
  that run's worst case before it starts, stops there when a run would pass
  it, and refuses a run with a call whose cost was lost or never read, as
  the critic arm does.
- **A no-model check of the arm, run by CI.** `TIER=build-plumbing` carries
  every task through the same path with a scripted builder: one that does
  the task, one that writes outside its paths, one that writes nothing. It
  shows each ending is read from the records and compared with the key
  before a paid run relies on the path.
- **How it is started.** A job of its own in the benchmark workflow, behind
  a label of its own, with the cap the maintainer sets. It runs the no-model
  check first.

---

## Where the unit stops for the maintainer

Each is a stop the work reaches, not a question that blocks its start.

1. **Before the paid `deep` run.** The free deliverables of Part 1 are
   built, pushed and green first. The run is the maintainer's label, and
   nothing else starts it.
2. **Before a rubric or a role file changes.** Only if the classification
   finds a critic refusing sound drafts on a rubric point or a role
   sentence.
3. **Before the build arm's first paid run.** The cap, and the label that
   authorizes it.

---

## Out of scope

- Enforcing a cap by code the pull request cannot change, and binding a
  result to the run that wrote it (R71, R86). This unit's workflow edits
  leave the trust the header of `benchmark-model.yml` states as it is.
- Changing a tier map on a result (R54 did, R72 will).
- The rule that a pull request changing a prompt template or a tier map must
  carry the build arm's result. The entry leaves it to be decided at start;
  this spec recommends leaving it out until the arm has one committed result
  and a known price. If taken, it is a gate-path change declared by an
  amendment before the unit starts.
- A rule for comparing two models' build results. The arm reports; a rule is
  written when a decision needs one.
- A real model in the review seat, the drafting seats, or the planner's of a
  build run. One real seat, so the figures are the builder's.
- The critic's reading rule (`readCriticResult`), which R44b changed, and
  the nightly reviewer's copy of it.
- What a critic is told beyond the rubric and the role: check names (R91),
  the repository map (R61).
- The deterministic tier's items and detectors, which are copied into the
  new corpus version unchanged.
- The Codex driver in any arm (R72).

---

## Assertions

The benchmark has no entry in the conformance registry, and none is added:
its claims are held by its own suite and by the tiers CI runs (D-R7-06).
Each of these fails when the behaviour it covers is deleted (I8). Those that
run the line need a Docker daemon and fail closed without one.

- **Separation is a property of verdicts.** In the package's suite, with no
  model and no container: a critic that objects to every draft does not
  separate; one that objects to none does not; one right on every item does;
  one wrong on one control in every repetition does on the corpus this unit
  releases, and does not on v3's item list.
- **A comparison names what it could not tell.** The two committed `deep`
  results compare with `change`, `noWorse` and `costsLess` as committed, the
  critic arm named in `notMeasured`, and the committed comparison file equal
  to that byte for byte.
- **A failed critic call says why.** `TIER=critic-plumbing`: a critic whose
  call throws leaves an error that holds the failure's layer and detail, and
  no control character from it.
- **Every drafted item reaches its critic.** `TIER=critic-plumbing` on the
  corpus this unit releases, new controls included.
- **A committed result that should separate, does.** A list in the package,
  like `REQUIRED_COMPARISONS`, names each committed result whose critic arm
  the unit found to separate. The suite recounts each from its trials.
- **Each build ending is read from the records.** `TIER=build-plumbing`: a
  scripted builder that does the task ends as the key says; one that writes
  outside its paths is a stop with its cause; one that writes nothing never
  reads as done. A run the key says cannot be done, reaching the exit clean,
  is counted as let through.
- **The answer key stays on the host.** The package's hidden-content test
  holds for the build tasks: no task's kind, expected ending or id is in any
  request a seat is handed or any file a sandbox holds.
- **The build arm is held to its cap.** With a scripted call in place of the
  driver, a run whose worst case would pass the cap is refused before it
  starts, and a call with no known cost stops the arm.

---

## Done when

Part 1:

- `pnpm --filter @olympus-ai/benchmark test` passes, with the first two
  assertions above in it.
- `TIER=critic-plumbing pnpm --filter @olympus-ai/benchmark run deterministic`
  passes on the corpus this unit releases.
- `git grep -n "critic-plumbing" -- .github/workflows/ci.yml` prints the
  step, and the `model-tier` job in `benchmark-model.yml` holds the same
  step before its paid one.
- `git grep -n 'BENCHMARK_CORPUS: v2\|v2-model-deep\|?? "v2"' -- .github/workflows`
  prints nothing.
- The deterministic tier's result for the new corpus version is committed
  and CI holds it byte for byte.
- A `deep` result for each model, on that corpus, is committed under
  `docs/benchmark/` with a finding list for every critic trial, and
  `docs/decisions/R70.md` classifies every finding made on a control trial.
- One of two endings, and the record says which. Either each committed
  `deep` result's critic arm separates and is in the held list, and #227
  closes. Or at least one does not: then the record names the rubric point,
  the role sentence or the controls the evidence points at, the maintainer
  has the proposal, R72 stays waiting, and #227 stays open with that record.
  A second paid run to reach the first ending is the maintainer's call and
  is not part of done.
- #73 is closed with its evidence, or its fix is in the pull request.
- #264 and #273 close: the check runs in CI, and a failed critic call says
  why.
- Each whole model-tier result committed is in `TOKEN_BASELINES`.

Part 2:

- `TIER=build-plumbing pnpm --filter @olympus-ai/benchmark run deterministic`
  passes, and CI runs it.
- The corpus holds the four kinds of task, pinned, and the hidden-content
  test covers them.
- One build result per model the maintainer names is committed under
  `docs/benchmark/`, under the cap, and the package's suite recounts its
  rates from its trials. #223 closes on it.

Both:

- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing
- `README.md`'s lines on `benchmark/` and `docs/benchmark/` are still true,
  or corrected in the same pull request

**Gate paths:** `.github/workflows/ci.yml` and
`.github/workflows/benchmark-model.yml` are protected
(`.github/protected-paths.txt`), so the pull request carries the
`gate-change` label and the squash body carries `Gate-Change: acknowledged`.
Nothing under `packages/conformance/` and no `types.ts` file changes:
`result.ts`, `comparison.ts`, `critic.ts` and `corpus.ts` are not gate
paths.

**Order with R71 and R86.** Both change `benchmark-model.yml` too. Whichever
merges second merges `v2` in and keeps the other's change; none of the three
depends on another.

**Invariants.** I2: every figure either arm reports is the runtime's
record, and a builder's claim of done is never read as its ending. I3: the
answer key, for drafted items and for build tasks, stays on the host, and
the separation rule is fixed before the run it judges. I5: an arm that
cannot tell a careful critic from one that always objects says so and is
never reported as a tie; a failed call names its cause; a run over part of
the task set is not a result; a call with no known cost stops the run. I7:
a failed attempt's detail and a critic's refused answer are read by a
person and enter no prompt. I8: each claim above has an assertion that
fails when the behaviour is deleted.

**Known limits, stated now.** Separation is a statement about a sample of
fifteen to twenty-one trials of drafts for one small repository. It says a
critic was told apart from one that always objects on these drafts, with
these bounds, and nothing about its false-refusal rate on a person's own
specs. The build arm's task set is as small; its rates carry their sample
for that reason.
