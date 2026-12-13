# R61 — One repository map per base commit

**Unit:** R61 (M2, maintainer)
**Depends on:** R19 Drafting at `spec` and `test-design`, R59 Token efficiency, R60 What code can derive from a draft
**Blocks:** nothing named yet.

Each seat that works over the base finds its way around the tree on its
own, one read at a time, and every file it reads stays in its context and
is billed again on each later turn. In the proof runs behind
[#194](https://github.com/mikev10/olympus/issues/194) the build read 593,227
cached tokens to write 6,976, and the spec drafter read 574,310 to write
29,303.

This unit has the runtime build one map of the base, in code, when a run
is admitted: every file with its size, and what each source file exports
and imports. A seat whose contract and policy both grant it starts from
that map and may still read anything its grants allow. The map is recorded
with its hash, and what each call was handed is recorded with it, so both
can be recomputed.

It also carries [#432](https://github.com/mikev10/olympus/issues/432): the
composed line's two paid files print what their run cost.

Written by the amendment A-R61-02 (`docs/decisions/R61.md`), drafted by the
nightly agent and checked against the code on `v2` at 035297d. The
`DECOMPOSITION.md` entry is binding where this spec is silent. The entry
says the spec drafter, the test drafter and the builder each explore the
same tree and that each starts from the map. Read against the code, the
test drafter is handed no tree to explore: it works over the locked spec
alone, by its contract and by what its sandbox holds. A map of the
repository in its request would hand it what I3 keeps from it, so this
spec gives the test drafter none. That is the first question in "Where the
unit stops for the maintainer".

---

## What the code holds, verified against it

| Input | Where it is | What it means here |
|---|---|---|
| The spec drafter and the planner work over a fresh copy of the base; the test drafter over a tree holding the locked spec and nothing else | `api/src/drafting.ts:508-509` | two of the entry's three seats explore the base, and the third has no base to explore |
| `test-design` may be granted the locked spec alone: its type, the table check and `grantedContext` each refuse anything more | `core/src/station/contracts.ts:200`, `:336-338`; `core/src/station/machine.ts:303-305`; `conformance/fixtures/types/i3/test-design-context-is-the-locked-spec.ts:13` | a map for the test drafter is a change to an I3 rule, not a deliverable of this unit |
| A builder's tree is the base and every accepted task's diff over it | `api/src/line.ts:1529-1543`, `:1672` | a map of the base does not describe what an earlier task of the same run added |
| The spec critic and the plan critic are mounted the base too, read-only | `api/src/drafting.ts:1096-1097`, `:1103` | five seats hold the base: two drafters, their critics, and the builder |
| The contracts already say which seats hold the base: `base-repo-readonly` at `spec`, `plan` and `build`, and for the spec and plan critics; never at `test-design` or `review` | `core/src/station/contracts.ts:199-205`, `:216`, `:250`, `:264` | where a map may be granted is where that grant already is |
| `base-repo-readonly` is offered no text anywhere | `git grep -n "base-repo-readonly" -- packages/api/src` prints nothing | the grant marks what is mounted; nothing a seat is told about the tree comes from it today |
| A seat's context is the offered parts its contract grants, in the contract's order, each rendered under `[grant]` | `core/src/station/machine.ts:298-312`; `api/src/line.ts:1380-1382` | a new kind of context is a new `ContextGrant` |
| `ContextGrant` and `InputSource` are closed unions | `core/src/station/types.ts:18-23`; `core/src/run/types.ts:289` | each new member is a contract amendment on a gate path |
| The target's instruction files are the pattern for repository text in a request: read from the base at admission, pinned in the admission record, granted per role in policy and false when absent, filtered by the seat's withheld globs, placed in the prefix at L0 to L2 and released by a narrowing into the suffix above | `api/src/run.ts:1560`, `:1620`; `vault/src/types.ts:864`; `core/src/policy/types.ts:52`; `core/src/policy/validation.ts:461-463`; `api/src/line.ts:1152-1163` | the map follows each step of it |
| The base is the commit's tree as git holds it, written once at admission, and its digest is in the admission record | `api/src/workspace.ts:283-312`; `api/src/run.ts:1528`; `vault/src/types.ts:830` | there is one tree to map per run, before anything is installed into any copy of it |
| The intent and each rubric are recorded in the Vault before the admission record that names them | `api/src/run.ts:1597`, `:1602` | how a map is recorded before the record that names it |
| A failed readiness scan discards the run's base before its error leaves admission; five earlier reads of the base are not wrapped that way, which is #400 and R104's to fix | `api/src/run.ts:1568-1573`; `DECOMPOSITION.md`, R104 | the map's read of the base discards on an error itself, and does not wait for R104 |
| A resume reads the instruction set from the admission record and never from a tree | `api/src/run.ts:2032`; `api/src/line.ts:198` | a resumed run is handed the map it was admitted with |
| Paths a role is not given are left out of every tree it is handed, and out of its instruction set | `api/src/line.ts:1053-1065`, `:1156-1157` | the same globs filter what a seat is handed of the map |
| All three drivers put the role and the stable prefix in one system or developer prompt, and only the Claude Code driver declares the prefix cached | `drivers/claude-code/src/driver.ts:768`, `:415`; `drivers/codex/src/driver.ts:485`, `:230`; `drivers/openai-compatible/src/driver.ts:346`, `:211` | the map is sent on every turn of a call, and is a cache read only on one driver |
| That prompt is one argument on the Claude Code driver's command line, and Linux refuses one argument of 131,072 bytes | `drivers/claude-code/src/driver.ts:768`; `compiler/src/instructions.ts:31-40`; run here: 131,071 bytes accepted, 131,072 refused | the map shares 128 KiB with a role of up to 32 KiB, an instruction set of up to 36 KiB, the locked spec and the tests |
| A task's budget is spent when its input, output, cache-read and cache-write tokens together reach `maxTokens` | `sandbox/src/local/relay.ts:490`; `examples/policy.yaml:52-57` | every byte of a map counts against the budget on every turn, cached or not |
| Nothing bounds the prefix as a whole today | `api/src/line.ts:1247`; `api/src/validate.ts:174` | the map must never be what takes a request past the bound |
| A build's task graph part differs from task to task | `api/src/line.ts:1642-1647`, `:1692` | a part placed after it is never the same bytes for two tasks |
| The adapters already parse TypeScript and JavaScript with `typescript`, and Python with `@lezer/python`, on the host, running nothing | `adapters/package.json:26`, `:33`; `adapters/src/static.ts:37-46`; `adapters/src/python/parse.ts:8-21` | exports and imports can be read with no new dependency |
| A source file is read up to 4 MiB | `adapters/src/files.ts:20` | the cap a map's parser reads under |
| The example policy gives the spec drafter and the planner `Read` and `Write`, and the builder `Bash` as well; the Claude Code driver's inventory holds no tool that lists a directory | `examples/policy.yaml:44`, `:83`, `:143`; `drivers/claude-code/src/tools.ts:19-42` | a drafter on the example policy has no way to list the tree it is handed |
| `report` gives each task the tokens it read and the tokens it wrote, from the usage records | `api/src/cost.ts:123-147`; `api/src/report.ts:54-63`; `cli/src/cli.ts:89` | the figures the saving is claimed against (A-R61-01) |
| A usage record holds the role's hash and the harness image of the call, written by the runtime | `vault/src/types.ts:191-227` | where the hash of what a call was handed belongs |
| This repository at 035297d holds 2,052 committed files in 165 directories, and one line per file of its path and size is 114,377 bytes | `git ls-tree -r -l HEAD` | a full listing of a mid-sized repository does not fit; a summarised map is the usual case, not the edge |
| `init` copies the example policy byte for byte | `api/src/init.ts:28`, `:268` | what the example grants is what a first run is granted |
| The paid `init` run is over four files copied from the `calc` corpus repository | `api/test/paid/init.paid.test.ts:30`, `:50-53` | CI's paid suite has no tree large enough to show a saving or a loss |
| Both paid files of the composed line read the run's usage records, and the two driver suites print `[model-cost] file total:` | `api/test/paid/line.paid.test.ts:104`; `api/test/paid/init.paid.test.ts:102`, `:121-123`; `drivers/claude-code/test/harness.ts:69`; `drivers/codex/test/harness.ts:84` | #432's number is already read; only the line is missing |

---

## Deliverables

- **The runtime builds the map at admission, from the base, in code.**
  After the base's digest is taken and before the admission record is
  written, and only for a run that seats a role its policy grants the map.
  It holds every file of the base with its path and its size in bytes,
  and, for each source file in a language the runtime parses, the names
  the file exports and the module names it imports. TypeScript and
  JavaScript are read with the parser the adapters use, Python with
  theirs, as syntax alone: no configuration of the repository's is read,
  no import is resolved, no type is checked, and nothing from the base is
  run. For Python, which has no export statement, the names are its
  top-level functions and classes. A link is listed as a link and never
  followed. A file in another language is listed with its size and
  nothing more.
- **A file the parser cannot read whole is marked, never outlined in
  part.** It is listed with its size and a mark that it was not parsed.
  The same holds for a source file over the 4 MiB a parser reads.
- **The build is bounded, and a tree past the bound has no map.** The
  unit states the most files a map holds and the most bytes it parses,
  and records why each number was chosen. Past either, admission records
  that the run has no map and the reason, and the run is admitted as it
  is today. An error while the map reads the base is different: the run
  is not admitted, and its base is discarded before the error leaves
  admission, as it is where the readiness scan fails. The unit does that
  on its own path, whether or not R104 has merged.
- **The map is recorded before the record that names it.** The map as
  built is written to the Vault by the runtime, and the admission record
  names it by reference and by the SHA-256 of its bytes, or says the run
  has none and why. A resume reads it from there and never builds it
  again from a tree.
- **A policy grants it, per role, and none is implied.** A role's scope
  gains `repoMap`, read as `false` when a document does not set it (I4).
  A seat is handed the map when its contract allows `repo-map` and its
  task's scope sets `repoMap`. The contracts allow it where they already
  allow `base-repo-readonly` and nowhere else: the spec drafter and its
  critic, the planner and its critic, and the builder. A table that
  allows it anywhere else is refused by the table check.
- **What a seat is handed is whole, or says what it summarises.** The
  text a seat is handed is made from the recorded map by one exported
  function, from recorded inputs alone: the map, the policy the run was
  admitted with, and the locked spec where one exists. It leaves out
  every path the seat's role is not given, by the globs that leave them
  out of its tree, before anything is counted. It is at most a stated
  number of bytes. Where the whole map does not fit, detail is dropped in
  one fixed order until it does: first every file's imports, then every
  file's exports, then whole directories, the one with the most files
  first, each replaced by one line giving its file count and its total
  bytes. A directory is listed entry by entry or summarised as one line,
  never some of its files. The first lines say which of these was done.
  So every file of the base that the seat's tree holds is either listed
  or counted in a summarised directory, and the listed files and the
  counts sum to that tree's file count. Where even the top-level
  directories do not fit, the seat is handed no map and its call's record
  says so.
- **The map never takes a request past the bound of its one argument.**
  The room a rendering may take is the lesser of the map's own cap and
  what a stated bound for the whole element leaves after the role and the
  rest of the prefix. A request that would have been made without the map
  is made with it or without it, never refused because of it.
- **The files the locked spec names come first, and are not inlined.**
  Where a locked spec exists, each path of the map that the spec's text
  contains whole, by a rule the unit states for where a path begins and
  ends in text, is listed at the head of the map with its size and its
  outline, whatever was summarised below. That list counts against the
  cap first and is reduced in the same order. The spec drafter has no
  locked spec and no such list. No file's content is placed in the map.
- **Repository text stays data.** The map opens with the runtime's own
  sentences: that this is the runtime's map of the base as the run was
  admitted, that the tree a builder is handed may hold more than the base
  did, that it is not a list of what to read or change, that anything the
  seat's tools reach may still be read, and that it grants nothing. Every
  path and every name is rendered as a quoted string on a line of the
  runtime's own shape, so no file name can start a line, close the map,
  or forge a `[grant]` heading. A name over a stated length is not
  rendered, and its line says one was left out.
- **Placement is by the admitted level.** At L0 to L2 the map is a part
  of the stable prefix under `[repo-map]`, placed in the contract's order
  before any part that differs between the tasks of one run, so two tasks
  under one role present the same bytes up to and including it. Above L2
  it is input that narrows the run: released through `narrowRun` with the
  source `repo-map`, recorded and committed first, and placed in the
  suffix alone, as the target's instructions are. The map is never part
  of a role, never in the test drafter's request or its critic's, and
  never in a review seat's.
- **What each call was handed is recorded by the runtime.** A usage
  record gains the SHA-256 of the map text its call was handed, or why it
  was handed none: its seat is not granted one, the run has none, or none
  fitted. `report` shows it for each task beside the tokens the task read
  and wrote, so two runs can be told apart by their records. Rendering
  again from the recorded map, the admitted policy and the locked spec
  gives the same bytes and the same hash.
- **A granted seat is changed in one place.** With the map handed, a
  call's tools, its sandbox's mounts and egress, its budget, its tier,
  its role and its suffix are what they are without it. No file is added
  to any tree a seat is handed, and the map is in no diff.
- **A run that grants no map is the run `v2` makes today.** Under a
  policy that sets `repoMap` on no seated role, no map is built, every
  request and the cost figure are byte for byte what they are before the
  unit, and the run's records differ from today's only by the fields this
  unit adds, each saying there is none.
- **The saving is measured before it is claimed** (A-R61-01). The
  measurement is `report`'s tokens read and written per task, for the
  spec drafter and the builder, on runs of the same intent at the same
  base commit under two policies that differ only in `repoMap`. The test
  drafter's figures are reported beside them as the seat that was handed
  nothing. The pairs, the repository, the base commit, the driver and the
  figures are written into `docs/decisions/R61.md`. Nothing in
  `README.md` states a saving without them, and none is stated as a rate
  without the number of pairs behind it. The example policy grants the
  map only on the ending "Done when" names.
- **The composed line's paid files print what they cost** (#432).
  `packages/api/test/paid/line.paid.test.ts` and `init.paid.test.ts` each
  print one line after their run, `[model-cost] file total: <calls>
  calls, $<cost>`, summed over the metered readings the file already
  holds. No assertion changes and nothing is added to the registry.

## Contract amendments, landed in this unit's pull request

- **A-R61-03:** `ContextGrant` gains `'repo-map'`, in
  `packages/core/src/station/types.ts`. `STATION_CONTRACTS` allows it at
  `spec`, `plan` and `build`, and `CRITIC_CONTRACTS` at `spec` and `plan`,
  in `packages/core/src/station/contracts.ts`. `contractTableProblems` and
  `criticContractProblems` refuse it at any station whose contract does
  not allow `base-repo-readonly`. The `test-design` rule is not touched:
  the locked spec alone.
- **A-R61-04:** `CapabilityScope` gains `repoMap: boolean`, `false` when
  absent from a document, in `packages/core/src/policy/types.ts`, as
  `repoInstructions` is.
- **A-R61-05:** in `packages/vault/src/types.ts`, a record for the map as
  built and the Vault operation that writes it; `AdmissionRecord` gains an
  optional field naming that record by reference and hash, or saying the
  run has none and why, absent on a record written before this unit and
  read as none; `UsageRecord` gains an optional field holding the hash of
  the map text the call was handed, or why it was handed none, absent on
  an older record and read as not recorded.
  Each carries `collectedBy: 'runtime'` through the record that holds it.
- **A-R61-06:** `InputSource` gains `'repo-map'`, in
  `packages/core/src/run/types.ts`. Needed only for the recommended answer
  to the third question below.

`TaskRequest`, `TaskResult`, `AdapterSet`, `SandboxSpec`, `RunState`,
`EvidenceBundle` and the driver contract stay as they are: the map travels
in `stablePrefix` and `variableSuffix`, which exist. A need for any other
change to a contract file stops the unit.

## Where the unit stops for the maintainer

- **The test drafter.** The entry names it as a seat that explores the
  tree and starts from the map. In the code it is handed the locked spec
  and nothing else, in its tree and in its contract, and the spine calls
  `test-design` strictly black-box. A map tells it the repository's files
  and the names they export, which is the implementation's shape reaching
  the seat that writes the oracle. This spec hands it none, and its
  critic none. If the answer is that it should have one, that is an
  amendment to the spine's black-box rule and to `test-design`'s
  contract, taken deliberately and before this unit, and not something
  this unit does.
- **Whether a named file's content is inlined.** The issue proposes the
  files the locked spec names "in full"; the entry says only "the files
  the locked spec names". This spec lists them first with their outlines
  and inlines nothing. Three reasons: the prefix shares one 128 KiB
  argument with the role, the instruction set, the spec and the tests;
  content in the prefix is paid for on every turn of every attempt
  whether or not the task needs it, where a read is paid for from the
  turn it happens; and a builder's tree may hold a later version of the
  file than the base's, so an inlined copy can be the wrong bytes.
- **What a run above L2 is handed.** Paths and exported names are text
  the repository's authors chose. This spec places the map as the
  target's instructions are placed: in the prefix at L0 to L2, and above
  L2 only as input a recorded narrowing released, in the suffix
  (D-A-RI-04). The other answer is that a run above L2 is handed no map
  at all, which needs no new `InputSource` and gives up whatever the map
  saves at that level.
- **How large the map may be, and where the number lives.** Every byte
  of it is sent on every turn of a call and counts against the task's
  `maxTokens`, so a map can cost more than it saves and can spend a
  budget that would otherwise have been enough. This spec makes the cap
  one constant in code, and recommends 16 KiB: with a 32 KiB role and a
  36 KiB instruction set it leaves 44 KiB of the argument for the spec,
  the tests and the graph. Nothing measured supports 16 over 8 or 24; the
  measurement below is what would. A cap set per role in the policy is
  the alternative, and is a second field in A-R61-04.
- **How the saving is measured, and who pays for it.** CI's paid suite
  runs the line over a repository of four files, where there is nothing
  to explore. The figures in #194 came from runs on another repository,
  which the issue names. This spec asks for three pairs of runs on that
  repository, or on this one, at one base commit with one intent, on the
  Claude Code driver, the map granted to the spec drafter and the builder
  in one run of each pair and to no role in the other. They are paid runs
  outside the weekly cap on CI's paid suites, so they are the
  maintainer's to start. The unit builds everything else first and stops
  there.

## Out of scope

- A map, or any other repository text, for the test drafter, the test
  critic or a review seat.
- The content of any file in a request.
- A map of the tree a later build task is handed, built again after each
  accepted task. The map is of the base.
- A map kept between runs that share a base commit. Building one is local
  code, and a copy kept on disk is a second thing to trust and to prune,
  as the install store is (R62, R98).
- Outlines for languages other than TypeScript, JavaScript and Python
  (R51 brings the next adapter sets).
- Anything past exports and imports: signatures, call graphs, a search
  index, embeddings, or a tool a seat queries.
- Granting any seat a tool, such as one that lists a directory, or
  changing any budget in the example policy.
- A bound on the stable prefix as a whole. None exists today; this unit
  only keeps the map from being what passes it.
- The benchmark and its token baseline, which guard the judging seats
  (A-R61-01).
- Carrying a person's earlier answers or an approved spec into a run
  (R74), and the fields R60 already derives.
- A map shared between the child runs of a goal (R5b).
- The nightly review seats and the readiness scan.
- Any assertion on what the paid files cost, and any change to what the
  two driver suites print.

## Conformance

Each is a registry assertion that fails when what it covers is deleted
(I8). None calls a model. Each can drive the line with a driver that
records the requests it is given, as R24's assertions do
(`packages/conformance/src/registry/repo-instructions.ts`).

- `I3.test-design-never-receives-the-repo-map`: a table that allows
  `repo-map` at `test-design`, for the drafter or the critic, is a table
  problem and `grantedContext` throws on it; and under a policy that sets
  `repoMap` on every role, the test drafter's request and the test
  critic's are byte for byte what they are under one that sets it on
  none.
- `I4.repo-map-only-where-the-base-is-granted`: a table that allows
  `repo-map` at a station whose contract does not allow
  `base-repo-readonly` is a table problem, `review` among them, and no
  review seat's request holds a map under any policy.
- `I4.role-without-repo-map-receives-nothing`: under a policy that sets
  `repoMap` on the builder alone, the spec drafter's and the planner's
  requests hold none; under one that sets it on no seated role, no map is
  built, the admission record names none, every request is byte for byte
  what `v2` sent before the unit, and each record differs from `v2`'s
  only by this unit's fields.
- `I4.repo-map-grants-nothing`: with the map handed, a call's tools, its
  sandbox's mounts and egress, its budget, its tier, its role and its
  suffix equal those of the same call without it, and no tree a seat is
  handed holds a file the map added.
- `I1.repo-map-is-built-on-the-host-from-the-base`: the map is built with
  no sandbox provisioned and no process started, over a base whose
  manifest and configuration files would run a command if anything
  loaded them; a link in the base is listed and never followed; and an
  edit to the person's working copy after admission changes neither the
  map nor what a resumed run is handed.
- `I2.repo-map-is-recorded-and-can-be-recomputed`: the admission record
  names the map by reference and hash, written before it; each call's
  usage record holds the hash of the text the recorded request held, or
  the reason it held none; rendering again from the recorded map, the
  admitted policy and the locked spec gives those bytes; and nothing a
  driver returns can set either hash.
- `I5.repo-map-is-whole-or-says-what-it-summarises`: for a tree at each
  step of the fixed order, and for one of at least 2,000 files in 150
  directories, the text is within the cap, its first lines name the step,
  no directory is listed in part, and the listed files and the summarised
  counts sum to the file count of the tree the seat is handed; a tree
  whose top-level directories do not fit hands the seat no map, and the
  call's record says so.
- `I5.repo-map-never-takes-a-request-past-its-bound`: with a role, an
  instruction set and a spec that leave less room than the map's cap, the
  rendering is the smaller one or none, the request is made, and its
  system argument is within the stated bound.
- `I5.repo-map-never-names-a-withheld-path`: for a role not given a
  sensitive class, no path the class matches is in what it is handed, in
  the named list, a listing or a count; a role granted the class in a run
  narrowed at admission is handed it.
- `I5.unparsed-source-is-marked-not-outlined`: a source file with a
  syntax error, and one over the parser's cap, are each listed with their
  size and the mark, with no export or import beside them.
- `I5.repo-map-error-admits-nothing-and-leaves-nothing`: an error while
  the map reads the base leaves no admission record and nothing of the
  run in the workspace store; a tree past the build's bound is admitted
  with the reason recorded and no map handed.
- `I7.repo-map-names-are-data`: over a base whose file names and exported
  names hold line breaks, a `[locked-spec]` heading, control characters
  and a name past the length cap, every line of the map matches the
  runtime's own line shape, the prefix holds exactly the `[grant]`
  headings it holds for a base with plain names, and the opening
  sentences are present.
- `I7.above-l2-repo-map-narrows-the-run-and-rides-the-suffix`: in a run
  admitted above L2, a granted seat's map is released by `narrowRun` with
  the source `repo-map`, the narrowing is recorded and committed before
  the call, the map is in the suffix and not the prefix, and a run whose
  seated roles declare no narrowed scope stops with the map withheld. It
  takes the shape of R24's assertion of the same rule (D-R24-09).
- `I3.spec-named-files-come-from-the-locked-spec`: the named list holds
  exactly the map's paths that the locked spec's bytes contain, is empty
  for the spec drafter, and does not change when a workspace copy of the
  spec is edited after the lock.

## Done when

- every conformance entry above is present and passes:
  `node scripts/local-check.ts preflight <each id>`, then
  `node scripts/local-check.ts full` once
- `pnpm --filter @olympus-ai/api test` holds a test that drives the line
  with a recording driver under a policy that sets `repoMap` on the spec
  drafter and the builder: their prefixes each hold one `[repo-map]`
  part, the planner's, the test drafter's and the reviewer's hold none,
  and `report` shows the handed hash for the two tasks and none for the
  others
- `git grep -n "model-cost" -- packages/api/test/paid/` prints a line in
  each of `line.paid.test.ts` and `init.paid.test.ts`, and the labelled
  run's log for the composed line holds one `[model-cost] file total:`
  line per file; #432 closes on that log
- a run whose policy sets `repoMap` on no role produces the same
  requests and cost figure as on `v2` before the unit, and records that
  differ only by the fields this unit adds
- `docs/decisions/R61.md` holds the constants the unit chose, each with
  its reason: the map's cap, the bound for the one argument, the most
  files, the most bytes parsed, and the longest name
- one of two endings, and `docs/decisions/R61.md` says which, with every
  pair's figures from `report`. Either the pairs show the spec drafter
  and the builder together reading fewer tokens with the map than
  without, at no more parks and no more build iterations: then
  `examples/policy.yaml` sets `repoMap: true` for those two roles,
  `README.md` states the measured figures with the number of pairs, and
  #194 closes on the record. Or they do not: then the example sets it for
  no role, `README.md` says the map exists, is off, and what was
  measured, and the maintainer has the figures and decides what becomes
  of #194. A further paid run to reach the first ending is the
  maintainer's call and is not part of done
- `git grep -n "repoMap" -- examples/` agrees with the ending recorded
- `README.md` says what the map holds, how a policy grants it, which
  seats can be granted it and that the test drafter and the reviewers
  cannot, and that it is of the base; the documents under `docs/plan/`
  are corrected where the unit makes a sentence false, and the pull
  request names each (`CLAUDE.md`, working rule 7)
- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/core/src/station/types.ts`,
`packages/core/src/policy/types.ts`, `packages/core/src/run/types.ts`,
`packages/vault/src/types.ts` and `packages/conformance/` are protected,
so the pull request carries the `gate-change` label and the squash body
carries `Gate-Change: acknowledged`.

**Invariants.** I1: the map is built on the host from the base and
written to the Vault by the runtime; no agent writes it and no sandbox
mounts it. I2: the map, its hash and the hash of what each call was
handed are the runtime's, and the saving is read from usage records, never
from a model's account. I3: the test drafter and its critic are handed
none, the named list is read from the locked spec's bytes, and a map
never enters a check, a verdict or a review. I4: no map without a grant
in the contract and in the policy, and a map grants nothing: no tool, no
path, no host. I5: an error reading the base admits nothing, a rendering is
whole or says what it summarises, and a tree with no map is a recorded
outcome. The map is not a control: nothing is judged by it, and a seat
without one has what every seat has today, so a tree too large to map
does not refuse the run. I6: untouched. I7: every name in the map is
quoted data under the runtime's own sentences, never in a role, and above
L2 only behind a narrowing. I8: each claim above has an assertion that
fails when it is deleted. I9: the map is built in the service, and
nothing here reads a terminal. I10: the grant, the field and the records
are plain names.

**Known limits, stated now.** The map is of the base: a builder working
after an accepted task sees a tree with files the map does not list, and
the map says so. Exports and imports are what the syntax shows: a name
exported through `export *`, an import whose module name is computed, and
anything a Python module binds outside a top-level function or class are
not in it. Quoting stops a file name from forging the request's
structure; it does not stop a model from reading a name's words, as it
reads the words of any file its tools open. The map is sent on every
turn, so a small change in a large repository can pay more for the map
than the map saves, which is why a policy grants it per role and the
example grants it only on a measured saving. Only the Claude Code driver
declares its prefix cached, so the measured figures are that driver's and
say nothing for the other two. Three pairs show a direction and not a
rate. A seat may lean on the map and read less than it should; nothing
here detects that, and the gate that judges the work does not change.
