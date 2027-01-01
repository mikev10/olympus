# R101 — The policy names the family that reviews

**Unit:** R101 (M2, maintainer; opens with a contract amendment)
**Depends on:** R9 Separation of duties across every seat, R14 Model tier per station, R31 Multi-seat review panel, R73 Review depth set by policy risk class
**Blocks:** nothing by the dependency table.

Which driver fills a seat is set in the host's environment, and a
reviewer's family is the one its driver declares. A policy that names a
review panel names a family for each of its seats, and a run the host
cannot fill that way is refused. A policy with one reviewer, which is what
the shipped policy is, cannot say which family reviews, and no policy can
say it of the security seat. So for most runs the one setting that decides
a review's independence is outside the file that is reviewed and hashed
([#389](https://github.com/mikev10/olympus/issues/389), its third part).

This unit adds one list to the policy: the model families that may fill a
seat at `review`. It is a constraint and nothing else. A run whose reviewer
would be of a family outside the list is refused before it starts, and a
seat that resolves or reports such a family where it runs is refused there.
The list never selects a driver, never fills a seat, and never changes a
grade or what L3 refuses. Left out, a policy does what it does today.

Written by the amendment A-R101-01 (`docs/decisions/R101.md`), drafted by
the nightly agent and checked against the code on `v2` at c924e752 on
2026-12-31. The `DECOMPOSITION.md` entry is binding where this spec is
silent. Four choices are the maintainer's, each with a recommendation
("Decisions the maintainer confirms"); the deliverables and the done-when
are written for the recommended answers.

---

## What the code holds, verified against it

These are the assumptions the unit rests on. Each was read on `v2` at
c924e752, and the rows marked with a run were also run ("Run for this
spec"). Paths are under `packages/` unless they start with `.github/`,
`docs/` or `examples/`.

| Input | Where it is | What it means here |
|---|---|---|
| The rule: reviewers never share the author's family, and where one family is all there is the run reports reduced independence | `docs/plan/F1-spine.md:38` | I6 is not changed. The list lets an operator ask for a refusal where the rule allows a report |
| A family is a branded string a driver assigns, never read from a driver's id or a model's name | `core/src/driver/contract.ts:16`, `:18-23` | the list holds values of that type, compared as written |
| A family in a policy is lower-case letters, digits, `.`, `_` and `-` | `core/src/policy/validation.ts:178-183` | the alphabet a panel's families are held to is the list's |
| Each shipped driver declares one family whatever the tier: `claude`, `openai`, and the operator's own for an endpoint | `drivers/claude-code/src/driver.ts:151`, `:440`; `drivers/codex/src/driver.ts:119`, `:247`; `drivers/openai-compatible/src/config.ts:37-38`, `:217-218`, `driver.ts:240` | with the shipped drivers a seat's family is known at admission. The contract does not promise it: `resolveModel` returns an identity for each tier (`core/src/driver/contract.ts:154`) |
| The host's environment gives each seat its driver: the endpoint's and Codex's in the seats each names, Claude Code in the rest | `api/src/host/config.ts:56`, `:58`; `api/src/host/compose.ts:103`, `:194-207`, `:279`, `:281` | the policy selects nothing today, and selects nothing after this unit |
| A policy names a family for each seat of a review panel, and a panel is two or three seats | `core/src/policy/types.ts:240-255`; `core/src/policy/validation.ts:1047-1059`; run 2 | a policy with one reviewer has no place to name a family |
| A key a policy document does not declare is refused | `core/src/policy/validation.ts:65-69`, `:242`; runs 1 and 11 | the field is a contract amendment and cannot arrive by accident |
| The resolved policy is what is hashed into the Vault, and every optional grant resolves to a value or `null`, never undefined | `core/src/policy/types.ts:354-387`; `core/src/policy/engine.ts:238-241` | the list is in the policy of record, and absence is a state the type spells |
| A run's recorded policy is validated as a document and resolved again when it is read back | `api/src/run.ts:484-488`, `:1510`, `:1950`; `core/src/policy/types.ts:324-327` | a document accepts `null` for an absent grant, and a record written before the unit resolves to no list |
| Seat one and the security seat run on the `reviewer` driver, and a panel's later seats on `reviewer2` and `reviewer3` | `api/src/panel.ts:19-22`, `:29-32`; `api/test/panel.test.ts:52-61` | three drivers at most fill every seat at `review` |
| The security seat and each later panel seat are tasks derived beside the review task, with its role | `api/src/validate.ts:858-859`; `api/test/panel.test.ts:29-36` | every seat at `review` runs under the review task's scope, so at its tier |
| Admission holds a panel to the host before a base is taken: a seat with no driver, a driver whose model is of another family than the seat's, and two seats that are one reviewer | `api/src/panel.ts:61-128`; called at `api/src/run.ts:1550`, before the base at `:1619`; run 9 | the place the list's check is made, and the shape of its refusal (`panel.ts:46-48`) |
| It asks at the role's starting tier and at each tier a risk class can raise the role to | `api/src/panel.ts:82`, `:131-142`; `api/src/review-depth.ts:63` | the tiers the list is asked at. An escalation's tiers are not asked at admission |
| With no panel, admission asks the reviewer's driver nothing about its family | `api/src/panel.ts:66-78`; runs 8 and 8b | a one-reviewer run is admitted with a reviewer of any family today |
| A resume makes the panel's check again, while the run is not past `review` and its artifacts are unchanged | `api/src/run.ts:2157-2163` | where the list is held on a resume |
| A panel names no family for the security seat | `api/src/panel.ts:35-42`; `api/test/panel.test.ts:63-66` | under a panel the security seat is held to no family by the policy |
| A review seat's tier is its role's at `review`, raised by a class's floor and by an escalation the policy grants, from counts run state keeps | `core/src/policy/tier.ts:50-59`; `api/src/line.ts:2430` | a seat can run at a tier admission did not ask about |
| A panel seat is held to its named family where it runs: before the call, from the model its driver resolves, and after, from the model its result reports | `api/src/line.ts:2415`, `:2431`, `:2467`, `:2498-2504` | the two places the list is held on the line |
| A refused panel seat commits no seat and no findings record, and the run does not advance | `conformance/src/registry/panel.ts:403-410`, `:430` | what a seat refused for the list leaves behind |
| A seat with no panel whose result reports another model keeps its place, at the weaker of the two grades | `api/src/line.ts:2468-2472` | with no list this stays as it is |
| A reviewer of an author's family is refused at L3 where its seat runs, and below L3 is seated at the grade `different-model` or `same-model` | `core/src/station/machine.ts:260-263`, `:296-319`; runs 4 to 6 | unchanged by this unit. The list is checked beside it, and neither replaces the other |
| A station refusal is one of a closed set of reasons, each with its own fields | `core/src/station/types.ts:253-287` | a seat refused for the list needs a reason of its own (A-R101-03) |
| Every refusal reason has a decider and a row in the registry's table, whose key fails to compile without the row | `api/src/decisions.ts:48-69`; `conformance/src/registry/decisions.ts:54-57`, `:668-676` | the new reason needs both |
| The nightly jobs seat the same `reviewer` driver, under the service's policy, and refuse a seat with a cause they already have | `api/src/nightly-review.ts:1-18`, `:314-350`, `:414-416`; `vault/src/types.ts:1155-1171` | a nightly seat can be held to the list with no change to a Vault type (decision 2) |
| The drafting critics and the planner's critic are seats of their own, graded against a drafter and not against a change | `api/src/host/compose.ts:284`; `api/src/drafting.ts:1077-1127` | they are not seats at `review`, and the list does not name them |
| The shipped policy names no panel, and `init` writes the same bytes | `examples/policy.yaml`; `api/src/init.ts:29-30`, `:289`; `api/test/init.test.ts:46`; `api/test/panel.test.ts:79-83`; run 7 | what the two say of the field is one edit, held together by a test |
| As `init` writes the host's file, one family fills every seat, and the second family's two lines are commented out | `api/src/init.ts:53-70`; `docs/guide/getting-started.md:157-165` | a list naming another family, written active, would refuse the first run (decision 3) |
| The configuration guide describes the panel under its policy key | `docs/guide/configuration.md:285-303` | the field is described beside it, in the same pull request |
| The policy types, the station types and the conformance package are gate paths | `.github/protected-paths.txt:32-33` | the unit's pull request carries the `gate-change` label |
| The keys of the paid suites' reports are hashes over a package and what it depends on | `scripts/driver-report-key.ts:1-11`; run 12 | a change under `core` moves all four, so the merge needs the maintainer's paid run |
| R31 left this to R101 by name | `docs/plan/R31-review-panel.md:164-167` | "a panel seat's family is held to R101's list where one is set" |
| R99 measures what a second family adds, and this entry leaves a warning below L3 to its result | `docs/plan/R99-review-families.md:5`, `:382-383` | no warning is built here |

## Run for this spec

In two scratch tests, under `packages/core/test/` and `packages/api/test/`,
removed afterwards and not committed, on `v2` at c924e752 after
`pnpm install` and `pnpm build`. Linux, Node 22.24.0, no Docker daemon.

| Run | What was run | Result |
|---|---|---|
| 1 | `validatePolicyDocument` on the default document with `reviewFamilies: ['openai']` added | refused: "reviewFamilies: unknown key; the keys allowed here are globalCap, stationCaps, ..., reviewPanel, riskClasses, preview" |
| 2 | the same with `reviewPanel: { families: ['openai'] }` | refused: "names 1 seat; a panel of one reviewer is not a panel, and a policy that wants one reviewer names no panel". With two families of one name it validates |
| 3 | `resolvePolicy` on the default document | `reviewPanel` is `null` |
| 4 | `seatReviewer` for a review seat whose reviewer shares the author's family on another model, at each level | L0, L1 and L2: seated, `different-model`. L3: refused, `same-family-reviewer` |
| 5 | the same at L3 with a reviewer of another family | seated, `different-family` |
| 6 | the same as run 4 at L3 for the security seat | refused, `same-family-reviewer` |
| 7 | `examples/policy.yaml` loaded with `parsePolicyYaml` | `reviewPanel` is `null` |
| 8 | `panelRefusal` under that policy, with a `reviewer` driver of the family `claude` | not refused |
| 8b | the same with a `reviewer` driver that declares a family nobody named | not refused |
| 9 | `panelRefusal` under that policy with `reviewPanel: { families: [claude, openai] }` added, and a host whose `reviewer2` driver is of `claude` | refused: "review panel seat 2 is named for the family 'openai', and the host's 'reviewer2' driver claude-b resolves role reviewer to claude-b-model-deep of the family 'claude'" |
| 10 | the same with a `reviewer2` driver of `openai` | not refused |
| 11 | `examples/policy.yaml` with `reviewFamilies: [openai]` added, loaded with `parsePolicyYaml` | refused, `invalid-policy`, the unknown key of run 1 |
| 12 | `node scripts/driver-report-key.ts` for `packages/api` and the three drivers, on a clean tree and with one comment line added to `packages/core/src/policy/validation.ts` | all four keys moved. The line is in no commit |

Nothing else was run. No test of this unit exists yet, and the line's own
suites need a Docker daemon, which the container this was drafted in does
not have.

## Where the entry and the code differ

- **The entry was written before the panel.** It is dated 2026-12-07
  (D-A-BL-21). R31 merged on 2026-12-13 and gave the policy a family for
  each seat of a panel, held at admission and where the seat runs. So the
  entry's first deliverable is already true for a policy that names a
  panel, seat by seat. What is left is a policy with one reviewer, the
  security seat under any policy, and one statement of the families
  allowed that a reader finds in one place.
- **R31 said how the two fit.** "A panel seat's family is held to R101's
  list where one is set" (`docs/plan/R31-review-panel.md:164-167`). This
  spec holds it when the policy loads: a panel that names a family outside
  the list is a policy that says two things, and is refused.
- **The entry's dependencies predate the panel and the classes.** The row
  named R9 and R14. The check is made in R31's admission check and at the
  tiers R73's classes raise a seat to. Both are done. This amendment adds
  them to the row. No order changes.
- **"Checked at admission" is not enough alone.** The entry names
  admission. A seat can run at a tier admission did not ask about, where
  the policy grants its role an escalation, and a result can report
  another model than the one resolved. R31 met the same two cases and
  holds a panel seat where it runs (`docs/decisions/R31.md:103-107`). This spec holds
  the list there too, which needs a refusal reason the entry does not name
  (A-R101-03).
- **"The shipped example policy and `init` state the field."** As shipped,
  one family fills every seat, so an active list would either refuse the
  first run or name the builder's own family as the one that reviews. The
  spec has the two state it commented out (decision 3).
- **"A review seat" has more than one reading.** There are two kinds of
  seat at `review`, and the nightly jobs seat a reviewer too. The spec
  binds both kinds at `review` (decision 1) and the nightly seats
  (decision 2).

## Deliverables

### The policy field (A-R101-02)

A policy document may carry `reviewFamilies`:

```yaml
reviewFamilies: [openai]
```

```yaml
reviewFamilies: [openai, google]
reviewPanel: { families: [openai, google] }
```

- It is a list of one or more model families, each in the alphabet a
  panel's families are held to, none repeated. Its order means nothing.
- Validation refuses, each with the field named: a value that is not a
  list; an empty list, which would refuse every run, where a policy that
  constrains nothing leaves the key out; a family outside the alphabet; a
  family named twice; and, where the policy names a panel, a panel seat
  whose family is not in the list, naming the seat.
- `null` is accepted for the key and means absent, as it does for
  `planning`, so a resolved policy read back from a record validates as
  the document it came from.
- The resolved policy carries `reviewFamilies` as the list or as `null`.
  It is never undefined. A policy written before the unit resolves to
  `null`, and for such a policy the unit changes no refusal, no record and
  no behaviour.
- The field holds families and nothing else. A driver's id, a provider and
  a model's name are not values of it, and no code reads one to decide
  whether a family is in the list (I6).

### Admission

One function, exported so it is assertable without a run, from the
resolved policy, the host's review drivers and the roles the run seats at
`review`, to a refusal or none. Where the policy names a list:

- For each such role, at its starting tier and at each tier a risk class
  can raise it to, each seat's driver is asked for its model: the
  `reviewer` driver, which fills seat one and the security seat, and the
  driver of each later seat the policy's panel names. These are the tiers
  and the drivers `panelRefusal` asks today.
- A model whose family is not in the list refuses the run. The refusal is
  the kind a panel's is, `policy-refused` at `review`, and its text names
  the seat as the host names it (`reviewer`, `reviewer2`, `reviewer3`),
  the driver, the model, its family, and the families the list allows.
  Where a risk class raised the tier, it names the class.
- A driver that cannot resolve a tier it is asked at is refused with the
  driver's own reason, as a panel seat's is.
- It is made where the panel's check is made: at `create` before a base is
  taken or a model is paid for, and at `resume` under the condition the
  panel's check is made under. The refusal is recorded as any admission
  refusal is.

The list is checked for every seat it binds, a panel's included, and does
not rest on validation and the panel's check together covering them.

### Where a seat runs (A-R101-03)

On the line, for every task at `review`:

- **Before the call.** The model the seat's driver resolves at the tier
  the seat runs at, an escalation and a class's floor included, is held to
  the list. A family outside it refuses the seat, and the driver is not
  called.
- **After the call.** The model the result reports is held to the list. A
  family outside it refuses the seat: no review seat and no findings
  record is committed for it, and its result is not counted.
- The refusal is a station refusal with a reason of its own (proposed:
  `review-family-not-allowed`), holding the task, the kind of seat, the
  family met, and the families allowed. The line decides it, the run does
  not advance past `review`, and the refusal is in the enforcement record
  with its row in the registry's decision table.
- Where the policy also names a panel, a panel seat is held to its own
  named family first, as today, and then to the list.
- Nothing else about a seat changes. `seatReviewer` is not touched: a
  reviewer the list allows that shares an author's family is refused at
  L3 and graded below it exactly as before, and a reviewer of another
  family that the list does not allow is refused for the list.

### The nightly reviewers (decision 2)

The two nightly jobs that seat a reviewer hold the seat to the list of the
policy they run under: before the call from the model the driver resolved,
and after it from the model the result names. A family outside the list
refuses the seat with the cause those jobs already record for a seat that
is refused, and the night's record says which family was met and which are
allowed. No Vault type changes.

### The shipped policy and `init` (decision 3)

`examples/policy.yaml` and `packages/api/setup/policy.yaml`, which stay
the same bytes, carry the key at the top level of the file, commented out,
with what it does:

```yaml
# The model families that may review. Left out, any family the host seats
# may. Set it once host.env seats a second family in the reviewer seat,
# and a run whose reviewer would be of another family is refused at create.
# reviewFamilies: [openai]
```

`init` writes that file, and what it prints about the second family names
the key in one clause. As written, the policy constrains nothing and the
first run works as it does today.

### What the list does not do, stated where the field is described

The configuration guide says each of these beside the field:

- The list refuses. It never seats a driver, and a host whose reviewer is
  of a family outside the list runs nothing until the host or the policy
  changes.
- It does not make a review independent. A list that names the builder's
  own family is a valid policy, and below L3 such a review is filled and
  recorded at its grade, as today. The grade is still where a reader
  learns whether another family reviewed.
- It binds the seats at `review` and the nightly reviewers. It does not
  bind the critics of a draft or of a plan, or the test drafter.
- A family is what a driver declares. For an endpoint that is the
  operator's own declaration in the endpoint file, so the list is as true
  as that file.

### The documents

`docs/guide/configuration.md` gains the field beside the panel's, with one
example and the four statements above. `docs/guide/getting-started.md`
says, where it describes the second family, that the policy can require
it. `docs/plan/STATUS.md` is written by
`node scripts/unit-status.ts write --done R101`.

## Contract amendments, landed in this unit's pull request

| Id | File | Change |
|---|---|---|
| A-R101-02 | `packages/core/src/policy/types.ts` | `PolicyDocument.reviewFamilies?`, a list or `null`, and `Policy.reviewFamilies`, a list or `null` and never undefined |
| A-R101-03 | `packages/core/src/station/types.ts` | one more arm of `StationRefusal`, for a seat at `review` whose driver resolved, or whose result reported, a family the policy's list does not allow |

`TaskResult` gains nothing (I2). No station is added and no station's
contract changes. `PolicyRefusal` gains no reason: the admission refusal is
the kind a panel's is. No Vault type changes.

## Decisions the maintainer confirms

Merging the amendment that added this spec confirms each as recommended.
To choose otherwise, change the line here before merging.

1. **Which seats at `review` the list binds.** *Recommended:* every one:
   the reviewer, each later seat of a panel, and the security seat. The
   security seat runs on the reviewer's driver under the review task's
   scope, so at admission it costs no further question, and where it runs
   it closes the one seat at `review` that no policy can hold to a family
   today. *Otherwise:* the reviewer and a panel's seats alone, and the
   guide says the security seat is not bound.
2. **Whether the nightly reviewers are bound.** *Recommended:* yes. They
   seat the same driver under the same policy, a refusal cause exists for
   them, and a list named for the families that may review, which left a
   reviewer of another family running each night, would say more than is
   true. This goes one step past the entry's words, which speak of a run.
   *Otherwise:* strike "The nightly reviewers" above, its conformance
   entry and its clause in the done-when, and the guide says the list
   binds a run's seats only.
3. **How the shipped policy and `init` state the field.** *Recommended:*
   commented out, as above, as `init` writes the second family's two
   lines. *Otherwise:* active and naming `claude`, which keeps the first
   run working and states as policy that the builder's family reviews; or
   active and naming `openai`, which refuses every first run until the
   host seats a second family.
4. **Gate paths.** *Recommended:* `packages/core/src/policy/types.ts`,
   `packages/core/src/station/types.ts` and `packages/conformance/`. The
   entry declares the policy contract and no other. The refusal where a
   seat runs is a second contract file. *Otherwise:* the unit is admission
   alone, with no A-R101-03, and the spec's "Where a seat runs" becomes a
   known limit: a seat at an escalated tier, or one whose result reports
   another family, is recorded as a review the policy's list excludes.

## Where the unit stops for the maintainer

- A decision above turns out not to work against the code: the seat
  cannot be refused where it runs without a change to a file this spec
  does not name, or the nightly seat cannot be refused with the cause it
  has.
- A need for a protected path beyond the two contract files and
  `packages/conformance/`. A package manifest, the lockfile and a
  workflow are three such paths.
- Anything that would change what `seatReviewer` refuses or grades, or
  that would have the policy choose a driver.
- The shipped policy cannot carry the comment without a test of the first
  run failing.

## Out of scope

- Moving seat assignment out of the host's environment, by the entry.
- Naming a model, a driver or a provider in the policy, by the entry.
- A warning below L3 for a same-family review, by the entry. It waits on
  R99's result.
- Changing I6, the grades, or what L3 refuses. A list is not a way to
  meet I6 and not a way around it.
- A list for each seat, or for each role. A panel already names a family
  for each of its seats.
- A list of families a reviewer must not be of. It would have to name
  every family a host might seat to do what one allowed family does.
- Holding the list against the builder's family at admission, so that a
  list which makes an independent review impossible is refused. It would
  change what a level below L3 does.
- The critics at `spec`, `test-design` and `plan`, and the test drafter
  (R19, R5a). None is a seat at `review`.
- A new driver (R102), service tiers and routes (R100), and which model a
  tier resolves to (R54, R72).
- Review depth by class (R73) and the rules seat (R117). Each reads the
  seats this unit constrains, and neither changes.

## Conformance

Each entry fails when what it names is deleted. Ids are proposed and may
change where the registry's lists need it. The unit's entries go in
`packages/conformance/src/registry/units/R101.ts`.

| Entry | What it shows |
|---|---|
| `I5.reviewer-outside-the-list-is-refused-at-admission` | under a policy with a list, a run whose `reviewer` driver is of a family outside it, one whose later panel seat's is, and one whose reviewer resolves such a family only at a tier a risk class raises it to, are each refused before a base is taken, naming the seat and the family; the same host under a list that allows the family is admitted |
| `I5.reviewer-outside-the-list-is-refused-at-resume` | a run admitted under a list, stopped before `review`, and resumed on a host whose reviewer is now of a family outside it, is refused at the resume |
| `I5.review-seat-is-held-to-the-list-where-it-runs` | a seat whose driver resolves a family outside the list at an escalated tier admission did not ask about is refused without being called; a seat whose result reports such a family commits no seat and no findings record; and the run does not advance past `review`. Shown for the reviewer and for the security seat |
| `I6.the-list-reads-declared-families-only` | a driver whose id and model name spell a family in the list, and which declares another, is refused; one whose id and model name spell a family outside it, and which declares one inside, is admitted |
| `I6.the-list-changes-no-grade` | under a list that allows the builder's family, a reviewer of that family is seated below L3 at the grade it has today and refused at L3 as `same-family-reviewer`, with and without the list |
| `I4.no-list-no-change` | a policy with no `reviewFamilies` resolves to `null`, and its runs are admitted, seated and recorded as before the unit, with a reviewer of any family |
| `I5.a-list-the-policy-contradicts-is-refused-at-load` | each document validation should refuse (not a list, empty, a family outside the alphabet, a family twice, a panel seat outside the list, an unknown key beside it) is refused with the field named |
| `I5.nightly-seat-is-held-to-the-list` | a nightly reviewer whose driver resolves, or whose result names, a family outside the list is refused with the seat's cause, and the night's record holds no review by it |
| the decision table's row for the new reason | `I2.enforcement-decisions-recorded-by-the-enforcer` covers it, decided by the line |

Unit tests beside the code hold validation and resolution, and the
admission function with stub drivers.

## Done when

- A policy with `reviewFamilies` validates and resolves as "The policy
  field" says, and each refusal named there is asserted with its field.
- The admission check is one exported function, made at `create` and at
  `resume` where the panel's is, and every entry in "Conformance" passes
  and is seen failing first with what it names removed.
- On the composed line, under a policy whose list names one family, a run
  on a host whose reviewer is of another is refused at `create` with
  nothing taken and nothing spent, and the same run on a host whose
  reviewer is of that family is reviewed and recorded as today. Both are
  asserted from the Vault's records.
- A policy written before the unit gives the same admissions, the same
  seats and the same records as before it, asserted by
  `I4.no-list-no-change`.
- The nightly reviewers are held to the list, asserted by
  `I5.nightly-seat-is-held-to-the-list`.
- `examples/policy.yaml` and `packages/api/setup/policy.yaml` carry the
  commented key and are the same bytes, the test that admits a run under
  the shipped file still passes, and `init` names the key where it names
  the second family.
- `docs/guide/configuration.md` describes the field and states what the
  list does not do, `docs/guide/getting-started.md` names it, and no
  sentence in them, in `README.md`, in `CONTRIBUTING.md` or under
  `docs/plan/` is left false.
- `node scripts/unit-status.ts write --done R101` has been run, every
  package change has a changeset, and `pnpm typecheck`, `pnpm lint`,
  `pnpm test` and `pnpm conformance` pass. The paid suites are the
  maintainer's at the merge.

## Not verified

- Anything on the composed line. It needs a Docker daemon, and the
  container this was drafted in has none. Each statement about the line
  is read from its source.
- That no reader compares a policy resolved again from a record with a
  hash taken when the run was admitted. The resolved form gains a key, as
  it did for R31 and R73 (`packages/core/src/policy/engine.ts:238-243`),
  and a search of `packages/api/src/run.ts` for such a comparison found
  none. The unit checks it first.
- How each driver answers for a tier its configuration does not name.
  `panelRefusal` already treats a throw as a refusal
  (`packages/api/src/panel.ts:145-152`).
- That the nightly jobs read the same policy file the host admits runs
  under. `seatOnce` takes its policy from the job's request
  (`packages/api/src/nightly-review.ts:326`); where that request's policy
  comes from was not traced.
