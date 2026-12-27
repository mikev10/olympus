# R86 — The paid benchmark run takes its harness and its cap from the base branch

**Unit:** R86 (M2, after the publish, maintainer)
**Depends on:** R78 The registry shards across runners, R54 The `deep` tier's model
**Blocks:** nothing by the dependency table. R70, R71 and R72 each start a paid run of this workflow, and how they start it changes here ("Order with R70 and R71").

A paid benchmark run is started by adding a label to a pull request, and
GitHub runs it from the pull request. The workflow file, the harness, the
code that holds the cap, and the step that is handed the model key are all
the pull request's own copy
([#353](https://github.com/mikev10/olympus/issues/353), and the second
point of [#228](https://github.com/mikev10/olympus/issues/228)). A cap
written in that file holds while the pull request's code keeps it. The
workflow's header has said so since D-A-CI-11.

This unit has a paid run started from `v2`, by a person who names the pull
request and the commit they read, and run by `v2`'s copy of everything.
The pull request supplies a request. It is read through GitHub's API, as
data, at the named commit, and nothing of the pull request is checked out
or run. The key moves to where GitHub hands it to a run of `v2` and to no
other.

Written by the amendment A-R86-01 (`docs/decisions/R86.md`), drafted by the
nightly agent and checked against the code on `v2` at e076fb3d and against
GitHub's records on 2026-12-27. The `DECOMPOSITION.md` entry is binding
where this spec is silent. Three choices are the maintainer's, each with a
recommendation ("Decisions the maintainer confirms"); the deliverables and
the done-when are written for the recommended answers.

---

## What the code holds, verified against it

Paths are under `packages/` unless they start with `.github/`, `.claude/`,
`corpus/`, `docs/` or `scripts/`. Lines of `benchmark-model.yml` are of
`.github/workflows/benchmark-model.yml`.

| Input | Where it is | What it means here |
|---|---|---|
| The workflow runs when a label is added to a pull request against `v2`, and on nothing else | `benchmark-model.yml:37-40` | for this event GitHub takes the workflow file and the checkout from the pull request (the records below) |
| Each paid job runs for its own label, and only where the pull request's head is this repository | `benchmark-model.yml:52`, `:111` | a fork is never run. Any branch of this repository is |
| Each paid job checks out with no `ref`, installs, and runs the tier's vitest configuration with the key in the step's environment | `benchmark-model.yml:66`, `:75`, `:91-99`; `:115`, `:154`, `:174-179` | the code that is handed the key is the event's checkout |
| The tier reads the key from its environment and gives it to the bench's provider | `benchmark/test/tiers/model.tier.ts:56-60`; `benchmark/src/line.ts:104-108` | the key is in the test's own process, so every module that process loads can read it. No sandbox is given it (A-P12-01) |
| A cap is a value in the workflow file, passed as `BENCHMARK_CAP_USD` | `benchmark-model.yml:61-64`, `:98`, `:178` | read at `benchmark/src/comparison.ts:91`, held by `Spend` (`benchmark/src/model.ts:24-45`) and asked before each call (`:187`). All three are the checkout's |
| `model-tier` states its tier and its price of a call. `model-part` states neither, and its comment says so | `benchmark-model.yml:94`, `:97`; `:171-178` | the part run takes `fast` and `0.15` from the checkout's defaults (`comparison.ts:65`, `:92`) |
| A part's result is named for its corpus, tier, model, arms and items, whether or not the tier was stated | `comparison.ts:82`, `:96`; a whole run's name does depend on it (`:71`, `:97`) | stating the tier in `model-part` renames nothing (run 4) |
| The request is `docs/benchmark/part-run.json`, read from the checkout by a script in the workflow file: `items`, `arms` or both, each a list of names, and an optional `corpus` version | `benchmark-model.yml:126-152`; the names at `:131`, the shape at `:132-139` | the rules stay. Where the file is read from changes |
| The check that the tier can be held to a part is a search of the checkout's `comparison.ts` for each selector's name | `benchmark-model.yml:140-148` | "A mention is not proof the selector is honoured", in the file's own words (`:141-142`) |
| The plan reads both selectors and refuses a list that is not names, each once | `comparison.ts:72-80`; `benchmark/test/comparison.test.ts:55-67` | held by a test on `v2` |
| The tier refuses an item the corpus does not hold, and an arm that is not one, before any call | `model.ts:144-159`, `:174`; `benchmark/test/model.test.ts:184-196` | a request read as data can be wrong at no cost |
| A corpus is a directory of `corpus/` at the repository's root, pinned file by file in its manifest and by digest in the package | `benchmark/src/corpus.ts:18`, `:112-139`, `:147` | a request can name a corpus that is on `v2`. A corpus a pull request adds is not one until it merges |
| The check that calls no model runs before the paid step, from the checkout | `benchmark-model.yml:164-169` | it stays, and is `v2`'s |
| A run keeps its result as an artifact, and the workflow cannot write to the repository | `benchmark-model.yml:31-34`, `:46-47`, `:101-107`, `:181-187` | unchanged. Whoever commits a result downloads it |
| Runs are grouped by pull request number and never cancelled | `benchmark-model.yml:42-44` | a dispatch has no pull request in its event |
| CI's paid driver steps hand the same repository secret to a pull request's code, under the `run-driver` label | `.github/workflows/ci.yml:8-11`, `:276-278`, `:573-577` | out of scope by the entry. It means a secret kept at the repository's level is within a pull request's reach whatever this unit does to one file |
| The release workflow names an environment, and its header says what stands outside the file | `.github/workflows/release.yml:15-20`, `:53` | the same shape is used here |
| `.github/workflows/` and every `vitest.config.*` are protected. Nothing under `benchmark/src/` is: it holds no `types.ts` | `.github/protected-paths.txt:17`, `:31`, `:33` | the one gate path is `benchmark-model.yml` |
| No package depends on the benchmark | `git grep -l '"@olympus-ai/benchmark"' -- '*package.json'` prints its own manifest alone | no paid suite's report key moves (run 5) |
| The benchmark package's suite runs in the `package tests` job, which the gate needs | `ci.yml:156`, `:1006` | a test added to the suite is required at the merge |
| The labels are named in the workflow, in one skill and in two specs | `benchmark-model.yml:4-12`, `:52`, `:111`; `.claude/skills/open-prs/SKILL.md:15`; `docs/plan/R71-result-binding.md:208`; `docs/plan/R70-benchmark-critics.md:187-189`, `:198-199`, `:203-204` | each sentence is made false by this unit and corrected in its pull request |

## What GitHub's records hold

Read on 2026-12-27 with this session's token.

- **The default branch is `v2`.** `gh api repos/mikev10/olympus` answers
  `default_branch: v2`. D-A-CI-09 rejected `workflow_dispatch` because it
  "runs only a workflow on the default branch, which is frozen `main`".
  That reason no longer holds.
- **A labelled pull request runs its own copy of the workflow file.** Run
  45316704752 was created on 2026-11-24T03:02:47Z, for `unit/r54` at
  cb4006e6, and both its jobs ran. The file reached `v2` with commit
  74e67220, when pull request #225 merged on 2026-11-25T01:29:34Z, and
  `git cat-file -e 74e67220^:.github/workflows/benchmark-model.yml` fails.
  So GitHub ran a workflow that `v2` did not hold. D-A-BL-11 left "how
  GitHub resolves the workflow file for a `labeled` event" as this unit's
  first check, and this is the answer: the file is the pull request's.
- **Any label on any pull request starts a run.** The workflow has 170
  runs. 165 ended `skipped`, and five ran a job: 45316704752 (R54),
  46106479999, and R44b's three (47721245339, 47731208835, 47735168995).
  Run 52025095501 was created two seconds after `gate-change` was added to
  pull request #528.
- **The gate.** Ruleset 27770146 requires `typecheck, lint, test,
  conformance` and `guard` on `v2`, allows squash merges only, and lets the
  admin role bypass.
- **Not readable from this session.** The repository's environments, its
  secrets, its Actions permissions and its collaborators each answered 403
  through the session's proxy. Whether an environment for the benchmark
  exists, and who else has write access, was not read.

## What GitHub's documentation says, read and not run

Read on 2026-12-27 from the pages named. Nothing here was shown by a run,
and each is among the unit's first checks.

- **`workflow_dispatch`** ("Manually running a workflow"). The workflow
  must be in the default branch. Write access to the repository is needed
  to start one. A run can be asked for on another branch, and up to 25
  inputs are given with it.
- **Environments** ("Deployments and environments"). An environment's
  secrets are given only to a job that names the environment. With
  "Selected branches and tags", a job is allowed only where the run's
  `GITHUB_REF` matches a pattern. Required reviewers can be listed, and a
  job waits for one of them. Administrators can bypass these rules unless
  that is turned off.
- **What a pull request's run is matched against** (GitHub's changelog of
  2025-11-07). For `pull_request` an environment's branch rule is
  evaluated against `refs/pull/<number>/merge`, which is not `v2`.
- **`pull_request_target`** ("Securely using pull_request_target", and
  the same changelog). The workflow file, and a checkout that names no
  ref, come from the default branch, and the job is given the
  repository's secrets. In a public repository a default policy blocks
  the event unless the repository has an event policy that allows it,
  enforced from 2026-12-02. This repository is public.

## Run for this spec

On this host, Linux 6.18, Node 22.24.0, with this session's token for the
repository. Scratch files, not committed. No model was called, no label was
added and no workflow was started.

| | What was run | What it did |
|---|---|---|
| 1 | `gh api repos/mikev10/olympus/actions/workflows/428552013/runs`, every page | 170 runs, all `pull_request`. Five did not end `skipped` |
| 2 | `gh api repos/mikev10/olympus/actions/runs/45316704752`, `git log --diff-filter=A -- .github/workflows/benchmark-model.yml`, and `git cat-file -e 74e67220^:.github/workflows/benchmark-model.yml` | the run's `path` is the workflow's, its `event` `pull_request`, its `head_branch` `unit/r54`, created a day before the commit that added the file to `v2`, whose parent does not hold it |
| 3 | `gh api "repos/mikev10/olympus/contents/docs/benchmark/part-run.json?ref=<commit>"` for `v2`'s head and for d0ffda5f, the head of R44b's last paid run; and `gh api repos/mikev10/olympus/pulls/520` | the bytes at `v2`'s head are the bytes `git show` gives (SHA-256 `47e8fe2c…`), and R44b's commit gives the request that run used. The pull request's record holds `state`, `base.ref`, `head.sha` and `head.repo.full_name`. So a request can be read at a named commit, and held to a pull request's head, with `contents: read` and `pull-requests: read` and no checkout |
| 4 | A scratch test in `packages/benchmark`: `modelRunPlan` for the request committed today, with and without `BENCHMARK_TIER=fast` and `BENCHMARK_CALL_USD=0.15` | the same tier, the same price of a call, the same cap, the same items and arms, and the same file name, `v3-part-fast-claude-haiku-4-5-critic-sound-spec-tests-follow-spec.json`. For a whole run the name does change, `v1-model.json` against `v1-model-fast-claude-haiku-4-5.json` |
| 5 | `node scripts/driver-report-key.ts` for `packages/api` and the three drivers, on a clean tree, with a line appended to `packages/benchmark/src/comparison.ts`, and with a line appended to `benchmark-model.yml`. Both lines were removed | `6e8e0223…`, `ef42cb0a…`, `81917056…` and `a0dda74b…` each time. The unit needs no `run-driver` run |
| 6 | `gh api repos/mikev10/olympus/issues/528/events` | `gate-change` was added at 2026-12-26T23:29:40Z, and run 52025095501 of this workflow was created at 23:29:42Z and skipped |
| 7 | `gh api` for the repository's environments, secrets, Actions permissions and collaborators | 403 from the session's proxy, each |

## Where the entry and the code differ

- **No edit to the file on `v2` changes what a labelled pull request
  runs.** The entry speaks of "the commit the label was added to". A
  labelled pull request runs its own copy of the workflow (the records
  above), so a pull request can carry any version of it, with any cap.
  The run has to start on an event whose workflow file is `v2`'s. That is
  the first decision below.
- **What holds the key to `v2` is where the key is kept.** The entry's
  first line is that the code that enforces the cap and holds the key
  comes from the base branch. A workflow can be written that way. But a
  branch can carry a workflow of its own that names a repository secret:
  R54's did, before `v2` held the file. So the line is true only when
  GitHub itself refuses the key to a run that is not `v2`'s. That is the
  second decision.
- **"Nothing ties the label to the commit it was added for" is half
  right.** A started run is fixed to its event: a push after the label
  does not change it. What nothing names is the commit the person had
  read. A push a moment before the label is what runs, and the issue
  says so.
- **The guard is no longer one substring.** Since D-A-CI-11 it looks for
  each selector the request names (`benchmark-model.yml:140-148`). It is
  still a search of a source file, and the file's comment says what that
  is worth. Once the tier is `v2`'s, the two tests in the table above hold
  the same thing for the only tree that can run.
- **D-A-CI-11 rejected two things this spec takes.** An environment with
  a required reviewer, because "the one reviewer is the maintainer who
  adds the label, so it asks the same person twice". Here the
  environment's first work is the branch rule, which no label gives, and
  the approval is what makes the spend the maintainer's once a second
  person can start a run. And running the tier from `v2`, "for a run whose
  point is usually the tier's own change". D-A-BL-11 chose it all the
  same, in the entry's first line. What it costs is the third decision.
- **#228's second point is this unit's, for this workflow.** R71's spec
  leaves it here (`docs/plan/R71-result-binding.md:96-105`). The same
  point for `ci.yml`'s paid steps is outside the entry.

---

## Decisions the maintainer confirms

Merging the amendment takes each recommendation. To choose otherwise,
change the line here before merging.

1. **How a paid run is started.** **Recommended: a dispatch from `v2`
   that names the pull request and the commit.** GitHub runs `v2`'s copy
   of the workflow for it, only a person with write access can start
   one, and the commit the person read is an input, which is what #353
   asks for. The other answer keeps the two labels on
   `pull_request_target`. That also runs the default branch's copy. It
   names no commit beyond the head at the moment of the label, and in a
   public repository it needs an event policy that allows an event GitHub
   now blocks by default.
2. **Where the key is kept.** **Recommended: a key of the benchmark's
   own, in an environment named `benchmark`** whose branch rule is `v2`
   alone, whose one required reviewer is the maintainer, and where the
   administrators' bypass is turned off. Then GitHub refuses the key to
   every run that is not `v2`'s, whatever a branch's workflow says, and a
   paid run waits for the maintainer whoever started it. The key has its
   own spend limit at the provider, so the bound no code can move is the
   benchmark's and not shared with CI. The other answer keeps the
   repository's secret. The workflow then stops running a pull request's
   code, which closes a mistake in a tier, and does not stop a branch
   that carries a workflow of its own.
3. **A unit whose change is the harness or the corpus.** After this unit
   a pull request's own tier is never run with the key. **Recommended:
   such a unit merges on its free checks, and its paid run is made from
   `v2` after the merge**, with the result committed by a pull request
   that changes nothing else. That changes R70's two stops for a paid run
   and R71's proof run, each written for a label on the unit's own pull
   request. The other answer keeps a second start for a pull request's
   own code, behind an environment of its own with the maintainer's
   approval and a key with a small limit. It is not specified here. It
   would be a unit of its own, since it is the trust the header states
   today under another name.

## Deliverables

- **A paid run starts on a dispatch, and on nothing else.**
  `benchmark-model.yml` is triggered by `workflow_dispatch` alone. Its
  inputs are the kind of run, `part` or `whole`, and for a part the pull
  request's number and the commit. The `pull_request` trigger is removed,
  so a label starts nothing, and no run of this workflow is made and
  skipped each time a label is added.
- **Every job that is given the key runs `v2`'s copy.** Its first step
  refuses unless the run's ref is `refs/heads/v2`. No checkout in the
  workflow names a ref, and no step fetches a pull request's tree. The
  refusal in the file stops a mistake. What stops a person is the
  environment below. The request job is given no secret and has no such
  step, so it can be shown on the unit's branch before the merge.
- **The request is read as data, at the commit that was named.** A job
  that is given no secret runs a script from the benchmark package. It
  asks GitHub for the pull request and for
  `docs/benchmark/part-run.json` at the named commit, and holds all of
  these before anything is installed for the paid run:
  1. the number is digits and the commit is 40 hexadecimal characters;
  2. the pull request is open, its base is `v2`, and its head is this
     repository's;
  3. its head is the named commit. A push since the person read it
     refuses the run, and nothing is spent;
  4. the file exists at that commit, parses, and holds what the rules of
     `benchmark-model.yml:131-139` allow: `items`, `arms` or both, each a
     list of names, and an optional `corpus` version;
  5. the corpus version it names, or the corpus version `v2` where it
     names none (`benchmark-model.yml:149`), is a directory of `corpus/`
     in the checkout.
  A refusal names the rule. The selectors reach the paid job as the
  request job's outputs and from nowhere else.
- **The rules are apart from the reading.** One module asks GitHub and
  returns what it read as data. Another decides, from that data, with no
  network, so each rule is tested on fixtures (R108's split, which R71's
  spec takes too). The script imports only Node's own modules and uses no
  syntax Node's type stripping refuses, so the job that runs it installs
  nothing.
- **The key is handed to `v2` alone.** Each job that is given the key
  names the environment `benchmark` and reads the environment's secret,
  under a name no other workflow in the repository names. The workflow
  names no other secret. The environment's settings are the maintainer's to
  make, outside the repository, and the unit prints them: deployment
  from `v2` alone, the maintainer as the one required reviewer, no
  bypass, and a key of the benchmark's own.
- **`model-part` states its tier and its price of a call.**
  `BENCHMARK_TIER: fast` and `BENCHMARK_CALL_USD: '0.15'`, the values it
  runs under today (run 4). Its cap and its repetitions stay as stated.
- **One paid benchmark run at a time.** The concurrency group is one
  fixed name, and a run in progress is never cancelled.
- **The search of the tier's source stays, and two tests say why it can
  no longer fail by surprise.** The step of `benchmark-model.yml:140-148`
  now reads `v2`'s file. `comparison.test.ts:55-67` and
  `model.test.ts:184-196` are named beside it as what holds a selector to
  being honoured.
- **The header says what a start authorizes.** It replaces D-A-CI-11's
  paragraph: the code that runs is `v2`'s, the caps are held by that
  code, and what stands outside the file is who may dispatch, the
  environment's rule and reviewer, and the limit on the benchmark's key
  at the provider.
- **The wiring is held by a test.** A test in the benchmark package reads
  the workflow file as text and fails when any of these is taken out:
  the one trigger; the ref refusal and the environment in each job that
  reads a secret; the one secret name, which no other workflow file
  names; a checkout with no ref;
  the paid part job's need of the request job; and the tier and the
  price of a call in the part job.
- **The labels are retired in the documents.** Each sentence in the table
  above that names a label is corrected. Deleting the two labels is the
  maintainer's.

## The amendment the unit opens with

The entry has the workflow change declared as a CI amendment at the
unit's start and confirmed before it is built. The unit appends it to
`docs/decisions/amendment-ci.md` under the next free `D-A-CI` id, which it
takes then, and it holds the trigger, the inputs, the environment's name
and the secret's name as built from this spec. No contract of `core`
changes, and no `types.ts`.

## Where the unit stops for the maintainer

- **Before the workflow file is edited.** The CI amendment is confirmed
  first.
- **Before the proofs.** The environment and its key are the maintainer's
  to make. The unit prints the settings and waits. It does not make an
  environment, store a secret or change a setting itself, and it does not
  use the repository's secret in the environment's place.
- **Where GitHub answers otherwise than its documentation.** A dispatch
  on the unit's branch that GitHub will not start; a job from another ref
  that the environment lets through; a request job's token that cannot
  read the pull request or the file. The unit stops and says what
  happened. It does not fall back to a checkout of the pull request.
- **Before any paid run.** None is needed before the merge. The first is
  made from `v2` after it, and it is the maintainer's.
- **A gate path the spec does not declare.** `ci.yml`, anything under
  `packages/conformance/`, a manifest, the lockfile, a `vitest.config.*`
  or `.github/protected-paths.txt`.

## Out of scope

- CI's paid driver steps and the `run-driver` label (`ci.yml`), the
  reports they write (R81, R108) and their weekly cap (#424). They keep
  the trust they have.
- What the benchmark measures, its arms and its corpus (R70), a result
  bound to its run (R71), and a tier map (R72).
- A start that runs a pull request's own tier with a key (the third
  decision).
- A corpus read from a pull request as data. A request names a corpus on
  `v2`.
- A metering service outside GitHub, by the entry.
- A mode of the tier that prints what a request would run, without
  running it. D-A-CI-11 left it to the benchmark, and the tier already
  refuses a wrong request before a call.
- Pinning the actions the workflow uses to commits. They are named by
  tag today (`benchmark-model.yml:66`, `:68`, `:70`, `:102`), as in every
  workflow here. Noticed and not built.
- Pinning the commit of `v2` a run uses. A run uses `v2` as it stands
  when it starts.
- The spend limit at the provider, which nothing in the repository can
  state or check.
- Any change to a committed result, a comparison or
  `docs/benchmark/part-run.json`.

## Conformance

Each but the two proofs is a test in `packages/benchmark/test/`, shown
failing first against the code it replaces, or against the rule with its
check removed. None calls a model, and none needs a daemon or a token.

- **Each rule of the request, on fixtures.** A request is taken when
  every rule holds, and what it gives is the corpus, the items and the
  arms. It is refused when the number is not digits; when the commit is
  not 40 hexadecimal characters; when the pull request is closed; when
  its base is another branch; when its head is another repository's;
  when its head is another commit; when the file is absent at the commit;
  when it does not parse; when it holds a key that is not `items`, `arms`
  or `corpus`; when a list is empty or holds what is not a name; when
  `corpus` is not a version; and when the corpus is not on `v2`. Each
  refusal names its rule.
- **The rules load without the reading.** The module that decides imports
  nothing that opens a connection, shown by a test that reads its imports.
- **The script loads as its job loads it.** A test starts it under plain
  `node`, and one reads its imports and fails on any that is not Node's
  own.
- **The workflow carries the wiring.** The test of the last deliverable
  but one, each line of it.
- **A stated tier changes nothing a part run does.** `modelRunPlan` gives
  the same plan and the same file name with `BENCHMARK_TIER` and
  `BENCHMARK_CALL_USD` stated as with both left out, for the request
  committed today (run 4, kept as a test).
- **The request job, on GitHub.** Dispatched on the unit's branch for the
  unit's own pull request and its head, it passes and prints the
  selectors. Dispatched with a commit that is not the head, it fails and
  names the rule. Neither is given a secret.
- **The refusal of the key, on GitHub.** In the same run the job that
  names the environment is refused by the environment's branch rule,
  with no step run and nothing spent, because the run's ref is the
  unit's branch and not `v2`. Its record is the proof that a branch's
  copy of the workflow cannot reach the key.
- `test/comparison.test.ts`, `test/model.test.ts`, `test/result.test.ts`
  and `test/tokens.test.ts` as they stand pass unloosened.

## Done when

- every case above is present and passes:
  `pnpm --filter @olympus-ai/benchmark test`
- each case that changes behaviour was seen failing first, and
  `docs/decisions/R86.md` says what failed and how
- `git grep -nE "^  pull_request|github\.event\.pull_request|refs/pull" -- .github/workflows/benchmark-model.yml`
  prints nothing, and
  `git grep -n "secrets\." -- .github/workflows/benchmark-model.yml`
  prints the environment's secret alone
- `docs/decisions/R86.md` names the two runs of the request job and the
  run in which the environment refused the key, each by its id, with what
  each printed
- the CI amendment is in `docs/decisions/amendment-ci.md` with its id and
  the maintainer's confirmation
- the pull request carries `gate-change`, and the squash body carries
  `Gate-Change: acknowledged`
- every sentence the unit makes false is corrected, and the pull request
  names each: the header of `benchmark-model.yml` (`:4-34`),
  `.claude/skills/open-prs/SKILL.md:15`,
  `docs/plan/R71-result-binding.md:207-212` and rule 3 at `:172-173`, and
  `docs/plan/R70-benchmark-critics.md:187-189`, `:198-199` and `:203-204`
  among them (`CLAUDE.md`, working rule 7)
- [#353](https://github.com/mikev10/olympus/issues/353) is closed by the
  unit's merge, and the merge says on
  [#228](https://github.com/mikev10/olympus/issues/228) that its second
  point is done for this workflow and not for `ci.yml`
- `@olympus-ai/benchmark` has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass,
  and `node scripts/local-check.ts full` once
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `.github/workflows/benchmark-model.yml`
(`.github/protected-paths.txt:17`), which the entry declares, and
`.claude/skills/open-prs/SKILL.md` for the one sentence that names a label
(`:45` of the same file). The pull request carries `gate-change`. Nothing
under `packages/conformance/` changes, no `types.ts`, no manifest and no
lockfile. No paid driver suite's key moves (run 5), so the merge needs no
`run-driver` run for this unit's own files.

**Order with R70 and R71.** All three change `benchmark-model.yml`, and
none depends on another. Whichever merges second merges `v2` in and keeps
the other's change. Two things do not merge by themselves:

- R71's third rule holds a result to a run whose head commit is in the
  pull request's history (`docs/plan/R71-result-binding.md:172-173`).
  After this unit a paid run's head commit is a commit of `v2`. Whichever
  of the two merges second rewrites that rule to hold a result to a run
  of this workflow on `v2`.
- R70 and R71 each plan a paid run of their own change on their own pull
  request. Under the third decision's recommended answer, taken after
  this unit each makes that run from `v2` once its harness has merged.
  Taken before it, each keeps its label, and this unit changes how their
  jobs start and nothing they measure.

**Invariants.** I3, as R108 applied it to CI's own jobs: a session that
opens a pull request and commits its result is judged by a run whose
harness and cap it could not write. I4: the key is granted to one ref by
a rule outside the repository's files, and a workflow that names it from
anywhere else is given nothing. I5: a request that cannot be held to its
pull request's head, a corpus that is not on `v2`, and a run from any
other ref are refusals before a call, never a warning. I7: the pull
request's request is data. It names items and arms, it is never
executed, and no text of it reaches a command line unchecked. I8: each
rule has a test that fails when the rule is deleted, and the wiring has
one too. I10: no Greek name in an input, a secret's name, an
environment's name or a path. I1, I2, I6 and I9 are untouched.

**Known limits, stated now.**

- The first paid run of the new workflow is after the merge. Before it,
  what is shown is that the request is read and held, and that the key is
  refused to a run that is not `v2`'s. That `v2`'s own run is given the
  key and spends under its cap is first seen when the maintainer starts
  one.
- A harness change cannot be measured before it merges (the third
  decision). The free checks, and the tier held to its rules with a
  scripted call (`model.ts:134`), are what a pull request can show.
- The repository's secret is still within a pull request's reach through
  `ci.yml`. This unit takes the benchmark's spend out of that reach by
  giving it a key of its own. It does not change what the `run-driver`
  label authorizes.
- A person who can change the environment's settings is not held by
  them. Today that is the maintainer.
- The run uses `v2` as it stands when it starts. A change merged to `v2`
  is reviewed code, and it is what holds the cap from then on.
- The actions in the paid job are named by tag, and a tag can be moved by
  its owner.
- What GitHub's documentation says about a dispatch, an environment's
  branch rule and its reviewer was read and not run. The two proofs are
  where it is first seen here, and the unit stops if GitHub answers
  otherwise.
