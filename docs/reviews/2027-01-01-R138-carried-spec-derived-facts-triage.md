# Triage of R138's external reviews, 2027-01-01

This triage covers `2027-01-01-R138-carried-spec-derived-facts-review-codex.md` and
`2027-01-01-R138-carried-spec-derived-facts-review-gemini.md`. Both runs counted. Codex
(gpt-6-sol) took in 37,453 input tokens against a floor of 18,021; Gemini
(gemini-4-neon-medium, through the subscription) took in 27,940. Both echoes
verified. There were no reruns. Each reply's SHA-256 equals its manifest's
`replySha256`, as committed in 2408a674.

**Counts.** Codex raised 3 findings: 1 holds in part, 1 holds in part, 1
holds. Gemini raised 5 findings and a framing note. gemini-1 holds in part.
gemini-2 holds in all five parts. gemini-3 is rejected. gemini-4 holds.
gemini-5 is rejected. The framing note does not hold as stated. Three
findings were raised by both families: codex-1 with gemini-1, codex-2 with
gemini-2 part 5, and codex-3 with gemini-2 part 4. No finding was rejected
as describing code that is not there, though codex-2's example case cannot
occur. A fresh-context subagent checked each claim against the code, and
each mutation a reviewer described was run.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1 | A fact neither base derives is admitted with the drafter's value; "nothing has moved" overstates it | both | holds in part | wording fixed; the admission is the entry's rule, recorded as a limit |
| codex-2 | The entries miss partial derivations, e.g. a framework kept with a command lost | both (gemini-2 part 5) | holds in part | the example cannot occur; the partial-draft case was added |
| codex-3, gemini-2 part 4 | The Vault-refusal loop passes on any rejection | both | holds | fixed |
| gemini-2 parts 1–3 | A record without facts is never carried over a moved three-fact base or a base with no facts; no admission reads a malformed stored record | gemini | holds | fixed |
| gemini-3 | The entries match message text, which a rewording breaks | gemini | tradeoff | rejected |
| gemini-4 | A test command whose first word is empty is accepted; `every` skips holes | gemini | holds (low) | fixed |
| gemini-5 | The Vault does not require stack facts on a new spec draft | gemini | tradeoff | rejected |
| gemini framing | A party that controls the base can change the test config and keep the three facts unchanged | gemini | does not hold as stated | no change |

## codex-1, gemini-1: a fact neither base derives

**Checked.** `derivedMoved` in `packages/api/src/carried-spec.ts` only names
a fact whose earlier value is not null. `partMoved` only compares a fact the
new base derives (`withStackFacts`, `drafting.ts`). So when both bases
derive null, the drafter's value is admitted. The subagent confirmed this.
It also found that null can come from a swallowed failure, as well as from a
base that has no such fact: `suiteRunner` returns null when the adapter set
throws (`verification.ts:80-86`), and `stackFacts` gives no directory when
enumeration throws (`stack-facts.ts:50`). Over an earlier base that derived
the fact, that null is refused by R138. Over an earlier null, it is
admitted.

**Verdict: holds in part.** The behavior is the entry's own rule. The entry
says "Where neither does, nothing moved and the field is admitted", and its
done-when requires "a spec drafted over a base that derived nothing is
carried over a base that derives nothing and is admitted". Refusing that
case would change an acceptance criterion, which is the maintainer's call,
so it was not changed. The wording did hold as a defect: the code comment
and the guide both said nothing had moved. What is true is that nothing the
runtime can read has moved, and nothing holds the drafter's value to the new
repository.

**Changed.** The comment on `derivedMoved` (df8c4173) and the guide
(6bd050a3) now say that. The admission itself is recorded as a known limit
in D-R138-03 and put to the maintainer at the merge gate.

## codex-2: partial derivations

**Checked.** The example Codex gave was a change that skips a missing
`testCommand` while the framework remains. That cannot occur. `stackFacts`
sets `testCommand` to `runner.invocation(null)`, typed as a non-empty tuple,
and every adapter returns one: vitest, jest, go and pytest. So a framework
never comes without a command, and only `testDirectory` can be null beside a
framework (subagent check 2). The partial-derivation gap itself is real:
neither entry drafted over a base that derives some facts and not all
(subagent check 6). That is gemini-2 part 5.

**Verdict: holds in part.** **Fixed** (df8c4173) with a third case in
`I5.carried-spec-refused-where-the-new-base-derives-less`. A spec is drafted
over vitest with no suite, and the drafter writes `testDirectory: "checks"`.
The record must hold the framework, the command and a null directory. The
spec is carried over the same base and admitted. Carried after a suite
appears under `tests`, it is refused as `stack-moved` naming
`testDirectory`. **Shown failing:** with the recording changed to write the
composed part's values whenever a framework is derived (the mutation Gemini
described), the entry fails: "run A's base derived a framework and no
directory, and its record says {... "testDirectory":"checks"}".

## codex-3, gemini-2 part 4: the Vault-refusal loop

**Checked.** `R138.ts` mapped any rejection from `recordDraft` to a pass
(subagent check 3). **Verdict: holds. Fixed** (df8c4173). Each refusal must
now carry its own reason, `refusing a draft: its stack facts are not ...` or
`refusing a draft: it holds stack facts, which only a spec draft derives`.
The record as the runtime wrote it, under another run, must still be stored.
**Shown failing:** with the Vault's malformed-facts message changed to
another reason, the entry fails: "the Vault refused a draft record holding
stack facts that are not an object for another reason".

## gemini-2 parts 1–3: the legacy record, and a malformed stored record

**Checked** (subagent checks 4 and 5). The only legacy carry was over the
unchanged base and over the base with no suite. No admission read a stored
record with malformed facts. **Verdict: holds. Fixed** (df8c4173). The
second entry now carries the legacy record over a base whose suite moved to
`spec/`, which derives all three facts and is refused as `stack-moved`
naming `testDirectory`. It also carries it over a base with no framework,
refused as `stack-unrecorded` and for nothing else. And it carries a stored
record whose `stackFacts` is `{ framework: "vitest@4" }`, written into the
store under its true hash past the Vault's checks by a new `storedAsIs` in
R74's registry helpers, and refused as `not-the-lock`. Each case leaves
nothing.

**Shown failing**, each with the mutation Gemini described:

- `stackMovedProblems` returning only `derivedMoved` for a legacy record:
  "a record without facts over a base whose directory moved was admitted".
- The legacy branch admitting a base with no facts: "a record without facts
  over a base that derives nothing was admitted".
- A malformed field read as absent (`?? null`): refused as `stack-moved`,
  not `not-the-lock`.

**Found while verifying.** On the first run of the second mutation, the
refusal was `unbound` for a static-analysis check, not admission. The rig
adds that check to the working copy's manifest while it has a
`package.json`, and it stayed after the no-framework base removed the file.
So the no-framework steps were not "under a manifest of behavioral checks",
as the done-when says. The cases still held, because they demand the
`stack-*` code, but a second refusal stood beside the one under test.
`withoutFramework` now drops that check, as a repository with no JavaScript
would declare none. Each no-framework refusal must now be for the
`stack-*` code alone (`refusedFor`). With the new comparison deleted, the
first entry still fails, at the base with no suite.

## gemini-3: matching message text

**Verdict: a tradeoff, rejected.** A `RequestProblem` carries a path, a code
and a message, and the field a refusal names is only in the message. R74's
own entry checks `message.includes('testDirectory')` the same way. Adding a
structured field to `RequestProblem` would change the API's contract, which
is not this unit's to make. The matches are on field names and on the
earlier value as JSON, which the entries exist to prove the refusal names.
No change.

## gemini-4: an empty program name, and holes

**Checked** (subagent check 7). Both readers accepted `['']`. The Vault's
`every` skipped holes, though a hole is stored as `null`, which
`stackFactsOf` then refuses. Neither is reachable by the party in the
prompt: only the runtime writes records, and its adapters always name a
program. **Verdict: holds, low. Fixed** (df8c4173). `stackFactsOf` and
`isStackFacts` refuse a command whose first word is empty, and
`isStackFacts` iterates with `for...of`, which visits holes. **Shown
failing:** the new api unit case, and the second entry against the old Vault
("the Vault stored a draft record holding a test command naming no
program").

## gemini-5: the Vault does not require stack facts on a spec draft

**Verdict: a tradeoff, rejected.** D-R138-01 chose an optional field. The
Vault cannot tell a record stored before R138 from a new one, and the legacy
case must be writable for the entries to test it. If the recording is
deleted, both entries fail: "the spec draft record holds no stack facts"
(D-R138-02). No change.

## gemini framing: a base that changes its test config

**Checked** (subagent check 8). `testDirectory` is the common directory of
the suites the runner enumerates, and vitest's enumeration honors the
config's `include` globs (`discovery.ts:299-321`). A config that stops
looking in `tests/` changes the derived directory, or makes it null, and
either is refused against an earlier `tests`. **Verdict: does not hold as
stated.** The general point stands: drift beyond the three facts is not what
this check covers. The unit's scope is the three facts. No change.

## What neither family raised

Codex left item 5 empty. Item 7 was answered only through codex-1. Gemini
answered all seven.

## Bundle

`2027-01-01-R138-carried-spec-derived-facts-review-bundle.txt` is committed in aede37fc. Its
SHA-256, `824ca7f36cbc3dbae8165fab91cce7b0124194f1956013f8d4c3c09d4807b094`, is the one the
prompt names. No copy was left outside the repository.
