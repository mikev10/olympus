# R11 — Learning loop

**Unit:** R11 (M3, maintainer)
**Depends on:** R2 Outcome measurement, R7 False-done benchmark, R8a Post-merge attribution and the baseline, P14 Enforcement record, R13b Nightly reviewers, R20 Role compiler
**Blocks:** R74, which waits on this unit.

Nothing reads the record to say what a later run should do differently. A
grant no run has used stays granted, and a denial that keeps meeting failed
work is seen only by whoever reads each run's report.

This unit builds the half of the loop that needs no model. A scheduled job
reads the store and derives two kinds of proposal from P14's record and the
policy each run was admitted with: a grant no record shows used is proposed
for removal, and a denial that recurs on failed work is proposed for a
person to review. A proposal is a record. A person reads it, dismisses it or
edits the policy file, and the runtime derives what became of it. The
runtime never edits a policy, a role or a rubric.

Written by the amendment A-R11-01 (`docs/decisions/R11.md`), drafted by the
nightly agent and checked against the code on `v2` at f2247ff. The
`DECOMPOSITION.md` entry is binding where this spec is silent. The entry
also asks for proposals to roles, prompts and task templates, accepted on
evidence the learner could not see. Those need an author that is a model and
a benchmark arm in which a model builds, and that arm is R70's and is not
built. They are not specified here, and "Where the unit stops for the
maintainer" says what they wait on.

---

## What the code holds, verified against it

| Input | Where it is | What it means here |
|---|---|---|
| `learn` is a station with a contract of the runtime's own kind, and no agent station | `core/src/station/contracts.ts:258`, `:190-201`, `:57-59` | the frozen design seats no model at `learn` |
| The machine and the line both throw on a run at `learn` | `core/src/station/machine.ts:559-560`; `api/src/line.ts:572-574` | nothing can be done with a run whose state is there |
| A merged run rests at `observe`, in either phase, and the walk that closes its window moves it to `exiting` and no further | `core/src/station/machine.ts:522`; `api/src/line.ts:319-321`; `api/src/observe.ts:428-439` | the only way on is across the `observe` exit |
| An approval a policy does not name resolves to `human-required`, and the example policy names none for `observe` | `core/src/policy/types.ts:324-330`; `examples/policy.yaml:20-28` | a run crossing into `learn` would wait for a person under the example policy, and under any other that does not name the exit |
| Only a merged run reaches `observe` | `api/src/line.ts:370-374` | a run that parked, halted or was refused would never reach `learn`, and those are the runs a denial stops |
| `learning` is a Vault reference kind, and no writer stores under it | `core/src/run/types.ts:31`; `vault/src/local/vault.ts:84`; `git grep -n "'learning'" -- packages` prints those two lines | the kind is keyed by a run and unused; this unit leaves it so |
| There is no `learning` package, and the spine and `CLAUDE.md` already name one | `ls packages`; `docs/plan/F1-spine.md:91`; `CLAUDE.md:40` | the package is new, and the vocabulary needs no amendment |
| A job template runs in place of a candidate on the `scheduled` trigger, and writes one nightly record beside the runs | `core/src/trigger/schemas.ts:64`; `api/src/intake.ts:160-162`, `:188-197`; `api/src/nightly.ts:162-189`; `vault/src/types.ts:1158-1174` | the loop is a sixth job, with a part of its own in that record |
| A template that needs a policy block is refused at validation without it | `core/src/policy/validation.ts:809-811`, `:832-833` | where the loop's window and its least sample are required |
| The policy file is read again at each firing, and the job is handed that policy | `api/src/schedule.ts:86-90`; `api/src/http/server.ts:900-903`; `api/src/nightly.ts:162` | the grants the loop examines are the ones in force that night |
| The policy file is read at every run's creation, and the roles directory compiled at admission | `api/src/http/server.ts:584`; `api/src/run.ts:970-973` | a person's edit governs the next admission with no restart |
| A run's admission record holds its resolved policy and its compiled roles, and a resume reads both from it | `vault/src/types.ts:809-817`; `api/src/run.ts:2058` | "a live run keeps the policy it was admitted with" is already how a run is read |
| A role's grants are a closed record: stations, writable globs, tools, egress, tier, escalation, ceiling, trigger kinds, budget, sensitive classes | `core/src/policy/types.ts:16-53` | what "a grant" can mean for a role |
| Every driver call is recorded before it is made, with its task, station and the role and version it ran under | `vault/src/types.ts:191-217`, `:236-239`; `api/src/line.ts:1238` | a role's use, and a station's, is on record |
| Every connection a sandbox's proxy decided is a decision with a verdict and a host, under the task and station whose sandbox it was | `vault/src/types.ts:423`; `sandbox/src/types.ts:206-210`; `api/src/decisions.ts:89-95` | an egress host's use, and its refusal, is on record |
| The connection's decision carries no sandbox id, and a build's install is recorded under the build's own task and station | `vault/src/types.ts:423`; `api/src/install.ts:332`; `api/src/line.ts:1680`, `:1233` | a connection is attributed to a task and a station, never to one sandbox of them |
| A sandbox opened in the record and never closed has verdicts the record does not hold | `api/src/outcomes.ts:335-338` | absence of a connection there is not evidence of no connection |
| An escalation is a decision naming both tiers | `vault/src/types.ts:454` | an escalation grant's use is on record |
| The relay's reading counts calls, tokens and refusals, and names no tool | `sandbox/src/types.ts:182-194`; `vault/src/types.ts:442` | no record says which granted tool was used, so none is proposed for removal |
| A refused relay request is a decision that carries the count and the bound that ran out | `vault/src/types.ts:442-447` | the second denial class |
| A host in a decision is the agent's choice, and the nightly reviewer is not given it | `api/src/nightly-review.ts:106-109`, `:131` | a refused host is data in a record a person reads, and enters no prompt |
| R2's rates are derived on read and nothing in the file writes | `api/src/outcomes.ts:525-544`; `git grep -n "vault\.\(record\|write\|commit\)" -- packages/api/src/outcomes.ts` prints nothing | a proposal's figures are derived the same way and stored only in the firing's record |
| A rate is a count, a sample and a one-sided 95% bound, on either side | `api/src/bounds.ts:15-27`, `:35-52` | the bound a correlation is held to exists |
| An unfinished run is in the population and in no throughput rate | `api/src/outcomes.ts:766` | whoever decides when a run stops decides what the sample holds (D-R18-06) |
| Which runs can no longer change is already a function | `api/src/nightly.ts:67`, `:74-76` | "settled" is not defined again |
| An attempt is an evidence bundle, and only `verify` writes one | `api/src/outcomes.ts:411-421`; `api/src/line.ts:2016`, the one call of `writeEvidence` | first-pass yield has a cell for `build` and no other station (#37) |
| Rolled yield is the product over whatever cells exist, and its `no-sample` test cannot be true: a cell exists only once it has a sample | `api/src/outcomes.ts:798-801`, `:507-518` | the figure reads as line-wide and is build's alone |
| A finding's outcome is `addressed` or `dismissed`, and `addressed` does not prove a fix | `vault/src/types.ts:1512-1514`; `docs/decisions/R28.md`, D-A-FO-02 | no proposal here reads a finding rate (#232) |
| A nightly finding's candidate is recorded under its job's template, so a run from it takes no run template, and only a bug-fix run may declare a reproduction | `api/src/intake.ts:229`; `api/src/run.ts:865`; `core/src/trigger/schemas.ts:48`; `api/src/validate.ts:654-658` | nothing yet ties a regression assertion to a finding |
| A person's dismissal is a record with a cause from a closed set and no text, behind a route and a command | `vault/src/types.ts:992-1000`; `api/src/findings.ts:443`; `api/src/http/server.ts:803-816`; `cli/src/cli.ts:863-873` | the shape a proposal's dismissal takes |
| The benchmark seats a model as a judge of finished work and never as its author | `docs/plan/R70-benchmark-critics.md:11-13` | there is no held-out run to accept a role's new text on |
| The corpus is read by `benchmark` alone, and no package depends on `benchmark` | `benchmark/test/hidden.test.ts:78`; D-R7-03 | the loop cannot read the corpus, and this unit reads no benchmark result either |
| A role file's whole content is its instructions, read from a directory and nothing else | `compiler/src/compile.ts:1-20` | nothing the loop writes can reach a role |
| No pending registry entry names R11, and `UnitId` does not hold it | `conformance/src/registry`; `conformance/src/kit/types.ts:33-35` | R11 owes nothing; it adds what it asserts |

---

## Where the entry and the code differ

- **"The `learn` station."** A run can reach `learn` only across the
  `observe` exit, which waits for a person under any policy that does not
  name it, and only a merged run is at `observe`. The loop here is a
  scheduled job that reads every run. No run's state enters `learn` in this
  unit.
- **"The loop reads the Vault — R2's rates, R7's results, R8's outcomes,
  P14's record, R13's review."** R7's results are files under
  `docs/benchmark/`, not Vault records (D-R7-03). This unit reads P14's
  record, the usage records, the admission records and run state. It reads
  no benchmark result, no observation and no reviewer's claim.
- **"Writes only proposals: to roles, prompts, task templates, and
  grants."** This unit proposes about grants. A proposal to a role, a prompt
  or a template is text somebody must write, and the entry accepts one only
  on held-out evidence. Both wait (see below).
- **"An unused grant is proposed for removal."** Use is on record for some
  kinds of grant and not for others. The unit proposes only where a record
  could have shown the use.

---

## Deliverables

- **A `learning` package** (`packages/learning`, `@olympus-ai/learning`).
  It holds the derivations as pure functions from records to proposals. It
  imports types from `core` and `vault` and nothing from `api`, opens no
  file, socket or process, and is never handed a `Vault`. `api` reads the
  store and calls it.
- **A job, `learn-proposals`.** A sixth job template on the `scheduled`
  trigger. It seats no model and provisions no sandbox. A firing reads every
  run admitted in its window, derives the proposals, and writes one nightly
  record whose `learning` part holds them. A store it cannot read whole
  refuses the firing (I5): a proposal is never derived from part of the
  record.
- **A policy block the job needs.** `triggers.learning` names the window
  and the least sample: how far back admissions are read, and the fewest
  runs a proposal may rest on. A schedule naming `learn-proposals` without
  it is refused at validation, as `observe-history` is without its window.
  The least sample has a floor in code, chosen at start with its reason; a
  policy may raise it and never lower it.
- **An unused grant is proposed for removal, for five kinds of grant.** The
  grants examined are those in the policy the firing was given. The sample
  is the window's runs whose admitted policy also held the grant and that
  have stopped moving (D-R11-24). A use in any run that held it, finished or
  not, is a use.
  - a role no call ran under;
  - a station in a role's `stations` at which no call ran under the role.
    A role's scope is resolved only at a station a driver is called at
    (`api/src/run.ts:1124-1139`), so a station no driver is ever called at
    reads as unused under every run. Before this kind ships, the unit's
    start reads every reader of `stations` and shows that removing such a
    station refuses no run admitted with it; where it cannot, the station
    is listed as not measured;
  - a host in a role's `network.egress` that no permitted connection names,
    on any task of the role at any station;
  - a host in `installRegistries` that no permitted connection names on any
    run;
  - an escalation grant under which no task of the role was escalated.
- **A grant with no use record is named, never proposed.** Each firing's
  record lists what it could not measure and why. `tools`: no record names a
  tool. `writableGlobs`, `sensitiveGrants`, and a trigger kind or
  subscription: not measured in this unit. A host grant is not measured for
  a firing whose sample holds a sandbox opened and never closed on a task
  that could have used it. An install registry is not measured where a run
  took an install another run made (D-R11-25), and a kind that fell short of
  the least sample is listed (D-R11-22).
- **A denial that recurs on failed work is proposed for review, for two
  classes of denial.** A refused connection, by its host, and a refused
  relay request, by the bound that ran out. Among the tasks of one role at
  one station, the proposal is made where the tasks that met the denial
  failed at a rate whose lower bound is above the upper bound of the rate
  for those that did not, and the denial was met in at least the least
  sample of runs, with at least as many on the other side (D-R11-22). The proposal names the denial and both rates, each with
  its count, sample and bound. It proposes no grant: what to do is the
  person's.
- **Runs left unfinished are counted both ways.** A task is failed where its
  status is `parked`, or `failed` on a settled run, and passed where it is
  `passed`. A cancelled task is left out. Every other task is unsettled:
  it is counted beside each rate, and a proposal is made only where it holds
  with every unsettled task counted against it. This is the rule D-R18-06
  left to be decided before a proposal reads a per-stack rate, and any later
  reader of one inherits it.
- **A proposal carries its evidence and no text.** Its kind, its target,
  its window, its counts and bounds, the SHA-256 of the policy the firing
  was given, and the hashes of the records it rests on, up to a stated cap
  with the number left out. A target is a role id, a station, a grant kind,
  and a host. A granted host is the policy's own text. A refused host is
  the agent's choice, so it is named only where it is one host by the rule
  a policy's host is held to (`core/src/policy/validation.ts:334-338`) and
  within a stated length; any other is counted under one key and not named.
  No field holds a claim, a message, a detail or anything a model returned
  (I7).
- **A proposal cannot name what judges.** The target is a closed union of
  the five grant kinds and the two denial classes. A proposal naming an
  acceptance test, the verification manifest, a rubric, the corpus, a metric
  of R2's, an approval, a cap or a protected path does not compile, and the
  Vault refuses a record holding one that reached it past the compiler (I3).
  A removal can only narrow what a role may do.
- **What became of a proposal is derived, never set.** A proposal is named
  by the hash of its kind and target. It is `open` while the latest
  completed firing derives it. Each firing reads the one before it and says
  of every proposal it no longer derives why not: the policy no longer holds
  the target, or now grants the host a denial named (`applied`, D-R11-23), a use is now on record, the sample fell below the
  least, or the rates no longer differ. No route, command or model reports a
  proposal applied (I2).
- **A person dismisses a proposal, with a cause and no text.** One record
  for each proposal, written once, with a cause from a closed set chosen at
  start. A dismissed proposal stays dismissed however often it is derived
  again.
- **A person reads proposals and their evidence.** `GET /proposals` and
  `POST /proposals/<id>/dismiss` on the API, and `proposals` and
  `dismiss-proposal` on the CLI, beside `findings` and `dismiss-finding`.
- **Nothing applies a proposal but a person's edit.** No code path writes
  the policy file, the roles directory or the rubrics directory. An edit
  governs runs admitted after it, and a run admitted before it resumes under
  what its admission recorded.
- **Rolled yield says what it multiplied (#37).** The stations it requires
  are a constant: those at which the runtime judges an attempt, which is
  `build` alone until a unit makes another station judge one. The figure is
  the product over those stations and no other key, it is published with
  their names, and a required station with no sample makes it `null`. The
  test that could never be true is removed.

## Contract amendments, landed in this unit's pull request

- **A-R11-02:** `JobTemplateId` gains `'learn-proposals'`, in
  `packages/core/src/trigger/schemas.ts`. `TriggerPolicy` gains
  `learning?: LearningPolicy`, the window and the least sample, in
  `packages/core/src/policy/types.ts`.
- **A-R11-03:** `NightlyRecord` gains `learning`, null for every other job
  and for a record stored before this unit: the window, the policy's hash,
  what was read, the proposals, what lapsed and why, and what was not
  measured. With it the proposal, its target union and its evidence. In
  `packages/vault/src/types.ts`. Each carries `collectedBy: 'runtime'`.
- **A-R11-04:** the proposal's dismissal record, its closed set of causes,
  and the Vault's write and read for it, in `packages/vault/src/types.ts`.

`EnforcementDecision`, `UsageRecord`, `AdmissionRecord`, `MeterReading`,
`EgressConnection`, `FindingOutcome`, `StationContract` and the driver
contract stay as they are. A need for any other change to a contract file
stops the unit.

## Where the unit stops for the maintainer

- **Proposals a model drafts.** A change to a role, a prompt or a task
  template is text, and the entry accepts one only on evidence the learner
  could not see. No benchmark arm seats a model as the author of work until
  R70's second part, so there is nothing to accept a role's new text on.
  That half is a unit of its own, R127, depending on this unit and on R70
  (D-A-BL-34).
  It carries with it: rates kept by role version (D-A-RC-04), refusing a
  proposal that improves a rate by shrinking what is measured (D-A-LC-05),
  turning a nightly reviewer's review into proposals (D-A-NR-05), and
  choosing review seats by track record (R31's out-of-scope list).
- **A finding proved fixed (#232).** No proposal in this unit reads a
  finding rate, so nothing here needs `remediated`. Nothing yet ties a
  regression assertion to a finding. #232 is not closed by this unit. It
  goes with seat choice, to R127, and so does R28's limit that a
  finding repeated in one result counts twice.
- **A run entering `learn`.** Not built. If the maintainer wants a run's
  state to end there, the `observe` exit needs a rule of its own first.
- **Applying a proposal without a person.** D-A-LC-05 allows it later, for a
  class of proposal whose harm R7 has bounded. Not here.

## Out of scope

- Any model, seat, role or sandbox for the loop.
- Proposing a grant, a wider scope, a higher tier, a larger budget or a
  looser approval. The loop narrows or asks; it never widens.
- Tool grants. Closing that needs the relay to record which tool a request
  named, which is a change to `MeterReading` and a unit of its own.
- Writable globs, sensitive classes, trigger kinds and subscriptions.
- Any change to what a control decides or what P14 records.
- Reading R7's results, R8's observations, R13b's reviews or R28's finding
  rates.
- Rates by role version, by goal, or by planner.
- Carrying a person's earlier answers or an approved spec into a later run
  (R74).
- Anything one run learns reaching another run's context. Nothing here
  enters a prompt.
- `review` recording attempts, and a line-wide rolled yield. Both wait on
  the unit that makes a review's findings gate.
- A dashboard. The proposals are read through the API and the CLI.

## Conformance

Each is a registry assertion that fails when what it covers is deleted (I8).
None calls a model or needs a container: the store is written by the test.

- `I4.loop-proposes-and-a-person-applies`: a firing over a store that holds
  an unused grant leaves the policy file, every role file and every rubric
  byte for byte as they were, and the `learning` package's source imports no
  module that opens a file, a socket or a process, and no value from
  `@olympus-ai/vault`.
- `I4.policy-edit-governs-later-admissions-only`: after the policy file
  loses a grant, a run admitted before the edit resumes with the grant its
  admission recorded, and a run admitted after has none.
- `I3.proposal-cannot-name-what-judges`: a compile-error fixture for each of
  an acceptance test, the verification manifest, a rubric, the corpus, a
  metric, an approval and a cap as a proposal's target; and the Vault
  refuses a nightly record whose `learning` part holds a target outside the
  union.
- `I2.proposal-outcome-is-derived`: a proposal reads `applied` only when a
  later firing's policy no longer holds its target, and no request to the
  API can set it.
- `I5.unused-grant-needs-a-use-record`: for each of the five kinds, a grant
  with one use on record is not proposed and the same store without the use
  proposes it; a tool grant is listed as not measured and never proposed;
  with one sandbox opened and never closed on a task of the role, no host of
  that role is proposed and the record says why.
- `I5.proposal-below-the-least-sample-is-not-made`: one run short of the
  least sample derives nothing, and a policy naming a least sample below the
  floor is refused at validation.
- `I5.learning-refuses-a-store-it-cannot-read-whole`: with one run's
  decisions unreadable, the firing is recorded as refused and holds no
  proposal.
- `I5.unsettled-tasks-count-against-a-proposal`: a correlation that holds
  with the unsettled tasks left out and fails with them counted against it
  derives nothing, and the record carries their count.
- `I5.denial-on-failed-work-is-proposed-for-review`: a refused host met only
  by tasks that parked, across the least sample of runs, is proposed with
  both rates; the same denial met equally by passed tasks is not.
- `I7.proposal-carries-no-text`: a store whose claims, failure details and
  refused hosts hold a marker string yields a `learning` part in which the
  marker appears only as a refused host that is one host by the policy's
  rule, and a refused host with whitespace in it, or over the length, is
  counted and not named.
- `I2.rolled-yield-names-its-stations`: rolled yield is `null` over a window
  with no build attempt, equals build's first-pass yield otherwise, and is
  published with the stations it multiplied.

## Done when

- every conformance entry above is present and passes:
  `node scripts/local-check.ts preflight <each id>`, then
  `node scripts/local-check.ts full` once
- on the real path with a store the test wrote, a firing of
  `learn-proposals` writes one nightly record with a `learning` part, the
  firing after a policy edit reads the removed grant's proposal as
  `applied`, and `olympus-ai proposals` prints both
- a policy with no `learning` block and no schedule naming the job
  validates and fires nothing, and the example policy and what `init`
  writes are unchanged
- `git grep -n "learn-proposals" -- packages/core/src` prints the template,
  and `ls packages/learning/src` lists the package
- [#37](https://github.com/mikev10/olympus/issues/37) is answered by the
  rolled-yield assertion; `docs/plan/R2-outcomes.md` says which stations the
  figure requires
- `README.md` says what `learn` is after this unit (lines 49, 65 and 92
  today say no run enters it and name R11), and every other sentence in
  `README.md`, `CONTRIBUTING.md` and `docs/plan/` the unit makes false is
  corrected, and the pull request names each (`CLAUDE.md`, working rule 7)
- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/core/src/policy/types.ts`,
`packages/vault/src/types.ts`, `packages/conformance/`, the new package's
`package.json` and `tsconfig.json`, `packages/api/package.json` and
`pnpm-lock.yaml` are protected, so the pull request carries the
`gate-change` label and the squash body carries `Gate-Change: acknowledged`.
The entries register in the invariant files CI already runs. A new file
under `packages/conformance/test/registry/` would need a workflow change,
which the unit declares at start if it takes one.

**Invariants.** I1: the loop is the runtime's own code, holds no handle
that writes, and no agent is seated. I2: what became of a proposal is
derived from later records, and no figure is a model's. I3: a proposal
cannot name what judges, by type and at the Vault. I4: nothing is granted,
widened or removed by the loop; a grant changes only by a person's edit to
a file the runtime does not write. I5: a store read in part, a grant with
no use record, a sample too small and a sandbox never closed are a refusal
or a named gap, never a proposal. I7: a proposal holds ids, counts and
hosts within a class, and enters no prompt. I8: each claim above has an
assertion that fails when it is deleted. I9: the job runs in the service,
and the CLI reads. I10: the template, the block and the record are plain
names.

**Known limits, stated now.** Disuse over a window is not proof a grant is
unneeded: a host used once a quarter reads as unused over a month, which is
why a person decides. A use the record does not hold is not seen, and the
unit names each case it knows of and proposes nothing there. A grant used
only by work that should not have been done still reads as used. The
correlation of a denial with failed work is not a cause: a task that was
going to fail may also be the one that reaches for a host. Runs on one
repository are not independent, so each bound is narrower than the truth,
as R2 says of its own. And the loop reads only what this store holds: a
second service with its own store learns nothing from this one.
