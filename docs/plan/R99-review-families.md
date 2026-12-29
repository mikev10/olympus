# R99 — What a second model family adds to review is measured against a same-family reviewer

**Unit:** R99 (M2, after the publish, maintainer)
**Depends on:** nothing. It reads the review records already committed.
**Blocks:** nothing by the dependency table. R101 leaves a warning below L3 for a same-family review to this unit's result (`DECOMPOSITION.md`, R101, "Out of scope").

A reviewer never shares the author's model family (I6). At L3 a
same-family reviewer is refused, and below it the seat is filled and the
run records a weaker grade. Nothing in this repository measures what the
second family adds over the nearest alternative: a reviewer from the
author's family, on a different model, with fresh context
([#387](https://github.com/mikev10/olympus/issues/387)).

This unit makes that comparison on reviews this repository already holds.
Units here are reviewed by two outside families, and each review's
findings are checked against the code. The unit sends the same committed
prompt and bundle, byte for byte, to a third reviewer from the author's
family, more than once, checks its findings the same way, and counts. It
publishes the figures with their sample sizes and their limits, and a
recommendation on the two questions the issue names. It changes no rule.

Written by the amendment A-R99-01 (`docs/decisions/R99.md`), drafted by the
nightly agent and checked against the code and the review records on `v2`
at fcf2f27b on 2026-12-29. The `DECOMPOSITION.md` entry is binding where
this spec is silent. Five choices are the maintainer's, each with a
recommendation ("Decisions the maintainer confirms"); the deliverables and
the done-when are written for the recommended answers, and for the
maintainer's own answer to the second.

---

## What the code holds, verified against it

Paths are from the repository's root. Lines of `runner` are of
`scripts/run-external-review.ts`.

| Input | Where it is | What it means here |
|---|---|---|
| The rule, and what it says where one family is all there is | `docs/plan/F1-spine.md:38` | I6 is what is measured. It is not changed |
| Two models are of one family when the declared families match, and are the same model when provider, name and version all match | `packages/core/src/station/machine.ts:260-263`; the three grades at `packages/core/src/station/types.ts:76` | "a different model from the author" has a meaning in the code: the grade `different-model` |
| At L3 a reviewer of an author's family is refused. Below it the seat is filled and records the weakest grade | `packages/core/src/station/machine.ts:306-314`, `:315-318` | the two behaviours the issue's two questions are about |
| The review runner takes a unit and one of two families, and refuses any other | runner `:37`, `:48`, `:79-81`; the type at `scripts/review-runner/evidence.ts:5` | there is no third reviewer to ask |
| It chooses the pair to send from the unit's id: the newest date, and it refuses to choose between two | `scripts/review-runner/artifacts.ts:44-65` | a pair cannot be named, so an earlier pair of a unit reviewed twice cannot be sent |
| It names its three output files for the pair and the family, in `docs/reviews/`, and refuses to run where that manifest records a counted review | runner `:863-868`, `:912-914` | one counted run for each family and pair. A second run of one reviewer on one bundle cannot be made, and no record holds one |
| It refuses a prompt or a bundle that is not committed and pushed | runner `:789-812`, `:851-858` | the same refusal is wanted for the method this unit writes first |
| The text sent is the prompt, the bundle between two delimiters that carry the bundle's own nonce, and a fixed reminder | `scripts/review-runner/payload.ts:42-58` | the payload is a pure function of the two committed files, so "unchanged" can be checked (run 3) |
| A manifest holds the payload's SHA-256 and size, the model asked for and the model reported, the token counts, and the reply's SHA-256 | `scripts/review-runner/evidence.ts:112-163` | a third reviewer's run can carry the same facts |
| The outcome is derived from those facts by one function, and it reads no family | `scripts/review-runner/evidence.ts:168-183`, `:194-219` | it can be called as it stands for a third reviewer. A run that asked for a model by name counts only if that model answered (`:202-204`, `:213`) |
| A run counts only where the vendor's or the CLI's own count of input tokens reaches a fifth of the payload's bytes | `scripts/review-runner/ingestion.ts:23`, `:30-36` | holds for any vendor that reports a count |
| A payload over 600,000 bytes is not sent | `scripts/review-runner/cost.ts:26` | the bound stays |
| A leak check searches a reply for the value of every variable whose name says it is a secret | runner `:105`, `:156` | a third vendor's key is covered by its name |
| The runner and its directory are protected paths. No other file under `scripts/` is | `.github/protected-paths.txt:54-55` | a sender of its own, in its own files, is no gate change |
| Tooling tests are every `scripts/**/test/**/*.test.ts`, and every `scripts/**/*.ts` is typechecked | `vitest.tooling.config.ts:7`; `tsconfig.tooling.json:7` | a new directory under `scripts/` is tested and typechecked with no change to either file |
| A finding is verified by a subagent with fresh context, given the finding's text and the file it cites, and not told who wrote the code | `.claude/skills/triage-review/SKILL.md:213-220` | the method "the way the two existing reviews were" names |
| A verdict is one of four, and a triage opens with a table that names which families raised each finding | `.claude/skills/triage-review/SKILL.md:240-241`, `:274-277` | what a count of the records can read |
| Sending a review is a standing authorization while the repository is public, for the two reviews of a unit | `docs/plan/WORKFLOW.md:52-56`; D-TOOLING-09 | it names two services. A third is asked for |
| A unit's own records are kept under `docs/proof/<unit>/` | `docs/proof/r30/`, `docs/proof/r42/`, `docs/proof/r111/` | where this unit's go |
| No rate is claimed without its sample size and confidence bound | `docs/plan/F1-spine.md:20` | each figure carries both |

## What the review records hold

Read on 2026-12-29 from `docs/reviews/` on `v2` at fcf2f27b, by scratch
scripts that are in no commit ("Run for this spec").

- **119 pairs have a counted review from both families**, of 125 pairs
  of a prompt and a bundle. Each has a triage under the same name. 118 of
  those triages hold a table that names who raised each finding and gives
  a verdict.
- **The tables hold 990 findings that name a reviewer**: 325 raised by
  Codex alone, 344 by Gemini alone and 321 by both. Of the 586 whose
  verdict begins "holds" and not "holds in part", 211 are Codex's alone,
  170 Gemini's alone and 205 both's. The issue's figures of 2026-12-07
  were 166, 67 and 72 of 305. The same parse over the records of that
  date gives 169, 78 and 104. So the count depends on the parse, and
  neither was checked by hand.
- **The split moves with the reviewer's model.** The manifests report
  six model names. With `gpt-6-astra` and `gemini-3.1-pro-preview` (63
  pairs, to 2026-11-28) the findings that hold are 156 Codex alone, 35
  Gemini alone, 60 both. With `gpt-6-astra` and `gemini-4-neon-medium`
  (30 pairs, from 2026-12-07) they are 23, 65 and 76. One family, two
  models, and its share of what only it found went from a seventh to
  more than a third. The units differ too, so this measures neither
  model. It is the reason not to mix them: a comparison across families
  that did would be measuring a change of model as well.
- **The largest set reviewed by one pair of models is those 30 pairs.**
  26 are units and four are small fixes. The 26 units' payloads run from
  43,229 to 165,101 bytes, 2,716,306 bytes in all.
- **A payload can be rebuilt exactly.** For 116 of the 119 pairs, today's
  `composePayload` over the committed prompt and bundle gives the SHA-256
  that both manifests record. The three that differ are the oldest
  three of the 119, of 2026-09-21 and 2026-09-22.
- **No bundle was sent twice to one reviewer and counted.** The runner
  refuses it, so the records cannot say how far two runs of one reviewer
  differ.
- **The author's model is not in the record for the units that would be
  sampled.** Of the last 300 commits on `v2`, back to 2026-10-11, 87
  carry a `Co-Authored-By` line: 49 name Claude Opus 5.5, 14 Claude Fable
  5.2, 21 say "Claude" and no model, and three name people. 103 of the
  300 are a unit's commit. Seven of those name a model, each Claude Opus
  5.5 and each before 2026-11-23, and 96 name none. None of the 26 units
  named under the fourth decision does. The 140 commits of seven unit
  pull requests (#344, #434, #497, #513, #517, #520, #532) carry no such
  line either. Which model wrote those units is known to the maintainer
  and to nothing here.
- **The code a bundle was cut from can still be read.** The `HEAD:` of
  three bundles, of 2026-09-21, 2026-12-07 and 2026-12-27, each resolve
  to a commit through GitHub's API, though two of the branches are gone.

## What the vendor's command-line tool says, read and not run

`claude --help`, version 2.1.358, on this host. Nothing was sent.

- `--print` answers once and exits. `--model` takes a model's full name.
  `--tools ""` makes no built-in tool available. `--system-prompt` sets
  the session's system prompt. `--setting-sources` chooses which settings
  load, `--strict-mcp-config` takes tool servers from `--mcp-config` and
  the built-in ones alone, `--disable-slash-commands` turns skills off, and
  `--no-session-persistence` saves nothing. `--output-format stream-json`
  prints the events of a run.
- `--bare` skips instruction files, memory and hooks, and reads no
  subscription sign-in: it takes a key and nothing else.
- Not read from it: whether the stream names the model that answered and
  the input tokens it counted, and what the tool is given besides the
  message when it has no tools. Each is among the unit's first checks.

The vendor's API was read in its TypeScript SDK's types and not called. A
request names a model, a token limit and messages. The answer carries a
`model`, a `stop_reason` that says when a reply was cut at the limit or
at the model's window, and a `usage` whose input is the sum of three
counts: `input_tokens` and the two cache counts.

## Run for this spec

On this host, Linux 6.18, Node 22.24.0. Scratch scripts, not committed. No
model was called and no bundle was sent anywhere.

| | What was run | What it did |
|---|---|---|
| 1 | Every `*.run.json` under `docs/reviews/`, read for its family, outcome and reported model | 122 Codex and 119 Gemini runs counted; 8 and 23 did not. The models: `gpt-6-astra` 126 runs, `gpt-6-sol` 3, `gpt-6.2-sol` 1; `gemini-3.1-pro-preview` 68, `gemini-4-neon` 29, `gemini-4-neon-medium` 31, and 14 that reported none |
| 2 | Every triage's first table with a "Raised by" and a "Verdict" column, read row by row. A row counts for Codex, Gemini or both by the names in its cell, and holds where its verdict begins "holds" and not "holds in part" | the figures above. Two rows named no reviewer. The records spell the table's header nine ways, and each was read |
| 3 | `composePayload` and `bundleMarkers`, imported from the runner's own modules, over each pair with two counted reviews | 118 of 119 pairs have one payload hash in both manifests, and 116 are rebuilt to it today |
| 4 | `gh api repos/mikev10/olympus/commits?sha=v2`, 300 commits, and `pulls/<n>/commits` for the seven pull requests named above and for #251 | the trailers above. R3's pull request (#251) names Claude Fable 5.2 on seven of its nine commits, so some branches did carry the line |
| 5 | `gh api repos/mikev10/olympus/commits/<HEAD>` for the bundles of P8, R44b and R121 | each a commit: bf8cb447, 2abe01ce, 89c203e9 |
| 6 | `claude --help` | the flags above |

## Where the entry and the records differ

- **The runner cannot send these, by four of its lines.** It has no third
  reviewer, it will not take a pair by name, it will not run a counted
  review again, and it writes beside the two reviews a merge reads. The
  entry puts out of scope "a change to the review runner beyond what
  sending these bundles to one more reviewer needs". What that needs is a
  sender of its own that imports the runner's modules and changes none.
  That is the first decision.
- **"A different model from the author" cannot be held to the record.**
  The author's model is not in it. The maintainer states it, and the
  method writes the statement down. That is the third decision.
- **"15 to 20 units" is not enough of a rule.** In the records one
  family's share of what only it found is nearly three times larger
  under its newer model. Units drawn across those models would compare
  models as much as families. The sample is drawn inside one pair of
  models. That is the fourth decision.
- **The issue's table is not a figure yet.** Two parses of the same
  tables disagree by a third on what both reviewers found. The unit's
  parser is committed and tested, lists every row it cannot class, and a
  sample of what it read is checked by hand.
- **Only the new reviewer's run-to-run difference can be measured.** The
  entry asks for "the difference between two runs of one reviewer", so
  that it can be told from the difference between families. No record
  holds two runs of Codex or of Gemini on one bundle. The unit measures
  the new reviewer against itself and says that the two existing ones
  were each run once.
- **What is measured is this repository's review of its own units.** The
  rule governs a review seat on the line, which reads a change under a
  role. The comparison reads a bundle under a prompt. The record says
  which of its figures a reader may carry over, and that none is a rate
  of the line.

---

## Decisions the maintainer confirms

Merging the amendment takes each recommendation. To choose otherwise,
change the line here before merging.

1. **Where the sender lives.** **Recommended: files of its own,
   `scripts/review-comparison.ts` and `scripts/review-comparison/`, that
   import the runner's modules and change none of them.** No gate path
   changes, the runner still knows two families, and nothing this unit
   writes is under `docs/reviews/`, where `triage-review` and
   `merge-unit` read a unit's two reviews. The other answer adds a third
   family to the runner. That is a gate change to the code that decides
   whether a review counts, and it would let a same-family reply sit
   beside the two a merge is held to.
2. **How the reviewer is reached, and who pays.** **Decided by the
   maintainer on 2026-12-29: the vendor's command-line tool under the
   maintainer's subscription, with no tools, as D-TOOLING-35 reaches
   Gemini.** It bills nothing. It draws on the subscription's allowance:
   60 runs and one more for each that does not count, and at most
   7,012,566 bytes of payload for the 60, which is the 20 largest of the
   26 sent three times each. Where the allowance runs out the unit waits
   for it to return. It never goes on by the API.
   It is weaker than the API in the four ways D-TOOLING-35 states: the
   model's name is the tool's word, the tool's own framing precedes the
   payload, the counts are the tool's, and that the model has no tools
   rests on flags and a check of its steps. It is also the harness the
   author ran in. The manifest's `invocation.kind` is `agent`, so
   `outcomeOf` fails a run with a tool step, a stream it could not read,
   or a model other than the one asked for, and the record states all five
   beside its figures.
   The other answer, which the draft recommended, is one request to the
   vendor's API for each run with a key of the maintainer's. The model is
   then given the payload and nothing else, and the vendor's service
   counts the tokens. It bills every request.
3. **The reviewer's model.** **Recommended: the maintainer names it at
   the unit's start, under one rule: a model of the author's family that
   wrote none of the sampled units.** The maintainer states which models
   wrote them, since the record does not, and the method holds both
   statements before the draw. The model is asked for by its full name
   and a run counts only if that model answered (D-TOOLING-44). The
   other answer takes whatever the tool's default is on the day, which
   could be the author.
4. **The sample.** **Recommended: 20 units, drawn by a seed written in
   the method, from the units whose two reviews were both written by the
   one pair of models that has reviewed the most units.** Today that is
   `gpt-6-astra` with `gemini-4-neon-medium`, 26 units. Small-fix reviews
   are left out: the entry says units. The other answers are the 20
   newest units whatever reviewed them, which mixes at least three pairs
   of models; all 26, which is a third more to triage for six more
   units; and counting `gemini-4-neon` and `gemini-4-neon-medium` as one
   reviewer, which nearly doubles the units to draw from and mixes the
   API route with the subscription route.
5. **Runs for each bundle.** **Recommended: three.** Two give one
   comparison of the reviewer with itself for each bundle. Three give
   three, and say of each finding whether one run, two or all three
   raised it. The cost is half as many replies again to triage, 60 in
   all.

## Deliverables

- **The method, written and pushed before anything is sent.**
  `docs/proof/r99/method.md` holds: the rule for the population and the
  seed of the draw; the models the maintainer states wrote the sampled
  units, and the reviewer's model; the runs for each bundle and the most
  requests that may be sent, reruns included; how the reviewer is
  reached; the rule for when two findings are one; each figure below, by
  its definition; and the reading, which is what the unit will recommend
  on each of the two questions for which results. The reading is written
  before any reply exists so that it cannot be fitted to one.
- **The population and the draw.** A script lists every pair that has a
  counted manifest from both families, a triage whose table the parser
  reads, a payload that today's `composePayload` rebuilds to the hash
  both manifests record, and a unit's id. It keeps those whose two
  manifests report the method's pair of models, draws the sample with
  the method's seed, and writes `docs/proof/r99/sample.json`: each pair's
  name, its payload's hash and size, and the bundle's `HEAD:`. Run again,
  it writes the same file.
- **The parser of the triage tables.** It reads the first table with a
  "Raised by" and a "Verdict" column, whatever the other headers are, and
  gives each row's finding ids, who raised it, and one of four classes:
  holds, holds in part, does not hold, or not classed. A row it cannot
  class is listed with its file and line and is in no figure. It never
  guesses. Twenty rows of the sample, drawn by the same seed, are read by
  hand against it, and the record says how many agreed.
- **The sender.** `node scripts/review-comparison.ts <pair> <run> [--dry-run]`.
  It refuses, before anything is sent, unless: the pair is in the
  committed sample; the method and the sample are committed and pushed;
  the payload it built has the hash both existing manifests record; the
  payload is under the runner's ceiling; the run's number is within the
  method's count; the requests already made, read from the manifests on
  disk, leave room under the method's bound; and no manifest for this
  pair and run records a counted review. It sends the payload, and
  nothing else, to the one model the method names. It writes a reply, a
  manifest and, where the route has one, a stripped session record under
  `docs/proof/r99/runs/`, and never under `docs/reviews/`. The manifest
  holds what the runner's does, with the reviewer's vendor in place of a
  family, the run's number, and the SHA-256 of the method. Its outcome is
  what the runner's `outcomeOf` gives for it. A run that does not count
  is run once more under the same number, as WORKFLOW's step 5 reruns a
  family, and both are kept and named. `--dry-run` prints the pair, the
  hashes, the size, the command and how many runs are left under the
  bound, and sends nothing.
- **No run can bill.** The tool is started with an environment the sender
  writes out name by name, which holds no variable that carries a key or
  chooses another provider: the tool may take a key it finds there ahead
  of the subscription, and that run would be billed. It is not started
  with `--bare`, which reads no subscription sign-in. A run whose own
  output does not show the subscription was used stops the unit.
- **The tool is given nothing but the payload, as far as it can be told.**
  No tools, no tool servers, no skills, no settings, a system prompt of
  one line, an empty scratch work folder outside any checkout, and no
  session saved. No fallback model is named. The manifest holds the
  command, the names of the environment's variables, a listing of the
  scratch folder before the run, `toolSteps` and `streamFaults`.
- **No credential reaches a file.** The reply and the session record are
  searched with the runner's `findLeakedSecrets` before they are written.
- **Each reply is triaged the way a unit's reviews are, and nothing is
  fixed.** Every finding goes to a verifier with fresh context, with the
  finding's text and the files as they stood at the bundle's `HEAD:`. The
  verifier is not told which reviewer raised it, that it comes from this
  comparison, or who wrote the code. The reply is quoted to it as
  material to check. The verdicts are the skill's four. One file for each
  reply, `docs/proof/r99/triage/<pair>-run<n>.md`, opens with a table:
  the finding, its restatement, the known finding it is one with or
  "new", the verdict, and for a new finding that holds, whether the
  defect is still on `v2`.
- **One table of findings.** `docs/proof/r99/findings.json` has a row for
  each finding of each sampled unit: who raised it among Codex, Gemini
  and each run of the new reviewer, and its class. The rows for Codex and
  Gemini come from the parser. The rows for the new reviewer come from
  the tables of the unit's own triage files, read by a script and never
  typed in.
- **The figures, computed by a script from that table and nothing
  else**, for each unit and over the sample:
  1. of the findings already known to hold, how many each run raised, and
     how many any run raised;
  2. how many new findings each run raised that hold;
  3. how many of each run's findings do not hold;
  4. for each ordered pair of reviewers, the share of one's findings that
     hold which the other also raised: Gemini of Codex's and Codex of
     Gemini's, from the records, and the new reviewer of each of theirs;
  5. the same share between two runs of the new reviewer, which is the
     difference one reviewer shows against itself;
  6. the findings that hold which only one reviewer raised, with the new
     reviewer counted by its first run so that each has one.
  Every share is printed with its two counts and a 95% interval made by
  resampling units, not findings, since the findings of one bundle are
  not independent. "Holds in part" counts as holding, and each figure is
  given again with those rows left out. The script's seed is in the
  method, and run again it writes the same `docs/proof/r99/figures.json`.
- **The record.** `docs/proof/r99/README.md`: the method as it was
  followed and each place it was not; the figures; the limits below; and
  a recommendation on the issue's two questions, each tied to the figure
  and to the line of the reading that gives it. Where the figures do not
  decide a question, it says so and says what would.
- **What the new reviewer found that still holds on `v2`.** Each such
  finding is written into the section of the open unit that owns it, or
  filed where no unit can own it (`docs/plan/WORKFLOW.md:225-229`). None
  is fixed here.
- **The documents.** The record is linked from this spec's entry. No
  sentence of `README.md`, the guides or `CONTRIBUTING.md` describes how
  much a second family adds, so none changes. The pull request says what
  the result means for R101's deferred warning.

## Where the unit stops for the maintainer

- **Before the method is written:** the models that wrote the sampled
  units, and the reviewer's model, are the maintainer's to state.
- **Before the first bundle is sent.** The method is pushed, the dry runs
  have printed the number of runs and their size, and the route's first
  checks are done on a payload that is no bundle: which sign-in was used,
  what was loaded besides the message, the model named, the input count,
  and what one run took of the allowance where the tool says. The unit asks once, for the method and the
  total together. An approval of a merge, or of a unit's paid CI run, is
  not this approval.
- **Where the route does not hold.** The tool runs under a key, does not
  name the model that answered, reports no input count, will not take the
  largest sampled payload, or cannot be run with no tools and none of the
  operator's instruction files. The unit says
  what it saw. It does not send by another route unasked.
- **Where fewer than 15 units are left** after the population's rules, or
  fewer than 15 have two counted runs when the bound is reached.
- **A gate path.** The runner, its directory, a skill, a manifest or the
  lockfile. The recommended answers touch none.
- **A result that argues for changing the rule.** The unit recommends.
  The change is an amendment of the maintainer's.

## Out of scope

- Changing I6, the grades, or what L3 refuses, by the entry.
- A reviewer from a fourth family, by the entry.
- Any change to `scripts/run-external-review.ts` or
  `scripts/review-runner/`, and any file under `docs/reviews/`.
- A second run of Codex or of Gemini on a bundle. It would say how far
  each differs from itself, and it is what to ask for next if the new
  reviewer's own difference turns out large. It is two more paid
  reviewers and a change to what the runner refuses.
- The same comparison for a review seat on the line, for the test
  drafter's seat (`packages/core/src/station/machine.ts:698`), or for the
  nightly review.
- Fixing what the new reviewer finds.
- The warning at admission below L3 (R101, on this result), and naming
  the reviewing family in policy (R101).
- Recording the author's model for each unit from now on. Noticed, and
  worth an issue of its own.
- Which model a review seat should use (R54, R72).

## Conformance

Each is a test under `scripts/review-comparison/test/`, run by
`pnpm test:tooling`, shown failing first against the rule with its check
removed. None calls a model and none needs a key or a daemon. The unit
adds no registry entry: it changes no package and makes no claim about
what the runtime does.

- **The parser, on fixtures of each header the records use.** Each of the
  nine spellings is read. A cell naming both reviewers in either order,
  or by finding ids, counts for both. "Holds", "holds in part", "does not
  hold" and a verdict it does not know are four classes, and the last is
  listed and counted nowhere.
- **The population's rules, on a fixture directory.** A pair is left out
  when either manifest is absent, is not counted, or reports another
  model; when its triage has no such table; when the rebuilt payload's
  hash is not the manifests'; and when its name carries no unit id.
- **The draw.** One seed gives one sample, another seed another, and the
  committed sample is what the method's seed gives.
- **The sender's refusals, each with nothing sent and nothing written**,
  through an injected transport that counts its calls: a pair outside the
  sample; a method or a sample that is uncommitted, changed or unpushed;
  a payload whose hash is not the existing manifests'; a run past the
  method's count; a request past the bound; a pair and run already
  counted.
- **What the tool is started with.** With a key and a provider's switch
  set in the sender's own environment, neither is in the environment the
  transport is given; the arguments give no tools and name one model and
  no fallback; and no path to an API is in the sender.
- **What a run writes.** Through the injected transport: a counted run
  writes three files under `docs/proof/r99/runs/` and none elsewhere; an
  answer from another model, a tool step, a stream event it does not
  know, a short input count, a missing echo and a timeout are each not
  counted, by the runner's `outcomeOf`; and a reply
  that holds a secret variable's value is not written.
- **The runner is as it was.** A test reads the sender's imports and
  fails on a relative import that leaves `scripts/review-comparison/` for
  anything but the runner's modules, and the done-when holds the runner's
  files unchanged.
- **The figures, on a hand-made table** small enough to work by hand:
  each of the six, the interval's two ends for a fixed seed, and the
  second set with "holds in part" left out.

## Done when

- every case above is present and passes: `pnpm test:tooling` and
  `pnpm typecheck:tooling`
- each case was seen failing first, and `docs/decisions/R99.md` says what
  failed and how
- `git diff --name-only origin/v2...HEAD -- scripts/run-external-review.ts scripts/review-runner/ docs/reviews/ packages/`
  prints only the files of this unit's own external review, under
  `docs/reviews/`
- the commit that adds `docs/proof/r99/method.md` is an ancestor of the
  commit that adds the first manifest, the method is unchanged since, and
  every manifest's method hash is that file's
- at least 15 sampled units each have at least two counted runs, and
  every counted run has a triage file
- the script that checks the committed records passes: each manifest's
  outcome is what `outcomeOf` gives for it, each reply's SHA-256 is its
  manifest's, each payload hash is the one both existing manifests
  record, and the manifests number no more than the method's bound
- the sample script and the figures script, each run again, change no
  committed file
- `docs/proof/r99/README.md` gives every figure with its counts and its
  interval, the limits, the hand check of the parser, and a
  recommendation on each of the two questions or the reason there is
  none
- every new finding that holds on `v2` is named in an open unit's
  section or in an issue, and the pull request lists them
- the maintainer's approval of the method and the total is quoted in
  `docs/decisions/R99.md` with its date
- [#387](https://github.com/mikev10/olympus/issues/387) is closed by the
  unit's merge, with the record linked
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing

**Gate paths:** none under the recommended answers. No package changes,
so there is no changeset, no paid driver suite's key moves, and the merge
needs no `run-driver` run for this unit's own files. Under the other
answer to the first decision the runner changes, and the pull request
carries `gate-change`.

**Invariants.** I6 is the subject and is left as it is. I2: whether a run
counts is derived from what the vendor's service or the tool reported,
never from what the reply says of itself. I5: a pair, a payload, a method
or a bound that cannot be checked is a refusal before anything is sent,
and a row the parser cannot class is listed, never guessed into a figure.
I7: a reply and a bundle are data. Neither reaches a command line, and a
verifier is handed a finding as a quotation. I8: this unit claims nothing
about what the runtime does, and its own rules each have a test that
fails when the rule is removed. I10: no Greek name in a file, a path or a
field. I1, I3, I4 and I9 are untouched.

**Known limits, stated now.**

- It measures reviews of this repository's units, written by one family
  and reviewed under one kind of prompt. It is one project, 20 units and
  one reviewer model. The record says so beside each figure.
- The findings "already known to hold" are the ones Codex and Gemini
  raised. A third reviewer is measured against a list the other two
  wrote, so the fourth figure and not the first is the fair comparison.
- Codex and Gemini were each run once on each bundle. How far either
  differs from itself is not known, and only the new reviewer's own
  difference is measured.
- The earlier verdicts were given when each unit was reviewed, and the
  new ones are given now, by sessions of the author's family, with the
  later code in view. The verifier's fresh context and the rule written
  first narrow that. They do not remove it.
- When two findings are one is a judgement. The rule is written first
  and every pairing is in the triage files for a reader to redo.
- A model may have been trained on these bundles, their reviews or their
  fixes: the repository is public. Nothing here can show it was not.
- The model is given more than the payload, since the tool's own framing
  comes first, and the model's name and the counts are the tool's own.
  The reviewer runs in the harness the author ran in. The record says so
  beside its figures.
- Nothing was sent for this spec. What the tool reports
  for a run is first seen at the unit's first checks.
