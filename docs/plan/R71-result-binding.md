# R71 — A committed benchmark result is bound to the run that produced it

**Unit:** R71 (M2, after the publish, maintainer)
**Depends on:** R7 False-done benchmark, R38 Paid driver evidence that does not flake, R54 The `deep` tier's model
**Blocks:** nothing by the dependency table. R70 and R72 each commit a model-tier result, and one committed after this unit is bound from the run that wrote it.

A model-tier result is a file a paid run writes and a person commits. The
suite recounts its rates from its own trials and holds each committed
comparison to the two results it names. Nothing holds a result to a run, so
a file no run wrote passes every check
([#228](https://github.com/mikev10/olympus/issues/228)). On `v2` today, one
number edited in one committed result turns R54's decision about the `deep`
tier around, and nothing refuses it (run 5 below).

This unit has a result say what it ran under and which run wrote it. The
paid job records the bytes it wrote where GitHub keeps them, and a check the
merge needs holds every result a change adds to that record. The four
results committed before the unit are named by their bytes, and can no
longer change.

Written by the amendment A-R71-01 (`docs/decisions/R71.md`), drafted by the
nightly agent and checked against the code on `v2` at 5228ac0 and against
GitHub's records on 2026-12-21. The `DECOMPOSITION.md` entry is binding
where this spec is silent. The entry's second line, the caps enforced by
code the pull request cannot change, has been R86's first deliverable since
D-A-BL-11, and this spec leaves it there ("Where the entry and the code
differ").

---

## What the code holds, verified against it

Paths are under `packages/` unless they start with `.github/`, `docs/` or
`scripts/`.

| Input | Where it is | What it means here |
|---|---|---|
| A model-tier result's `run` holds the model, the repetitions, the cap and the spend, and `only` for a part of the corpus | `benchmark/src/result.ts:90-97`; written at `benchmark/src/model.ts:218-224` | neither the tier nor the per-call limit is in it, which is #228's third point, and no run is |
| The tier and the per-call limit are read from the environment and used for every call | `benchmark/src/comparison.ts:65`, `:92`; `benchmark/test/tiers/model.tier.ts:78`, `:91-92` | both are known where the result is written |
| "A result holds no time, path, or run id", so CI can hold the deterministic result to a fresh one | `result.ts:7-9`; `.github/workflows/ci.yml:1046-1047`; D-R7-06 | true of the deterministic tier, and it stays true of it. `run` is on a model-tier result alone (`result.ts:85`, `:144`) |
| `compareRuns` reads a result as unknown data, counts each arm again from its trials, and refuses another corpus, other repetitions, the same model, other arms and other items | `comparison.ts:149-191`, `:226-230`, `:237` | it refuses nothing about the tier or the per-call limit, which it cannot read |
| A candidate replaces a baseline when it is no worse in every arm and its `spentUsd` is lower | `comparison.ts:243-253` | the cost is one number in the file, and no row under it counts it again |
| A committed comparison is held byte for byte to the two results it names, and the `deep` tier may hold a compared candidate only where its comparison says `change` | `benchmark/test/comparison.test.ts:144-155`, `:226-232` | the tier map rests on the bytes of two result files |
| The tier writes its result into `docs/benchmark/` itself | `model.tier.ts:42`, `:96` | a run on a person's machine with a key writes there too |
| The paid workflow checks out the pull request and runs its code with the credential, and its header says so | `.github/workflows/benchmark-model.yml:14-22`, `:66`, `:91-99`, `:115`, `:174-179` | R86 owns it. Until R86, what a run records is the word of the pull request's code |
| Each paid job keeps its result as an artifact for 30 days, and the workflow cannot write to the repository | `benchmark-model.yml:31-34`, `:46-47`, `:101-107`, `:181-187` | whoever commits the result downloads it, and nothing compares what they commit with what was kept |
| A fork's pull request starts no paid job | `benchmark-model.yml:52`, `:111` | every run that wrote a result is this repository's |
| CI's reporters name the run that wrote a report, from `GITHUB_RUN_ID` and `GITHUB_RUN_ATTEMPT`, and only where `GITHUB_ACTIONS` is `true` | `conformance/src/kit/job-records.ts:120-123` | the form R108 chose. The benchmark may not import it: it is a sibling's `src/`, and `packages/conformance/` is a gate path |
| A job that hands over a report writes one `::notice` naming it and its SHA-256, and the registry job reads it back through GitHub's API under `checks: read` | `ci.yml:327-329`, `:904-907`, `:976-980`; `job-records.ts:36-37` | a record per job that no other job's steps can write (R108) |
| That record is the job's own word: a job that runs the change can print any annotation | `docs/decisions/R108.md`, D-R108-05 | the same holds here until R86 |
| A re-run of failed jobs lists every job that had passed again under the new attempt, with none of its annotations | `docs/decisions/R108.md`, D-R108-07 | a result names the attempt its tier ran in, and the job is looked for at that attempt |
| The benchmark package's suite runs in the `package tests` job, which the gate needs | `ci.yml:155-156`, `:997` | a rule in the suite is required at the merge |
| The deterministic tier's job is not among the gate's needs | `ci.yml:997`, `:1021-1047`; the `v2 protection` ruleset (run 9) | a step added to that job would not be required at the merge |
| Text is LF in every checkout, and a result is serialized with `\n` | `.gitattributes:2`; `result.ts:150-152` | a result's bytes on disk are its bytes in the commit, on Windows too |
| No package depends on the benchmark | `git grep -l '"@olympus-ai/benchmark"' -- '*package.json'` prints its own manifest alone | no paid suite's report key moves with it (run 7) |
| `.github/workflows/` is protected; `result.ts`, `comparison.ts` and `model.ts` are not | `.github/protected-paths.txt:17`, `:33` | the gate paths are the two workflow files and nothing in the package |
| The merge skill names nine free jobs that must be green | `.claude/skills/merge-unit/SKILL.md:103-108` | a job this unit adds makes that sentence false |

## What GitHub holds of the four committed results

Read on 2026-12-21. Each artifact was downloaded and the one file inside it
hashed.

| Result under `docs/benchmark/` | SHA-256 of the committed file | The run | What GitHub held |
|---|---|---|---|
| `v1-model.json` | `70b203f1fea3fe81209ec321df49aa917602deb82d795de6c29adf4fa4a457ba` | none: the maintainer's run of 2026-10-27 on their own machine (`docs/decisions/R7.md:209`) | nothing. No workflow ran it |
| `v2-model-deep-claude-opus-5-5.json` | `8ccb0b6204b69c4c12c8f0664b8a5bfd09a1316752683007f3f91d01e5bd1af0` | 45316704752, attempt 1, job 138185184562 (D-R54-06) | artifact 14887127404, the same bytes, expiring 2026-12-24T03:34:04Z |
| `v2-model-deep-claude-fable-5-2.json` | `69a5ce120a24756fc800f7408c48b55075b15f6d6c47fa7f000c988baa1b73db` | the same run, job 138185184303 | artifact 14888087775, the same bytes, expiring 2026-12-24T03:52:47Z |
| `v3-part-fast-claude-haiku-4-5-critic-sound-spec-tests-follow-spec.json` | `92823af8399b3e41b8207ba53efefb594ff1c90a7ffbd917a93ec65b5c73ad02` | 47735168995, attempt 1 (D-R44b-08) | artifact 16024171093, the same bytes, expiring 2027-01-06T02:36:55Z |

So three of the four are their runs' bytes, shown on that day. After
2026-12-24 nothing GitHub holds will show it for the two `deep` results,
which are the two R54's decision rests on.

## Run for this spec

On this host, Linux 6.18, Node 22.23.5, `gh` 2.89.0, with this session's
token for the repository. Scratch files, not committed. No model was called
and no label was added.

| | What was run | What it did |
|---|---|---|
| 1 | `gh api repos/mikev10/olympus/actions/runs/45316704752`, and its jobs with `?filter=all` | `path` `.github/workflows/benchmark-model.yml`, `event` `pull_request`, `head_branch` `unit/r54`, `head_sha` `cb4006e6…`, `run_attempt` 1, `repository.id` equal to `head_repository.id`, `conclusion` `success`. Two jobs, each `success`, each with a step 7 `Model tier of corpus v2 at deep, under the cap` |
| 2 | Both artifacts of that run downloaded through `actions/artifacts/<id>/zip` | each zip's SHA-256 is the `digest` the API lists for it, and the file inside is the committed file, byte for byte (the table above) |
| 3 | The same for runs 47731208835 and 47735168995 | the committed part result is the second run's. The first run's artifact holds other bytes (`8a1d2770…`), as D-R44b-08 says: the second run wrote the same file name |
| 4 | `check-runs/<job id>/annotations` for a job of the R54 run, for a job of a CI run on `v2` (156042257006, run 50570867288), and for the one job of the oldest run GitHub lists for this repository (23825798971, 2026-04-01) | the R54 job: one warning, and nothing that names a result. The CI job: `notice`, title `conformance report`, message `registry-shard-shard-1 sha256=8b6ee6d8…`, which is R108's record read back. The 264-day-old run, its job and its annotations still answer |
| 5 | A scratch test in `packages/benchmark`: the committed Fable result with `run.spentUsd` changed from 11.234404 to 4.9, through `coverage` and `compareRuns` against the committed Opus result | `coverage` passes. `compareRuns` answers `noWorse: true, costsLess: true, change: true`. The committed files give `change: false`. **One number, and the rule says to change the tier map** |
| 6 | The same, with every verdict of a copy of the Opus result rewritten (seeded `caught`, control `passed`), its summaries counted again by the package's own `armResult`, its model renamed to one nobody ran, and `spentUsd` 0.01 | `coverage` passes, and `compareRuns` answers `change: true` with 0 of 36 seeded false-dones let through. The recount R54's review added holds a summary to its trials, and nothing holds the trials |
| 7 | `node scripts/driver-report-key.ts` for `packages/drivers/claude-code`, `packages/drivers/codex` and `packages/api`, before and after a line appended to `packages/benchmark/src/result.ts` and a file added under `docs/benchmark/`. Both were reverted | no key changed. The unit needs no `run-driver` run |
| 8 | `gh api repos/mikev10/olympus/compare/<run 45316704752's head>...<pull request #225's last head>`, and the same against `v2` | `ahead` by 10 and behind by 0; against `v2`, `diverged`. Whether a run's commit is in a pull request's history can be asked of the API with no clone depth, and after a squash merge the run's commit is not in `v2` |
| 9 | `gh api repos/mikev10/olympus/rulesets/27770146` | the required checks are `typecheck, lint, test, conformance` and `guard`, merges are squash only, and the admin role may bypass |
| 10 | `gh api repos/mikev10/olympus/attestations/sha256:69a5ce12…`, and `actions/permissions/artifact-and-log-retention` | 404: the repository holds no attestation of any result. The retention setting was refused by this session's proxy (403) and was not read |

## Where the entry and the code differ

- **The entry's second line is R86's.** "The caps are enforced by code the
  pull request cannot change" was written on 2026-11-25. On 2026-12-06
  D-A-BL-11 made R86, whose first deliverable is that line for
  `benchmark-model.yml`: the code that enforces the cap and holds the key
  comes from the base branch. The same record says R71 owns the benchmark's
  results. For the `run-driver` suites there is no cap in the workflow to
  move (`grep -ci usd .github/workflows/ci.yml` prints 0); the weekly cap
  on those runs is `/merge-unit`'s, and
  [#424](https://github.com/mikev10/olympus/issues/424) is about it. This
  spec builds no cap.
- **"The paid workflows" are two files, for another reason than the entry
  had.** The paid job records what it wrote in `benchmark-model.yml`. The
  check the merge needs is a job in `ci.yml`. Neither edit moves a cap.
- **"In a form the suite checks" is two checks.** The suite can check
  offline that a result names a run. Whether that run wrote these bytes can
  be asked only of GitHub, and only while GitHub holds the record. So the
  suite holds every result, always, to what a file can show about itself,
  and a check with a token holds each result a change adds or changes to
  GitHub's record of its run.
- **#228's third point is in the issue and not in the entry.** A result
  records neither the tier nor the per-call limit. It is the same file and
  the same function, and this spec takes it.
- **The issue's `docs/decisions.md`** is `docs/decisions/R54.md` since the
  directory was split. D-R54-06 names the run.
- **What binds a result does not last.** An artifact is kept 30 days. A
  job's annotations outlive it: run 4 read one 264 days old. GitHub's
  documentation, read on 2026-12-21, says a repository's retention setting
  covers checks and workflow runs as well as artifacts and logs since
  2026-10-01, and that a public repository may set at most 90 days. Run 4
  does not show that applied to this repository yet, and the setting could
  not be read (run 10). So this spec binds a result when it enters `v2` and
  does not ask GitHub about it again.

---

## Deliverables

- **A result says what it ran under.** A model-tier result's `run` states
  the tier and the most one call may spend, as the tier read them
  (`comparison.ts:65`, `:92`). Both are written by the code that writes the
  rest of `run`, from the plan the calls were made under.
- **A result names the run that wrote it.** Where `GITHUB_ACTIONS` is
  `true`, `run` names the workflow run and the attempt, from
  `GITHUB_RUN_ID` and `GITHUB_RUN_ATTEMPT`, each held to digits before it
  is written. Anywhere else it names none. A deterministic-tier result
  gains nothing and keeps its bytes.
- **Two results that ran under different settings are not compared.**
  `compareRuns` refuses two results whose tiers differ, two whose per-call
  limits differ, and a pair of which only one states them. Two results
  that state neither are compared as today, and the comparison's bytes are
  the same. A comparison of two results that state them carries both.
- **The four results committed before this unit are named by their
  bytes.** A list in the package holds the four names and digests of the
  table above. The suite reads every file under `docs/benchmark/` whose
  `tier` is `model`. One on the list has the listed bytes. One that is not
  on the list states its tier and its per-call limit and names a run. Any
  other fails the suite, by name, and so does a `.json` file there that
  does not parse. The list is never added to: a result written after this
  unit needs no entry, and a name leaves the list when a bound result
  replaces its file.
- **The paid job records what it wrote.** In `benchmark-model.yml` each
  paid job gains a step after the tier's step: for each result file the
  job wrote, one `::notice` whose title is the benchmark's own and whose
  message is the file's name and the SHA-256 of its bytes, in the shape of
  `ci.yml:327-329`. It is a step of the workflow file and not a line the
  tier prints.
- **A result is held to its run when it enters.** A script in the
  benchmark package, run with `node`, is given a base commit and a head.
  For each model-tier result under `docs/benchmark/` whose bytes differ
  between the two and that is not on the list, it reads GitHub's record of
  the run the result names and holds all of these:
  1. the run is a run of `.github/workflows/benchmark-model.yml`, and its
     head repository is this repository;
  2. at the attempt the result names, the run has a completed job whose
     conclusion is `success` and whose annotation names this file and the
     SHA-256 of these bytes;
  3. on a pull request, the run's head commit is the pull request's head
     or an ancestor of it, as GitHub's compare answers (run 8);
  4. a run GitHub answers 404 or 410 for is a refusal. A result enters
     while its run can be read.
  A result whose bytes are the base's is not asked about. A refusal names
  the file and the rule, and ends the script with a failure. With no
  result to hold it says so and passes.
- **The rules are apart from the reading.** One module reads GitHub and
  writes what it read as data. Another decides, from that data and the
  file's bytes, with no network, so every rule above is tested on fixtures
  (R108's split, `job-records.ts` and `provenance.ts`). The script imports
  only Node's own modules and uses no syntax Node's type stripping
  refuses, so its job installs nothing and loads nothing another package
  of the change wrote.
- **The merge needs it.** `ci.yml` gains a job of its own that checks out
  the change, runs the script, and holds `contents: read`, `actions: read`
  and `checks: read` and nothing else. The `gate` job needs it. On a pull
  request the base and head are the event's; on a push to `v2` they are
  the push's before and after, as the guard reads them
  (`.github/workflows/protected-paths.yml:32-33`, `:77-78`), and rule 3
  is not asked.
- **What a reader is told.** The check prints, for each model-tier result
  on the head, what it rests on: the run, the attempt, the job and the
  run's head commit for one it held; "unchanged from the base" for one it
  did not ask about; and "committed before R71, held to its bytes" for one
  on the list.

## Contract amendments

None. `ModelRun` is in `packages/benchmark/src/result.ts`, which is no
`types.ts` and no contract of `core`. A need for a change to a contract
file stops the unit.

## Where the unit stops for the maintainer

- **Before the one paid run.** The live path is proved once, by a
  `run-benchmark-part` run on the unit's own pull request, under that
  job's $3 cap (`benchmark-model.yml:178`). The label is the
  maintainer's. Everything that needs no model is built, pushed and green
  first. R44b's two part runs that finished spent $0.64 and $0.50
  (D-R44b-07, D-R44b-08).
- **A rule that refuses one of the four, or changes a committed
  comparison's bytes.** The four results and
  `v2-comparison-claude-opus-5-5-claude-fable-5-2.json` are not edited by
  hand. D-R54-07 already refused to add fields to them. If a rule cannot
  be written without touching them, the unit stops. The proof run is the
  one exception, and it is no edit: it writes the part result's file name
  again, as R44b's second run did, and that name then leaves the list.
- **A record GitHub will not give.** If a pull request's token cannot
  read a job's annotations under `checks: read`, or the compare cannot
  answer rule 3, the unit stops and says what was refused. It does not
  fall back to the artifact, or to the result's own word, on its own.
- **A gate path the spec does not declare.** Anything under
  `packages/conformance/`, a `types.ts`, a package manifest, the lockfile
  or `.github/protected-paths.txt`.
- **A signed attestation.** Not built. See the second known limit.

## Out of scope

- A cap, or a harness, the pull request cannot change (R86). This unit's
  workflow edits leave the trust the header of `benchmark-model.yml`
  states as it is.
- What the benchmark measures, its arms and its corpus (R70); a tier map
  (R72).
- The `run-driver` suites, their reports (R81, R108) and their spend
  (#424).
- The deterministic tier's results, which CI reproduces byte for byte.
- A signed attestation of a result, and any verifier for one.
- Holding a result to the tree that ran, beyond rule 3. A review fix
  after a paid run would then cost the run again.
- Counting `spentUsd` again from a result's token counts. Noticed in run
  5; it needs the prices as data in the package.
- The other settings a call runs under: its token limit, its wall clock
  and its tools are constants of the tier's file at the run's commit
  (`model.tier.ts:78`, `:91-92`).
- Asking GitHub about a result that is already on `v2`.
- Changing, renaming or removing any committed result or comparison by
  hand.
- A result from a run on a person's machine. It names no run and is not
  committed.
- The repository's retention setting, and how long an artifact is kept.
- Making the deterministic tier's job one the gate needs. Noticed here
  and not built.

## Conformance

Each but the proof run is a test in `packages/benchmark/test/`, shown
failing first against the code it replaces, or against the rule with its
check removed. None of those calls a model, and none needs a daemon or a
token.

- **A written result states its settings.** The tier, held to its rules
  with no model behind it (`model.ts:134`), writes a `run` that states the
  tier and the per-call limit it was given.
- **A result names its run in CI and nowhere else.** With
  `GITHUB_ACTIONS=true` and a run id and an attempt, `run` names both.
  With the variable unset it names none. A run id that is not digits is
  refused before anything is written.
- **Settings that differ are refused.** Another tier; another per-call
  limit; one result that states them against one that does not. Each
  refusal names both files.
- **The committed comparison keeps its bytes.**
  `test/comparison.test.ts`'s "each is what its two named results give,
  byte for byte" passes unedited.
- **The list holds the four.** Each listed file has its listed bytes. A
  copy of one with a byte changed is refused by name. A fifth model-tier
  file that names no run is refused by name, and so is one that names a
  run and states no tier.
- **Each rule of the entry check, on fixtures.** A result is held when
  every rule holds. It is refused when the run's workflow is another
  file; when its head repository is another; when no job of the named
  attempt completed with `success`; when the job wrote no annotation;
  when the annotation names other bytes; when it names another file; when
  the run's head is not in the pull request's history; and when GitHub
  has no such run. Each refusal names its rule.
- **A re-run's copy is not the job.** Records in the shape D-R108-07
  describes, a passed job listed again under a later attempt with no
  annotations, hold a result that names the first attempt and refuse one
  that names the later.
- **Only what a change adds is asked about.** A result whose bytes are
  the base's is not looked up. One a change adds, and one it changes, are.
- **The script loads as its job loads it.** A test starts it under plain
  `node`, and one reads its imports and fails on any that is not Node's
  own.
- **The workflows carry the wiring.** A test reads the two workflow files
  as text: every job of `benchmark-model.yml` that is given the model
  credential has the recording step after the step that uses it, and
  `ci.yml`'s `gate` needs the checking job. Each fails when its line is
  taken out.
- **The proof run.** On the unit's pull request, the part run's result
  names its run and is committed, and the checking job holds it. With one
  byte of it changed in a scratch commit the job refuses it by name. The
  scratch commit is reverted, and both runs are in the record.
- `test/comparison.test.ts`, `test/model.test.ts`, `test/result.test.ts`
  and `test/tokens.test.ts` as they stand pass unloosened.

## Done when

- every case above is present and passes:
  `pnpm --filter @olympus-ai/benchmark test`
- each case that changes behaviour was seen failing first, and
  `docs/decisions/R71.md` says what failed and how
- `git diff --stat origin/v2...HEAD -- docs/benchmark` lists at most the
  proof run's result, and no deterministic result, no comparison and no
  other model-tier result
- the list in the package holds no name but the four of this spec's
  table, each with the digest given there, less any the proof run's
  result replaced
- `git grep -n "benchmark result" -- .github/workflows/benchmark-model.yml`
  prints one recording step for each paid job
- the `needs` of `ci.yml`'s `gate` job names the checking job
- the pull request's own run of the checking job is green and prints what
  each model-tier result rests on, and the scratch commit's run is red
  for the one file changed
- the pull request carries `gate-change`, and the squash body carries
  `Gate-Change: acknowledged`
- every sentence the unit makes false is corrected, and the pull request
  names each: the header of `benchmark-model.yml` (`:31-34`), the header
  of `result.ts` (`:7-9`), and `.claude/skills/merge-unit/SKILL.md:103-108`
  among them (`CLAUDE.md`, working rule 7)
- [#228](https://github.com/mikev10/olympus/issues/228) is closed by the
  unit's merge for its first and third points, and the merge says on the
  issue that its second is R86's
- `@olympus-ai/benchmark` has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass,
  and `node scripts/local-check.ts full` once
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `.github/workflows/benchmark-model.yml` and
`.github/workflows/ci.yml` (`.github/protected-paths.txt:17`). The entry
declares the paid workflows in scope. Nothing under `packages/conformance/`
changes, no `types.ts`, no manifest and no lockfile. No paid driver
suite's key moves (run 7), so the merge needs no `run-driver` run for this
unit's own files.

**Order with R70 and R86.** All three change `benchmark-model.yml`, and
none depends on another. Whichever merges second merges `v2` in and keeps
the other's change. A model-tier result that R70 commits before this unit
merges joins the list by name and digest, with its run named in R70's
record, in whichever of the two merges second. Taken before R70's paid
run, this unit has that run's results bound from the start.

**Invariants.** I3, as R108 applied it to CI's own jobs: a session that
commits a result is judged by it when a tier map changes, and after this
unit the bytes it commits are the bytes a run recorded. I5: a result that
names no run, a run GitHub does not have, and a pair of results that
cannot be shown to have run under the same settings are refusals, never a
warning. I8: each rule has a test that fails when the rule is deleted,
and the wiring in both workflows has one too. I2: nothing here reads a
model's account of anything. I10: no Greek name in a key, a title or a
path. I1, I4, I6, I7 and I9 are untouched.

**Known limits, stated now.**

- A run's record is the word of the code the run executed, and until R86
  that is the pull request's code. A job that runs it can print any
  annotation (D-R108-05). What this unit closes is a result no run
  recorded. It does not close a run that recorded what its own changed
  code told it to.
- A result is held when it enters, and not after. Once GitHub's records
  of a run are gone, what shows a result was held is that it is on `v2`
  and that the gate needed the check. A signed attestation of the bytes,
  made by a job that runs none of the change and committed beside the
  result, could be checked by anyone at any time. It is not built here:
  nothing about it could be verified from a session, and its verifier is
  a new dependency or a command the suite cannot assume. It is the first
  question for the maintainer in `docs/decisions/R71.md`.
- The script that checks is the change's own copy, as every check in
  `ci.yml` is. A change to it is in the diff the maintainer reads.
- The admin role may bypass the ruleset (run 9).
- Of the four on the list, one never had a run, and three were held to
  their runs' artifacts once, by hand, for this spec. After 2026-12-24
  that cannot be repeated for the two `deep` results.
- A paid run on a branch that is then rebased, or whose run is deleted
  before the merge, is refused under rules 3 and 4, and the run is paid
  for again. After a paid run, `v2` is merged in and never rebased onto.
- Two settings are recorded and compared. The rest are read from the
  run's commit.
