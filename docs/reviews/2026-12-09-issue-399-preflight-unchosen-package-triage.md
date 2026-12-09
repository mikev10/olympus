# Triage of the external reviews of issue-399 (PR #418), 2026-12-09

The nightly cross-family review of PR #418, which closes #399: preflight's entry-choosing step moves into the exported function `chooseEntries`, and its note names each changed package for which no entry was chosen while another package chose some (`scripts/local-check.ts`). Both families counted on their first run; neither was rerun.

| Family | Model | Outcome | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|---|---|
| codex | gpt-6-astra | counted (25,507 input tokens, floor 7,731) | 5 | 3 | 1 | 1 |
| gemini | gemini-4-neon-medium, through the subscription, nothing billed | counted (13,229 input tokens, floor 7,731) | 7 | 4 | 1 | 2 |

Raised by both families: three findings (codex-1 with gemini-1, codex-2 with the second point of gemini-6, codex-5 with gemini-5). Every reply's SHA-256 matched its manifest's `replySha256` before the headers were prepended. Each finding was checked by a subagent given only the finding text and the files, which ran every mutation a finding named against the tests, and then against the code here. Every fix was shown failing before it passed: each new test failed against the old code, or under the mutation it exists to catch.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | `preflight`'s three lines of wiring to `chooseEntries` are held by no test | codex, gemini (gemini-1) | holds | recorded, not fixed: out of scope for this change |
| codex-2 | The refusal is tested only with a changed workspace package and without `--reached` | codex, gemini (gemini-6, second point) | holds | fixed |
| codex-3 | `NONE CHOSEN for <pkg>` appears when an entry that reaches the package ran, chosen through a changed conformance file | codex | holds in part: the behaviour is as described; it understates, by the rule #399 asked for | no change |
| codex-4 | The zero-chosen note says "no registry file names" a package that a helper file does name | codex | holds (was there before #418) | fixed |
| codex-5 | The `chooseEntries` tests pin the whole note, so a harmless wording change fails them | codex, gemini (gemini-5) | does not hold as a defect: a tradeoff | rejected |
| gemini-1 | Same as codex-1, with `reachOf: {}` and the flattened list as further wiring mutations | gemini, codex | holds | as codex-1 |
| gemini-2 | `reachOf[pkg] ?? [pkg]` fails open when a package has no key | gemini | holds in part: no caller of `chooseEntries` can omit a key, but the function accepts it silently | fixed |
| gemini-3 | Removing `ownSources` from `all` passes every test | gemini | holds | fixed |
| gemini-4 | Making the default `unchosen` rule read `reachOf` passes every test | gemini | holds | fixed |
| gemini-5 | Same as codex-5 | gemini, codex | does not hold as a defect | rejected |
| gemini-6 | Replacing `held` with `listed` under `--reached` passes every test; the refusal is never tested with no workspace package changed | gemini (second point also codex) | holds | fixed |
| gemini-7 | `@olympus-ai/...` in test strings breaks the no-Greek-names rule | gemini | does not hold | rejected |

## codex-1 and gemini-1: the wiring in `preflight`

**Checked.** `preflight` is not exported, and it needs git and a registry run. Each mutation the two reviewers named passed all 58 tests: `ok: decided.ok` changed to `ok: true`, the `affected.push(...decided.affected)` line deleted, and `if (!chosen) return;` deleted.

**Not fixed, and why.** #399 asked for the step's *decision* to move into a pure function tested through its refusal and its note, and that is done. What is left in `preflight` is three lines that pass the decision on. Testing them means running `preflight` with git and the registry injected. The review prompt named that as out of scope ("Testing `preflight` end to end against a real git repository and a real registry run is not part of it"). The same gap was found in the review of #398 and became #399. Its remainder is recorded here as a known limit. It is not refiled, because one more issue for three lines of glue would cost more than the risk is worth. If the maintainer wants it closed, the fix is to give `preflight` its git and registry calls as parameters, which is a refactor of the script's entry point.

## codex-2 and the second point of gemini-6: the refusal's cases

**Checked.** The only refusal test passed `named: [VAULT]` without `--reached`. Adding `&& named.length > 0` to the refusal condition passed every test, and so did adding `&& !reached`.

**Changed.** The test `the refusal holds for a change to the conformance package alone, and when the reached entries are asked for` refuses with `named: []`, with `named: []` and `reached: true`, and with a package and `reached: true`. Each mutation now fails it. Commit `f1b6ece`.

## gemini-3, gemini-4 and the first point of gemini-6: the choice and `unchosen` under each option

**Checked.** Three mutations passed all tests: dropping `ownSources` from `all`, which would leave a conformance `src/` change running nothing under `--reached` (gemini-3); making the default `unchosen` rule read `reachOf[pkg]` (gemini-4); and replacing `held` with `listed` in the `--reached` branch of `unchosen` (gemini-6).

**Changed.** There are three new tests, one for each mutation, and each mutation now fails its test:

- `a changed file of the registry chooses the entries that reach it when the reached entries are asked for too`
- `without the reached entries, a package is chosen for by its own name alone, not by a package built on it`
- `with the reached entries asked for, an id no file holds still counts as chosen for no package`

All three are in commit `f1b6ece`. The behaviour itself was correct, so no source line changed.

## gemini-2: a package with no list of what is built on it

**Checked.** `preflight` builds `reachOf` with `Object.fromEntries(named.map(...))`, so every changed package has a key. `dependents([pkg])` always includes `pkg`. The union of the per-package lists equals the old flattened `dependents(named)`. The fallback was therefore unreachable from `preflight`. But `chooseEntries` is exported and documented as the step's decision. It read a missing key as "reaches itself alone", which is a silent narrowing. And a key whose list was `[]` dropped the package from its own reach. Replacing `?? [pkg]` with `?? []` passed every test.

**Changed.** A changed package with no key in `reachOf` is now refused, with `ok: false` and a note naming the package. A package's reach always includes the package itself, whatever its list says. There are two new tests, `a changed package given no list of the packages built on it is refused, since what the change reaches is not known` and `a changed package is reached by its own change even when the list of packages built on it leaves it out`. Both failed against the old code. Commit `01955e1`.

**Alternatives.** Throwing an error was rejected, because the step reports a refusal as `{ ok: false, note }` everywhere else. Building `reachOf` inside `chooseEntries` from the workspace was rejected too: that would bring the workspace's package list back into the pure function this change set out to make.

## codex-4: what the zero-chosen note says

**Checked.** Only `@olympus-ai/api` changed in the fixture, without `--reached`, and only a helper file names that package. The step chose nothing, and the note said `no registry file names @olympus-ai/api`, which is false because the helper file names it. The same wording is at the base, `993e979`, so it predates #418.

**Changed.** The note now says `no entry's own file names <pkg>`, which is the rule the default choice applies (`ownText`). With `--reached` and nothing chosen, no entry reaches the package at all, so the new wording is true there too. The test `a package only a helper names, and nothing else, is said to be named by no entry of its own, not by no file` reproduces the reviewer's case. It and the three existing tests of that wording failed on the old string. Commit `d6a4aa8`. No document quotes the old wording.

## codex-3: an entry that ran, and a package said to have none

**Checked.** The fixture changed `@olympus-ai/api` together with the conformance file `src/registry/helpers/deeper.ts`, without `--reached`. `I5.install` is chosen through the changed conformance file and runs, and it reaches the API package through that helper. The note reads `1 of 2 chosen; NONE CHOSEN for @olympus-ai/api`.

**No change.** `unchosen` follows the rule #399 set out: per changed package, "whether its own text chose any entry". By that rule the API package chose nothing, so the note is true. It errs toward saying less coverage than ran, never more, and the property under review is a note that never reads as more coverage than was run. Changing `unchosen` to mean "no entry that ran reaches the package" would be a different rule, and the default choice deliberately does not count an entry as chosen for a package it reaches only through another file. If the maintainer prefers that rule, the change is `named.filter((pkg) => affectedIds(affected ∩ held, sources, reachFrom(pkg)).length === 0)` in `chooseEntries`, plus a test of this case.

## codex-5 and gemini-5: whole-note assertions

Rejected. Of the `chooseEntries` tests, eight compare whole notes. The note is the step's output and the thing a reader trusts. Comparing it whole is what makes a note that claims more coverage than ran a test failure, and not merely a missing substring. It is also what holds the wiring from `chooseEntries` to `choiceNote`, which both reviewers asked to have held. A deliberate wording change edits the expected strings, as `d6a4aa8` did. Gemini's alternative, returning the structured `Choice` and pinning prose only in `choiceNote`'s tests, would leave the wiring between the two untested again.

## gemini-7: the package scope

Does not hold, as in the review of #398. `@olympus-ai/` is the workspace's npm scope, used by every `package.json`. The no-Greek-names entry removes the scope before it checks (`packages/conformance/src/registry/i10.ts`, `const SCOPE = /@olympus-ai\//g`). It passed in preflight on every fix here.

## Fixes

Three commits on `agent/issue-399`, each after `node scripts/local-check.ts preflight` passed on it:

- `f1b6ece`: four tests, for codex-2, gemini-3, gemini-4 and gemini-6
- `01955e1`: a missing `reachOf` key is refused and a package always reaches itself, for gemini-2
- `d6a4aa8`: the zero-chosen wording, for codex-4

Files: `scripts/local-check.ts` and `scripts/test/local-check.test.ts`. No package is touched, so there is no changeset. No document under `README.md`, `CONTRIBUTING.md`, `CLAUDE.md` or `docs/plan/` quotes the changed note or describes `chooseEntries`, so none needed a change.
