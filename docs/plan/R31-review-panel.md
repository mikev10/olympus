# R31 — Multi-seat review panel

**Unit:** R31 (M3, maintainer)
**Depends on:** R9 Separation of duties across every seat, R14 Model tier per station and escalation, R20 Role compiler
**Blocks:** nothing named yet.

`review` seats one reviewer, and beside it one security reviewer (R9). The
station contract has had a `requiresPanel` flag since F2, and a table that
sets it is refused: "a panel of one reviewer is not a panel"
([#112](https://github.com/mikev10/olympus/issues/112)).

This unit seats a panel. A policy names the family of each seat, the host
names the driver that fills it, and admission refuses a run whose panel
cannot be filled as named. Each seat reviews alone and is recorded as one
seat is today. A step of the runtime's own then writes one record that
links every seat's findings, adding none and dropping none.

Written by the amendment A-R31-01 (`docs/decisions/R31.md`), drafted by the
nightly agent and checked against the code on `v2` at c45c2a7. The
`DECOMPOSITION.md` entry is binding where this spec is silent. Earlier
units point at "the M3 panel" for one thing the entry does not ask for: a
review whose findings gate the line. It is not specified here, and "Where
the unit stops for the maintainer" says why.

---

## What the code holds, verified against it

| Input | Where it is | What it means here |
|---|---|---|
| `ExitGate.requiresPanel` is a boolean on every station contract | `core/src/station/types.ts:42-46` | the flag exists; no shape change is needed to set it |
| A table that sets it at any station the line runs is refused | `core/src/station/contracts.ts:361-363`; held by `core/test/station-machine.test.ts:127`, `:133` | the refusal this unit narrows to every station but `review` |
| Admission checks the shipped table with that function | `api/src/run.ts:463` | where a run meets the refusal |
| Every shipped contract sets it `false` | `core/src/station/contracts.ts:166`, `:210`, `:221`, `:281` | a run today never asks for a panel |
| One driver fills the review seat and the security seat | `api/src/run.ts:120-125` (`reviewer: Driver`); `api/src/line.ts:716-719`, `:2295` | a second reviewer has no driver to run on |
| The host names one driver for each of eight seats, `reviewer` among them, and builds at most three drivers | `api/src/host/compose.ts:87`; `:242`, `:245`, `:247`; `:263` | with one driver building, at most two reviewers of other families can be seated until R102 |
| `review` runs one seat for one task: its kind from the task's id, its role fixed by the kind | `api/src/line.ts:2294-2298` | a panel seat is one more call of this function, under the `reviewer` role |
| The seat is checked against every author before the reviewer runs, from the model the driver resolves, and again after, from the model the result reports; the weaker grade is kept | `api/src/line.ts:2310`, `:2344-2348`; `core/src/station/machine.ts:258-281` | the per-seat grading the entry asks for exists and is reused whole |
| A reviewer of an author's family is refused at L3 and seated with its grade below | `core/src/station/machine.ts:267-276`, `:277-280` | unchanged for each panel seat |
| Two identities are one when role, driver and model all match | `core/src/station/machine.ts:238-241` | the test for two panel seats being one reviewer twice |
| The security seat is a task `parseGraph` derives beside every review task, with a reserved suffix | `api/src/validate.ts:761-763`; `core/src/station/contracts.ts:100-113` | the pattern a panel seat follows: a task of its own, so every counter counts it |
| `parseGraph` is given a run id, a commit and a workspace, and no policy | `api/src/validate.ts:663-667`, `:679` | it cannot know how many seats to derive as it stands |
| A resume reads level, policy and artifacts from the run's admission record | `api/src/run.ts:298` | a resumed run derives the seats it was admitted with |
| A seat's findings are read from its final message and recorded beside its result, before the commit | `api/src/line.ts:2349-2364`; `api/src/findings.ts:96-115` | "recorded separately before any merge" holds for one seat already |
| The findings record names its task, its seat kind and the model the seat ran as | `vault/src/types.ts:1365-1377` | a panel seat's record is told from another's by its task id; no field is missing |
| A findings record counts only where its task's committed result is the one it names | `api/src/findings.ts:216-218` | a panel seat must be a task with a result of its own, or its findings are never read |
| A finding is named by its source record and its index | `vault/src/types.ts:1383-1392`; `api/src/findings.ts:122-125` | what a combined entry links to |
| The review task passes whatever was found | `api/src/line.ts:2350-2352`, `:2365-2369`; `docs/decisions/P4.md:185` (D-P4-07) | no finding gates today, and none gates after this unit |
| Every review seat assembled is appended to run state | `core/src/run/types.ts:341-342`; `api/src/line.ts:2461` | N seats are N entries, with no change to the type |
| A run's review grade is the weakest among its seats | `api/src/outcomes.ts:471-482` | a panel with one weak seat reads as that seat, which is the honest reading |
| The policy document has no field about review | `core/src/policy/types.ts:210-246` | the composition is a contract amendment |
| The worst-case cost counts every graph task at an agent station | `api/src/cost.ts:273-279` | a seat that is a task is priced at admission without a rule of its own |
| Admission requires the `reviewer` and `security-reviewer` roles of every run | `api/src/run.ts:962-965` | a panel needs no new role |
| R4 left review seats in parallel out of scope | `docs/plan/R4-parallel.md:62` | still out of scope here |

---

## Deliverables

- **A policy names the panel.** An optional `reviewPanel` in the policy
  document lists one model family for each seat, in seat order. Absent or
  null, a run seats one reviewer as today. A list of fewer than two is
  refused when the policy is validated, and so is one longer than a stated
  most, chosen at start with its reason. A family is the declared
  `ModelFamily`, never read from a model's name (I6).
- **The host names the drivers.** Seat one is the `reviewer` seat the host
  names today. Each later seat has a seat name of its own beside it, read
  from the same two places every other seat is (`FACTORY_CODEX_SEATS` and
  the endpoint file). The policy never selects a driver.
- **A panel that cannot be filled as named is refused at admission.**
  Before a base is taken or a model is paid for, each policy seat is held
  against the driver the host named for it. A seat with no driver, a
  driver whose declared family is not the seat's, and two seats that
  resolve to one identity (the same role, driver and model) are each a
  refusal that names the seat. A host that names more seats than the
  policy lists is not refused, and the extra drivers are never called.
- **Each seat is a task.** Seat one keeps the review task's id, so a run
  with no panel reads as it does today. Each later seat is derived beside
  it under a reserved form of id, as the security seat is, with the review
  task's dependencies, role and grants. A graph may not name an id of that
  form. Whether `parseGraph` is told the seat count or the seats are
  derived where admission holds the policy is decided at start; either
  way a named graph, a drafted graph and a resumed run derive the same
  seats from the policy the run was admitted with.
- **Each seat is seated and recorded as one seat is today.** `review`
  runs once for each seat: checked against every author before and after
  it runs, given the review contract's grants and nothing else, recorded
  as a `ReviewSeat` of kind `review` with its independence, and its
  findings written to a findings record of its own before the commit. No
  seat is given another seat's result, findings or tree.
- **A seat that ran as another family is not counted.** Where a seat's
  result reports a family other than the one the policy names for it, the
  seat is refused and the run does not advance. It is never recorded
  under the family the policy asked for.
- **The runtime combines, and adds and drops nothing.** When every seat of
  a review task has passed, the runtime reads their findings records from
  the Vault and writes one panel record for the task. It names each seat
  with its findings record, and holds one entry for each distinct
  category, path and line, linked to every seat finding that named it. A
  seat finding the runtime refused is listed with its cause, and a seat
  whose result was unreadable is named as that, never as a seat that found
  nothing (I5). No model is called.
- **The Vault holds the panel record to its sources.** A panel record is
  refused at write unless every link names a located finding in one of
  its seats' records with the same category, path and line, every located
  finding of every seat is linked exactly once, and every other finding
  is listed with a cause.
- **`requiresPanel` can be satisfied, at `review` alone.** A contract
  table that sets it at `review` is valid. At any other station it is
  refused as today. With it set, a run whose policy names no panel is
  refused at admission, and `review` does not exit while a review task
  lacks its panel record. The shipped table keeps it `false`: a policy
  that names a panel seats one whether or not the flag is set, and the
  exit waits for the record either way.
- **The cost of a panel is in the figure admission approves.** The
  worst case counts every seat, so a run with a panel of three is shown
  three reviewers' cost before it is admitted.

## Contract amendments, landed in this unit's pull request

- **A-R31-02:** `PolicyDocument` gains
  `reviewPanel?: ReviewPanelGrant | null`, and `Policy` gains
  `reviewPanel: ReviewPanelGrant | null`, null where the document sets
  none, as `planning` is. `ReviewPanelGrant` is `{ families: ModelFamily[] }`.
  In `packages/core/src/policy/types.ts`.
- **A-R31-03:** `StationRefusal` gains a refusal for a seat whose result
  reports a family the policy did not name for it, and one for an exit
  from `review` with a panel record missing. In
  `packages/core/src/station/types.ts`. The comment on
  `ExitGate.requiresPanel` says what the flag now means. Its type is
  unchanged.
- **A-R31-04:** the panel record, and the Vault's write and read for it,
  in `packages/vault/src/types.ts`. It carries `collectedBy: 'runtime'`.

`ReviewSeat`, `ReviewSeatKind`, `SeatIdentity`, `ReviewFindingsRecord`,
`SeatFinding`, `TaskResult` and the driver contract stay as they are. A
need for any other change to a contract file stops the unit.

## Where the unit stops for the maintainer

- **A review whose findings gate the line.** R9, R17 and R28 each leave
  "a review verdict that gates the line" to "the M3 panel"
  (`DECOMPOSITION.md`, R9's "Not in this unit"; D-P4-07). R31's entry does
  not ask for it, and this spec does not add it: a review task passes
  whatever its seats found, and the person at `integrate` reads the panel
  record. A rule that turns findings into a status needs a rubric, a
  contract for what fails, and an answer to I2 that a panel alone does
  not give. It is a unit of its own, placed by an amendment.
- **A third family.** The host builds three drivers. With one building,
  a panel of two other families is the most it can fill; a third waits
  on R102.

## Out of scope

- A finding, or any number of them, changing a task's status, sending a
  change back, or refusing an exit.
- A model that combines, summarises, ranks or removes findings.
- Grouping findings that name different lines or categories as one
  problem. That is a judgement, and the runtime makes none here.
- A panel of security reviewers. The security seat stays one seat, filled
  by the `reviewer` seat's driver as today.
- Weighting or choosing reviewers by track record (R127, reading R28;
  D-A-BL-34).
- The families that may fill a review seat as a constraint on every run
  (R101). Both units change the policy's review fields, so whichever
  starts later is built on the other, and a panel seat's family is held
  to R101's list where one is set.
- The number of reviewing families by risk class (R73).
- Running a panel's seats at once (R4 left it out).
- A new driver (R102), and which model a tier resolves to.
- The nightly reviewers (R13b) and the drafting critics (R19).
- Changing what L3 refuses or what a lower level records for a seat of an
  author's family, which waits on R99's result.

## Conformance

Each is a registry assertion that fails when what it covers is deleted
(I8). None calls a model: the seats run on drivers the test owns.

- `I5.panel-not-fully-seated-is-refused`: a policy naming two seats on a
  host that names one driver, and one whose second driver declares
  another family than the policy names, are each refused at admission
  with nothing provisioned, no model called and no run state left.
- `I6.panel-seats-are-distinct-reviewers`: two seats that resolve to the
  same role, driver and model are refused at admission.
- `I6.panel-seat-graded-against-every-author`: each seat's `ReviewSeat`
  holds every author and the weakest grade against them; at L3 a panel
  with one seat of an author's family does not advance.
- `I6.panel-seat-reads-no-other-seat`: with a first seat that has
  recorded a result and findings, the second seat's context and tree hold
  neither, nor the first seat's tree.
- `I6.panel-seat-of-another-family-is-not-counted`: a seat whose result
  reports a family the policy did not name is refused, and no `ReviewSeat`
  or findings record is committed for it.
- `I2.panel-findings-recorded-by-seat-before-combining`: after a panel of
  two, the Vault holds one findings record for each seat, each naming its
  own task and result, and the panel record names both.
- `I2.panel-record-adds-and-drops-nothing`: a panel record with an entry
  no seat raised, one that leaves out a located finding, and one that
  leaves a refused finding unlisted are each refused by the Vault at
  write; two seats naming one category, path and line are one entry with
  two links.
- `I5.panel-unreadable-seat-is-not-a-clean-seat`: a seat whose message
  cannot be read as findings is named unreadable in the panel record.
- `I5.panel-required-and-not-named-is-refused`: with `requiresPanel` set
  at `review` and a policy that names no panel, admission refuses; with
  one named, `review` does not exit until every review task has its
  panel record.
- `I5.panel-cost-is-counted-at-admission`: the worst case for a panel of
  N holds N review seats for each review task.
- The assertion that `verify` with `requiresPanel` is refused
  (`core/test/station-machine.test.ts:127`) stays as it is.

## Done when

- every conformance entry above is present and passes:
  `node scripts/local-check.ts preflight <each id>`, then
  `node scripts/local-check.ts full` once
- on the real path with two drivers the test owns, a run whose policy
  names a panel of two ends `review` with two `ReviewSeat` entries of kind
  `review`, two findings records, one panel record, and the security seat
  as before
- a run whose policy names no panel produces the same task ids, records
  and cost figure as on `v2` before the unit
- `git grep -n "a panel of one reviewer is not a panel" -- packages/core/src`
  still prints the refusal, and the test at
  `core/test/station-machine.test.ts:127` passes unchanged
- the example policy and what `init` writes still validate, and name no
  panel
- `README.md` and the documents under `docs/plan/` are corrected where
  the unit makes a sentence false, and the pull request names each
  (`CLAUDE.md`, working rule 7); `README.md` names no panel today
- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/core/src/policy/types.ts`,
`packages/core/src/station/types.ts`, `packages/vault/src/types.ts` and
`packages/conformance/` are protected, so the pull request carries the
`gate-change` label and the squash body carries `Gate-Change: acknowledged`.

**Invariants.** I2: no seat and no panel reports a status; the panel
record is the runtime's, built from records the runtime wrote, and a
review task passes as it does today. I4: a panel exists only where a
policy names it, and the policy selects no driver. I5: a panel that
cannot be filled as named, a seat that ran as another family, an
unreadable seat and a required panel that is not named are a refusal, a
refusal, a named gap and a refusal, never a shorter panel. I6: each seat
is graded against every author from declared families, two seats are
never one reviewer, and no seat reads another. I7: a finding's note stays
in the reviewer's claim and enters no record and no prompt, as today. I8:
each claim above has an assertion that fails when it is deleted. I10:
the field, the record and the refusals are plain names.

**Known limits, stated now.** A panel multiplies the cost of `review` by
its size. Below L3 a seat of an author's family is seated and graded, so
a panel is as independent as its weakest seat says and no more. Two seats
that describe one problem at different lines are two entries. Two
families can share a blind spot, and nothing here measures how often
(R99). And the panel record is read by a person at `integrate`: until a
unit makes findings gate, a panel finds more and stops nothing.
