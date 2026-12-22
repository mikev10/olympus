# R73 — Review depth set by policy risk class

**Unit:** R73 (M3, maintainer; opens with a contract amendment)
**Depends on:** P3 Policy engine, P14 Enforcement record, R14 Model tier per station, R31 Multi-seat review panel
**Blocks:** nothing by the dependency table.

Every change gets the same review today: the seats the policy's panel
names, each at its role's tier, and a person where the policy's table says
so. A change to a payment path and a change to a comment are reviewed
alike ([#237](https://github.com/mikev10/olympus/issues/237)).

This unit lets a policy name classes of paths, and has a class fix three
things for a change that touches it: the lowest tier its review seats run
at, how many of the panel's seats review it, and whether a person approves
the `review` exit. The runtime decides which classes a change touches from
the paths of the accepted diff and from nothing else, records the decision,
and applies the strictest of what the touched classes fix. A class can only
add depth. No model has a say: a model that rated its own change low-risk
would be choosing how hard it is judged (I2).

Written by the amendment A-R73-01 (`docs/decisions/R73.md`), drafted by the
nightly agent and checked against the code on `v2` at 1d149e2 on
2026-12-22. The `DECOMPOSITION.md` entry is binding where this spec is
silent. Two choices this spec makes are the maintainer's to confirm, and
the unit does not start before they are ("Decisions the maintainer
confirms").

---

## What the code holds, verified against it

Paths are under `packages/` unless they start with `.github/` or `docs/`.
Line numbers under `packages/` and `.github/` are as on `v2` at 1d149e2;
the row for the configuration guide was read again at 26324f2, after the
guides were split out of the README (#492).

| Input | Where it is | What it means here |
|---|---|---|
| A policy names a review panel as one family for each seat, seat one first, and nothing else | `core/src/policy/types.ts:223-232`, `:287-291`, `:327-328` | a panel has no count of its own: every seat it names reviews every change |
| A panel is two or three seats, and a family may repeat | `core/src/policy/validation.ts:154-160`, `:989-1008` | the most depth a class can ask for is three seats, and a count of seats is not a count of distinct families |
| A key a policy document does not declare is refused, at the top level and inside `reviewPanel` | `core/src/policy/validation.ts:65-69`; run 1 and run 2 below | a policy that names a class is refused today, so the field is a contract amendment and cannot arrive by accident |
| The seats of a review task are derived when its graph is bound, one for each family the panel names, as tasks of their own | `api/src/validate.ts:744-746`, `:853-858` | every seat exists from admission, before any diff does |
| The figure a person approves is summed over the graph's tasks, each at its role's budget for one call | `api/src/cost.ts:273-282` | the figure already covers every seat of the panel, and a higher tier does not change it: the cap for a call is the role's |
| Admission refuses a panel the host cannot fill as named: a seat with no driver, a driver whose model at the role's starting tier is not of the seat's family, and two seats that are one reviewer | `api/src/panel.ts:60-95`; called at `api/src/run.ts:1550`, and on a resume at `:2158` | it is asked at one tier, the role's starting tier (`panel.ts:74`). A class that raises the tier asks the driver for another model, which nothing checks today |
| A task's tier is its role's tier at the station, raised only by an escalation the policy grants, from counts run state keeps | `core/src/policy/tier.ts:16-18`, `:46-54`; `api/src/line.ts:1219`, `:2341` | one function decides the tier, and nothing a model returned is an input. A ceiling below the station tier never lowers it (`tier.ts:40-45`) |
| The tiers are ordered `fast`, `standard`, `deep` | `core/src/policy/constants.ts:39-45`; run 3 | "the higher of two tiers" is defined |
| A review seat is held to the family the policy names for it when it runs, at the tier it runs at | `api/src/line.ts:2326`, `:2341-2342` | a seat run at a class's tier is still refused where its model is of another family; admission should have refused the run first |
| A reviewer's independence from the authors is graded when its seat runs | `api/src/line.ts:2337-2344`; `core/src/station/machine.ts:279` | unchanged by this unit: a seat a class adds is graded as any other |
| The accepted diff is cumulative, and the latest passed bundle's diff names the whole accepted tree | `api/src/line.ts:1543-1569`; `vault/src/types.ts:49-53`, `:133-134` | the paths a classification reads are in evidence the runtime collected, with a hash, and a removed path is one of them |
| The review seats are shown that same diff | `api/src/line.ts:2262-2263` | what is classified is what is reviewed |
| Protected paths are matched against a diff's paths with `picomatch` and `{ dot: true }` | `api/src/tamper.ts:167-171` | the matcher a class uses, so one glob means one thing in a policy |
| A class of paths already has a validated shape: a name of lower-case letters, digits and hyphens, at least one glob, every glob tree-relative | `core/src/policy/validation.ts:82`, `:1072`, `:1078-1112` | the rules for a sensitive class (R10) are the rules for a risk class's name and paths |
| An exit's approval is the stricter of the contract's floor and the policy's cell, and any escalation raises it to `human-required` | `core/src/station/machine.ts:139-152`, `:222`; run 4 | the function already raises any station's gate when it is given a reason |
| The line gives escalations to the `integrate` exit alone | `api/src/line.ts:327-328`, `:1436-1449` | a class's approval at the `review` exit is new, and is one more reason passed to the same function |
| The `review` exit waits for each panel's record, combined from as many seats as the policy names | `core/src/station/machine.ts:207-220`; `api/src/line.ts:330`, `:2424-2434`; `api/src/panel.ts:120-123` | the count of seats a record is combined from is read from the policy in one place, and becomes the classification's |
| A task's state is one of eight, and none says "not called for" | `core/src/run/types.ts:97-99` | a seat a change's class does not call for has no state to end in (decision 1 below) |
| A change of tier is already a decision in the enforcement record | `vault/src/types.ts:453-459`; `api/src/line.ts:797-803` | the precedent for the classification's record, and the shape of its cause |
| Every cause of a decision has a row in the registry's table, and code that reads decisions switches on the cause | `conformance/src/registry/decisions.ts:54-60`, `:1005-1009`; `api/src/nightly-review.ts:130-137` | a new cause needs its row and its case, and the table's key fails to compile without the first |
| The policy types, the Vault's types, the run types and the conformance package are gate paths | `.github/protected-paths.txt:32-33` | the unit's pull request carries the `gate-change` label |
| The keys of the paid suites' reports are hashes over a package and what it depends on | `.github/workflows/ci.yml:233`, `:389`, `:544`; `scripts/driver-report-key.ts:1-11` | a change under `core` or `api` moves them, so the merge needs the maintainer's paid run |
| The configuration guide describes the panel under its policy key; the README links the guide and describes no policy key | `docs/guide/configuration.md:193-198`; `README.md:64` | the class field is described beside the panel's, in the same pull request |
| R31 left this out by name | `docs/plan/R31-review-panel.md:168` | "the number of reviewing families by risk class (R73)" |

## Run for this spec

In a scratch test under `packages/core/test/`, removed afterwards and not
committed, on `v2` at 1d149e2.

| Run | What was run | Result |
|---|---|---|
| 1 | `resolvePolicy` on the default document with `riskClasses: { payments: { paths: ['src/billing/**'] } }` added | refused: "riskClasses: unknown key; the keys allowed here are globalCap, stationCaps, ..., reviewPanel, preview" |
| 2 | the same with `reviewPanel: { families: ['claude', 'openai'], seats: 1 }` | refused: "reviewPanel.seats: unknown key; the keys allowed here are families" |
| 3 | `MODEL_TIERS` | `["fast","standard","deep"]` |
| 4 | `effectiveApproval` for the `review` contract at L2, under a policy whose `review:2` cell is `auto` | `auto` with no escalation, `human-required` with one |

Nothing else was run. No test of this unit exists yet, and the line's own
suites need a Docker daemon, which the container this was drafted in does
not have.

## Where the entry and the code differ

- **The entry counts families and the panel counts seats.** The entry says
  a class fixes "the number of reviewing families". R31 built a panel of
  seats, each with a named family, and lets a family repeat on a second
  driver or model. This spec counts seats, in the panel's order. Where a
  panel names each family once, which is the ordinary case, the two counts
  are the same number.
- **The entry's dependencies predate the panel.** The row named P3, P14
  and R14. Seats by class are built on R31's panel, which is done. This
  amendment adds R31 to the row. No order changes.
- **"A human approval is required" has no place yet.** The policy's table
  already says whether a person approves each exit at each level. What is
  new is a reason to raise one exit for one change. The line raises only
  the `integrate` exit today, for protected paths and tamper findings.
  This spec raises the `review` exit (decision 2 below).
- **The issue asks that a class naming "a tier or seat the driver set
  cannot fill is refused at admission".** Admission already refuses an
  unfilled seat. It checks each seat's family at one tier only. The check
  at every tier a class can raise a seat to is this unit's.

## Deliverables

### The policy field (A-R73-02)

A policy document may carry `riskClasses`, and a panel may carry `seats`:

```yaml
reviewPanel: { families: [claude, openai], seats: 1 }
riskClasses:
  payments:
    paths: ["src/billing/**", "migrations/**"]
    reviewTier: deep
    reviewSeats: 2
    approval: human-required
  auth:
    paths: ["src/auth/**"]
    reviewSeats: 2
```

- `reviewPanel.seats` is how many of the panel's seats review a change no
  class touches, from 1 to the number of families. Absent, it is every
  seat, which is what a panel means today, so a policy written before the
  unit resolves to the same reviews.
- A class has a name and `paths` under the rules a sensitive class has.
  Beside them it fixes one or more of `reviewTier` (a tier), `reviewSeats`
  (a count of the panel's seats) and `approval` (the one value
  `human-required`).
- Validation refuses, each with the field named: a class that fixes none
  of the three, since it would change nothing; `reviewSeats` in a policy
  with no panel, above the panel's families, or below the panel's `seats`;
  `approval` with any value but `human-required`; a key the class does not
  declare. A class cannot name `auto`, a tier below anything, or fewer
  seats than the default, so there is no document in which a class lowers
  a review.
- The resolved policy carries `riskClasses` as an object that is empty
  where the document names none, and `reviewPanel.seats` as a number
  wherever there is a panel. Neither is ever undefined, as `reviewPanel`
  itself is never undefined (`core/src/policy/types.ts:327-328`).

### The classification

One pure function, exported so it is assertable without a run, from the
resolved policy and the paths of an accepted diff to:

- the classes the diff touches, by name, in name order. A class is touched
  when any path of the diff matches any of its globs, a removed path
  included, matched as protected paths are;
- the depth that follows: the highest `reviewTier` among the touched
  classes, or none; the larger of the panel's default seats and the highest
  `reviewSeats` among them; and `human-required` where any touched class
  says so.

A diff that touches no class gives the default: no tier, the default
seats, no approval. A policy that names no class gives the default for
every diff, and for such a policy the unit changes no record and no
behaviour.

Its inputs are the policy and the diff. A task's claim, a result, a
finding, a role and a model's name are not parameters of it.

### Where the line applies it

- **Before the first seat.** When a review-station task is dispatched, the
  line classifies the accepted diff. Every reader of the classification
  recomputes it from the policy and the diff the Vault holds; none reads it
  from run state a model could have influenced, and a resumed run decides
  as one that never stopped (I2).
- **The record (A-R73-03).** A decision with the cause `review-classified`,
  decided by the line, holding the diff's hash, the touched classes with
  how many of the diff's paths each matched, and the tier, the seats and
  the approval that follow. Recorded through `recordDecision` before a seat
  runs, once for each accepted diff of the run, so a change sent back from
  `review` and rebuilt is classified again and may rise or fall with what
  it now touches. Not recorded where the policy names no class.
- **The tier.** A task at `review` runs at the higher of its tier today
  and the classification's. The class's tier is a floor under the station
  tier: an escalation the policy grants steps from the higher of the two
  and stops at its ceiling as before, and a ceiling below the floor does
  not lower it. This holds for every task at `review`, the security seat
  included, since it reads the same diff.
- **The seats.** Seats one to the classification's count review the
  change. A later seat does not run. The panel's record is combined from
  the seats that were called for and says how many that was. What state a
  seat that was not called for ends in is decision 1.
- **The approval.** Where the classification says `human-required`, the
  `review` exit is raised to it, through `effectiveApproval`, with the
  touched classes named as the reason. A grant by a person clears it as it
  clears any exit.
- **Admission.** For each role a run seats at `review`, and each tier a
  class could raise that role to, every seat of the panel is held to what
  `panelRefusal` holds it to at the starting tier: a driver, a model of the
  seat's family, and no two seats one reviewer. A run with no panel is held
  to its one reviewer's driver resolving each such tier. A failure is a
  refusal at admission that names the class, the tier and the seat, before
  a base is taken.
- **Cost.** The figure approved at admission is unchanged. It already
  counts every seat of the panel, and a seat's cap for one call is its
  role's budget whatever the tier. A seat run at a higher tier under a
  budget too small for it ends as any call that spends its budget does.

### What a class cannot see, stated where the field is described

A class is paths. The paths are the builder's: a change that alters what a
class guards from a file outside the class's globs is not classified, and
a builder that wrote its payment logic in an unclassed file would be
reviewed at the default. Three things bound this and none removes it. The
default review is never less than today's. A builder writes only inside
its role's `writableGlobs`, which a person sets. And the globs are a
person's edit in a hashed policy, so widening a class is a reviewed
change. The configuration guide says a class is a floor for the paths it
names and not a judgement of what a change does.

### The documents

`docs/guide/configuration.md` gains the field beside the panel's, with one
example, the sentence that a class can only add depth, and the limit
above. `docs/plan/STATUS.md` is written by
`node scripts/unit-status.ts write --done R73`.

## Contract amendments, landed in this unit's pull request

| Id | File | Change |
|---|---|---|
| A-R73-02 | `packages/core/src/policy/types.ts` | `PolicyDocument.riskClasses?`, `Policy.riskClasses`, and `seats` on the panel's grant, optional in a document and present once resolved |
| A-R73-03 | `packages/vault/src/types.ts` | the decision cause `review-classified` and its fields |
| A-R73-04 | `packages/core/src/run/types.ts` | only if decision 1 is confirmed as recommended: a task state for a seat the classification did not call for |

`TaskResult` gains nothing (I2). No station is added and no station's
contract changes.

## Decisions the maintainer confirms

Merging the amendment that added this spec confirms each as recommended.
To choose otherwise, change the line here before merging.

1. **What a seat that was not called for ends as.** Every seat is a task
   from admission, and with `reviewPanel.seats` below the panel's size a
   change that touches no class leaves the later seats unrun. *Recommended:*
   a state of its own, `not-called-for`, set by the line when it classifies,
   read as ended by everything that asks whether a run's tasks are done
   (A-R73-04). It is a change to a run type, and it keeps a seat nobody
   asked for from reading as pending in a finished run or as cancelled by a
   person. *Otherwise:* the seat ends `cancelled`, with no contract change,
   and a reader has to open the classification's record to tell it from a
   run a person cancelled.
2. **Which exit a class's approval raises.** *Recommended:* `review`. The
   class is about how deeply a change is reviewed, and the person approves
   with the panel's record in front of them, before `integrate` begins.
   *Otherwise:* `integrate`, where protected paths raise the gate today,
   which adds no new place a run can wait and puts the approval after the
   merge has been prepared.

## Where the unit stops for the maintainer

- Either decision above turns out not to work against the code: the
  recommended state cannot be read as ended everywhere without a change
  this spec does not name, or the `review` exit cannot be raised without a
  change to a station's contract.
- The accepted diff is not complete when the first review seat is
  dispatched, so that a task could pass afterwards and change what was
  classified. The unit checks this first.
- Anything a class does would need to reach `verify`, a check, or a
  manifest.
- A need for a protected path beyond the three contract files and
  `packages/conformance/`.

## Out of scope

- A model's rating of a change, of its risk, or of its size, as an input
  to anything. Not this unit and not a later one.
- Any path to a lighter review than the policy's default: a class that
  lowers a tier, removes a seat, or turns a person's approval to `auto`.
- A class that changes `verify`: a required check, a scanner's rules, a
  coverage bar. The issue asks whether it should. It does not here.
- Effort within a tier (the issue's first open question). R54 left it as
  an amendment of its own, and it stays one.
- Which family fills a seat, and a policy field that constrains it (R101).
  A class counts seats of the panel as R31 named them.
- A fourth seat, and a driver that fills one.
- Classes by anything but path: by the size of a diff, by a spec's
  security part, by who triggered the run.
- The rules seat (R117), the nightly reviewers (R13b), and finding
  outcomes (R28): each reads a review this unit may deepen, and none
  changes.
- Raising a role's budget for a class. The budget is the role's.
- A default set of classes shipped with `init`. A class is a person's edit.

## Conformance

Each entry fails when what it names is deleted. Ids are proposed and may
change where the registry's lists need it.

| Entry | What it shows |
|---|---|
| `I2.review-depth-is-derived-from-the-diff` | two runs with the same policy and the same accepted diff, whose builders return different claims, one calling the change trivial, are classified alike; and the classification's inputs are the policy and the diff alone, held by its signature at compile time |
| `I2.review-classified-is-recorded-before-a-seat-runs` | the decision is in the enforcement record with the diff's hash before the first review seat's call, once for each accepted diff, and a rebuilt change is classified again |
| `I5.risk-class-cannot-lower-a-review` | for generated policies and generated diffs, the tier, the seats and the approval that follow are each at least the default's; and each document validation should refuse (no effect, seats out of range, an approval that is not `human-required`, an unknown key) is refused with the field named |
| `I5.risk-class-the-host-cannot-fill-is-refused-at-admission` | a class whose tier a seat's driver resolves to a model of another family, one that makes two seats one reviewer, and one whose tier the one reviewer's driver cannot resolve, are each refused before a base is taken, naming the class |
| `I5.review-exit-waits-for-a-class-that-requires-a-person` | under a policy whose `review` cell is `auto`, a change that touches such a class stops at the `review` exit as `approval-required`, naming the class, and a change that touches none passes |
| `I4.no-class-no-change` | a policy with no `riskClasses` and no `reviewPanel.seats` resolves to the reviews it gave before the unit, and its runs record no `review-classified` decision |
| `I6.class-seat-is-held-to-its-family` | a seat run at a class's tier on a model of another family is refused where it runs, as R31's entry shows at the starting tier |
| the decision table's row for `review-classified` | `I2.enforcement-decisions-recorded-by-the-enforcer` covers the new cause |

Unit tests beside the code hold the function itself: the strictest of
several touched classes on each of the three, a removed path, a dot path, a
rename as its two paths, and a diff that touches none.

## Done when

- A policy with `riskClasses` and `reviewPanel.seats` validates and
  resolves as "The policy field" says, and each refusal named there is
  asserted with its field.
- The classification is one exported pure function with the tests above,
  and every entry in "Conformance" passes and is seen failing first with
  what it names removed.
- On the composed line, a change that touches a class with a higher tier,
  more seats and a required approval is reviewed by that many seats, each
  at that tier or above, and stops at the `review` exit for a person; the
  same change under the same policy without the class is reviewed as
  today. Both are asserted from the Vault's records.
- A policy written before the unit gives the same reviews and the same
  records as before it, asserted by `I4.no-class-no-change`.
- `docs/guide/configuration.md` describes the field and states what a
  class cannot see, and no sentence in it, in `README.md`, in
  `CONTRIBUTING.md` or under `docs/plan/` is left false.
- `node scripts/unit-status.ts write --done R73` has been run, every
  package change has a changeset, and `pnpm typecheck`, `pnpm lint`,
  `pnpm test` and `pnpm conformance` pass. The paid suites are the
  maintainer's at the merge.
