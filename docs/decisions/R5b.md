# Decisions: R5b

## Amendment: goal decomposition (R5b) gains its spec, and "goal" joins the spine

The maintainer asked on 2026-11-28 for R5b's spec and the spine change for "goal", stopping for confirmation. `docs/plan/R5b-goals.md` is added, the spine's artifact table gains `Goal` with one paragraph under it, and `DECOMPOSITION.md` and `VISION-GAP.md` point at the spec. Every row of the spec's table was checked against the code on `v2` at 147a4dd. D-A-GL-01 to D-A-GL-09 are the session's proposals and wait for the maintainer; merging the amendment is the confirmation. Docs only: the contract amendments the spec names (A-R5b-01 to A-R5b-06) land in R5b's own pull request.

### D-A-GL-01: "goal" is added to the frozen vocabulary now, with its spec

- **Why now:** D-A-GD-07 deferred the term because R5b had no spec, and a frozen term with nothing behind it fixes a meaning nobody checked. This amendment writes the spec in the same change, which is the condition D-A-GD-07 set, and is how readiness was added before R1.
- **Choice:** one row in the spine's artifact table (location Vault) and one paragraph: a goal is not a run, holds no station, has no status of its own, and its children share nothing writable. No station, autonomy level or package is added. The M1 out list already names goal decomposition (M3).
- **Rejected: a second term for the decomposition.** The decomposition is the goal's content, not a separate artifact a reader needs a name for.
- **Reverse:** delete the row and the paragraph, and restore the M1-scope sentence about readiness.

### D-A-GL-02: a goal is its own record, not a run

- **Verified:** every Vault operation is keyed by `RunId` (`packages/vault/src/types.ts:1449-1515`), drafting runs over a run's `LineContext` (`packages/api/src/drafting.ts:227`), and a run's ending is derived for every run in the Vault (`packages/api/src/outcomes.ts:377-388`), which R2's rates read.
- **Options:** (a) a `GoalId` with its own runtime-only Vault records, reusing R19's attempt, critic, floor and lock rules; (b) a goal as a run whose `spec` station drafts the decomposition and that ends there.
- **Chosen: (a).** (b) reuses the most code, but a run that never builds would be counted by every reader of runs: R2's rates, the nightly review, observation, and the benchmark would each see a run that ends at `spec`, and each would need to learn to skip it. A rate that silently counts the wrong population is the failure R2 exists to measure.
- **Reverse:** make the goal a run with a new `RunEnding`, and exclude it in every reader.

### D-A-GL-03: the decomposition holds the child specs themselves

- **Verified:** an intent must be `from: 'principal'` (`packages/api/src/run.ts:196`, refused otherwise at `:630-635`), only the principal's route supplies one (`packages/api/src/http/server.ts:489`), and a candidate supplies none (`run.ts:244`).
- **Options:** (a) the decomposer writes each child's spec, the goal's gate approves them all, and each child is admitted with its spec supplied from the goal's lock; (b) the decomposer writes a brief per child, and each child drafts its spec from it through R19.
- **Chosen: (a).** It matches the entry's rule that the decomposition is approved through the gate for `spec`, and what the gate approves is exactly what each child is held to. (b) admits model-written text as an intent, which today means "a person's text"; widening that would let a model's words take the place a person's hold in every reader of intents, and adds a second gate per child.
- **Cost of the choice, stated:** child specs are approved once, together, rather than each at its own `spec` gate. The spec lists it as a known limit.
- **Reverse:** add a `'goal'` intent source and admit children with `artifacts.spec: 'draft'`.

### D-A-GL-04: children run one at a time, in the locked order

- **Verified:** integration requires the base branch to still point at `baseCommit` when the pull request opens and when it merges (`packages/api/src/integrate.ts:15-17`, `#baseUnmoved` at `:263-268`). Two children built over one base cannot both merge: the second halts at `integrate`.
- **Choice:** the service admits the first child whose dependencies all merged, ties by child id, over the base branch's head at that moment, and the next only after that child's run ends.
- **Rejected: independent children in parallel.** Every pair would end with one halted. Rebasing a verified run onto the moved base would void the evidence the rule protects. Parallel children need that rule amended first, and the spec puts them out of scope.
- **Reverse:** amend integration to re-verify on a moved base, then admit every child whose dependencies merged.

### D-A-GL-05: policy grants decomposition, and admission approves the goal's worst case once

- **Verified:** `worstCaseCost(graph, policy, drafted)` (`packages/api/src/cost.ts:258`) reads no spec bytes, so one child's worst case is known before its spec exists. The approved figure must equal the worst case exactly (`run.ts:1419`).
- **Choice:** `decomposition: { maxSpecs }` in policy, plus `planning` (R5a) and a runtime integrator (`packages/api/src/graph.ts:72`, `:132-135`), or the goal is refused. The person approves decomposer plus critic plus `maxSpecs` children's worst case. Each child is admitted with the per-child term, recomputed and compared at its own admission.
- **Rejected: a person approves each child's cost.** At L2 the goal would stop for a person once per child for a figure fixed at the goal's admission, and an approval nobody needs to think about is one people learn to click through.
- **Rejected: `maxSpecs` on the request.** The same reason as D-A-GD-02: a bound anything building the request can set is not a grant.
- **Reverse:** move `maxSpecs` to the goal request, or require an approval per child.

### D-A-GL-06: a child that does not merge stops its dependents, and only them

- **Choice:** every child that depends on an unmerged child, directly or not, is never started; a child that does not depend on it is still admitted in its turn. This is R4's rule for tasks (a failed task stops its dependents) one level up.
- **Rejected: end the goal at the first unmerged child.** An independent child's spec was approved on its own terms and its run is judged on its own tests; stopping it adds no safety and discards approved work.
- **Reverse:** stop admitting children once any child ends unmerged.

### D-A-GL-07: the goal's status is derived, and no record carries one

- **Verified:** a run's ending is already derived, never stored (`outcomes.ts:28`, `:377-388`).
- **Choice:** `decomposing`, `running`, `merged`, `incomplete`, `rejected`, computed from the goal's records and its children's derived endings. No goal record has a status field.
- **Reverse:** none intended; storing a status would be a second place it could be read from.

### D-A-GL-08: the decomposer has the spec drafter's grants and builds nothing

- **Verified:** the spec drafter is granted `repo-instructions`, `intent` and `base-repo-readonly` and writes `.drafts/**` (`packages/core/src/station/contracts.ts:199`); its critic adds `draft` and `rubric` (`:250`).
- **Choice:** the same grants for the decomposer and its critic, as new seat contracts beside `STATION_CONTRACTS`, with no `DraftStation` value added, since a goal is not a run.
- **Rejected: adding `goal` to `DraftStation`.** Every table keyed by it is a run station's, and a value with no station behind it would be matched by code that assumes one.
- **Reverse:** add the value and key the goal's seats by it.

### D-A-GL-09: children share nothing, and the unit adds no channel between them

- **Verified:** `learn` (R11, M3) has no spec and no implementation.
- **Choice:** a child receives its locked spec from the goal and nothing else. What one child merged reaches the next only as the base it starts from.
- **Rejected: hand a child a summary of the children before it.** It is model-written text from one run steering another's work, which is the shared scratchpad the entry forbids.
- **Order and milestone:** not changed. R5b stays M3. Its dependencies, R4, R5a and R20, have shipped, and the maintainer kept it at M3 on 2026-11-28.

## Unit: boundary, assumptions, and where it stops (2026-12-17)

Started by the overnight unit lane 2 from `v2` at 3d0f78f. The boundary was checked against the code at that commit and recorded before any code. The unit stops here under working rule 6: building what the spec asks needs contract changes the spec does not declare (D-R5b-01, D-R5b-02, D-R5b-04), and one needs a capability the integrator does not have (D-R5b-03). No code was written.

**Deliverables:** as `docs/plan/R5b-goals.md`, "Deliverables" and "Contract amendments" (A-R5b-01 to A-R5b-06). **Out of scope:** as that spec's "Out of scope", unchanged. **Acceptance:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm conformance` with the fifteen entries of `packages/conformance/src/registry/goals.ts`, `git grep -n "goal start" -- packages/cli/src`, and `git ls-files -- .plan/` printing nothing. **Invariants touched:** I1 to I7, as the spec's "Invariants" paragraph says. No pending registry entry is owed.

**Assumptions verified (still true at 3d0f78f):** an intent is `from: 'principal'` and capped at 32 KiB (`packages/api/src/run.ts:207`, `:769-772`, `:813`); `worstCaseCost(graph, policy, drafted)` reads no spec bytes (`packages/api/src/cost.ts:258`); integration refuses a moved base (`packages/api/src/integrate.ts:196`, `:318`, `#baseUnmoved`); a graph with no integrator carries no run above L1, and only a `GitHubIntegrator` is attested (`packages/api/src/graph.ts:142-152`); a run's ending is derived (`packages/api/src/outcomes.ts:28`); `DraftingDrivers` holds six drivers (`packages/api/src/drafting.ts:107-114`); the spec drafter's critic is seated by `critique` over the recorded draft with the rubric (`drafting.ts:1070-1137`); conformance drives no stub composition above L1 (`packages/conformance/src/registry/planning.ts:9-12`).

### D-R5b-01: a goal seat's call has nowhere to be metered or its egress recorded (stop)

- **Verified:** every driver call goes through `runTask` (`packages/api/src/line.ts:1189`), which records a pending usage record before the call and the relay's reading after it (`:1238`, `:1282`), opens and closes the call's egress in the enforcement record (`:1237`, `:1280`), and records relay refusals (`:1285`). All three are keyed by `RunId`: `UsageRecord.runId` (`packages/vault/src/types.ts:192`), `EnforcementDecision.runId` (`:520`), `DecisionSite` (`packages/api/src/decisions.ts:72`, `:89`). The trees a seat works in are keyed by run too (`packages/api/src/workspace.ts:141`, `draftPaths`).
- **What the spec says:** the decomposer and its critic are "counted against the goal's worst case as R19's seats are against a run's" (`R5b-goals.md`, Seats), and A-R5b-03 names five goal records, none of which holds a usage reading or an egress decision.
- **Why it stops:** recording a goal seat's calls under a run id makes the goal a run in `listRuns` (`types.ts`, "Every run the store holds any record for"), which D-A-GL-02 rejected because R2's rates, the nightly review and the benchmark would count it. Recording them nowhere drops P13's metering and P14's enforcement record for those calls, which I5 forbids. Either way the contract changes beyond A-R5b-01 to A-R5b-06.
- **Options:** (a) **recommended:** A-R5b-07, a goal's own usage and decision records: `GoalUsageRecord` and `GoalDecisionRecord`, with named operations and readers keyed by `GoalId`, written by a seat runner that shares `runTask`'s sandbox, relay and egress steps but writes through a goal-keyed site; (b) widen `UsageRecord` and `EnforcementDecision` to `subject: { run } | { goal }`, which changes every existing reader of both; (c) run the goal's seats under a reserved run id and teach every reader of runs to skip it, which is D-A-GL-02's rejected option (b).
- **Reverse:** drop the new records and seat the decomposer under a run, per D-A-GL-02 (b).

### D-R5b-02: a person's decision on a goal draft, and the floor, have no record (stop)

- **Verified:** at a run's drafted exit, a send-back, a person's rejection, and `draft-floor-applied` are enforcement decisions keyed by run (`drafting.ts:302`, `recordDecision`; `line.ts:489`, `recordFloor`), and the attempt's send-back lives in run state (`DraftAttempt.sentBack`), which a goal does not have.
- **What the spec needs:** `I4.goal-exit-floor` "records `draft-floor-applied`"; `I5.goal-draft-shape-goes-back` has a person reject the third attempt; the principal's channel takes a rejection "as at `spec`", which sends notes to the next attempt; cancellation is recorded. None of the five goal records holds any of these, and resume ("resumes at the attempt in flight") needs them to rederive where the goal stands.
- **Options:** (a) **recommended:** the `GoalDecisionRecord` of D-R5b-01 (a) also carries a goal's send-back (by runtime, critic or person, with a person's notes), the floor applied, a rejection and a cancellation, so one goal-keyed record covers every decision; (b) a `GoalGateRecord` of its own beside the five.
- **Reverse:** fold the decisions into whichever record D-R5b-01 settles on.

### D-R5b-03: the second child's base is a commit the checkout does not hold (stop)

- **Verified:** a run's base is read from the object store of the person's checkout (`packages/api/src/workspace.ts:285-310`, `snapshotBase` → `resolveCommit(checkout, commit)`), and a commit it does not hold is refused. The integrator merges on the remote and records `mergeCommit` (`packages/vault/src/types.ts:559-568`), and its interface has only `open` and `merge` (`packages/api/src/integrate.ts:73-74`). Nothing in the runtime fetches.
- **Why it stops:** the spec admits each later child "over the base branch's head at that moment", the commit the previous child's merge made on the remote. The checkout never receives it, so every child after the first is refused at admission. Fetching it needs a new integrator capability, reached with the integrator's credential, which the spec does not declare.
- **Options:** (a) **recommended:** the integrator gains `fetchBase(): Promise<string>`, fetching the base branch into the checkout with its own credential and returning the head's full object name; the next child is admitted over that head, which must equal the previous child's recorded `mergeCommit` or the goal stops (a push by anyone else between children is a refusal, never a silent rebase); (b) the service shells out to `git fetch` in the checkout with the host's ambient credential, which puts a credential outside the integrator's grant; (c) children are admitted over the goal's base commit, and all but the first halt at `integrate` (`#baseUnmoved`), which makes every goal of two children or more end `incomplete`.
- **Reverse:** remove `fetchBase` and admit only the first child.

### D-R5b-04: a child's spec needs its parts and the run's verification manifest (recorded, decided if the stop is lifted)

- **Verified:** a supplied spec with no security part is admitted and refused at the `spec` exit (`packages/api/src/run.ts:189-194`; `packages/api/src/line.ts:213`); drafted tests need the run-requirements part (`run.ts:189-194`); every run request names a verification manifest from the workspace (`run.ts:180-181`). `POST /goals` as specified takes neither.
- **Choice, if the stop is lifted:** a child's spec is the four files a spec draft holds (`spec.md`, `security.json`, `run-requirements.json`, `questions.json`) under `.drafts/<goal id>/specs/<child id>/`, each parsed as `readSpecDraft` parses them, with R60's stack facts composed into the run requirements at decomposition; a child with an open question is a shape problem. The goal request names its verification manifest, which goal admission reads, hashes and records, and each child is admitted with those bytes. Rejected: a child spec that is `spec.md` alone, which every child would fail at `spec` or at admission.
- **Reverse:** narrow a child's spec to `spec.md`, and give the line a default security part and run requirements, which R17 and R19 refuse today.

## A-R5b-07 to A-R5b-09: goal records for metering and the gate, the integrator's fetch, and a child's spec in four files

Written on 2026-12-18, read on `v2` at fe38c19. The maintainer answered the
unit's four questions on pull request #463 on 2026-12-17, each as
recommended, and asked for the spec to be amended and read before anything
is built. Merging this amendment is that confirmation. Docs only: the
contract changes land in R5b's own pull request. The section above,
"Unit: boundary, assumptions, and where it stops", is lane 2's record,
carried here from `unit/r5b` unchanged so the answers have the questions
beside them.

### What was read again, at fe38c19

Each "Verified" line of D-R5b-01 to D-R5b-04 was checked against the code
and still holds. The four rows this amendment adds to the spec's table
carry the lines as they are now. No package has a goal in it yet:
`git grep -n -i goalid -- packages` prints nothing.

### The four answers, and where each went

1. **D-R5b-01, option (a): A-R5b-07.** `GoalUsageRecord` and
   `GoalDecisionRecord`, written by a seat runner that shares `runTask`'s
   sandbox, relay and egress steps. In the spec: a deliverable of its own
   under "Seats", the contract amendment, and the entry
   `I5.goal-seat-calls-are-metered-under-the-goal`.
   - **Rejected: widen `UsageRecord` and `EnforcementDecision` to a run or
     a goal.** Every reader of both would change, and each would have to
     decide what a goal means to it.
   - **Rejected: a reserved run id for the goal's seats.** The goal would
     be listed as a run, which D-A-GL-02 rejected: every rate that counts
     runs would count one that never builds.
2. **D-R5b-02, option (a): the same `GoalDecisionRecord`.** It holds a
   send-back with a person's notes, the floor applied, a rejection and a
   cancellation. In the spec: under "The critic and the gate are R19's"
   and under "Resume".
   - **Rejected: a `GoalGateRecord` beside it.** Two goal-keyed records of
     decisions would be two places to read where a goal stands.
3. **D-R5b-03, option (a): A-R5b-08.** `Integrator.fetchBase()`. The next
   child is admitted over the head it returns, which must be the previous
   child's recorded `mergeCommit`, or the goal stops. In the spec: under
   "Children run one at a time", the contract amendment, a known limit,
   and the entry `I5.child-base-is-the-previous-merge`.
   - **Rejected: `git fetch` with the host's ambient credential.** It
     reaches the remote with a credential outside the integrator's grant.
   - **Rejected: every child over the goal's base commit.** All but the
     first would halt at `integrate`, so every goal of two children or
     more would end `incomplete`.
4. **D-R5b-04: A-R5b-09.** A child's spec is the four files a spec draft
   holds, and the goal request names the verification manifest. In the
   spec: under "A goal is admitted", "The decomposition holds the specs
   themselves" and "Children run one at a time", the contract amendment,
   and the entry `I5.child-spec-holds-its-parts`.
   - **Rejected: a child spec of `spec.md` alone.** Every child would be
     refused at the `spec` exit for want of a security part.

### What this amendment adds beyond the four answers

Two sentences are this session's, not the lane's or the maintainer's, and
are named here so they can be struck:

- **What `fetchBase` may touch.** The spec says it brings the head commit
  into the checkout's object store, moves no branch of the person's and
  writes no file in their working tree. D-R5b-03 said "fetching the base
  branch into the checkout". The narrower wording is so a goal cannot move
  what a person has checked out. The integrator talks to GitHub's API with
  a token today (`packages/api/src/integrate.ts:77-83`, `:176-186`) and
  runs no git transport, so how the objects arrive is the unit's to
  decide and record.
- **The manifest's hash is on `GoalAdmissionRecord`.** D-R5b-04 said goal
  admission "reads, hashes and records" it and named no record.

### Left to the unit, recorded before code

- The form of the one hash that covers a child's four files (A-R5b-09).
- Whether `fetchBase` leaves a ref of the runtime's own in the checkout to
  keep the fetched commit from being pruned.

### Gate paths

Unchanged. `GoalUsageRecord` and `GoalDecisionRecord` are in
`packages/vault/src/types.ts`, which the spec already declares.
`packages/api/src/integrate.ts` is not a protected path
(`.github/protected-paths.txt`).

### Not verified

- That a seat runner can share `runTask`'s steps without `runTask`
  changing for runs. `runTask` takes a `LineContext`, which is a run's
  (`packages/api/src/line.ts:1189`), so the shared steps have to be lifted
  out of it. The unit's entries for runs are what show nothing moved.
- That a token scoped as D-I1b-06 scopes it can read the commits
  `fetchBase` needs. It has contents read and write, so it is expected to.

### Reverse

Remove A-R5b-07 to A-R5b-09, the three conformance entries, the four table
rows and the sentences each answer added, and the spec is as it was at
fe38c19. The unit then stops again where D-R5b-01 to D-R5b-04 say.
