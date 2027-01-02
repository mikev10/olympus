# R74 — A run can start from a spec a person already approved

**Unit:** R74 (M3, maintainer; opens with a contract amendment)
**Depends on:** R11 Learning loop, R19 Drafting at `spec` and `test-design`, R60 What code can derive from a draft, R63 Drafted files stay out of the person's tree
**Blocks:** nothing by the dependency table.

A run that drafts its spec starts from the intent and nothing else. When
it does not merge, the next run of the same intent drafts again, its
drafter raises the same questions, and the person answers them again
([#182](https://github.com/mikev10/olympus/issues/182)). The spec the
person approved in the first run is in the Vault, with the answers already
in it, and nothing can use it.

This unit lets a person name that run. Admission reads the spec the
earlier run locked from the Vault's records, checks that a person approved
it, and admits its bytes as the new run's spec. No drafter and no critic
is called. The line locks the spec at `spec`, under the new run, before
anything is built, and the `spec` exit asks what the policy asks of any
spec a person supplies. The earlier approval is how the runtime knows the
spec was a person's to give. It is not an approval of the new run.

Nothing else is carried. The earlier run's notes, intent, critic findings,
tests and task graph reach no seat of the new one.

Written by the amendment A-R74-01 (`docs/decisions/R74.md`), drafted by the
nightly agent and checked against the code on `v2` at 7ac5f67 on
2026-12-25. The `DECOMPOSITION.md` entry is binding where this spec is
silent. Three choices this spec makes are the maintainer's to confirm, and
the unit does not start before they are ("Decisions the maintainer
confirms"). Corrected the same day, once R75's spec had merged (#506) and
`v2` was merged in: the seventh check and the out-of-scope list now say
what happens to a draft that holds a mockup part.

---

## What the code holds, verified against it

Paths are under `packages/` unless they start with `.github/` or `docs/`.
Line numbers are as on `v2` at 7ac5f67.

| Input | Where it is | What it means here |
|---|---|---|
| A request names its spec as paths in the workspace, or as the literal `'draft'` | `api/src/run.ts:164-166`; the wire refuses any other shape at `api/src/http/server.ts:233-235`; run 4 below | nothing can name another run's spec today |
| A supplied spec is read from the workspace and admitted as `{ source: 'supplied', files }`, each file with its hash | `api/src/run.ts:649`, `:725`; `vault/src/types.ts:626-638` | the admitted shape a carried spec joins, with one more source |
| Admission writes every supplied artifact into the run's base, reading each from the workspace a second time and refusing one whose hash has changed; the checkout is never written | `api/src/run.ts:1186-1194`, `:1636-1638`; `api/src/workspace.ts:96-107` | where a carried spec's bytes go: the base. Its bytes are not in the workspace, so this write is given them from the Vault's record |
| One route admits a run, the principal's, and the library entry the tests use is the only other caller | `api/src/http/server.ts:612-628`; `api/src/run.ts:1334` | only a person's request can name a run to carry from |
| `spec` locks what was admitted and refuses a lock whose hash differs | `api/src/line.ts:512-521`, `:586-596` | a carried spec is locked by the path a supplied one is, under the new run (I3) |
| A drafted spec is recorded in the Vault with its bytes, under one hash over its files | `vault/src/types.ts:753-780`; `vault/src/local/vault.ts:664-667` | the bytes a person approved are in the store, whatever became of the run |
| An approved draft is written into the run's base and locked, and the lock record says who approved it: a person, by name, or the policy | `api/src/drafting.ts:1180-1252`; `vault/src/types.ts:827-835`; written at `api/src/line.ts:354` | "a person approved it" is a field the runtime wrote, and this unit is its first reader |
| Run state names each attempt's draft record and the station's lock record | `core/src/run/types.ts:230-253`, `:348` | the path from a run id to its approved spec is two reads of records the runtime wrote |
| The Vault reads a run's admission, its state, and any record by reference | `vault/src/types.ts:1795`, `:1834`, `:1967` | no new Vault operation is needed to read an earlier run's spec |
| A record read by reference is not hashed again, except an admission or a base record | `vault/src/local/vault.ts:1286-1302` | admission hashes a carried spec's bytes itself and compares them with what the lock names |
| A drafted spec's files are named under the run's own id | `api/src/drafting.ts:137-146` | a carried spec is written at the new run's paths, byte for byte, so the hash over its paths differs and the hash of each file does not |
| The approved draft is in the run's base and not in the person's tree | `api/src/run.ts:1538-1542`; `api/src/workspace.ts:96-107` | a person who wants it again has only `draft`, which prints it (`cli/src/cli.ts:74`) |
| A person can supply those bytes by hand today, and the run seats no drafter | `cli/src/cli.ts:58`, `:62-64`; runs 1 and 2 below | this unit adds no power a person lacks: it removes the copying, and adds a check of where the bytes came from |
| A person's answers are notes on a rejected draft, kept with that attempt in that run's state, and given to that run's next attempt alone | `cli/src/cli.ts:80-83`; `api/src/run.ts:2323`; `core/src/run/types.ts:213-223`; `api/src/drafting.ts:426-428` | the second option in #182 would put one run's notes in another run's prompt, which nothing does today |
| A spec with an open question, or with no clean critic of another family, waits for a person whatever the policy's cell says | `api/src/drafting.ts:319-332`; `core/src/station/machine.ts:147` | the wait #182 describes is this floor, met again in every run |
| The floor applies to a drafted exit alone; a supplied spec's exit is the policy's cell over the contract's own `auto` | `api/src/line.ts:322-323`; `core/src/station/machine.ts:139-152`; `core/src/station/contracts.ts:232`, `:314`; an omitted cell resolves to `human-required` at `core/src/policy/engine.ts:145-151` | a carried spec's exit is the supplied spec's (decision record, "The approval is not carried") |
| A drafted run-requirements part holds the framework, the test command and the test directory the runtime derived from the base, written over the drafter's | `api/src/drafting.ts:594`, `:636-648`; `api/src/stack-facts.ts:45-56`, `:67-77` | a carried spec holds facts about the earlier run's base (decision 2 below) |
| An intent is required exactly when the spec is drafted, and refused beside a supplied spec | `api/src/run.ts:766-776`; run 3 | a run that carries its spec takes no intent |
| A bug-fix run refuses a supplied spec | `api/src/run.ts:830-832` | a bug-fix run does not carry one, and is not a source |
| The worst-case figure counts a drafter and a critic for each drafted station | `api/src/cost.ts:258-272` | a run that carries its spec is approved for a figure with neither |
| A run that drafts is refused where the workspace or the base commit already holds `.drafts/<run id>` | `api/src/run.ts:1540-1542`, `:1658-1662` | the same refusal guards the paths a carried spec is written at |
| A resume parses the admission record's artifacts, and a source it does not know is no record | `api/src/run.ts:1858-1866`, `:1915`, `:1995` | every reader of an admitted set handles the new source, and the type makes one that does not fail to compile |
| The test drafter is given the locked spec alone, and the planner the locked spec and the base | `core/src/station/contracts.ts:233-234` | a carried spec reaches the later stations as any locked spec does |
| R11 left this out by name, and built nothing that enters a prompt | `docs/plan/R11-learning.md:248-251`; `docs/decisions/R11.md:275-278` | the dependency on R11 is met, and the second option has no machinery to stand on |
| R5b admits a child with a spec from a goal's lock, as a source of its own | `docs/plan/R5b-goals.md:133-138`, `:179-180` | the same field gains a second new source; whichever unit lands second adds its beside the first's |
| R75's spec has a run that asks for one draft a mockup part as a fifth file of its spec draft, locked with the spec and given to the builder alone; a run with a supplied spec cannot ask for one | `docs/plan/R75-spec-mockup.md:124-135`, `:143`, `:237-262` | once R75 is built an approved draft may hold a file that a run which drafts nothing has no place for (the seventh check below) |
| The Vault's types and the conformance package are gate paths | `.github/protected-paths.txt:32-33` | the unit's pull request carries the `gate-change` label |
| The keys of the paid suites' reports are hashes over a package and what it depends on | `.github/workflows/ci.yml:233`, `:389`, `:544`; `scripts/driver-report-key.ts:1-11` | a change under `api` moves them, so the merge needs the maintainer's paid run |
| The guides say how a spec is named or drafted | `docs/guide/runs.md:114-119`; `docs/guide/getting-started.md:297-298` | the new flag is described beside them, in the same pull request |

## Run for this spec

In a scratch test under `packages/conformance/test/registry/`, removed
afterwards and not committed, on `v2` at 7ac5f67, over the registry's own
rig: the hello fixture, the filesystem Vault, the stub sandbox and stub
drivers. No Docker daemon is needed for it, and the container this was
drafted in has none.

| Run | What was run | Result |
|---|---|---|
| 1 | Run A drafts its spec at L1, a person approves the draft by its hash, and the lock record and the draft record are read back from the Vault | the lock says `{ by: 'principal', principal: 'conformance' }` and names four files under `.drafts/<A>/`; the draft record returns the bytes of each |
| 2 | Those bytes written by hand into the workspace under `carried/`, and run B admitted with them as `--spec`, `--security-part`, `--run-requirements` and `--questions` would name them | admitted as `source: 'supplied'`; no drafter or critic call; the four files locked at `spec` with the hashes A's draft recorded; under the rig's policy, whose `spec` cell is `auto`, B crossed `spec` with no approval, where A had waited for a person |
| 3 | The same request with an intent beside the spec | refused: "an intent is what a spec is drafted from; a run admitted with its spec takes none" |
| 4 | A request whose `artifacts.spec` is `{ from: <A> }` | refused: "artifacts.spec must name at least one file; nothing locked is not a lock" |

Nothing else was run. No test of this unit exists yet.

## Where the entry and the code differ

- **The entry leaves the choice between two options to the start.** This
  spec builds the first, the approved spec locked again under the new run,
  and leaves the second, earlier answers carried as context, unbuilt
  (decision 1).
- **The entry's reason for its milestone is the second option.** "The
  second option is the `learn` station's territory (R11)." R11 is done and
  left it out by name, so the first option waits on nothing. The milestone
  is unchanged.
- **The entry's dependencies predate what a carried spec is written with.**
  The base as the place a run's locked artifacts live is R63's, and the
  facts the runtime writes into a spec's run requirements are R60's. This
  amendment adds both to the row. Both are done, so no order changes.
- **"A spec a person already approved" is a field, not a judgement.** The
  lock record says who approved a draft. A spec the policy approved, with
  every condition of the floor held, is not one a person approved
  (decision 3).

## Deliverables

### Naming the earlier run

`create` gains `--spec-from <run id>`, in place of `--spec` and
`--draft-spec`. On the wire and in the request, `artifacts.spec` may be
`{ from: <run id> }`. Naming the spec twice is a usage error, as
`--draft-spec` beside `--spec` is. A request that carries its spec takes
no `specParts`, since the parts come with it, and no intent.

The tests and the task graph are named or drafted as today.
`--spec-from <run id> --draft-tests --draft-plan` is the case #182
describes.

### What admission checks, before anything is written

Each is a refusal that names the earlier run and the reason. The first
seven are read from the Vault alone and come before a base is taken.

1. The earlier run exists in this Vault, and is not this run.
2. Its admission record says its spec was drafted. One whose spec was
   supplied is refused: the person has those files. One whose spec was
   itself carried is refused, naming the run it was carried from, so every
   carried spec is one read from the run that drafted it.
3. It has no run template. A bug-fix run's spec is held to its intent's
   parts, and no bug-fix run carries a spec.
4. Its run state holds a lock for `spec`. A run whose draft is still at
   the gate, was rejected, or was never approved has none.
5. The lock record says a person approved it (decision 3).
6. The draft the lock names is among the run's attempts, and the bytes the
   store returns are the ones the lock names: each file's bytes hash to
   that file's entry, the files are the lock's files and no others, and
   the hash over them is the draft's. Anything else is refused as a store
   that does not hold what the lock names (I5).
7. Each part parses as a supplied spec's part does. It holds the spec,
   its security part, its run requirements and its questions, and no
   other file. A draft that holds another is refused, naming the file,
   as one with a mockup part will be once R75 is built: a file a person
   approved with the spec is not left behind without a word.
8. Neither the workspace nor the base commit holds `.drafts/<run id>` for
   the new run.
9. The run requirements agree with the new base (decision 2): the three
   facts the runtime derives from a base, written over the carried part as
   drafting writes them, leave its bytes as they are. Since R138 the
   check also reads what the earlier run's draft record says its base
   derived: a fact that base derived and the new base derives none of is
   refused as `stack-moved`, and a record stored before R138, which does
   not say, is admitted only over a base that derives all three facts and
   otherwise refused as `stack-unrecorded`.

A refusal leaves nothing of the new run behind, as admission's other
refusals do.

### What is admitted

The carried bytes, written at the new run's own draft paths
(`.drafts/<run id>/spec.md` and the three parts beside it), each with the
hash of its bytes. The admission record holds the spec as a source of its
own (A-R74-02): the earlier run, the hash of its lock record, the draft's
hash and attempt, and the files as admitted. The parts are in `specParts`
as a supplied spec's are.

Admission writes them into the base in the step that puts a supplied spec
there. That step reads a supplied file from the workspace again; a carried
file is written from the bytes admission read from the Vault and hashed.
The base's digest covers them, and the checkout is not written.

### On the line

- **`spec` locks them.** By the path a supplied spec takes, and a lock
  whose hash differs from the admission record's is a tamper as it is
  today. Nothing is drafted, no drafter and no critic is seated, and run
  state records no attempt at `spec`.
- **The `spec` exit is the policy's cell.** As for a supplied spec. Where
  the cell is `human-required` the run waits there for a person, and the
  earlier run's grant does not clear it: a grant is a record in one run's
  state for one exit. Where the cell is `auto` the run passes, as a
  supplied spec's does. No drafted floor applies, since nothing was
  drafted, and no `draft-floor-applied` decision is recorded.
- **Later stations read it as the locked spec.** The test drafter is
  given it and nothing else, and its run requirements are the carried
  part's. The planner is given it and the base.
- **A resume reads the run's own records.** The admission record and the
  base hold everything. Nothing of the earlier run is read again after
  admission.

### What is not carried

The earlier run's intent, the notes a person wrote on a rejected draft,
its critic's findings, its drafts that were not approved, its acceptance
tests, its plan and its approval grants. None is read by admission beyond
what the checks above name, and none is in any request a seat of the new
run is sent.

### Cost

The worst-case figure counts no drafter and no critic at `spec`. It is the
figure of the same request with a supplied spec.

### The documents

`docs/guide/runs.md` gains the flag beside "Writing the run files by
hand", with what is checked and what is not carried.
`docs/guide/getting-started.md` names it where it lists what lowers a
run's ceiling. `olympus-ai create --help` prints it, since the help is
built from the table the parser reads. `docs/plan/STATUS.md` is written by
`node scripts/unit-status.ts write --done R74`.

## Contract amendments, landed in this unit's pull request

| Id | File | Change |
|---|---|---|
| A-R74-02 | `packages/vault/src/types.ts` | `AdmissionRecord.artifacts.spec` gains a source for a spec carried from an earlier run: the run, the hash of its draft lock record, the draft's hash and attempt, and the admitted files. The acceptance tests' field does not gain it |

`RunRequest` and the wire body are `packages/api`'s own and are not
contract files. No Vault operation is added, no decision cause, no task
state, no station and no policy field. `TaskResult` gains nothing (I2).

R5b's A-R5b-04 adds a source to the same field for a child's spec. The
two are separate sources with separate checks. Whichever unit lands
second adds its source beside the first's and reads the other's readers
first.

## Decisions the maintainer confirms

Merging the amendment that added this spec confirms each as recommended.
To choose otherwise, change the line here before merging.

1. **Which of #182's two options is built.** *Recommended:* the first
   alone. A spec a person approved is carried whole, and the answers are
   already in it. The second would give a later run's drafter the notes a
   person wrote about an earlier run's draft. That is one run's context
   reaching another's prompt, which R11 left out by name and which the
   spine allows only as runtime-written data through `learn`, a station no
   run enters yet. A person who wants answers in front of a new drafter
   can write them into `--intent` today. *Otherwise:* a unit of its own
   for the second option, specified after a decision on what `learn`
   hands a run.
2. **A base whose derived facts differ from the carried run
   requirements.** *Recommended:* refuse, naming each field that differs.
   The carried bytes are then exactly what the person approved, and a
   repository whose test framework, command or test directory has moved
   since gets a fresh draft. *Otherwise:* write the new base's facts over
   the part, as drafting does, and record both hashes. The run then
   proceeds on a part no person has seen whole.
3. **A spec the policy approved.** *Recommended:* refuse it as a source.
   The entry says a person, and the wait this unit removes is a person's.
   *Otherwise:* admit either, and record which it was.

## Where the unit stops for the maintainer

- Reading an earlier run's records at admission turns out to need a Vault
  operation that does not exist. I1's closed set would gain one, which
  this spec does not name.
- The step that writes admitted artifacts into the base cannot take a
  carried spec's bytes from the Vault without loosening what it refuses of
  a file read from the workspace (R97, R103).
- Either of decisions 2 and 3 does not work against the code as
  recommended.
- A need for a protected path beyond `packages/vault/src/types.ts` and
  `packages/conformance/`.

## Out of scope

- Anything one run learned reaching another run's context: a person's
  notes, a critic's findings, an intent, a summary. Not this unit
  (decision 1).
- Carrying an approval. No grant of the earlier run clears an exit of the
  new one.
- Carrying acceptance tests, an acceptance manifest, an observation plan
  or a task graph.
- Changing a carried spec. A spec with one byte changed is a supplied
  spec or a new draft.
- A bug-fix run, as the earlier run or the new one.
- A spec whose approved draft holds a mockup part (R75). It is refused
  by name. Whether a carried spec brings its mockup, and which seat is
  given it, is decided by amendment when the second of the two units is
  built.
- A spec from another host's Vault, from an exported file, or from a
  goal's lock (R5b).
- Finding the earlier run for the person: matching an intent to a past
  run, or offering one at `create`.
- Any change to drafting, the critic, the drafted floor, or what `learn`
  does.
- The store authenticating its own history (R49). A carried spec is held
  to hashes that sit in the same store.

## Conformance

Each entry fails when what it names is deleted. Ids are proposed and may
change where the registry's lists need it. Each runs over the real line,
the filesystem Vault and stub drivers, as R19's entries do.

| Entry | What it shows |
|---|---|
| `I3.carried-spec-is-the-approved-bytes` | run B, naming run A, is admitted with the bytes A's lock names, file for file, at B's own draft paths; they are locked at `spec` before `test-design` begins; a file of A's base changed after A's lock reaches B nowhere |
| `I3.carried-spec-seats-no-drafter` | B makes no spec drafter and no spec critic call and records no attempt at `spec`; its approved figure is that of the same request with a supplied spec; an intent beside it is refused |
| `I5.carried-spec-needs-a-person-approved-lock` | each of these is refused before a base is taken, naming the reason, and leaves no record of B: an unknown run, B itself, a run whose spec was supplied, a run that carried its own, a bug-fix run, a run with no `spec` lock, a lock the policy approved, and a run whose approved draft holds a fifth file |
| `I5.carried-spec-is-held-to-the-lock` | a store in which one file of A's draft record no longer hashes to its entry, and one in which the record lists a file the lock does not, are each refused |
| `I5.carried-spec-refused-over-a-moved-stack` | over a base whose derived test directory differs from the carried run requirements, B is refused naming the field; over one that derives the same facts it is admitted |
| `I4.carried-spec-exit-is-the-policys-cell` | under a policy whose `spec` cell is `human-required`, B stops at the `spec` exit as `approval-required` with A's spent grant in A's state and none in B's; under `auto` it passes; neither records `draft-floor-applied` |
| `I4.nothing-but-the-spec-is-carried` | A's intent, the notes of a rejection in A, and a finding of A's critic appear in no request sent to any seat of B |
| `I2.carried-spec-names-its-source` | B's admission record names A, the hash of A's lock record and the draft's hash; a resume of B with A's records removed from the store drives B on |

Unit tests beside the code hold the reading itself: each refusal's
message, and the nine checks in the order "What admission checks" gives.

## Done when

- `olympus-ai create --spec-from <run id>` admits a run with the spec a
  person approved in that run, and each refusal in "What admission
  checks" is asserted with its reason.
- Every entry in "Conformance" passes and is seen failing first with what
  it names removed.
- On the composed line with stub drivers, a run that drafted its spec and
  was approved by a person, then parked, is followed by a run that names
  it, drafts its tests and merges; the second run's records hold no spec
  drafter call and name the first.
- A run admitted before the unit resumes as it did, and an admission
  record written before the unit is read as it was.
- `docs/guide/runs.md` and `docs/guide/getting-started.md` describe the
  flag, and no sentence in them, in `README.md`, in `CONTRIBUTING.md` or
  under `docs/plan/` is left false.
- `node scripts/unit-status.ts write --done R74` has been run, every
  package change has a changeset, and `pnpm typecheck`, `pnpm lint`,
  `pnpm test` and `pnpm conformance` pass. The paid suites are the
  maintainer's at the merge.

**Gate paths:** `packages/vault/src/types.ts` and `packages/conformance/`
are protected, so the pull request carries the `gate-change` label and
the squash body carries `Gate-Change: acknowledged`.

**Invariants.** No agent writes the spec a run is judged by: the bytes
come from a record the runtime wrote, and they are locked before `build`
(I1, I3). Whether a person approved them is read from the lock record,
never from the request (I2). A carried spec grants nothing: the exit is
the policy's, and no approval crosses from one run to another (I4). An
unknown run, a lock no person approved, bytes that do not match, and a
base that has moved under the spec are refusals (I5). Nothing a model
wrote in the earlier run but the approved spec reaches the new one, and
it reaches it as the locked spec (I7).

**Known limits, stated now.** The spec was approved over an earlier base.
The unit holds three derived facts to the new one and nothing else:
whether the spec's prose still fits the repository is the person's
judgement when they name the run, and again at the `spec` exit where the
policy holds it. Under a policy whose `spec` cell is `auto` the new run
crosses `spec` with no person, as a supplied spec does today. A person
who wants a different spec drafts again and answers again.
