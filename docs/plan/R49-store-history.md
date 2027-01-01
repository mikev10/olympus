# R49 — The store authenticates its own history

**Unit:** R49 (M3, maintainer)
**Depends on:** R13a Nightly checks without a model, R41 The enforcement record: order, completeness, and what it may hold
**Blocks:** nothing by the dependency table. R108 names this unit beside R50 as the two that give the store and the runner evidence a change cannot write.

The nightly integrity job compares the store with what the last night
hashed. Which record was the last night's is read from the store, and so is
the firing that vouches for it. Whoever can write every file in the store
can therefore replace a run, the record that hashed it and the firing that
names that record, and the next night finds nothing. No store can vouch for
its own history: something outside it has to hold what the last accepted
state was.

This unit gives the job that something. The host may name an anchor, a log
outside the store that holds one line per night: the SHA-256 of that
night's integrity record. The job reads the anchor before it compares
anything, takes its baseline from the anchor and never from the store's own
word where an anchor is named, and appends tonight's record once it is
written. A store rewritten end to end, or rolled back to an older copy, no
longer holds the record the anchor names, and that is a refusal. A host
that names no anchor runs as it does today, and its record says the
baseline rested on the store alone.

The unit also carries one bullet R41 left it (D-A-BL-06): an evidence
bundle names the attempt that wrote it, so a resume adopts a stored bundle
only for the attempt it was written by.

Written by the amendment A-R49-01 (`docs/decisions/R49.md`), drafted by the
nightly agent and checked against the code on `v2` at fe38c19. The
`DECOMPOSITION.md` entry is binding where this spec is silent.

---

## What the code holds, verified against it

Paths are under `packages/`.

| Input | Where it is | What it means here |
|---|---|---|
| The job's baseline is the latest integrity record of its schedule that the store holds, dated before tonight | `api/src/nightly.ts:225-229` | which record is "last night's" is the store's own answer |
| That record is used only where the firing of its date names it, and the firings are read from the same store | `api/src/nightly.ts:233-243`; `vault/src/local/vault.ts:1644` | R13a's fix for a substituted record (#95). It holds while the firing is not rewritten too |
| A firing is written after the job's record and names it by SHA-256 | `api/src/intake.ts:196-197`; `vault/src/types.ts:965` | the record and what vouches for it are two files under one root |
| A nightly record is stored under `nightly/<sha256>.json` in the store | `vault/src/local/vault.ts:1738-1744` | its name is its hash, so the name of a rewritten record changes |
| The job hashes every object the store yields, and tonight's record holds each path's hash | `api/src/nightly.ts:246-258`, `:355-357`; `vault/src/types.ts:1121-1134` | one record's hash commits to every object the store held, earlier nightly records and firings included |
| `listObjects` walks the whole store | `vault/src/local/vault.ts:1849-1873` | nothing in the store is outside that record |
| Against the last night, a path whose hash changed or that is gone is drift, except a refused-delivery count whose hour is still open | `api/src/nightly.ts:272-281`, `:159-162` | the comparison this unit re-bases, unchanged in what it compares |
| The record says what it was compared with: a record's hash, or `none` | `vault/src/types.ts:1131` | it does not say what vouched for that record |
| A part that cannot finish is a refusal from a closed set of parts and causes | `vault/src/types.ts:1075-1108` | a refusal about the anchor needs a part and causes of its own |
| The job is given what it may use as options, and a missing target or seat is a refusal, never a default | `api/src/nightly.ts:51-64`; `api/src/http/server.ts:465` | how an anchor reaches the job |
| The store is one host directory, `FACTORY_VAULT_STORE` | `api/src/host/config.ts:42`; `api/src/host/compose.ts:236` | the host names no second place for anything the Vault holds |
| The sandbox provider refuses a mount that overlaps a Vault path | `api/src/host/compose.ts:243`; `sandbox/src/local/mounts.ts:185-198` | where a new path is put out of every sandbox's reach (I1) |
| The Vault's own roots are refused where one holds the other | `vault/src/local/vault.ts:1111-1133` | the precedent for refusing an anchor placed inside the store |
| The host's variables are one table, and a test holds `.env.example` and the README to it | `api/src/host/config.ts:35-58`; `api/test/host-config.test.ts:35-48` | a new variable is documented or the test fails |
| `GET /nightly` returns every nightly record as stored | `api/src/http/server.ts:832-836` | a field added to the record is visible with no change to the API |
| An object's bytes on disk are the bytes that were hashed, so `sha256sum` reproduces its name with no runtime in the way | `vault/src/local/vault.ts:4-10` | the check an auditor makes against an anchor needs no runtime either |
| The firing runs in a detached call from a timer | `api/src/schedule.ts:83-93` | an error thrown past the job has no caller to report it |
| An evidence bundle carries its task, diff, base and base record, and nothing of the attempt | `vault/src/types.ts:124-168` | the field D-A-BL-06 asks for is absent |
| A resume adopts a stored bundle on the task, the diff's digest, the base tree and the base record, after R41's rule that one written before a committed bundle of its task is skipped | `api/src/line.ts:2127-2158`, `:2155-2156` | nothing compares the attempt |
| A task's `starts` counts every invocation, is committed before the driver is called, and rises by one for a new iteration and for a replay alike | `core/src/run/types.ts:114-115`, `:135`; `api/src/line.ts:781-791` | it is unique to an attempt within a run and a task |
| A usage record holds that count as `attempt`, and the bundle's image is found by the task and that count | `vault/src/types.ts:196`; `api/src/line.ts:1341`, `:1363-1367` | the bundle is already tied to one build call by this number, and does not hold it |
| `verify` starts no attempt | `api/src/line.ts:1827-2017`; `startAttempt` is called at `:1672` and `:2331` | a verify replayed after a stop reads the count its first pass read |
| A record written before a field existed is read as `not-recorded` | `vault/src/types.ts:178`, `:223` | how a bundle stored before this unit reads |
| The assertions this unit must keep | `conformance/src/registry/nightly.ts:279`, `:322`, `:524`; `conformance/src/registry/enforcement-record.ts:240`, `:567`, `:640` | none is loosened |

## Run for this spec

On `v2` at fe38c19, through the registry's own rigs (`withNightly`,
`withLine`), the filesystem Vault and the real jobs, in two test files that
were deleted afterwards. No container and no model was used.

| What was run | What it did |
|---|---|
| A refused run seeded, the integrity job fired for one date, the run's directory removed, the job fired for the next date | eight findings: the run's three files `missing`, and five rate figures drifted. The control holds |
| The same, with the first night's record and its firing removed too, and the job fired again for the first date over what was left, before the next date | the second night `completed` with no finding, compared with the substituted record, and the store lists no run |
| A task whose required check never passes; beside its first bundle, a second written after it that is alike in every field a resume matches on, with its results set to passed; the drive stopped before the second build's result was recorded; the run resumed | the resumed attempt, with `starts` at 3, adopted the bundle written when `starts` was 1. The task read `passed` and the run reached `integrate` |

The second row is #96. The third is the limit D-R41-04 recorded: the
stand-in bundle's results were changed so that the adoption shows, where a
real earlier attempt's bundle would hold that attempt's own results over
the same diff.

## Where the entry and the code differ

- **"The nightly integrity check cannot tell a rewritten history from the
  real one."** It can tell a partly rewritten one: a changed or missing
  object, a substituted record, and a record a firing names that is gone
  are each found today. What it cannot tell is a store rewritten together
  with its firings, which the second run above shows.
- **Issue #96 names a second limit**, that the dependency audit's report is
  trusted as the pinned image's process printed it. The entry does not
  name it and this spec does not take it: it is about one job's sandbox
  and not about the store's history. R87 and R107 have since held what
  that sandbox asks, and R120, which is open, is to hold what it asks
  after an error. None shows that an answer was complete. "Where the unit
  stops for the maintainer" says what is recommended for it.
- **"It guards against a host compromise rather than the builder."** The
  builder cannot write the store at all (I1), so the party the unit is
  about is whoever holds the host. A file on the same host does not guard
  against that party on its own. It guards as far as the operator keeps
  the file from the runtime's user, and the README and the known limits
  below say so. An anchor held
  by a second party is the kind that would, and it is left as the
  maintainer's first question.
- **"The unit's start decides what identifies an attempt."** The code
  already has one identity, the task's `starts` count, and already ties a
  bundle's image to a build call by it. This spec names it, and the
  maintainer may still choose otherwise before the unit starts.

---

## Deliverables

- **An anchor is a log outside the store, with two operations.** It gives
  the latest entry for a schedule, and it appends one. An entry holds the
  schedule's id, the date, the SHA-256 of that night's integrity record,
  the record of the entry before it for the same schedule or null, the
  runtime's clock, and `collectedBy: 'runtime'`. It holds no path, no
  finding and no text. It is not a method of `Vault`: what it is for is
  being somewhere the store is not. A log in which an entry's previous
  record is not the record of the entry before it cannot be read, and says
  so.
- **The job reads the anchor before it compares anything.** Where the host
  gave it one:
  - The anchor has no entry for the schedule: the night is the first
    anchored one. The baseline is found as it is today among the records
    written before any anchor, and the record says the anchor held none.
    A record of the schedule written under an anchor, which is one whose
    coverage reads anything but no anchor, is one this anchor never took:
    its date is named `anchor-behind` and it is no baseline (A-R49-04).
  - The anchor names a record: that record is the baseline, and no other.
    The store must hold it under its name, and it must be an integrity
    record of this schedule for the entry's date. Where it does not, the
    record is a `record-drift` finding as `missing`, the night is refused
    as `anchor-mismatch`, and nothing is compared against any other
    record.
  - The store holds an integrity record of the schedule dated after the
    entry and before tonight: the anchor never took it. Each such date is
    named in a refusal, `anchor-behind`, and none of those records is a
    baseline. The comparison is still made, against the record the anchor
    names.
  - The anchor cannot be read: the night is refused as
    `anchor-unreadable`, nothing is compared against a baseline, and
    nothing is appended, since an entry added to a log that could not be
    read may fork it.

  The re-hash, the refs, the locks and the rates run in every case, and
  R13a's check of the baseline against its firing stays as a finding. It
  no longer decides the baseline where an anchor does.
- **The job appends tonight's record after it is written.** The entry
  names the record's hash and, as its previous, the record the anchor
  named when the job read it. A night that found a mismatch or a store
  ahead of the anchor is appended like any other, so the record that holds
  the refusal is the one the anchor names next, and the break stays in the
  log. A night refused `store-unreadable` is not appended (A-R49-04): its
  snapshot may be partial, and as the next baseline it would hide whatever
  it left out. The next night names its date `anchor-behind` and compares
  against the last record the anchor holds. An append that fails is caught: the record stands, its firing is
  written, and the next night reports the date as `anchor-behind`.
- **A record says what its baseline rested on.** The integrity coverage
  gains one field with four values: no anchor was named; the anchor could
  not be read; the anchor held no entry; or the entry it held, by date and
  record. A record stored before the field reads as no anchor, which is
  what it had. The value is never absent and never inferred from
  `comparedWith`.
- **The first anchor is a file the host names.** `FACTORY_HISTORY_ANCHOR`,
  optional, is the path of a file. An entry is one line of JSON, appended;
  the runtime never creates, truncates, rewrites or removes the file. The
  operator makes it, empty, and a named file that is missing is never read
  as an empty one: start-up refuses it, and a job that finds it gone reads
  an anchor that cannot be read. Start-up also refuses a path inside the
  store, the trees or the repository, or one that holds any of them, in
  the same list as every other problem. The path joins the Vault paths the
  sandbox provider is given, so no sandbox mounts it or a directory that
  holds it.
- **The documents say what an anchor is worth.** `README.md`, under
  "Configure the host", says that the file is as far out of reach as the
  operator puts it: on a volume the runtime's user can append to and not
  rewrite, or under an append-only attribute. It says that with no anchor
  the nightly check finds a partly rewritten store and not a wholly
  rewritten one, and that an anchor belongs to one store.
- **An auditor checks a store against its anchor by hand.** `README.md`
  gives the steps, which use `sha256sum` and a JSON reader and nothing of
  the runtime: the anchor's last line names a record; that file's hash is
  its name; each path the record lists hashes to the value it lists, a
  refused-delivery count of an open hour aside; and the record the entry
  names as its previous is among those paths, unless the record itself
  reports that the store did not hold it. An assertion follows the same
  steps with no import from the runtime.
- **An evidence bundle names its attempt.** `EvidenceBundle` gains
  `attempt`: the task's `starts` count for the build call the bundle
  verifies, the number that call's usage record holds, read from run
  state by the runtime. A bundle stored before the field reads as
  `not-recorded`.
- **A resume adopts a bundle only for the attempt that wrote it.** The
  stored bundle a replayed verify takes must name the attempt run state is
  on for the task, beside everything it must match today. One that names
  another attempt, or none, is not adopted, and the verify runs its
  checks. R41's rule on order stays as it is.

## Contract amendments, landed in this unit's pull request

- **A-R49-02:** in `packages/vault/src/types.ts`, the anchor's interface
  and its entry; `IntegrityCoverage` gains `anchor`; `NightlyRefusal`
  gains the part `anchor` and the causes `anchor-unreadable`,
  `anchor-mismatch` and `anchor-behind`.
- **A-R49-03:** in the same file, `EvidenceBundle` gains `attempt`, a
  number or `'not-recorded'`.

`Vault`, `NightlyRecord`, `RecordDriftProblem`, `TriggerDecision`,
`UsageRecord`, `RunState` and the policy types stay as they are.
`FACTORY_HISTORY_ANCHOR` is a row in the host's table and not a contract.
A need for any other change to a contract file stops the unit.

## Where the unit stops for the maintainer

Merging A-R49-01 answers each as recommended. An answer that differs
changes this spec before the unit starts.

- **Which anchor is first.** Recommended: the file, behind an interface a
  second kind can meet. It needs no network, no credential and no
  dependency, and every refusal above can be asserted with it. What it
  does not give is distance from the host: a party who holds the runtime's
  user and whatever protects the file can rewrite both. Two other kinds
  were weighed and are left for a later unit. A ref on the git remote puts
  the head with a second party and needs the integrate token in a job that
  is granted nothing today, and that token can move the ref. A public
  transparency log or a timestamp authority is the strongest, and is a new
  dependency and a new host the runtime must reach.
- **A host with no anchor: recorded, or refused.** Recommended: recorded.
  The spine treats a guarantee that cannot hold the same way under I6, as
  a state the record reports and never as a claim. Refusing would mark
  every night of every host without one as refused, and a refusal that is
  always there stops being read.
- **What identifies an attempt.** Recommended: `starts`. It is the number
  a usage record already holds and `buildCallImage` already joins on, and
  it is committed before the call it counts. Rejected: the usage record's
  hash, since a call can have a pending record and a final one; and an id
  made at `verify`, which a replayed verify would make anew and so could
  never recognise its own bundle.
- **A failed append is known a night late.** Recommended: accept it. The
  record is already written and content-addressed when the append is
  tried, so it cannot say what happened to its own entry. The other answer
  is a field on the firing's `job` outcome, which is a third contract
  amendment for a fact the next night's refusal states anyway.
- **#96's second limit.** Recommended: the unit's merge closes #96 on the
  store's history, and `README.md` states that an audit's report is
  trusted as its pinned image printed it. If the maintainer wants that
  limit owned, it is an issue of its own, placed by the amendment after
  this unit merges.
- **The rates and L3.** R2's rates are derived from the store, and the
  spine holds L3 to a measured bound. Whether a bound measured over a
  store with no anchor may admit L3 is not decided here and is not built.
  It is named so that the unit that admits L3 decides it.

## Out of scope

- Repairing, restoring or re-anchoring a store. A mismatch is reported,
  and what follows is the operator's, as drift is under R13a.
- A second anchor kind, a signature over a record, and any key. A key the
  runtime holds is a key the store's writer holds.
- Showing that an anchor is out of the host's reach. No portable check
  says a file is append-only, and the README says whose arrangement it is.
- An anchor more often than once a night. What is written and removed
  between two nights was never in a record, and is not found.
- The other nightly jobs' records as entries. The next integrity record
  lists each as an object.
- One anchor for several stores, or several anchors for one.
- Whether an audit's answer was complete, and anything else about the
  security sweep.
- How outcomes count attempts. A bundle written is still one attempt
  (D-R41-04).
- Any change to how a bundle is matched beyond the attempt, to the order
  the Vault lists evidence in, or to `Vault`'s methods.
- A command or a route for the anchor. `GET /nightly` already returns the
  record that names it.
- The registry's own reports in this repository's CI (R108), and the
  runner (R50).

## Conformance

Each is a registry assertion that fails when what it covers is deleted
(I8). Those that provision a sandbox need a Docker daemon and fail closed
without one.

- `I5.nightly-rewritten-store-is-refused-against-its-anchor`: the second
  run under "Run for this spec", with an anchor that was not touched. The
  next night is refused as `anchor-mismatch`, the anchored record is a
  `missing` finding, and `comparedWith` is `none`. With the anchor read
  deleted, the night completes with no finding, which is today's
  behaviour.
- `I5.nightly-rolled-back-store-is-refused`: the store replaced by a copy
  of itself taken before the last anchored night is refused the same way.
- `I5.nightly-unreadable-anchor-is-refused`: an anchor whose file is
  gone, one with a line that is not an entry, and one whose chain of
  previous records is broken each refuse the night as
  `anchor-unreadable`, compare against nothing, and append nothing. The
  missing file is not created.
- `I5.nightly-store-ahead-of-its-anchor-is-reported`: after a night whose
  append failed, the next night names that date as `anchor-behind`, takes
  its baseline from the record the anchor names, and appends its own.
- `I5.nightly-unreadable-store-is-not-appended`: a night whose store holds
  something the walk refuses appends nothing. After a run is removed, the
  next night names that date `anchor-behind`, compares against the last
  record the anchor holds, and reports the run as missing.
- `I5.nightly-empty-anchor-vouches-for-no-anchored-record`: after a first
  night whose append failed, the next night names it `anchor-behind` and
  compares against the record written before the anchor, or against nothing
  where there is none. The first anchored night of a host that has older
  records is not refused.
- `I5.nightly-baseline-is-the-anchored-record`: with two integrity records
  in the store for the schedule and the anchor naming the older, the
  comparison is made against the older.
- `I5.nightly-record-says-what-its-baseline-rested-on`: the coverage reads
  no anchor on a host that named none, no entry on the first anchored
  night, and the entry's date and record on the next. A record stored
  before the field reads as no anchor.
- `I5.host-refuses-an-anchor-inside-what-it-guards`: start-up refuses an
  anchor path inside the store, the trees and the repository, one that
  holds the store, and a named file that does not exist, each named with
  the other problems.
- `I1.history-anchor-is-not-mountable`: on the real provider, a sandbox
  asked to mount the anchor's file, or a directory that holds it, is
  refused as a mount of the store is.
- `I8.store-is-checked-against-its-anchor-by-hand`: over a store the real
  job wrote on two nights, the README's steps, made with the standard
  library alone, pass; with one byte of one listed object changed they
  fail at that path.
- `I2.bundle-names-its-attempt`: a bundle `verify` writes holds the
  `attempt` of the usage record of the build call it verifies, on a first
  attempt, on a second iteration, and after a replayed start.
- `I2.bundle-of-another-attempt-is-not-adopted`: the third run under "Run
  for this spec". The later attempt's own checks run, and the task parks.
- `I2.bundle-with-no-attempt-is-not-adopted`: an unreferenced bundle
  stored without the field, alike in every other field, is not adopted.
- R13a's and R41's entries pass unloosened, among them
  `I5.nightly-baseline-must-be-the-recorded-one` and
  `I2.stored-bundle-is-adopted-on-resume`. No entry is pending, and
  `pending-baseline.json` does not change.

## Done when

- every conformance entry above is present and passes:
  `node scripts/local-check.ts preflight <each id>`, then
  `node scripts/local-check.ts full` once
- the first two entries are each shown failing on `v2` before the change,
  and the output is in `docs/decisions/R49.md`
- on the real host composition, with `FACTORY_HISTORY_ANCHOR` set, two
  nights of the integrity schedule leave two lines in the file, the second
  naming the first as its previous, and `GET /nightly` returns a second
  record whose coverage names the first's date and hash
- `git grep -n "FACTORY_HISTORY_ANCHOR" -- README.md .env.example packages/api/src/host/config.ts`
  prints a line from each, and `pnpm --filter @olympus-ai/api test` passes
- `README.md` holds the steps of the hand check and the three sentences
  under "The documents say what an anchor is worth", and every other
  sentence in `README.md`, `CONTRIBUTING.md` and `docs/plan/` the unit
  makes false is corrected, and the pull request names each (`CLAUDE.md`,
  working rule 7)
- [#96](https://github.com/mikev10/olympus/issues/96) is closed by the
  unit's merge on the boundary this spec states, and D-A-BL-06's bullet is
  delivered
- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/vault/src/types.ts` and `packages/conformance/`
are protected, so the pull request carries the `gate-change` label and the
squash body carries `Gate-Change: acknowledged`. The composed line's paid
report is keyed on the api package's tree
(`.github/workflows/ci.yml:537-544`), which this unit changes, so the merge
needs a paid run. The entries join the registry's existing files; a new
file under `packages/conformance/test/registry/` would need a workflow
change, which the unit declares at start if it takes one.

**Invariants.** I1: the anchor is written by the runtime alone, and no
sandbox can mount it. I2: the entry, the coverage field and a bundle's
attempt are each the runtime's reading, and none comes from a driver or a
job's output. I4: nothing is granted; the job reaches no host and holds no
credential, as before. I5 is the subject: an anchor that cannot be read, a
record the anchor names that the store does not hold, and a store ahead of
its anchor are each a refusal, and a host with no anchor is a recorded
state and never a match. I7: an entry holds ids, dates and hashes, and no
text from any payload. I8: each deliverable has an assertion that fails
when it is deleted, and the README's hand check is one of them. I9: the
anchor is the service's, set by the host, and nothing in it assumes a
terminal. I10: the variable and every type are named for what they are.

**Known limits, stated now.** The file is on the host, so a party who
holds the host and the file's protection rewrites both: the anchor moves
the trust from the store's directory to wherever the operator keeps the
file, and no further. The job that reads the anchor runs on that host too,
so on a host that is no longer the operator's the check that counts is the
auditor's, by hand. What is written and removed between two nights is in
no record. A failed append is reported a night late. A store that cannot be
read appends nothing for as long as it cannot be read, so what is written
in that time is held against no snapshot, and every such night is refused. A
party who holds the store and finds the anchor empty can mark a record as
written with no anchor; an empty anchor trusts the store that far, as its
first night does. A record that reports
a mismatch becomes the next baseline, so a mismatch is reported once, in a
record the anchor names, as drift is reported once today. A stop between a
record and its append leaves the store a night ahead, which reads as
`anchor-behind` and not as tampering, and the two cannot be told apart
from the record alone.
