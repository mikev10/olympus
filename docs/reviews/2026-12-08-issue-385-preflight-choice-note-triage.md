# Triage of the external reviews of issue-385 (PR #398), 2026-12-08

The nightly cross-family review of PR #398, which closes #385: the note preflight's entry-choosing step prints when it passes (`scripts/local-check.ts`). Both families counted on their first run; neither was rerun.

| Family | Model | Outcome | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|---|---|
| codex | gpt-6-astra | counted (22,282 input tokens, floor 5,474) | 3 | 2 | 0 | 1 |
| gemini | gemini-4-neon-medium, through the subscription, nothing billed | counted (9,814 input tokens, floor 5,474) | 5 | 3 | 1 | 1 |

Raised by both families: one finding (codex-3 and gemini-4, which does not hold) and one mechanism shared in part (codex-2 and gemini-3 part b, which holds). Every reply's SHA-256 matched its manifest's `replySha256` before the headers were prepended. Each finding was checked by a subagent given only the finding text and the files, then against the code here; the fixes were shown failing against the old code before they passed.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A reached entry that was named is counted in `NOT RUN HERE` though it runs | codex | holds (was there before #398) | fixed |
| codex-2 | `NONE CHOSEN ... no entry checked this change here` is false when a named entry reaches the change | codex; gemini-3 (b) shares the mechanism | holds (was there before #398) | fixed |
| codex-3 | `@olympus-ai/...` in test strings breaks the no-Greek-names rule | codex, gemini (gemini-4) | does not hold | rejected |
| gemini-1 | With anything chosen, a changed package no registry file names goes unsaid | gemini | holds for the first part (was there before #398); the second part is by design | the first part goes to #399 |
| gemini-2 | Nothing tests `preflight`'s wiring of the note or the refusal | gemini | holds (was there before #398) | #399 |
| gemini-3 | The conformance-only note says "alone" and "only the ids named" | gemini | holds in part: (a) and (b) hold, (c) does not | (a) and (b) fixed |
| gemini-4 | Same as codex-3 | gemini, codex | does not hold | rejected |
| gemini-5 | A test passes `named: []` with `left: 3`, a state `preflight` cannot produce | gemini | holds | fixed |

## codex-1: named entries counted as not run

**Checked.** In `preflight`, `left` was `all.filter((id) => !affected.includes(id))`, while the ids run were `ALWAYS_IDS` + `ids` + `affected`. A named id that reaches the change only indirectly is not in `affected`, so it was counted as `NOT RUN HERE` and then run. Present at 628b793 in the same form; #398 only moved the string. The consequence is a note that understates what ran. Nothing was skipped.

**Changed.** `runIds(chosen, named)` is now the one place that says which ids run. `wanted` is built from it, and so is `notRunHere(all, chosen, named)`, which gives `left`. The note and the run cannot drift apart again. Test: `a reached entry that was named, or is always run, is never counted as not run here` failed (`notRunHere is not a function`) before the change.

**Alternatives.** Changing only the expression at the call site was rejected because nothing could test it: `preflight` is not exported. A shared `runIds` puts the rule in one tested place.

## codex-2 and gemini-3 (b): what the zero-chosen note says is run

**Checked.** With nothing chosen, `wanted` is `ALWAYS_IDS` + the named ids. The old note said "no entry checked this change here", which is false when a named entry reaches the change. #398's new conformance-only wording said "only the ids named are run", which leaves out the always-run entry.

**Changed.** Both branches now say what the step knows: no entry was chosen, and only the ids named and those always run are run. The wording no longer claims anything about whether a named id reached the change, which the step does not know. The updated tests failed on the old wording.

## gemini-3 (a) and (c)

(a) holds. `changedPackages` ignores paths outside a workspace package, so with a root or `scripts/` file changed alongside, "the change is to the conformance package alone" was false. The note now says "no workspace package but `@olympus-ai/conformance` changed". (c) does not hold. With `named` empty and nothing chosen, `unplaced` cannot be empty: `gate` implies `own` is non-empty, and a placed `src/` file chooses the entry that reaches it.

## codex-3 and gemini-4: the package scope

Does not hold. `@olympus-ai/` is the workspace's npm scope, already used by every `package.json` and by `CONFORMANCE` in `scripts/local-check.ts`. The no-Greek-names entry removes the scope before it checks (`packages/conformance/src/registry/i10.ts:15-18`). That entry is `ALWAYS_IDS` and passed on this branch.

## gemini-1: a changed package hidden behind other choices

The first part holds. `choiceNote` names `named` only when nothing was chosen, so in a mixed change a package no registry file names goes unsaid. The code before #398 did the same. Fixing it needs a per-package result that `Choice` does not carry, and #385 asked for none of it. Filed as #399. The second part, that an id no file holds is always chosen, is the recorded design in D-TOOLING-33 ("An id no file holds is chosen whenever anything changed"), so it is not a defect.

## gemini-2: the wiring has no test

Holds, and the inline notes before #398 were untested too. `runIds` and `notRunHere` now carry part of the wiring under test. Putting the whole choosing decision into a pure function is a refactor beyond #385. Filed as #399.

## gemini-5: an unreachable fixture

Holds. With `named` empty, `reach` is empty, so `direct` contains `all` and `left` is 0. The test now passes `named: ['@olympus-ai/readiness']`.

## Fixes

Applied in one commit, because the three share a function and a test block: codex-1, codex-2 with gemini-3, and gemini-5. Files: `scripts/local-check.ts` and `scripts/test/local-check.test.ts`. No package is touched, so there is no changeset. No document quotes the old wording. D-TOOLING-33 says only that zero chosen is said as `NONE CHOSEN`, and that still holds.
